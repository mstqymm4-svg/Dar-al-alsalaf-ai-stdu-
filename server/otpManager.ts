import nodemailer from 'nodemailer';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// Helper to ensure .env is parsed and loaded into process.env
function loadEnv() {
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf-8');
      for (const line of content.split('\n')) {
        const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
        if (match) {
          const key = match[1];
          let val = (match[2] || '').trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (process.env[key] === undefined) {
            process.env[key] = val;
          }
        }
      }
    }
  } catch (err) {
    console.warn('[OTP Service] Error reading .env file:', err);
  }
}

// Initial load
loadEnv();

interface OtpRecord {
  hashedOtp: string;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
}

const OTP_RUNTIME_DIR = (process.env.PERSISTENT_DATA_DIR || '').trim()
  ? path.resolve(String(process.env.PERSISTENT_DATA_DIR).trim(), 'runtime-data')
  : path.resolve(process.cwd(), 'runtime-data');
const OTP_STORE_PATH = path.join(OTP_RUNTIME_DIR, 'otp_store.json');

function loadOtpStoreFromDisk(): Map<string, OtpRecord> {
  const map = new Map<string, OtpRecord>();
  try {
    if (fs.existsSync(OTP_STORE_PATH)) {
      const raw = fs.readFileSync(OTP_STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      const now = Date.now();
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          const rec = v as OtpRecord;
          if (rec && typeof rec.expiresAt === 'number' && rec.expiresAt > now) {
            map.set(k, rec);
          }
        }
      }
    }
  } catch (err) {
    console.warn('[OTP Service] Failed loading otp_store.json:', err);
  }
  return map;
}

function saveOtpStoreToDisk(map: Map<string, OtpRecord>) {
  try {
    const dir = path.dirname(OTP_STORE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const now = Date.now();
    const obj: Record<string, OtpRecord> = {};
    for (const [k, v] of map.entries()) {
      if (v.expiresAt > now) {
        obj[k] = v;
      }
    }
    fs.writeFileSync(OTP_STORE_PATH, JSON.stringify(obj, null, 2), { encoding: 'utf-8', mode: 0o600 });
    try {
      fs.chmodSync(OTP_STORE_PATH, 0o600);
    } catch {}
  } catch (err) {
    console.warn('[OTP Service] Failed saving otp_store.json:', err);
  }
}

const USED_OTP_TOKENS_PATH = path.join(OTP_RUNTIME_DIR, 'used_otp_tokens.json');

function loadUsedOtpTokensFromDisk(): Map<string, number> {
  const map = new Map<string, number>();
  try {
    if (fs.existsSync(USED_OTP_TOKENS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(USED_OTP_TOKENS_PATH, 'utf-8'));
      const now = Date.now();
      if (parsed && typeof parsed === 'object') {
        for (const [k, exp] of Object.entries(parsed)) {
          if (typeof exp === 'number' && exp > now) {
            map.set(k, exp);
          }
        }
      }
    }
  } catch {}
  return map;
}

function saveUsedOtpTokensToDisk(map: Map<string, number>) {
  try {
    const dir = path.dirname(USED_OTP_TOKENS_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    const obj: Record<string, number> = {};
    for (const [k, exp] of map.entries()) {
      if (exp > now) obj[k] = exp;
    }
    fs.writeFileSync(USED_OTP_TOKENS_PATH, JSON.stringify(obj), { encoding: 'utf-8', mode: 0o600 });
  } catch {}
}

// Persistent + in-memory store for OTP records: email -> OtpRecord
const otpStore = loadOtpStoreFromDisk();

// In-memory store for IP rate limiting: ip -> timestamps[]
const ipRequests = new Map<string, number[]>();
const verifyIpAttempts = new Map<string, number[]>();
const verifyEmailFailures = new Map<string, number[]>();
const usedOtpTokens = loadUsedOtpTokensFromDisk();

// Constants
const OTP_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes
const RESEND_COOLDOWN_MS = 10 * 1000; // 10 seconds
const MAX_ATTEMPTS = 5;
const MAX_IP_REQUESTS_PER_WINDOW = 80;
const MAX_VERIFY_IP_ATTEMPTS_PER_WINDOW = 30;
const IP_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

// Clean up expired records every 5 minutes
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const [email, record] of otpStore.entries()) {
    if (record.expiresAt < now) {
      otpStore.delete(email);
      changed = true;
    }
  }
  if (changed) {
    saveOtpStoreToDisk(otpStore);
  }
  for (const [ip, timestamps] of ipRequests.entries()) {
    const valid = timestamps.filter((t) => now - t < IP_WINDOW_MS);
    if (valid.length === 0) ipRequests.delete(ip);
    else ipRequests.set(ip, valid);
  }
  for (const [ip, timestamps] of verifyIpAttempts.entries()) {
    const valid = timestamps.filter((t) => now - t < IP_WINDOW_MS);
    if (valid.length === 0) verifyIpAttempts.delete(ip);
    else verifyIpAttempts.set(ip, valid);
  }
  for (const [email, timestamps] of verifyEmailFailures.entries()) {
    const valid = timestamps.filter((t) => now - t < IP_WINDOW_MS);
    if (valid.length === 0) verifyEmailFailures.delete(email);
    else verifyEmailFailures.set(email, valid);
  }
  let usedChanged = false;
  for (const [tokenHash, exp] of usedOtpTokens.entries()) {
    if (exp < now) {
      usedOtpTokens.delete(tokenHash);
      usedChanged = true;
    }
  }
  if (usedChanged) {
    saveUsedOtpTokensToDisk(usedOtpTokens);
  }
}, 5 * 60 * 1000);
if (typeof cleanupTimer.unref === 'function') {
  cleanupTimer.unref();
}

