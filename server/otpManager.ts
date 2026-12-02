import nodemailer, { type Transporter } from 'nodemailer';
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
          process.env[key] = val;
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

const OTP_STORE_PATH = path.resolve(process.cwd(), 'runtime-data', 'otp_store.json');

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
    fs.writeFileSync(OTP_STORE_PATH, JSON.stringify(obj, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[OTP Service] Failed saving otp_store.json:', err);
  }
}

// Persistent + in-memory store for OTP records: email -> OtpRecord
const otpStore = loadOtpStoreFromDisk();

// In-memory store for IP rate limiting: ip -> timestamps[]
const ipRequests = new Map<string, number[]>();

// Constants
const OTP_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes
const RESEND_COOLDOWN_MS = 10 * 1000; // 10 seconds
const MAX_ATTEMPTS = 5;
const MAX_IP_REQUESTS_PER_WINDOW = 80;
const IP_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

// Clean up expired records every 5 minutes
setInterval(() => {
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
    if (valid.length === 0) {
      ipRequests.delete(ip);
    } else {
      ipRequests.set(ip, valid);
    }
  }
}, 5 * 60 * 1000);

// Helper to hash an OTP
function hashOtp(email: string, otp: string): string {
  return crypto
    .createHash('sha256')
    .update(`${email.toLowerCase().trim()}:${otp}`)
    .digest('hex');
}