// Helper to HMAC-SHA256 hash an OTP using server secret (never plain unkeyed SHA-256)
function hashOtp(email: string, otp: string): string {
  return crypto
    .createHmac('sha256', getOtpTokenSecret())
    .update(`${email.toLowerCase().trim()}:${otp.trim()}`)
    .digest('hex');
}

const OTP_SECRET_FILE = path.join(OTP_RUNTIME_DIR, '.otp_hmac_secret');

function loadOrCreatePersistentOtpSecret(): string {
  try {
    if (fs.existsSync(OTP_SECRET_FILE)) {
      const existing = fs.readFileSync(OTP_SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const dir = path.dirname(OTP_SECRET_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(OTP_SECRET_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const RUNTIME_OTP_HMAC_SECRET = loadOrCreatePersistentOtpSecret();

function getOtpTokenSecret(): string {
  return (
    process.env.OTP_SECRET ||
    process.env.SESSION_SECRET ||
    RUNTIME_OTP_HMAC_SECRET
  );
}

export function createSignedOtpToken(email: string, otp: string, expiresAt: number): string {
  const norm = email.toLowerCase().trim();
  const payload = `${norm}|${expiresAt}`;
  const sig = crypto
    .createHmac('sha256', getOtpTokenSecret())
    .update(`${payload}|${otp.trim()}`)
    .digest('hex');
  return Buffer.from(`${payload}|${sig}`, 'utf-8').toString('base64url');
}

export function verifySignedOtpToken(email: string, otp: string, token?: string): { valid: boolean; expired?: boolean } {
  if (!token || typeof token !== 'string') return { valid: false };
  try {
    const decoded = Buffer.from(token, 'base64url').toString('utf-8');
    const parts = decoded.split('|');
    if (parts.length !== 3) return { valid: false };
    const [tokenEmail, expStr, tokenSig] = parts;
    const norm = email.toLowerCase().trim();
    if (tokenEmail !== norm) return { valid: false };
    const expiresAt = Number(expStr);
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
      return { valid: false, expired: true };
    }
    const expectedSig = crypto
      .createHmac('sha256', getOtpTokenSecret())
      .update(`${norm}|${expiresAt}|${otp.trim()}`)
      .digest('hex');
    if (tokenSig.length === expectedSig.length && crypto.timingSafeEqual(Buffer.from(tokenSig), Buffer.from(expectedSig))) {
      return { valid: true };
    }
  } catch {}
  return { valid: false };
}

// Email format validator
export function isValidEmail(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return regex.test(email.trim());
}

// IP rate limiter
export function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const history = ipRequests.get(ip) || [];
  const recent = history.filter((t) => now - t < IP_WINDOW_MS);
  if (recent.length >= MAX_IP_REQUESTS_PER_WINDOW) {
    return false; // Rate limit exceeded
  }
  recent.push(now);
  ipRequests.set(ip, recent);
  return true;
}

const OFFICIAL_EMAIL = 'daraltawhid25@gmail.com';
const OWNER_SENDERS = new Set(['daraltawhid25@gmail.com', 'mstqymm4@gmail.com']);
const LEGACY_EMAILS = new Set(['daraluloom258@gmail.com']);

function normalizeSmtpEmail(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || LEGACY_EMAILS.has(trimmed.toLowerCase())) {
    return OFFICIAL_EMAIL;
  }
  return trimmed;
}

interface SmtpCandidate {
  user: string;
  pass: string;
  label: string;
}

function getSmtpCandidates(): SmtpCandidate[] {
  const rawSmtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();
  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();

  const list: SmtpCandidate[] = [];
  const seen = new Set<string>();
  const addCandidate = (user: string, pass: string, label: string) => {
    if (!user || !pass) return;
    const key = `${user.toLowerCase()}:${pass}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ user, pass, label });
  };

  // 1. Primary SMTP account configured in environment (fastest 450ms handshake)
  if (rawSmtpUser && smtpPass) {
    addCandidate(rawSmtpUser, smtpPass, 'env-smtp-user');
  }
  // 2. Official DAR AL TAWHID address with SMTP_PASS
  if (smtpPass) {
    addCandidate(OFFICIAL_EMAIL, smtpPass, 'official-smtp');
  }
  // 3. Secondary Gmail App Password fallback (GMAIL_USER + GMAIL_APP_PASSWORD)
  if (gmailUser && gmailPass) {
    addCandidate(gmailUser, gmailPass, 'env-gmail-user');
  }

  return list;
}

function getHttpsEmailProviders(): string[] {
  const providers: string[] = [];
  const webhookUrl = (process.env.EMAIL_WEBHOOK_URL || '').trim();
  if (/^https:\/\/.+/i.test(webhookUrl)) providers.push('email-webhook');
  if ((process.env.RESEND_API_KEY || '').trim()) providers.push('resend');
  if ((process.env.BREVO_API_KEY || '').trim()) providers.push('brevo');
  return providers;
}

export function hasMailTransportConfigured(): boolean {
  return getHttpsEmailProviders().length > 0 || getSmtpCandidates().length > 0;
}

export function getMailTransportSummary() {
  return {
    httpsProviders: getHttpsEmailProviders(),
    smtpAccountCount: getSmtpCandidates().length,
  };
}

async function sendMailViaHttpsProviders(options: {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}): Promise<{ ok: boolean; sender?: string; error?: string }> {
  let lastError = 'No HTTPS email provider configured.';

  // 1. Custom HTTPS Webhook (e.g. Google Apps Script Web App on user's Gmail — port 443)
  const webhookUrl = (process.env.EMAIL_WEBHOOK_URL || '').trim();
  if (/^https:\/\/.+/i.test(webhookUrl)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const webhookSecret = (process.env.EMAIL_WEBHOOK_SECRET || '').trim();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (webhookSecret) headers['X-Webhook-Secret'] = webhookSecret;
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: options.to,
          subject: options.subject,
          text: options.text,
          html: options.html,
          replyTo: options.replyTo || OFFICIAL_EMAIL,
          fromName: 'DAR AL TAWHID',
          secret: webhookSecret || undefined,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const raw = await res.text();
      let parsed: any = null;
      try { parsed = JSON.parse(raw); } catch {}
      if (res.ok && parsed && (parsed.ok === true || parsed.success === true)) {
        console.log(`[OTP Service] Email delivered via HTTPS webhook to ${options.to}`);
        return { ok: true, sender: OFFICIAL_EMAIL };
      }
      lastError = parsed?.error || (res.ok && !parsed ? 'Webhook returned non-JSON response (check "Anyone" access in Google Apps Script)' : `Webhook HTTP ${res.status}`);
    } catch (err: any) {
      clearTimeout(timer);
      lastError = err?.message || 'Webhook delivery failed';
    }
    console.warn(`[OTP Service] HTTPS webhook failed: ${lastError}`);
  }

  // 2. Resend HTTPS API (port 443)
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const fromAddr = (process.env.RESEND_FROM || '').trim() || 'DAR AL TAWHID <onboarding@resend.dev>';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [options.to],
          subject: options.subject,
          text: options.text,
          html: options.html,
          reply_to: options.replyTo || OFFICIAL_EMAIL,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.id) {
        console.log(`[OTP Service] Email delivered via Resend API to ${options.to}`);
        return { ok: true, sender: fromAddr };
      }
      lastError = data?.message || data?.error || `Resend HTTP ${res.status}`;
    } catch (err: any) {
      clearTimeout(timer);
      lastError = err?.message || 'Resend API failed';
    }
    console.warn(`[OTP Service] Resend API failed: ${lastError}`);
  }

  // 3. Brevo HTTPS API (port 443)
  const brevoKey = (process.env.BREVO_API_KEY || '').trim();
  if (brevoKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const fromEmail = normalizeSmtpEmail(process.env.BREVO_FROM_EMAIL || OFFICIAL_EMAIL);
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: 'DAR AL TAWHID', email: fromEmail },
          to: [{ email: options.to }],
          subject: options.subject,
          textContent: options.text,
          htmlContent: options.html,
          replyTo: { email: options.replyTo || OFFICIAL_EMAIL },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const data: any = await res.json().catch(() => ({}));
      if (res.ok) {
        console.log(`[OTP Service] Email delivered via Brevo API to ${options.to}`);
        return { ok: true, sender: fromEmail };
      }
      lastError = data?.message || `Brevo HTTP ${res.status}`;
    } catch (err: any) {
      clearTimeout(timer);
      lastError = err?.message || 'Brevo API failed';
    }
    console.warn(`[OTP Service] Brevo API failed: ${lastError}`);
  }

  return { ok: false, error: lastError };
}

async function sendMailWithFailover(options: {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}): Promise<{ ok: boolean; sender?: string; error?: string }> {
  // Try HTTPS-443 email providers first (never blocked by Render Free Tier or cloud firewalls)
  if (getHttpsEmailProviders().length > 0) {
    const httpsRes = await sendMailViaHttpsProviders(options);
    if (httpsRes.ok) return httpsRes;
  }

  const candidates = getSmtpCandidates();
  if (candidates.length === 0) {
    return { ok: false, error: 'Missing SMTP/HTTPS email credentials in environment variables.' };
  }

  let lastError = 'Unknown SMTP error';
  for (const cand of candidates) {
    // Use pool: false so idle Cloud Run sockets closed by Gmail after 60s never hang subsequent OTP requests
    const transporter = nodemailer.createTransport({
      pool: false,
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      connectionTimeout: 5500,
      greetingTimeout: 4500,
      socketTimeout: 7500,
      auth: {
        user: cand.user,
        pass: cand.pass,
      },
    });

    try {
      await Promise.race([
        transporter.sendMail({
          from: `"DAR AL TAWHID" <${cand.user}>`,
          replyTo: options.replyTo || OFFICIAL_EMAIL,
          to: options.to,
          subject: options.subject,
          text: options.text,
          html: options.html,
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`SMTP send timeout (${cand.label})`)), 7000)
        ),
      ]);
      try {
        transporter.close();
      } catch {}
      console.log(`[OTP Service] Email delivered via ${cand.user} (${cand.label}) to ${options.to}`);
      return { ok: true, sender: OFFICIAL_EMAIL };
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.warn(`[OTP Service] Candidate ${cand.user} (${cand.label}) failed: ${lastError}`);
      try {
        transporter.close();
      } catch {}
    }
  }

  return { ok: false, error: lastError };
}

function encodeMimeForGmailApi(options: {
  fromEmail: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}): string {
  const utf8Subject = `=?utf-8?B?${Buffer.from(options.subject, 'utf-8').toString('base64')}?=`;
  const fromName = `=?utf-8?B?${Buffer.from('DAR AL TAWHID', 'utf-8').toString('base64')}?=`;
  const boundary = `dau_otp_${Date.now().toString(36)}`;
  const wrap76 = (b64: string) => b64.replace(/(.{76})/g, '$1\r\n');

  const headers = [
    `From: ${fromName} <${options.fromEmail}>`,
    `To: ${options.to}`,
    `Subject: ${utf8Subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];

  const parts = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(Buffer.from(options.text, 'utf-8').toString('base64')),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(Buffer.from(options.html, 'utf-8').toString('base64')),
    `--${boundary}--`,
  ];

  const rawMime = `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}`;
  return Buffer.from(rawMime, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function sendMailViaGmailOAuthToken(
  accessToken: string,
  recipientEmail: string,
  subject: string,
  text: string,
  html: string
): Promise<{ ok: boolean; sender?: string; mismatchEmail?: string; error?: string }> {
  const cleanToken = (accessToken || '').trim();
  if (!cleanToken) {
    return { ok: false, error: 'Missing Google OAuth token' };
  }

  try {
    // Verify who owns this Google OAuth access token
    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${cleanToken}` },
    });
    if (!userInfoRes.ok) {
      return { ok: false, error: 'انتهت صلاحية جلسة Google، يرجى تسجيل الدخول مرة أخرى' };
    }
    const userInfo = (await userInfoRes.json()) as { email?: string; email_verified?: boolean };
    const authedEmail = (userInfo?.email || '').toLowerCase().trim();
    if (!authedEmail) {
      return { ok: false, error: 'تعذر التحقق من البريد الإلكتروني لحساب Google' };
    }

    // Security check: prevent an attacker from using their own Gmail account to send an OTP
    // to another user's email address (which would place the victim's OTP in the attacker's Sent folder).
    const normRecipient = recipientEmail.toLowerCase().trim();
    if (authedEmail !== normRecipient && !OWNER_SENDERS.has(authedEmail)) {
      return {
        ok: false,
        mismatchEmail: authedEmail,
        error: `البريد المختار في Google (${authedEmail}) لا يطابق البريد المطلوب توثيقه (${normRecipient}). يرجى اختيار نفس البريد.`,
      };
    }

    const raw = encodeMimeForGmailApi({
      fromEmail: authedEmail,
      to: normRecipient,
      subject,
      text,
      html,
    });

    const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });

    if (!sendRes.ok) {
      const errBody = await sendRes.json().catch(() => ({}));
      return {
        ok: false,
        error: (errBody as any)?.error?.message || `Gmail API error (${sendRes.status})`,
      };
    }

    console.log(`[OTP Service] Email delivered via Gmail API (${authedEmail}) to ${normRecipient}`);
    return { ok: true, sender: authedEmail };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gmail API request failed' };
  }
}

export function logSmtpStatusOnStart() {
  const httpsProviders = getHttpsEmailProviders();
  const candidates = getSmtpCandidates();
  if (httpsProviders.length === 0 && candidates.length === 0) {
    console.warn('[OTP Service] WARNING: No HTTPS email provider or SMTP credentials configured. Email OTP & contact delivery will return 503 until configured.');
  } else {
    console.log(
      `[OTP Service] Startup check OK — HTTPS providers: [${httpsProviders.join(', ') || 'none'}], Gmail SMTP account(s): ${candidates.length}`
    );
  }
}

const APP_LOGO_URL = `${(
  process.env.APP_URL ||
  'https://ais-pre-taxhi5e3sszvdhq5syo3ia-174510247368.europe-west3.run.app'
).replace(/\/+$/, '')}/assets/app-logo.png`;

const escapeHtmlEmailText = (raw: string): string =>
  String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Google-style minimalist verification card with the app's official logo
function createEmailTemplate(otp: string, recipientEmail: string): string {
  const safeRecipient = escapeHtmlEmailText(recipientEmail);
  const safeOtp = escapeHtmlEmailText(otp);
  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DAR AL TAWHID</title>
</head>
<body style="margin:0;padding:0;direction:ltr;text-align:left;">
  <table width="100%" height="100%" style="min-width:348px;" border="0" cellspacing="0" cellpadding="0" lang="en">
    <tbody>
      <tr height="32" style="height:32px;"><td></td></tr>
      <tr align="center">
        <td>
          <table border="0" cellspacing="0" cellpadding="0" style="padding-bottom:20px;max-width:516px;min-width:220px;">
            <tbody>
              <tr>
                <td width="8" style="width:8px;"></td>
                <td>
                  <div style="border-style:solid;border-width:thin;border-color:#dadce0;border-radius:8px;padding:40px 20px;" align="center">
                    <img src="${APP_LOGO_URL}" width="68" height="68" aria-hidden="true" style="margin-bottom:16px;display:block;width:68px;height:68px;object-fit:contain;" alt="DAR AL TAWHID">
                    <div style="font-family:'Google Sans',Roboto,RobotoDraft,Helvetica,Arial,sans-serif;border-bottom:thin solid #dadce0;color:rgba(0,0,0,0.87);line-height:32px;padding-bottom:24px;text-align:center;word-break:break-word;">
                      <div style="font-size:24px;">Verify your email address</div>
                    </div>
                    <div style="font-family:Roboto-Regular,Helvetica,Arial,sans-serif;font-size:14px;color:rgba(0,0,0,0.87);line-height:20px;padding-top:20px;text-align:left;">
                      Use this code to complete setting up and verifying <b>${safeRecipient}</b> on <b>DAR AL TAWHID</b>:
                      <div style="text-align:center;font-size:36px;margin-top:20px;line-height:44px;font-weight:bold;letter-spacing:4px;">${safeOtp}</div>
                      <br>
                      This code will expire in 15 minutes.
                      <br><br>
                      If you don't recognize <b>DAR AL TAWHID</b>, you can safely ignore this email.
                    </div>
                  </div>
                </td>
                <td width="8" style="width:8px;"></td>
              </tr>
            </tbody>
          </table>
        </td>
      </tr>
      <tr height="32" style="height:32px;"><td></td></tr>
    </tbody>
  </table>
</body>
</html>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Business Logic Functions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Generates and sends OTP to the specified email.
 * NEVER returns the plaintext OTP code in the HTTP response.
 */
export async function sendOtp(email: string, clientIp: string, gmailAccessToken?: string) {
  const normalizedEmail = (email || '').toLowerCase().trim();

  // 1. Validate email format
  if (!isValidEmail(normalizedEmail)) {
    return {
      status: 400,
      data: { success: false, error: 'صيغة البريد الإلكتروني غير صحيحة' },
    };
  }

  // 2. IP Rate Limit
  if (!checkIpRateLimit(clientIp)) {
    return {
      status: 429,
      data: {
        success: false,
        error: 'تم تجاوز الحد المسموح من الطلبات، يرجى الانتظار والمحاولة لاحقاً.',
      },
    };
  }

  // 2.5. Enforce per-email resend cooldown
  const now = Date.now();
  const existingRecord = otpStore.get(normalizedEmail);
  if (existingRecord && now - existingRecord.lastSentAt < RESEND_COOLDOWN_MS) {
    const retryAfterSeconds = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (now - existingRecord.lastSentAt)) / 1000));
    return {
      status: 429,
      data: {
        success: false,
        retryAfterSeconds,
        error: `يرجى الانتظار ${retryAfterSeconds} ثوانٍ قبل طلب رمز تحقق جديد.`,
      },
    };
  }

  // 3. Generate 6-digit cryptographic random OTP
  const randomNum = crypto.randomInt(100000, 999999);
  const otpCode = randomNum.toString();
  const hashedOtp = hashOtp(normalizedEmail, otpCode);
  const expiresAt = now + OTP_EXPIRY_MS;
  const otpToken = createSignedOtpToken(normalizedEmail, otpCode, expiresAt);

  const subject = `DAR AL TAWHID - رمز التحقق: ${otpCode}`;
  const textBody = [
    'Verify your email address — رمز التحقق من البريد الإلكتروني',
    '',
    `Use this code to complete setting up and verifying ${normalizedEmail} on DAR AL TAWHID:`,
    '',
    otpCode,
    '',
    'This code will expire in 15 minutes.',
    '',
    "If you don't recognize DAR AL TAWHID, you can safely ignore this email.",
  ].join('\n');
  const htmlBody = createEmailTemplate(otpCode, normalizedEmail);

  // 4. Deliver email via verified Gmail SMTP accounts first, or via caller's own Gmail OAuth token
  let sendRes: { ok: boolean; sender?: string; error?: string } =
    await sendMailWithFailover({
      to: normalizedEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });

  if (!sendRes.ok && gmailAccessToken) {
    const oauthRes = await sendMailViaGmailOAuthToken(
      gmailAccessToken,
      normalizedEmail,
      subject,
      textBody,
      htmlBody
    );
    if (oauthRes.mismatchEmail) {
      return {
        status: 403,
        data: {
          success: false,
          code: 'EMAIL_MISMATCH',
          error: oauthRes.error,
        },
      };
    }
    sendRes = oauthRes;
  }

  if (!sendRes.ok) {
    const isMissingCreds = !hasMailTransportConfigured();
    return {
      status: 503,
      data: {
        success: false,
        code: isMissingCreds ? 'SMTP_NOT_CONFIGURED' : 'SMTP_DELIVERY_FAILED',
        error: isMissingCreds
          ? 'خدمة إرسال رموز التحقق عبر البريد غير مفعّلة على الخادم حالياً (SMTP غير مضبوط).'
          : 'تعذر إرسال رمز التحقق عبر البريد الإلكتروني حالياً، يرجى المحاولة لاحقاً.',
      },
    };
  }

  // 5. Store hashed OTP with 15-minute expiry ONLY after email is actually sent
  otpStore.set(normalizedEmail, {
    hashedOtp,
    expiresAt,
    lastSentAt: now,
    attempts: 0,
  });
  saveOtpStoreToDisk(otpStore);

  return {
    status: 200,
    data: {
      success: true,
      deliveryMode: 'email',
      otpToken,
      sender: sendRes.sender || OFFICIAL_EMAIL,
      message: `تم إرسال رمز التحقق بنجاح إلى ${normalizedEmail}`,
    },
  };
}

/**
 * Verifies the provided OTP for the email
 */
export async function verifyOtp(email: string, otp: string, otpToken?: string, clientIp = 'unknown') {
  const normalizedEmail = (email || '').toLowerCase().trim();
  const cleanedOtp = (otp || '').replace(/\D/g, '').trim();
  const now = Date.now();

  // 0. IP & per-email brute-force protection BEFORE any stateless/stateful verification
  const ipHist = (verifyIpAttempts.get(clientIp) || []).filter((t) => now - t < IP_WINDOW_MS);
  if (ipHist.length >= MAX_VERIFY_IP_ATTEMPTS_PER_WINDOW) {
    return {
      status: 429,
      data: { success: false, error: 'تم تجاوز الحد المسموح من محاولات التحقق. يرجى الانتظار 15 دقيقة.' },
    };
  }
  ipHist.push(now);
  verifyIpAttempts.set(clientIp, ipHist);

  // 1. Basic validation
  if (!isValidEmail(normalizedEmail)) {
    return {
      status: 400,
      data: { success: false, error: 'صيغة البريد الإلكتروني غير صحيحة' },
    };
  }

  if (!cleanedOtp || !/^\d{6}$/.test(cleanedOtp)) {
    return {
      status: 400,
      data: { success: false, error: 'يجب أن يتكون رمز التحقق من 6 أرقام' },
    };
  }

  const emailFails = (verifyEmailFailures.get(normalizedEmail) || []).filter((t) => now - t < IP_WINDOW_MS);
  if (emailFails.length >= MAX_ATTEMPTS) {
    return {
      status: 429,
      data: {
        success: false,
        error: 'تم تجاوز الحد الأقصى للمحاولات الخاطئة (5 محاولات). يرجى طلب رمز جديد بعد قليل.',
      },
    };
  }

  // 2. Check signed stateless token first (with one-time replay prevention)
  if (otpToken && typeof otpToken === 'string') {
    const tokenDigest = crypto.createHash('sha256').update(otpToken).digest('hex');
    if (usedOtpTokens.has(tokenDigest)) {
      return {
        status: 400,
        data: { success: false, error: 'تم استخدام رمز التحقق هذا مسبقاً. يرجى طلب رمز جديد.' },
      };
    }
    const tokenCheck = verifySignedOtpToken(normalizedEmail, cleanedOtp, otpToken);
    if (tokenCheck.valid) {
      usedOtpTokens.set(tokenDigest, now + OTP_EXPIRY_MS);
      saveUsedOtpTokensToDisk(usedOtpTokens);
      verifyEmailFailures.delete(normalizedEmail);
      otpStore.delete(normalizedEmail);
      saveOtpStoreToDisk(otpStore);
      return {
        status: 200,
        data: {
          success: true,
          message: 'تم التحقق من البريد الإلكتروني بنجاح ✓',
          email: normalizedEmail,
          verifiedAt: new Date().toISOString(),
        },
      };
    }
  }

  // 3. Fetch record from memory or reload from disk if needed
  let record = otpStore.get(normalizedEmail);
  if (!record) {
    const diskMap = loadOtpStoreFromDisk();
    record = diskMap.get(normalizedEmail);
    if (record) {
      otpStore.set(normalizedEmail, record);
    }
  }

  if (!record) {
    emailFails.push(now);
    verifyEmailFailures.set(normalizedEmail, emailFails);
    return {
      status: 400,
      data: {
        success: false,
        error: 'لم يتم العثور على رمز تحقق لهذا البريد أو أنه منتهي الصلاحية. يرجى طلب رمز جديد.',
      },
    };
  }

  // 4. Expiration Check
  if (record.expiresAt < now) {
    otpStore.delete(normalizedEmail);
    saveOtpStoreToDisk(otpStore);
    return {
      status: 400,
      data: {
        success: false,
        error: 'انتهت صلاحية رمز التحقق. يرجى طلب رمز جديد.',
      },
    };
  }

  // 5. Maximum attempts check
  if (record.attempts >= MAX_ATTEMPTS) {
    otpStore.delete(normalizedEmail);
    saveOtpStoreToDisk(otpStore);
    return {
      status: 400,
      data: {
        success: false,
        error: 'تم تجاوز الحد الأقصى للمحاولات الخاطئة (5 محاولات). تم إلغاء الرمز، يرجى طلب رمز جديد.',
      },
    };
  }

  // 6. Compare Hash (timing-safe)
  const incomingHash = hashOtp(normalizedEmail, cleanedOtp);
  const hashMatches =
    incomingHash.length === record.hashedOtp.length &&
    crypto.timingSafeEqual(Buffer.from(incomingHash, 'hex'), Buffer.from(record.hashedOtp, 'hex'));
  if (!hashMatches) {
    record.attempts += 1;
    emailFails.push(now);
    verifyEmailFailures.set(normalizedEmail, emailFails);
    saveOtpStoreToDisk(otpStore);
    const remaining = MAX_ATTEMPTS - record.attempts;

    if (remaining <= 0) {
      otpStore.delete(normalizedEmail);
      saveOtpStoreToDisk(otpStore);
      return {
        status: 400,
        data: {
          success: false,
          error: 'تم تجاوز الحد الأقصى للمحاولات الخاطئة. يرجى طلب رمز جديد.',
        },
      };
    }

    return {
      status: 400,
      data: {
        success: false,
        error: `رمز التحقق غير صحيح. المتبقي: ${remaining} ${remaining === 1 ? 'محاولة واحدة' : 'محاولات'}.`,
        remainingAttempts: remaining,
      },
    };
  }

  // 7. Success! Remove OTP and persist consumed token so it cannot be replayed
  if (otpToken && typeof otpToken === 'string') {
    usedOtpTokens.set(crypto.createHash('sha256').update(otpToken).digest('hex'), now + OTP_EXPIRY_MS);
    saveUsedOtpTokensToDisk(usedOtpTokens);
  }
  verifyEmailFailures.delete(normalizedEmail);
  otpStore.delete(normalizedEmail);
  saveOtpStoreToDisk(otpStore);

  return {
    status: 200,
    data: {
      success: true,
      message: 'تم التحقق من البريد الإلكتروني بنجاح ✓',
      email: normalizedEmail,
      verifiedAt: new Date().toISOString(),
    },
  };
}

/**
 * Sends user contact form submissions directly to DAR AL TAWHID official email
 */
export interface ContactMessagePayload {
  name: string;
  email: string;
  message: string;
  subject?: string;
}

const escapeHtmlText = (raw: string): string =>
  String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export async function sendContactEmail(payload: ContactMessagePayload) {
  const { name, email, message, subject } = payload;
  const normalizedEmail = (email || '').toLowerCase().trim();
  const senderName = (name || 'مستخدم DAR AL TAWHID').trim();
  const bodyText = (message || '').trim();

  if (!bodyText || !normalizedEmail) {
    return {
      status: 400,
      data: { success: false, error: 'الاسم والبريد والرسالة حقول مطلوبة' },
    };
  }

  const officialRecipient = normalizeSmtpEmail(process.env.CONTACT_EMAIL || OFFICIAL_EMAIL);
  const mailSubject = subject || `[DAR AL TAWHID — رسالة تواصل جديدة]: ${senderName}`;
  const safeSenderName = escapeHtmlText(senderName);
  const safeEmail = escapeHtmlText(normalizedEmail);
  const safeBodyText = escapeHtmlText(bodyText);

  const sendRes = await sendMailWithFailover({
    replyTo: normalizedEmail,
    to: officialRecipient,
    subject: mailSubject,
    text: `رسالة تواصل جديدة من تطبيق DAR AL TAWHID:\n\nالاسم: ${senderName}\nالبريد: ${normalizedEmail}\n\nنص الرسالة:\n${bodyText}\n\n---\nتطبيق DAR AL TAWHID`,
    html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; direction: rtl; text-align: right; background-color: #f9fafb; padding: 24px;">
          <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e5e7eb; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
            <div style="background: linear-gradient(135deg, #064e3b, #047857); padding: 24px; color: #ffffff; text-align: center;">
              <h2 style="margin: 0; font-size: 20px; font-weight: 800;">رسالة تواصل جديدة — DAR AL TAWHID</h2>
              <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.9;">وصلت رسالة جديدة من أحد مستخدمي التطبيق عبر صفحة تواصل معنا</p>
            </div>
            <div style="padding: 24px;">
              <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 14px;">
                <tr>
                  <td style="padding: 8px 0; color: #6b7280; width: 100px;"><strong>الاسم:</strong></td>
                  <td style="padding: 8px 0; color: #111827; font-weight: bold;">${safeSenderName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #6b7280;"><strong>البريد:</strong></td>
                  <td style="padding: 8px 0; color: #047857;"><a href="mailto:${safeEmail}">${safeEmail}</a></td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #6b7280;"><strong>التاريخ:</strong></td>
                  <td style="padding: 8px 0; color: #374151;">${new Date().toLocaleString('ar-SA')}</td>
                </tr>
              </table>
              <div style="background: #f0fdf4; border-radius: 12px; padding: 18px; border: 1px solid #bbf7d0; border-right: 4px solid #059669;">
                <p style="margin: 0 0 8px; font-size: 13px; color: #065f46;"><strong>نص الرسالة:</strong></p>
                <p style="margin: 0; font-size: 15px; color: #1f2937; line-height: 1.8; white-space: pre-wrap;">${safeBodyText}</p>
              </div>
              <div style="margin-top: 24px; text-align: center;">
                <a href="mailto:${safeEmail}?subject=Re:%20DAR%20AL%20TAWHID" style="display: inline-block; background: #047857; color: #ffffff; text-decoration: none; padding: 10px 24px; border-radius: 8px; font-size: 13px; font-weight: bold;">الرد مباشرة على المرسل</a>
              </div>
            </div>
            <div style="background: #f9fafb; padding: 14px 24px; text-align: center; border-top: 1px solid #f3f4f6; font-size: 12px; color: #9ca3af;">
              تطبيق DAR AL TAWHID — منصة المعرفة والبحث الإسلامي
            </div>
          </div>
        </div>
      `,
  });

  if (sendRes.ok) {
    console.log(`[Contact Service] Message from ${normalizedEmail} successfully delivered to ${officialRecipient}`);
    return {
      status: 200,
      data: {
        success: true,
        message: 'تم إرسال رسالتك بنجاح إلى إدارة تطبيق DAR AL TAWHID ✓',
      },
    };
  }

  console.error('[Contact Service] Failed to send contact email:', sendRes.error);
  return {
    status: 500,
    data: {
      success: false,
      error: 'تعذر إرسال الرسالة إلى بريد التطبيق حالياً. يرجى المحاولة لاحقاً أو مراسلتنا عبر الرابط المباشر.',
    },
  };
}