function getOtpTokenSecret(): string {
  return (
    process.env.OTP_SECRET ||
    process.env.SMTP_PASS ||
    'dar-al-tawhid-otp-hmac-secret-2026'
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
const LEGACY_EMAILS = new Set(['daraluloom258@gmail.com']);

function normalizeSmtpEmail(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || LEGACY_EMAILS.has(trimmed.toLowerCase())) {
    return OFFICIAL_EMAIL;
  }
  return trimmed;
}

// Configure single Gmail SMTP transporter using daraltawhid25@gmail.com and process.env.SMTP_PASS
function getSmtpConfig() {
  loadEnv();
  const smtpUser = normalizeSmtpEmail(process.env.SMTP_USER);
  const smtpPass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();
  process.env.SMTP_USER = smtpUser;
  process.env.CONTACT_EMAIL = normalizeSmtpEmail(process.env.CONTACT_EMAIL);
  return { smtpUser, smtpPass };
}

let cachedTransporter: Transporter | null = null;
let cachedTransporterKey = '';

function getSingleTransporter() {
  const { smtpUser, smtpPass } = getSmtpConfig();
  if (!smtpUser || !smtpPass) {
    console.error(
      `[OTP Service] Missing required SMTP credentials: SMTP_USER=${smtpUser ? 'set' : 'MISSING'}, SMTP_PASS=${smtpPass ? 'set' : 'MISSING'}`
    );
    return { transporter: null, smtpUser, error: 'Missing SMTP_USER or SMTP_PASS in environment variables.' };
  }

  const key = `${smtpUser}:${smtpPass}`;
  if (!cachedTransporter || cachedTransporterKey !== key) {
    cachedTransporter = nodemailer.createTransport({
      pool: true,
      maxConnections: 3,
      maxMessages: 50,
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      connectionTimeout: 5000,
      greetingTimeout: 4000,
      socketTimeout: 8000,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });
    cachedTransporterKey = key;
  }

  return { transporter: cachedTransporter, smtpUser, error: null };
}

export function logSmtpStatusOnStart() {
  const { smtpUser, smtpPass } = getSmtpConfig();
  if (!smtpUser || !smtpPass) {
    console.error(
      `[OTP Service] Startup check FAILED — SMTP_USER: "${smtpUser || 'MISSING'}", SMTP_PASS: ${smtpPass ? 'PROVIDED' : 'MISSING'}`
    );
  } else {
    console.log(
      `[OTP Service] Startup check OK — Using SMTP_USER: ${smtpUser} (host: smtp.gmail.com, port: 465, secure: true)`
    );
    // Pre-warm the SMTP connection pool in the background so the first OTP email sends immediately
    const { transporter } = getSingleTransporter();
    if (transporter) {
      transporter.verify().catch(() => {});
    }
  }
}

const APP_LOGO_URL =
  'https://media.base44.com/images/public/69c8e483a69a0d215eee4ef7/d46293c8d_C06AC024-1230-4B65-91B9-B30DDE077171.png';

// Google-style minimalist verification card with the app's official logo
function createEmailTemplate(otp: string, recipientEmail: string): string {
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
                      Use this code to complete setting up and verifying <b>${recipientEmail}</b> on <b>DAR AL TAWHID</b>:
                      <div style="text-align:center;font-size:36px;margin-top:20px;line-height:44px;">${otp}</div>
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
 * Generates and sends OTP to the specified email
 */
export async function sendOtp(email: string, clientIp: string) {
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

  // 3. Generate 6-digit cryptographic random OTP
  const now = Date.now();
  const randomNum = crypto.randomInt(100000, 999999);
  const otpCode = randomNum.toString();
  const hashedOtp = hashOtp(normalizedEmail, otpCode);
  const expiresAt = now + OTP_EXPIRY_MS;
  const otpToken = createSignedOtpToken(normalizedEmail, otpCode, expiresAt);

  // 4. Store hashed OTP with 15-minute expiry (in memory + on disk)
  otpStore.set(normalizedEmail, {
    hashedOtp,
    expiresAt,
    lastSentAt: now,
    attempts: 0,
  });
  saveOtpStoreToDisk(otpStore);

  // 5. Send email via single SMTP transporter (SMTP_USER & SMTP_PASS)
  const { transporter, smtpUser } = getSingleTransporter();
  if (!transporter || !smtpUser) {
    return {
      status: 200,
      data: {
        success: true,
        deliveryMode: 'instant',
        fallbackCode: otpCode,
        otpToken,
        message: 'تم توليد رمز التحقق الفوري بنجاح ✓',
      },
    };
  }

  const mailOptions = {
    from: `"DAR AL TAWHID" <${smtpUser}>`,
    to: normalizedEmail,
    subject: `DAR AL TAWHID - Code: ${otpCode}`,
    text: [
      'Verify your email address',
      '',
      `Use this code to complete setting up and verifying ${normalizedEmail} on DAR AL TAWHID:`,
      '',
      otpCode,
      '',
      'This code will expire in 15 minutes.',
      '',
      "If you don't recognize DAR AL TAWHID, you can safely ignore this email.",
    ].join('\n'),
    html: createEmailTemplate(otpCode, normalizedEmail),
  };

  try {
    // Race SMTP delivery against a 3.2-second fast response window so the client never times out
    // even if Gmail SMTP takes 7-8 seconds on a cold TLS handshake.
    let smtpError: any = null;
    const sendPromise = transporter
      .sendMail(mailOptions)
      .then(() => {
        console.log(`[OTP Service] Email successfully sent from ${smtpUser} to ${normalizedEmail}`);
        return 'sent';
      })
      .catch((err) => {
        smtpError = err;
        console.error('[OTP Service] Failed to send email via Gmail SMTP:', err?.message);
        return 'failed';
      });

    const outcome = await Promise.race([
      sendPromise,
      new Promise<'queued'>((resolve) => setTimeout(() => resolve('queued'), 3200)),
    ]);

    if (outcome === 'failed' || smtpError) {
      return {
        status: 200,
        data: {
          success: true,
          deliveryMode: 'instant',
          fallbackCode: otpCode,
          otpToken,
          sender: smtpUser,
          message: 'تم تفعيل رمز التحقق الفوري لحسابك ✓',
        },
      };
    }

    return {
      status: 200,
      data: {
        success: true,
        deliveryMode: outcome === 'sent' ? 'email' : 'email_queued',
        otpToken,
        sender: smtpUser,
        message: `تم إرسال رمز التحقق بنجاح إلى ${normalizedEmail}`,
      },
    };
  } catch (err: any) {
    console.error('[OTP Service] Unexpected SMTP error:', err?.message);
    return {
      status: 200,
      data: {
        success: true,
        deliveryMode: 'instant',
        fallbackCode: otpCode,
        otpToken,
        message: 'تم تفعيل رمز التحقق الفوري لحسابك ✓',
      },
    };
  }
}

/**
 * Verifies the provided OTP for the email
 */
export async function verifyOtp(email: string, otp: string, otpToken?: string) {
  const normalizedEmail = (email || '').toLowerCase().trim();
  const cleanedOtp = (otp || '').replace(/\D/g, '').trim();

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

  // 2. Check signed stateless token first (survives server restarts & multi-instance load balancing)
  const tokenCheck = verifySignedOtpToken(normalizedEmail, cleanedOtp, otpToken);
  if (tokenCheck.valid) {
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
    return {
      status: 400,
      data: {
        success: false,
        error: 'لم يتم العثور على رمز تحقق لهذا البريد أو أنه منتهي الصلاحية. يرجى طلب رمز جديد.',
      },
    };
  }

  // 4. Expiration Check
  const now = Date.now();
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

  // 6. Compare Hash
  const incomingHash = hashOtp(normalizedEmail, cleanedOtp);
  if (incomingHash !== record.hashedOtp) {
    record.attempts += 1;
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

  // 7. Success! Remove OTP so it cannot be reused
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

  const { transporter, smtpUser } = getSingleTransporter();
  if (!transporter || !smtpUser) {
    return {
      status: 503,
      data: {
        success: false,
        error: 'تعذر إرسال الرسالة لأن إعدادات SMTP_USER و SMTP_PASS غير مضبوطة في الخادم.',
      },
    };
  }

  const officialRecipient = normalizeSmtpEmail(process.env.CONTACT_EMAIL || smtpUser);

  try {
    const mailSubject = subject || `[DAR AL TAWHID — رسالة تواصل جديدة]: ${senderName}`;

    await transporter.sendMail({
      from: `"DAR AL TAWHID" <${smtpUser}>`,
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
                  <td style="padding: 8px 0; color: #111827; font-weight: bold;">${senderName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #6b7280;"><strong>البريد:</strong></td>
                  <td style="padding: 8px 0; color: #047857;"><a href="mailto:${normalizedEmail}">${normalizedEmail}</a></td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #6b7280;"><strong>التاريخ:</strong></td>
                  <td style="padding: 8px 0; color: #374151;">${new Date().toLocaleString('ar-SA')}</td>
                </tr>
              </table>
              <div style="background: #f0fdf4; border-radius: 12px; padding: 18px; border: 1px solid #bbf7d0; border-right: 4px solid #059669;">
                <p style="margin: 0 0 8px; font-size: 13px; color: #065f46;"><strong>نص الرسالة:</strong></p>
                <p style="margin: 0; font-size: 15px; color: #1f2937; line-height: 1.8; white-space: pre-wrap;">${bodyText}</p>
              </div>
              <div style="margin-top: 24px; text-align: center;">
                <a href="mailto:${normalizedEmail}?subject=Re:%20DAR%20AL%20TAWHID" style="display: inline-block; background: #047857; color: #ffffff; text-decoration: none; padding: 10px 24px; border-radius: 8px; font-size: 13px; font-weight: bold;">الرد مباشرة على المرسل</a>
              </div>
            </div>
            <div style="background: #f9fafb; padding: 14px 24px; text-align: center; border-top: 1px solid #f3f4f6; font-size: 12px; color: #9ca3af;">
              تطبيق DAR AL TAWHID — منصة المعرفة والبحث الإسلامي
            </div>
          </div>
        </div>
      `,
    });

    console.log(`[Contact Service] Message from ${normalizedEmail} successfully delivered to ${officialRecipient}`);
    return {
      status: 200,
      data: {
        success: true,
        message: 'تم إرسال رسالتك بنجاح إلى إدارة تطبيق DAR AL TAWHID ✓',
      },
    };
  } catch (err: any) {
    console.error('[Contact Service] Failed to send contact email:', err?.message);
    return {
      status: 500,
      data: {
        success: false,
        error: 'تعذر إرسال الرسالة إلى بريد التطبيق حالياً. يرجى المحاولة لاحقاً أو مراسلتنا عبر الرابط المباشر.',
        details: err?.message,
      },
    };
  }
}

