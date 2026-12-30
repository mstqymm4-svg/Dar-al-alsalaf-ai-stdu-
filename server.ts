import express from 'express';
import compression from 'compression';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dns from 'dns';
import net from 'net';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import { sendOtp, verifyOtp, sendContactEmail, logSmtpStatusOnStart, hasMailTransportConfigured, getMailTransportSummary } from './server/otpManager.ts';
import { logAuditEvent, getRecentAuditLogs, isAuditLogReady } from './server/auditLogger.ts';
import { createCompetitionsRouter } from './server/competitions/router.ts';
import { readAabVersionInfo, rebuildAndSignAabWithOpenSsl } from './server/aabSigner.ts';
import { File as MegaFile, Storage as MegaStorage } from 'megajs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (req.headers['x-no-compression']) return false;
        const urlPath = req.path || '';
        // Skip already-compressed binary streams and range endpoints
        if (
          urlPath.startsWith('/api/book-pdf') ||
          urlPath.startsWith('/api/proxy-pdf') ||
          urlPath.startsWith('/api/multipart-media') ||
          urlPath.startsWith('/api/proxy-image')
        ) {
          return false;
        }
        return compression.filter(req, res);
      },
    })
  );
  app.use(express.json({ limit: '18mb' }));

  // CORS: allow configured origins, app own origins, and Capacitor localhost origins (never wildcard *.run.app)
  const exactAllowedOrigins = new Set([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'ionic://localhost',
    'https://dar-al-tawed.onrender.com',
    'https://ais-pre-taxhi5e3sszvdhq5syo3ia-174510247368.europe-west3.run.app',
    'https://ais-dev-taxhi5e3sszvdhq5syo3ia-174510247368.europe-west3.run.app',
    ...(process.env.APP_URL ? [process.env.APP_URL.trim().replace(/\/+$/, '')] : []),
    ...(process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean),
  ]);
  const isOriginAllowed = (origin?: string) => {
    if (!origin) return false;
    const cleanOrigin = origin.trim().replace(/\/+$/, '');
    if (exactAllowedOrigins.has(cleanOrigin)) return true;
    try {
      const u = new URL(cleanOrigin);
      if (u.protocol === 'capacitor:' || u.protocol === 'ionic:') return true;
      if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    } catch {
      return false;
    }
    return false;
  };
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const origin = req.headers.origin as string | undefined;
    if (origin && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range, If-Range, X-Session-Token, X-Firebase-Id-Token, X-Device-Session-Id, X-File-Size');
      res.setHeader('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range, Content-Length, Content-Type, Content-Disposition, X-Proxy-Error-Code');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  // Helper to extract client IP safely using Express trust proxy setting (prevents X-Forwarded-For spoofing)
  const getClientIp = (req: express.Request): string => {
    const raw = req.ip || req.socket.remoteAddress || '127.0.0.1';
    return String(raw).replace(/^::ffff:/, '').trim() || '127.0.0.1';
  };

  const ADMIN_EMAILS = new Set(['daraltawhid25@gmail.com', 'mstqymm4@gmail.com']);
  const ADMIN_WRITE_COLLECTIONS = new Set([
    'app_settings',
    'books',
    'videos',
    'video_channels',
    'social_channels',
    'contact_messages',
    'users',
  ]);
  const ADMIN_READ_COLLECTIONS = new Set(['contact_messages', 'users']);
  const PERSONAL_COLLECTIONS = new Set([
    'book_progress',
    'book_notes',
    'book_bookmarks',
    'book_audio_settings',
    'video_bookmarks',
    'video_notes',
    'user_notifications',
    'favorites',
    'account_data',
  ]);

  const getRecordOwnerEmail = (item: any): string => {
    return String(
      item?.account_email ||
        item?.user_email ||
        item?.email ||
        item?.created_by ||
        ''
    )
      .trim()
      .toLowerCase();
  };

  const persistentDataRoot = (process.env.PERSISTENT_DATA_DIR || '').trim()
    ? path.resolve(String(process.env.PERSISTENT_DATA_DIR).trim())
    : '';
  const runtimeDataDir = persistentDataRoot
    ? path.join(persistentDataRoot, 'runtime-data')
    : path.join(__dirname, 'runtime-data');
  const sessionSecretPath = path.join(runtimeDataDir, '.session_hmac_secret');
  const sessionRevocationsPath = path.join(runtimeDataDir, '.session_revocations.json');
  const loadOrCreateSessionSecret = (): string => {
    if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
      return process.env.SESSION_SECRET.trim();
    }
    try {
      if (fs.existsSync(sessionSecretPath)) {
        const saved = fs.readFileSync(sessionSecretPath, 'utf-8').trim();
        if (saved.length >= 32) return saved;
      }
      const dir = path.dirname(sessionSecretPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const generated = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(sessionSecretPath, generated, { encoding: 'utf-8', mode: 0o600 });
      return generated;
    } catch {
      return crypto.randomBytes(32).toString('hex');
    }
  };
  const SESSION_HMAC_SECRET = loadOrCreateSessionSecret();

  const ADMIN_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
  const USER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

  interface SessionRevocationStore {
    revokedJtis: Record<string, number>; // jti -> expiresAtMs
    revokedBeforeByEmail: Record<string, number>; // email -> cutoffTimestampMs
  }

  const loadSessionRevocations = (): SessionRevocationStore => {
    const empty: SessionRevocationStore = { revokedJtis: {}, revokedBeforeByEmail: {} };
    try {
      if (!fs.existsSync(sessionRevocationsPath)) return empty;
      const parsed = JSON.parse(fs.readFileSync(sessionRevocationsPath, 'utf-8'));
      const now = Date.now();
      const revokedJtis: Record<string, number> = {};
      if (parsed?.revokedJtis && typeof parsed.revokedJtis === 'object') {
        for (const [jti, exp] of Object.entries(parsed.revokedJtis)) {
          if (typeof exp === 'number' && exp > now) {
            revokedJtis[jti] = exp;
          }
        }
      }
      const revokedBeforeByEmail: Record<string, number> = {};
      if (parsed?.revokedBeforeByEmail && typeof parsed.revokedBeforeByEmail === 'object') {
        for (const [em, ts] of Object.entries(parsed.revokedBeforeByEmail)) {
          if (typeof ts === 'number' && now - ts < USER_SESSION_TTL_MS * 2) {
            revokedBeforeByEmail[em] = ts;
          }
        }
      }
      return { revokedJtis, revokedBeforeByEmail };
    } catch {
      return empty;
    }
  };

  const sessionRevocations = loadSessionRevocations();

  const saveSessionRevocations = () => {
    try {
      const now = Date.now();
      for (const [jti, exp] of Object.entries(sessionRevocations.revokedJtis)) {
        if (exp <= now) delete sessionRevocations.revokedJtis[jti];
      }
      const dir = path.dirname(sessionRevocationsPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(sessionRevocationsPath, JSON.stringify(sessionRevocations, null, 2), {
        encoding: 'utf-8',
        mode: 0o600,
      });
    } catch {}
  };

  const revokeSessionToken = (token: string): boolean => {
    const parsed = parseAndVerifySessionToken(token);
    if (!parsed) return false;
    if (parsed.jti) {
      sessionRevocations.revokedJtis[parsed.jti] = parsed.expMs;
    } else {
      // Legacy 2-part token without jti: revoke by token hash
      const digest = crypto.createHash('sha256').update(token).digest('hex');
      sessionRevocations.revokedJtis[digest] = parsed.expMs;
    }
    saveSessionRevocations();
    return true;
  };

  const revokeAllTokensForEmail = (email: string) => {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return;
    sessionRevocations.revokedBeforeByEmail[clean] = Date.now();
    saveSessionRevocations();
  };

  const issueServerSessionToken = (email: string, ttlMs?: number): string => {
    const clean = String(email || '').trim().toLowerCase();
    const effectiveTtl = ttlMs || (ADMIN_EMAILS.has(clean) ? ADMIN_SESSION_TTL_MS : USER_SESSION_TTL_MS);
    const iatMs = Date.now();
    const expMs = iatMs + effectiveTtl;
    const jti = crypto.randomBytes(12).toString('hex');
    const payload = `${clean}|${expMs}|${iatMs}|${jti}`;
    const b64Payload = Buffer.from(payload, 'utf-8').toString('base64url');
    const sig = crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(payload).digest('hex');
    return `${b64Payload}.${sig}`;
  };

  const parseAndVerifySessionToken = (
    token: string
  ): { email: string; expMs: number; iatMs: number; jti: string } | null => {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    try {
      const dotIdx = token.lastIndexOf('.');
      if (dotIdx <= 0) return null;
      const b64Payload = token.slice(0, dotIdx);
      const providedSig = token.slice(dotIdx + 1);
      if (!b64Payload || !providedSig) return null;
      const decoded = Buffer.from(b64Payload, 'base64url').toString('utf-8');
      const parts = decoded.split('|');
      if (parts.length !== 2 && parts.length !== 4) return null;
      const email = parts[0].trim().toLowerCase();
      const expMs = Number(parts[1]);
      const defaultTtl = ADMIN_EMAILS.has(email) ? ADMIN_SESSION_TTL_MS : USER_SESSION_TTL_MS;
      const iatMs = parts.length === 4 ? Number(parts[2]) : expMs - defaultTtl;
      const jti = parts.length === 4 ? String(parts[3] || '').trim() : '';
      if (
        !email ||
        !email.includes('@') ||
        !Number.isFinite(expMs) ||
        !Number.isFinite(iatMs) ||
        Date.now() > expMs
      ) {
        return null;
      }
      const expectedSig = crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(decoded).digest('hex');
      if (
        providedSig.length !== expectedSig.length ||
        !crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedSig))
      ) {
        return null;
      }
      // Enforce persistent token revocations (per-jti and per-email cutoff)
      if (jti && sessionRevocations.revokedJtis[jti]) {
        return null;
      }
      if (!jti) {
        const digest = crypto.createHash('sha256').update(token).digest('hex');
        if (sessionRevocations.revokedJtis[digest]) return null;
      }
      const revokedBefore = sessionRevocations.revokedBeforeByEmail[email];
      if (typeof revokedBefore === 'number' && iatMs < revokedBefore) {
        return null;
      }
      return { email, expMs, iatMs, jti };
    } catch {}
    return null;
  };

  const verifyServerSessionToken = (token: string, expectedEmail: string): boolean => {
    const parsed = parseAndVerifySessionToken(token);
    if (!parsed) return false;
    return parsed.email === String(expectedEmail || '').trim().toLowerCase();
  };

  const extractVerifiedEmailFromRequest = (req: express.Request): string | null => {
    const token = String(req.headers['x-session-token'] || req.body?.sessionToken || '').trim();
    const parsed = parseAndVerifySessionToken(token);
    return parsed ? parsed.email : null;
  };

  const isAdminRequest = (req: express.Request): boolean => {
    const verifiedEmail = extractVerifiedEmailFromRequest(req);
    return Boolean(verifiedEmail && ADMIN_EMAILS.has(verifiedEmail));
  };

  // Cache admin Firebase ID token in memory (50 min TTL) for authenticated Firestore REST bundle sync
  let cachedAdminFirebaseToken = { token: '', expiresAt: 0 };
  const rememberAdminFirebaseToken = (idToken: string) => {
    if (!idToken || idToken.length < 32) return;
    cachedAdminFirebaseToken = { token: idToken, expiresAt: Date.now() + 50 * 60 * 1000 };
  };

  // Dev Panel Password Management (scrypt hash persisted in runtime-data/.dev_panel_pass.json or process.env.DEV_PANEL_PASSWORD)
  const devPanelPassPath = path.join(runtimeDataDir, '.dev_panel_pass.json');
  const readStoredDevPasswordHash = (): string => {
    try {
      if (fs.existsSync(devPanelPassPath)) {
        const parsed = JSON.parse(fs.readFileSync(devPanelPassPath, 'utf-8'));
        if (parsed && typeof parsed.hash === 'string' && parsed.hash.includes(':')) {
          return parsed.hash;
        }
      }
    } catch {}
    return '';
  };
  const isDevPasswordConfigured = (): boolean => {
    return Boolean(readStoredDevPasswordHash() || (process.env.DEV_PANEL_PASSWORD || '').trim());
  };
  const verifyDevPassword = (provided: string): { ok: boolean; unconfigured?: boolean } => {
    const storedHash = readStoredDevPasswordHash();
    if (storedHash) {
      const [salt, keyHex] = storedHash.split(':');
      if (!salt || !keyHex) return { ok: false };
      try {
        const derivedHex = crypto.scryptSync(provided, salt, 64).toString('hex');
        return {
          ok:
            keyHex.length === derivedHex.length &&
            crypto.timingSafeEqual(Buffer.from(keyHex, 'hex'), Buffer.from(derivedHex, 'hex')),
        };
      } catch {
        return { ok: false };
      }
    }
    const envPass = String(process.env.DEV_PANEL_PASSWORD || '').trim();
    if (!envPass) {
      return { ok: false, unconfigured: true };
    }
    const a = crypto.createHash('sha256').update(provided).digest();
    const b = crypto.createHash('sha256').update(envPass).digest();
    return { ok: crypto.timingSafeEqual(a, b) };
  };

  app.get('/api/dev/session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      isAdmin: isAdminRequest(req),
      passwordConfigured: isDevPasswordConfigured(),
    });
  });

  // Dev Panel Unlock: verifies password server-side and issues a signed expiring admin session token
  const devUnlockAttempts = new Map<string, number[]>();
  app.post('/api/dev/unlock', (req, res) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const recent = (devUnlockAttempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
    if (recent.length >= 15) {
      logAuditEvent({ event: 'admin_unlock', actor: 'developer', outcome: 'denied', resource: 'dev_panel', ip, details: { reason: 'rate_limited' } });
      return res.status(429).json({ ok: false, error: 'Too many unlock attempts. Please wait 15 minutes.' });
    }
    const provided = String(req.body?.password || '');
    const check = verifyDevPassword(provided);
    if (check.unconfigured) {
      logAuditEvent({ event: 'admin_unlock', actor: 'developer', outcome: 'failure', resource: 'dev_panel', ip, details: { reason: 'unconfigured' } });
      return res.status(503).json({
        ok: false,
        error: 'DEV_PANEL_PASSWORD is not configured on the server. Set DEV_PANEL_PASSWORD in server secrets or sign in with an authorized admin Google account.',
      });
    }
    if (!check.ok) {
      recent.push(now);
      devUnlockAttempts.set(ip, recent);
      logAuditEvent({ event: 'admin_unlock', actor: 'developer', outcome: 'failure', resource: 'dev_panel', ip, details: { reason: 'invalid_password' } });
      return res.status(401).json({ ok: false, error: 'Invalid developer password.' });
    }
    logAuditEvent({ event: 'admin_unlock', actor: 'daraltawhid25@gmail.com', outcome: 'success', resource: 'dev_panel', ip });
    return res.json({
      ok: true,
      sessionToken: issueServerSessionToken('daraltawhid25@gmail.com'),
    });
  });

  app.get('/api/dev/audit-logs', (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    const logs = getRecentAuditLogs({
      limit: Number(req.query.limit) || 100,
      event: typeof req.query.event === 'string' ? req.query.event : undefined,
      outcome: typeof req.query.outcome === 'string' ? req.query.outcome : undefined,
    });
    return res.json({ ok: true, logs, total: logs.length });
  });

  const handleLogout = (req: express.Request, res: express.Response) => {
    const token = String(req.headers['x-session-token'] || req.body?.sessionToken || '').trim();
    const actor = extractVerifiedEmailFromRequest(req) || 'anonymous';
    const revoked = token ? revokeSessionToken(token) : false;
    logAuditEvent({ event: 'auth_logout', actor, outcome: 'success', resource: 'session', ip: getClientIp(req), details: { revoked } });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, revoked });
  };
  app.post('/api/dev/logout', handleLogout);
  app.post('/api/auth/logout', handleLogout);

  app.post('/api/dev/change-password', (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ ok: false, error: 'New password must be between 8 and 128 characters.' });
    }
    if (isDevPasswordConfigured()) {
      const check = verifyDevPassword(currentPassword);
      if (!check.ok) {
        return res.status(401).json({ ok: false, error: 'Current password is incorrect.' });
      }
    }
    try {
      const salt = crypto.randomBytes(16).toString('hex');
      const derived = crypto.scryptSync(newPassword, salt, 64).toString('hex');
      const dir = path.dirname(devPanelPassPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        devPanelPassPath,
        JSON.stringify({ hash: `${salt}:${derived}`, updatedAt: new Date().toISOString() }, null, 2),
        { encoding: 'utf-8', mode: 0o600 }
      );
      logAuditEvent({ event: 'admin_password_change', actor: extractVerifiedEmailFromRequest(req), outcome: 'success', resource: 'dev_panel', ip: getClientIp(req) });
      return res.json({ ok: true });
    } catch (e: any) {
      logAuditEvent({ event: 'admin_password_change', actor: extractVerifiedEmailFromRequest(req), outcome: 'failure', resource: 'dev_panel', ip: getClientIp(req) });
      return res.status(500).json({ ok: false, error: 'Failed to update developer password.' });
    }
  });

  // Exchange verified Firebase Auth ID token (e.g. Google Sign-In) for a signed server X-Session-Token
  let cachedFirebaseApiKey = '';
  const getFirebaseWebApiKey = (): string => {
    if (cachedFirebaseApiKey) return cachedFirebaseApiKey;
    try {
      const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
        if (parsed?.apiKey) {
          cachedFirebaseApiKey = String(parsed.apiKey).trim();
          return cachedFirebaseApiKey;
        }
      }
    } catch {}
    return '';
  };

  app.post('/api/auth/exchange-firebase-token', async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || '');
      const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      const idToken = bearerToken || String(req.body?.idToken || '').trim();
      if (!idToken || idToken.length < 32) {
        return res.status(400).json({ ok: false, error: 'Missing Firebase ID token.' });
      }
      const apiKey = getFirebaseWebApiKey();
      if (!apiKey) {
        return res.status(503).json({ ok: false, error: 'Firebase configuration unavailable.' });
      }
      const verifyResp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!verifyResp.ok) {
        return res.status(401).json({ ok: false, error: 'Invalid or expired Firebase ID token.' });
      }
      const data: any = await verifyResp.json().catch(() => null);
      const user = Array.isArray(data?.users) ? data.users[0] : null;
      const email = String(user?.email || '').trim().toLowerCase();
      if (!email || !user?.emailVerified) {
        return res.status(403).json({ ok: false, error: 'Verified email required.' });
      }
      const isAdmin = ADMIN_EMAILS.has(email);
      if (isAdmin) {
        rememberAdminFirebaseToken(idToken);
      }
      logAuditEvent({
        event: 'auth_firebase_exchange',
        actor: email,
        outcome: 'success',
        resource: isAdmin ? 'admin_session' : 'user_session',
        ip: getClientIp(req),
        details: { isAdmin },
      });
      return res.json({
        ok: true,
        email,
        isAdmin,
        sessionToken: issueServerSessionToken(email),
      });
    } catch (e: any) {
      logAuditEvent({ event: 'auth_firebase_exchange', actor: 'anonymous', outcome: 'failure', resource: 'session', ip: getClientIp(req) });
      return res.status(500).json({ ok: false, error: 'Token verification failed.' });
    }
  });

  // POST /send-otp and /api/send-otp: Send OTP code via Gmail SMTP or verified Gmail OAuth
  const handleSendOtp = async (req: express.Request, res: express.Response) => {
    const { email, gmailAccessToken } = req.body || {};
    const authHeader = String(req.headers.authorization || '');
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const token = bearerToken || (typeof gmailAccessToken === 'string' ? gmailAccessToken.trim() : '');
    const clientIp = getClientIp(req);
    const result = await sendOtp(email, clientIp, token || undefined);
    logAuditEvent({
      event: 'otp_send',
      actor: String(email || 'anonymous').trim().toLowerCase(),
      outcome: result.status === 200 ? 'success' : result.status === 429 || result.status === 403 ? 'denied' : 'failure',
      resource: 'email_otp',
      ip: clientIp,
      details: { status: result.status, code: (result.data as any)?.code || null },
    });
    return res.status(result.status).json(result.data);
  };
  app.post('/send-otp', handleSendOtp);
  app.post('/api/send-otp', handleSendOtp);

  // POST /verify-otp and /api/verify-otp: Verify 6-digit OTP code
  const handleVerifyOtp = async (req: express.Request, res: express.Response) => {
    const { email, otp, otpToken } = req.body || {};
    const clientIp = getClientIp(req);
    const result = await verifyOtp(email, otp, otpToken, clientIp);
    const cleanEmail = String(email || '').trim().toLowerCase();
    logAuditEvent({
      event: 'otp_verify',
      actor: cleanEmail || 'anonymous',
      outcome: result.status === 200 && result.data?.success ? 'success' : result.status === 429 ? 'denied' : 'failure',
      resource: 'email_otp',
      ip: clientIp,
      details: { status: result.status },
    });
    if (result.status === 200 && result.data?.success && cleanEmail) {
      return res.status(200).json({
        ...result.data,
        sessionToken: issueServerSessionToken(cleanEmail),
      });
    }
    return res.status(result.status).json(result.data);
  };
  app.post('/verify-otp', handleVerifyOtp);
  app.post('/api/verify-otp', handleVerifyOtp);

  // Health check endpoint (non-secret operational status)
  app.get('/api/health', (_req, res) => {
    const smtpConfigured = hasMailTransportConfigured();
    let storageWritable = false;
    try {
      const targetDir = persistentDataRoot
        ? path.join(persistentDataRoot, 'books_storage')
        : path.join(__dirname, 'data-export', 'books_storage');
      if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
      fs.accessSync(targetDir, fs.constants.W_OK);
      storageWritable = true;
    } catch {
      storageWritable = false;
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      status: 'healthy',
      timestamp: new Date().toISOString(),
      storageMode: persistentDataRoot ? 'persistent_disk_configured' : 'local_disk_single_instance',
      services: {
        smtpConfigured,
        mailTransports: getMailTransportSummary(),
        devPasswordConfigured: isDevPasswordConfigured(),
        firebaseConfigured: Boolean(getFirebaseWebApiKey()),
        storageWritable,
        cloudMediaStorage: {
          supabase: Boolean((process.env.SUPABASE_URL || '').trim() && (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()),
          githubReleases: Boolean((process.env.GITHUB_STORAGE_TOKEN || '').trim() && (process.env.GITHUB_STORAGE_REPO || '').trim()),
        },
        catalogLoaded: Boolean(liveCatalogCache?.collections),
        auditLogReady: isAuditLogReady(),
      },
    });
  });

  // ─── Persistent Server-Side Database Store ──────────────────────────────────
  // Stored in runtime-data/live_catalog_store.json (outside Vite-watched source/data-export
  // JSON imports) so Developer Dashboard saves never trigger Vite module invalidations or reloads.
  const CATALOG_COLLECTIONS = new Set([
    'app_settings',
    'books',
    'videos',
    'video_channels',
    'social_channels',
    'contact_messages',
    'users',
    'book_progress',
    'book_notes',
    'book_bookmarks',
    'book_audio_settings',
    'video_bookmarks',
    'video_notes',
    'user_notifications',
    'favorites',
    'account_data',
  ]);

  const primaryCatalogStorePath = path.join(runtimeDataDir, 'live_catalog_store.json');
  const legacyCatalogStorePath = path.join(__dirname, 'data-export', 'live_catalog_store.json');
  const fallbackCatalogStorePath = '/tmp/dar_live_catalog_store.json';

  interface LiveCatalogStore {
    collections: Record<string, any[]>;
    deletedIds: string[];
    updatedAt: string;
  }

  const hydrateCatalogFromDataExport = (store: LiveCatalogStore): LiveCatalogStore => {
    const collections = { ...(store.collections || {}) };
    let latestExportDate = '';

    // Books, videos, and channels start clean — never auto-seed legacy catalog JSONs on boot.
    for (const col of ['books', 'videos', 'video_channels', 'social_channels']) {
      if (!Array.isArray(collections[col])) {
        collections[col] = [];
      }
    }

    // Merge newer app_settings from data-export/AppSettings.json if live_catalog_store has older settings
    const settingsExportPath = path.join(__dirname, 'data-export', 'AppSettings.json');
    if (fs.existsSync(settingsExportPath)) {
      try {
        const exportedSettings = JSON.parse(fs.readFileSync(settingsExportPath, 'utf-8'));
        if (Array.isArray(exportedSettings) && exportedSettings.length > 0) {
          const byKey = new Map<string, any>();
          for (const s of Array.isArray(collections.app_settings) ? collections.app_settings : []) {
            if (!s) continue;
            const k = String(s.setting_key || s.id || '').trim();
            if (k) byKey.set(k, s);
          }
          for (const s of exportedSettings) {
            if (!s) continue;
            const k = String(s.setting_key || s.id || '').trim();
            if (!k) continue;
            const prev = byKey.get(k);
            const expTs = String(s.updated_date || s.created_date || '');
            const prevTs = String(prev?.updated_date || prev?.created_date || '');
            if (!prev || (expTs && (!prevTs || expTs > prevTs))) {
              byKey.set(k, s);
              if (expTs > latestExportDate) latestExportDate = expTs;
            }
          }
          collections.app_settings = Array.from(byKey.values());
        }
      } catch {}
    }

    return {
      ...store,
      collections,
      updatedAt: latestExportDate || store.updatedAt || new Date().toISOString(),
    };
  };

  const readLiveCatalogStore = (): LiveCatalogStore => {
    for (const filePath of [primaryCatalogStorePath, legacyCatalogStorePath, fallbackCatalogStorePath]) {
      try {
        if (fs.existsSync(filePath)) {
          const raw = fs.readFileSync(filePath, 'utf-8');
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            return hydrateCatalogFromDataExport({
              collections: parsed.collections && typeof parsed.collections === 'object' ? parsed.collections : {},
              deletedIds: Array.isArray(parsed.deletedIds) ? parsed.deletedIds : [],
              updatedAt: parsed.updatedAt || new Date().toISOString(),
            });
          }
        }
      } catch (e) {
        console.warn(`[catalog-store] Failed reading ${filePath}:`, e);
      }
    }
    return hydrateCatalogFromDataExport({ collections: {}, deletedIds: [], updatedAt: new Date().toISOString() });
  };

  let liveCatalogCache: LiveCatalogStore = readLiveCatalogStore();

  const atomicWriteJsonFile = (targetPath: string, serialized: string) => {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, serialized, 'utf-8');
    fs.renameSync(tmpPath, targetPath);
  };

  // Sync runtime catalog store to data-export/*.json before building dist / AAB
  const syncLiveCatalogToDataExportFiles = (store: LiveCatalogStore = liveCatalogCache) => {
    const map: Record<string, string> = {
      app_settings: path.join(__dirname, 'data-export', 'AppSettings.json'),
      books: path.join(__dirname, 'data-export', 'Books.json'),
      videos: path.join(__dirname, 'data-export', 'Videos.json'),
      video_channels: path.join(__dirname, 'data-export', 'VideoChannels.json'),
      social_channels: path.join(__dirname, 'data-export', 'SocialChannels.json'),
    };
    const deletedSet = new Set(store.deletedIds || []);
    for (const [col, filePath] of Object.entries(map)) {
      const items = store.collections?.[col];
      if (Array.isArray(items)) {
        try {
          const cleanItems =
            col === 'app_settings'
              ? items.filter((x) => x && !String(x.setting_key || '').startsWith('__live_'))
              : items.filter((x) => x && !deletedSet.has(String(x.id || '')));
          atomicWriteJsonFile(filePath, JSON.stringify(cleanItems, null, 2));
        } catch (err) {
          console.warn(`[catalog-store] Failed syncing ${col} to ${filePath}:`, err);
        }
      }
    }
  };

  const serializeServerBundleUnderLimit = (rawBundle: any, maxChars = 460000): string => {
    let serialized = JSON.stringify(rawBundle);
    if (serialized.length <= maxChars) return serialized;
    const stripHeavyField = (val: any, limit: number) => {
      if (typeof val !== 'string') return val;
      if (val.startsWith('data:') && val.length > limit) return '';
      return val;
    };

    for (const dataLimit of [60000, 20000, 4000, 1000, 0]) {
      const compacted = {
        ...rawBundle,
        collections: {
          app_settings: (rawBundle.collections?.app_settings || []).map((s: any) => ({
            ...s,
            setting_value: stripHeavyField(s?.setting_value, dataLimit || 15000),
            previous_value: null,
            description: null,
          })),
          books: (rawBundle.collections?.books || []).map((b: any) => {
            const { toc: _omitToc, ...rest } = b || {};
            return {
              ...rest,
              description:
                dataLimit === 0 && typeof rest.description === 'string' && rest.description.length > 350
                  ? rest.description.slice(0, 350)
                  : rest.description,
              cover_image: stripHeavyField(rest.cover_image, dataLimit),
              pdf_url: typeof rest.pdf_url === 'string' && rest.pdf_url.startsWith('data:') ? stripHeavyField(rest.pdf_url, dataLimit) : rest.pdf_url,
            };
          }),
          videos: (rawBundle.collections?.videos || []).map((v: any) => ({
            ...v,
            description:
              dataLimit === 0 && typeof v?.description === 'string' && v.description.length > 250
                ? v.description.slice(0, 250)
                : v?.description,
            thumbnail: stripHeavyField(v?.thumbnail, dataLimit),
            video_url: typeof v?.video_url === 'string' && v.video_url.startsWith('data:') ? stripHeavyField(v?.video_url, dataLimit) : v?.video_url,
          })),
          video_channels: (rawBundle.collections?.video_channels || []).map((c: any) => ({
            ...c,
            channel_logo: stripHeavyField(c?.channel_logo, dataLimit),
          })),
          social_channels: (rawBundle.collections?.social_channels || []).map((c: any) => ({
            ...c,
            icon_url: stripHeavyField(c?.icon_url, dataLimit),
          })),
        },
      };
      serialized = JSON.stringify(compacted);
      if (serialized.length <= maxChars) return serialized;
    }
    return serialized;
  };

  const getServerFirestoreAppSettingsDocUrl = (docId: string) => {
    const cfgRaw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf-8');
    const cfg = JSON.parse(cfgRaw);
    const projectId = encodeURIComponent(cfg.projectId || '');
    const databaseId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
    const apiKey = encodeURIComponent(cfg.apiKey || '');
    return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/app_settings/${encodeURIComponent(docId)}?key=${apiKey}`;
  };

  const getServerFirestoreBundleRestUrl = () => getServerFirestoreAppSettingsDocUrl('set___live_catalog_bundle__');

  const isInternalLiveSettingRecord = (x: any) => {
    const k = String(x?.setting_key || x?.id || '');
    return k.startsWith('__live_') || k.startsWith('set___live_');
  };

  let bundlePushTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleServerFirestoreBundlePush = (store: LiveCatalogStore = liveCatalogCache) => {
    if (bundlePushTimer) clearTimeout(bundlePushTimer);
    bundlePushTimer = setTimeout(async () => {
      bundlePushTimer = null;
      try {
        const authToken =
          cachedAdminFirebaseToken.token && Date.now() < cachedAdminFirebaseToken.expiresAt
            ? cachedAdminFirebaseToken.token
            : '';
        if (!authToken) {
          return;
        }
        const deletedSet = new Set(store.deletedIds || []);
        const compactPayload = {
          collections: {
            app_settings: (store.collections.app_settings || []).filter((x: any) => x && !isInternalLiveSettingRecord(x)),
            books: (store.collections.books || []).filter((b: any) => b && !deletedSet.has(String(b.id || ''))),
            videos: (store.collections.videos || []).filter((v: any) => v && !deletedSet.has(String(v.id || ''))),
            video_channels: (store.collections.video_channels || []).filter((c: any) => c && !deletedSet.has(String(c.id || ''))),
            social_channels: (store.collections.social_channels || []).filter((c: any) => c && !deletedSet.has(String(c.id || ''))),
          },
          deletedIds: store.deletedIds || [],
          updatedAt: store.updatedAt || new Date().toISOString(),
        };

        const fullSerialized = JSON.stringify(compactPayload);
        const now = new Date().toISOString();
        const SINGLE_DOC_MAX = 440000;
        const SHARD_CHUNK_SIZE = 410000;

        const patchDoc = async (docId: string, settingKey: string, value: string, type: string) => {
          const res = await fetch(getServerFirestoreAppSettingsDocUrl(docId), {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({
              fields: {
                id: { stringValue: docId },
                setting_key: { stringValue: settingKey },
                setting_value: { stringValue: value },
                setting_type: { stringValue: type },
                changed_by: { stringValue: 'daraltawhid25@gmail.com' },
                created_date: { stringValue: '2026-01-01T00:00:00.000Z' },
                updated_date: { stringValue: now },
              },
            }),
          });
          if (!res.ok) {
            const errTxt = await res.text().catch(() => '');
            throw new Error(`HTTP ${res.status}: ${errTxt.slice(0, 160)}`);
          }
        };

        if (fullSerialized.length <= SINGLE_DOC_MAX) {
          await patchDoc('set___live_catalog_bundle__', '__live_catalog_bundle__', fullSerialized, 'json_bundle');
        } else {
          const shardKeys: string[] = [];
          const slices: string[] = [];
          for (let offset = 0; offset < fullSerialized.length; offset += SHARD_CHUNK_SIZE) {
            const idx = slices.length;
            shardKeys.push(`set___live_catalog_shard_${idx}__`);
            slices.push(fullSerialized.slice(offset, offset + SHARD_CHUNK_SIZE));
          }
          await Promise.all(
            slices.map((slice, idx) =>
              patchDoc(shardKeys[idx], `__live_catalog_shard_${idx}__`, slice, 'json_bundle_shard')
            )
          );
          const manifest = JSON.stringify({
            sharded: true,
            shardCount: shardKeys.length,
            shardKeys,
            deletedIds: compactPayload.deletedIds,
            updatedAt: compactPayload.updatedAt,
          });
          await patchDoc('set___live_catalog_bundle__', '__live_catalog_bundle__', manifest, 'json_bundle_manifest');
        }
      } catch (err: any) {
        console.warn('[catalog-store] Server Firestore bundle push skipped:', err?.message || err);
      }
    }, 150);
  };

  // Hydrate server liveCatalogCache from Firestore bundle (single doc or sharded) once on startup via REST if Firestore is newer
  (async () => {
    try {
      const url = getServerFirestoreBundleRestUrl();
      const res = await fetch(url, { method: 'GET', cache: 'no-store' });
      if (!res.ok) return;
      const docJson: any = await res.json().catch(() => null);
      const rawJson = docJson?.fields?.setting_value?.stringValue;
      if (rawJson && typeof rawJson === 'string') {
        let parsed = JSON.parse(rawJson);
        if (parsed?.sharded && Array.isArray(parsed.shardKeys) && parsed.shardKeys.length > 0) {
          const shardParts = await Promise.all(
            parsed.shardKeys.map(async (shardId: string) => {
              const sRes = await fetch(getServerFirestoreAppSettingsDocUrl(shardId), { method: 'GET', cache: 'no-store' });
              if (!sRes.ok) throw new Error(`Missing shard ${shardId}`);
              const sJson: any = await sRes.json().catch(() => null);
              return String(sJson?.fields?.setting_value?.stringValue || '');
            })
          );
          parsed = JSON.parse(shardParts.join(''));
        }
        if (parsed?.collections && parsed?.updatedAt) {
          const localTs = String(liveCatalogCache.updatedAt || '');
          const remoteTs = String(parsed.updatedAt || '');
          if (!localTs || remoteTs > localTs) {
            const mergedDeleted = Array.from(
              new Set([...(liveCatalogCache.deletedIds || []), ...(parsed.deletedIds || [])])
            );
            const nextStore: LiveCatalogStore = {
              collections: {
                ...liveCatalogCache.collections,
                ...parsed.collections,
              },
              deletedIds: mergedDeleted,
              updatedAt: remoteTs,
            };
            const serialized = JSON.stringify(nextStore, null, 2);
            try {
              atomicWriteJsonFile(primaryCatalogStorePath, serialized);
            } catch {}
            liveCatalogCache = nextStore;
          }
        }
      }
    } catch {}
  })();

  const atomicWriteJsonFileAsync = async (targetPath: string, serialized: string) => {
    const dir = path.dirname(targetPath);
    await fs.promises.mkdir(dir, { recursive: true });
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    await fs.promises.writeFile(tmpPath, serialized, 'utf-8');
    await fs.promises.rename(tmpPath, targetPath);
  };

  let pendingCatalogDiskSerialized: string | null = null;
  let catalogDiskWriteChain: Promise<{ ok: boolean; error?: string }> = Promise.resolve({ ok: true });
  const enqueueCatalogDiskWrite = (serialized: string): Promise<{ ok: boolean; error?: string }> => {
    pendingCatalogDiskSerialized = serialized;
    const run = catalogDiskWriteChain.then(async (): Promise<{ ok: boolean; error?: string }> => {
      const payload = pendingCatalogDiskSerialized;
      if (payload === null) return { ok: true };
      pendingCatalogDiskSerialized = null;
      try {
        await atomicWriteJsonFileAsync(primaryCatalogStorePath, payload);
        try {
          await atomicWriteJsonFileAsync(legacyCatalogStorePath, payload);
        } catch {}
        return { ok: true };
      } catch (primaryErr: any) {
        console.warn('[catalog-store] Primary async write failed, trying fallback:', primaryErr?.message);
        try {
          await atomicWriteJsonFileAsync(fallbackCatalogStorePath, payload);
          return { ok: true };
        } catch (fallbackErr: any) {
          const msg = fallbackErr?.message || primaryErr?.message || 'Disk write failed';
          console.error('[catalog-store] Both primary and fallback async writes failed:', msg);
          return { ok: false, error: msg };
        }
      }
    });
    catalogDiskWriteChain = run.catch((e: any) => ({ ok: false, error: e?.message || 'Disk write failed' }));
    return run;
  };

  const writeLiveCatalogStore = (
    store: LiveCatalogStore,
    options: { catalogChanged?: boolean } = {}
  ): { ok: boolean; path?: string; error?: string } => {
    const catalogChanged = options.catalogChanged !== false;
    if (catalogChanged) {
      store.updatedAt = new Date().toISOString();
    }
    try {
      const serialized = JSON.stringify(store, null, 2);
      liveCatalogCache = store;
      enqueueCatalogDiskWrite(serialized).catch(() => {});
      if (catalogChanged) {
        scheduleServerFirestoreBundlePush(store);
      }
      return { ok: true, path: primaryCatalogStorePath };
    } catch (serializeErr: any) {
      console.error('[catalog-store] Failed serializing catalog store:', serializeErr?.message);
      return { ok: false, error: serializeErr?.message || 'Catalog serialization failed' };
    }
  };

  const writeLiveCatalogStoreAsync = async (
    store: LiveCatalogStore,
    options: { catalogChanged?: boolean } = {}
  ): Promise<{ ok: boolean; path?: string; error?: string }> => {
    const catalogChanged = options.catalogChanged !== false;
    if (catalogChanged) {
      store.updatedAt = new Date().toISOString();
    }
    let serialized: string;
    try {
      serialized = JSON.stringify(store, null, 2);
    } catch (serializeErr: any) {
      console.error('[catalog-store] Failed serializing catalog store:', serializeErr?.message);
      return { ok: false, error: serializeErr?.message || 'Catalog serialization failed' };
    }
    const prevCache = liveCatalogCache;
    liveCatalogCache = store;
    const diskRes = await enqueueCatalogDiskWrite(serialized);
    if (!diskRes.ok) {
      liveCatalogCache = prevCache;
      return { ok: false, error: diskRes.error || 'Failed to persist catalog store to disk' };
    }
    if (catalogChanged) {
      scheduleServerFirestoreBundlePush(store);
    }
    return { ok: true, path: primaryCatalogStorePath };
  };

  // ─── Contact Us Endpoint (Validates, Rate-Limits, Saves to DB, and Delivers Email) ─
  const handleSendContactMessage = async (req: express.Request, res: express.Response) => {
    const contactIp = getClientIp(req);
    if (!checkAuthRateLimit(`contact_ip:${contactIp}`, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ success: false, error: 'Too many messages sent. Please wait a few minutes and try again.' });
    }
    const { name, email, message, subject, category } = req.body || {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanSubject = typeof subject === 'string' && subject.trim()
      ? subject.trim()
      : typeof category === 'string' && category.trim()
      ? category.trim()
      : 'General Inquiry';
    const cleanMessage = typeof message === 'string' ? message.trim() : '';

    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ success: false, error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    }
    if (!cleanMessage || cleanMessage.length < 10) {
      return res.status(400).json({ success: false, error: 'Message must be at least 10 characters long.' });
    }
    if (cleanMessage.length > 2000) {
      return res.status(400).json({ success: false, error: 'Message must not exceed 2000 characters.' });
    }

    const recordId = `msg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const createdAt = new Date().toISOString();
    const newRecord = {
      id: recordId,
      name: cleanName,
      email: cleanEmail,
      user_email: cleanEmail,
      subject: cleanSubject,
      category: typeof category === 'string' ? category.trim() : cleanSubject,
      message: cleanMessage,
      status: 'received',
      ip: getClientIp(req),
      created_date: createdAt,
      updated_date: createdAt,
    };

    if (!Array.isArray(liveCatalogCache.collections.contact_messages)) {
      liveCatalogCache.collections.contact_messages = [];
    }
    liveCatalogCache.collections.contact_messages.unshift(newRecord);
    writeLiveCatalogStore(liveCatalogCache, { catalogChanged: false });

    let emailSent = false;
    try {
      const emailResult = await sendContactEmail({
        name: cleanName,
        email: cleanEmail,
        subject: cleanSubject,
        message: cleanMessage,
      });
      emailSent = Boolean(emailResult?.data?.success);
    } catch (e) {
      console.warn('[contact] Email notification skipped or failed, message saved in DB:', e);
    }

    return res.status(200).json({
      success: true,
      saved: true,
      id: recordId,
      emailSent,
      created_date: createdAt,
      message: emailSent
        ? 'Your message has been received, saved, and forwarded by email.'
        : 'Your message has been saved in the administration dashboard (email notification is not configured on this server).',
    });
  };
  app.post('/send-contact-message', handleSendContactMessage);
  app.post('/api/send-contact-message', handleSendContactMessage);

  // ─── Account Security & Privacy Endpoints ───────────────────────────────────
  const hashPassword = (password: string, salt?: string) => {
    const useSalt = salt || crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, useSalt, 64).toString('hex');
    return `${useSalt}:${derived}`;
  };

  const verifyPasswordHash = (password: string, storedHash: string): boolean => {
    if (!storedHash || !storedHash.includes(':')) return false;
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) return false;
    const derivedHex = crypto.scryptSync(password, salt, 64).toString('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(keyHex, 'hex'), Buffer.from(derivedHex, 'hex'));
    } catch {
      return false;
    }
  };

  const authRateBuckets = new Map<string, number[]>();
  const checkAuthRateLimit = (key: string, maxRequests: number, windowMs = 15 * 60 * 1000): boolean => {
    const now = Date.now();
    if (authRateBuckets.size > 5000) {
      for (const [k, tsList] of authRateBuckets.entries()) {
        const fresh = tsList.filter((t) => now - t < windowMs);
        if (fresh.length === 0) authRateBuckets.delete(k);
        else authRateBuckets.set(k, fresh);
      }
      if (authRateBuckets.size > 5000) {
        const oldest = authRateBuckets.keys().next().value;
        if (oldest) authRateBuckets.delete(oldest);
      }
    }
    const recent = (authRateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) return false;
    recent.push(now);
    authRateBuckets.set(key, recent);
    return true;
  };

  app.get('/api/auth/password-status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = getClientIp(req);
    if (!checkAuthRateLimit(`pw_status:${ip}`, 30, 15 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many requests. Please try again later.' });
    }
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!email) return res.json({ ok: true, hasPassword: false, passwordUpdatedAt: null });
    // Prevent unauthenticated account enumeration: only return password metadata to the verified owner or admin
    if (!hasAuthorizedSessionForEmail(req, email) && !isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Authentication required to check password status.' });
    }
    const users = Array.isArray(liveCatalogCache.collections.users) ? liveCatalogCache.collections.users : [];
    const userRecord = users.find((u: any) => String(u?.email || '').toLowerCase() === email);
    return res.json({
      ok: true,
      hasPassword: Boolean(userRecord?.password_hash),
      passwordUpdatedAt: userRecord?.password_updated_at || null,
    });
  });

  const hasAuthorizedSessionForEmail = (req: express.Request, targetEmail: string): boolean => {
    const cleanEmail = String(targetEmail || '').trim().toLowerCase();
    if (!cleanEmail) return false;
    const headerToken = String(req.headers['x-session-token'] || req.body?.sessionToken || '').trim();
    if (headerToken && verifyServerSessionToken(headerToken, cleanEmail)) {
      return true;
    }
    return false;
  };

  app.post('/api/auth/change-password', (req, res) => {
    const ip = getClientIp(req);
    const { email, currentPassword, newPassword } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ ok: false, error: 'A valid account email is required.' });
    }
    if (
      !checkAuthRateLimit(`chg_pw_ip:${ip}`, 15, 15 * 60 * 1000) ||
      !checkAuthRateLimit(`chg_pw_em:${cleanEmail}`, 10, 15 * 60 * 1000)
    ) {
      return res.status(429).json({ ok: false, error: 'Too many password change attempts. Please wait 15 minutes.' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ ok: false, error: 'New password must be at least 8 characters long.' });
    }
    if (newPassword.length > 128) {
      return res.status(400).json({ ok: false, error: 'Password is too long.' });
    }

    if (!Array.isArray(liveCatalogCache.collections.users)) {
      liveCatalogCache.collections.users = [];
    }
    const users = liveCatalogCache.collections.users;
    let userRecord = users.find((u: any) => String(u?.email || '').toLowerCase() === cleanEmail);

    if (userRecord?.password_hash) {
      if (!currentPassword || !verifyPasswordHash(String(currentPassword), String(userRecord.password_hash))) {
        return res.status(401).json({ ok: false, error: 'Current password is incorrect.' });
      }
    } else if (!hasAuthorizedSessionForEmail(req, cleanEmail)) {
      return res.status(401).json({ ok: false, error: 'Active authenticated session required to set initial password.' });
    }

    const now = new Date().toISOString();
    const newHash = hashPassword(newPassword);
    if (userRecord) {
      userRecord.password_hash = newHash;
      userRecord.password_updated_at = now;
      userRecord.updated_date = now;
    } else {
      userRecord = {
        id: `usr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        email: cleanEmail,
        password_hash: newHash,
        password_updated_at: now,
        created_date: now,
        updated_date: now,
      };
      users.push(userRecord);
    }

    writeLiveCatalogStore(liveCatalogCache, { catalogChanged: false });
    // Cryptographically invalidate older session tokens and issue a fresh token for the caller
    revokeAllTokensForEmail(cleanEmail);
    const freshToken = issueServerSessionToken(cleanEmail);
    logAuditEvent({ event: 'user_password_change', actor: cleanEmail, outcome: 'success', resource: 'user_account', ip });
    return res.json({
      ok: true,
      hasPassword: true,
      passwordUpdatedAt: now,
      sessionToken: freshToken,
    });
  });

  const parseUserAgentSummary = (uaString: string): { deviceName: string; platform: string } => {
    const ua = String(uaString || '');
    const isAndroid = /Android/i.test(ua);
    const isIOS = /iPhone|iPad|iPod/i.test(ua);
    const isMac = /Macintosh|Mac OS X/i.test(ua);
    const isWindows = /Windows/i.test(ua);
    const isLinux = /Linux/i.test(ua) && !isAndroid;

    const browser = /Edg\//i.test(ua)
      ? 'Edge'
      : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
      ? 'Safari'
      : /Firefox\//i.test(ua)
      ? 'Firefox'
      : 'Web Browser';

    const os = isAndroid
      ? 'Android'
      : isIOS
      ? 'iOS'
      : isMac
      ? 'macOS'
      : isWindows
      ? 'Windows'
      : isLinux
      ? 'Linux'
      : 'Device';

    return {
      deviceName: `${browser} on ${os}`,
      platform: isAndroid || isIOS ? 'mobile' : 'desktop',
    };
  };

  app.get('/api/auth/sessions', (req, res) => {
    const email = String(req.query.email || 'guest@local').trim().toLowerCase();
    const sessionId = String(req.query.sessionId || 'current_device').trim().slice(0, 120);
    if (email === 'guest@local') {
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, sessions: [] });
    }
    if (!hasAuthorizedSessionForEmail(req, email)) {
      return res.status(401).json({
        ok: false,
        error: 'Authentication required to view active sessions.',
        sessions: [],
      });
    }
    const ua = String(req.headers['user-agent'] || '');
    const ip = getClientIp(req);
    const { deviceName, platform } = parseUserAgentSummary(ua);
    const now = new Date().toISOString();

    if (!Array.isArray(liveCatalogCache.collections.user_sessions)) {
      liveCatalogCache.collections.user_sessions = [];
    }
    const sessions = liveCatalogCache.collections.user_sessions;
    let current = sessions.find(
      (s: any) => String(s?.email || '').toLowerCase() === email && String(s?.sessionId || '') === sessionId
    );
    if (current) {
      current.lastActive = now;
      current.deviceName = deviceName;
      current.platform = platform;
      current.ip = ip;
    } else {
      current = {
        id: `sess_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        sessionId,
        email,
        deviceName,
        platform,
        ip,
        createdAt: now,
        lastActive: now,
      };
      sessions.unshift(current);
      if (sessions.length > 2000) sessions.length = 2000;
      writeLiveCatalogStore(liveCatalogCache, { catalogChanged: false });
    }

    const userSessions = sessions
      .filter((s: any) => String(s?.email || '').toLowerCase() === email)
      .map((s: any) => ({
        ...s,
        isCurrent: String(s.sessionId) === sessionId,
      }));

    res.setHeader('Cache-Control', 'no-store');
    // Never mint or return a fresh sessionToken on GET /api/auth/sessions
    return res.json({
      ok: true,
      sessions: userSessions,
    });
  });

  app.post('/api/auth/revoke-sessions', (req, res) => {
    const { email, currentSessionId, targetSessionId, revokeAll } = req.body || {};
    const cleanEmail = String(email || 'guest@local').trim().toLowerCase();
    if (cleanEmail === 'guest@local') {
      return res.json({ ok: true, removedCount: 0, tokensRevoked: false });
    }
    if (!hasAuthorizedSessionForEmail(req, cleanEmail)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized session revocation request.' });
    }
    if (!Array.isArray(liveCatalogCache.collections.user_sessions)) {
      liveCatalogCache.collections.user_sessions = [];
    }
    const beforeCount = liveCatalogCache.collections.user_sessions.length;
    liveCatalogCache.collections.user_sessions = liveCatalogCache.collections.user_sessions.filter((s: any) => {
      if (String(s?.email || '').toLowerCase() !== cleanEmail) return true;
      if (revokeAll) {
        return currentSessionId ? String(s?.sessionId) === String(currentSessionId) : false;
      }
      if (targetSessionId) {
        return String(s?.sessionId) !== String(targetSessionId) && String(s?.id) !== String(targetSessionId);
      }
      return true;
    });
    const removedCount = beforeCount - liveCatalogCache.collections.user_sessions.length;
    writeLiveCatalogStore(liveCatalogCache, { catalogChanged: false });

    let freshSessionToken: string | undefined;
    if (cleanEmail !== 'guest@local' && revokeAll) {
      // Cryptographically invalidate all previously issued HMAC tokens for this account
      revokeAllTokensForEmail(cleanEmail);
      if (currentSessionId) {
        freshSessionToken = issueServerSessionToken(cleanEmail);
      }
    }

    logAuditEvent({ event: 'sessions_revoked', actor: cleanEmail, outcome: 'success', resource: 'user_sessions', ip: getClientIp(req), details: { removedCount, revokeAll: Boolean(revokeAll) } });
    return res.json({
      ok: true,
      removedCount,
      tokensRevoked: Boolean(cleanEmail !== 'guest@local' && revokeAll),
      ...(freshSessionToken ? { sessionToken: freshSessionToken } : {}),
    });
  });

  app.post('/api/auth/delete-account', async (req, res) => {
    const { email, confirmText } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanConfirm = String(confirmText || '').trim().toUpperCase();
    if (cleanConfirm !== 'DELETE' && cleanConfirm !== 'حذف') {
      return res.status(400).json({ ok: false, error: 'Please type DELETE to confirm account deletion.' });
    }
    if (!cleanEmail || !hasAuthorizedSessionForEmail(req, cleanEmail)) {
      return res.status(401).json({ ok: false, error: 'Active authenticated session is required to delete account.' });
    }

    const targetCollections = [
      'users',
      'account_data',
      'favorites',
      'book_progress',
      'book_notes',
      'book_bookmarks',
      'book_audio_settings',
      'video_bookmarks',
      'video_notes',
      'user_notifications',
      'user_sessions',
    ];

    let deletedRecords = 0;
    if (cleanEmail) {
      const nextCollections = { ...liveCatalogCache.collections };
      for (const col of targetCollections) {
        const arr = nextCollections[col];
        if (Array.isArray(arr)) {
          const initialLen = arr.length;
          nextCollections[col] = arr.filter((item: any) => {
            const itemEmail = getRecordOwnerEmail(item);
            return itemEmail !== cleanEmail;
          });
          deletedRecords += initialLen - nextCollections[col].length;
        }
      }
      const nextStore: LiveCatalogStore = {
        ...liveCatalogCache,
        collections: nextCollections,
      };
      const writeResult = await writeLiveCatalogStoreAsync(nextStore, { catalogChanged: false });
      if (!writeResult.ok) {
        return res.status(500).json({
          ok: false,
          error: writeResult.error || 'Failed to persist account deletion to disk.',
        });
      }
      // Immediately revoke all existing server session tokens for the deleted account
      revokeAllTokensForEmail(cleanEmail);
    }

    logAuditEvent({ event: 'account_deleted', actor: cleanEmail, outcome: 'success', resource: 'user_account', ip: getClientIp(req), details: { deletedRecords } });
    return res.json({
      ok: true,
      deletedRecords,
      tokensRevoked: true,
      message: 'Account and associated user records have been permanently deleted.',
    });
  });

  const filterPublicCatalogItems = (col: string, items: any[], isAdmin: boolean): any[] => {
    if (isAdmin) return items;
    if (col === 'books') {
      return items.filter((b: any) => b && b.status !== 'draft' && b.status !== 'archived' && b.visible !== false);
    }
    if (col === 'videos') {
      return items.filter((v: any) => v && v.visible !== false && v.status !== 'draft');
    }
    return items;
  };

  app.get('/api/catalog-store-bundle', (req, res) => {
    const admin = isAdminRequest(req);
    res.setHeader('Cache-Control', admin ? 'no-store, no-cache, must-revalidate' : 'public, max-age=0, must-revalidate');
    return res.json({
      ok: true,
      collections: {
        app_settings: (liveCatalogCache.collections.app_settings || []).filter(
          (x: any) => x && !isInternalLiveSettingRecord(x)
        ),
        books: filterPublicCatalogItems('books', liveCatalogCache.collections.books || [], admin),
        videos: filterPublicCatalogItems('videos', liveCatalogCache.collections.videos || [], admin),
        video_channels: liveCatalogCache.collections.video_channels || [],
        social_channels: liveCatalogCache.collections.social_channels || [],
      },
      deletedIds: liveCatalogCache.deletedIds || [],
      updatedAt: liveCatalogCache.updatedAt,
    });
  });

  app.get('/api/catalog-store/:collection', (req, res) => {
    const col = String(req.params.collection || '').trim();
    if (!CATALOG_COLLECTIONS.has(col)) {
      return res.status(400).json({ ok: false, error: 'Unsupported collection' });
    }
    const admin = isAdminRequest(req);
    if (ADMIN_READ_COLLECTIONS.has(col) && !admin) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    const isPersonal = PERSONAL_COLLECTIONS.has(col);
    const verifiedEmail = isPersonal ? extractVerifiedEmailFromRequest(req) : null;
    if (isPersonal && !verifiedEmail) {
      return res.status(401).json({ ok: false, error: 'Authentication required to access personal collection.' });
    }
    res.setHeader(
      'Cache-Control',
      ADMIN_READ_COLLECTIONS.has(col) || isPersonal || admin
        ? 'no-store, no-cache, must-revalidate'
        : 'public, max-age=0, must-revalidate'
    );
    const rawItems = Array.isArray(liveCatalogCache.collections[col])
      ? liveCatalogCache.collections[col]
      : [];
    let items: any[] = rawItems;
    if (col === 'app_settings') {
      items = rawItems.filter((x: any) => x && !isInternalLiveSettingRecord(x));
    } else if (col === 'users') {
      // Never expose stored password hashes to the client
      items = rawItems.map((u: any) => {
        if (!u || typeof u !== 'object') return u;
        const { password_hash: _omitHash, ...safeUser } = u;
        return safeUser;
      });
    } else if (isPersonal && verifiedEmail) {
      const allowAllForAdmin = admin && String(req.query.scope || '').trim() === 'all';
      items = allowAllForAdmin
        ? rawItems
        : rawItems.filter((item: any) => getRecordOwnerEmail(item) === verifiedEmail);
    } else {
      items = filterPublicCatalogItems(col, rawItems, admin);
    }
    return res.json({
      ok: true,
      collection: col,
      items,
      deletedIds: liveCatalogCache.deletedIds || [],
      updatedAt: liveCatalogCache.updatedAt,
    });
  });

  app.post('/api/catalog-store/:collection', async (req, res) => {
    const col = String(req.params.collection || '').trim();
    if (!CATALOG_COLLECTIONS.has(col)) {
      return res.status(400).json({ ok: false, error: 'Unsupported collection' });
    }
    const admin = isAdminRequest(req);
    if (ADMIN_WRITE_COLLECTIONS.has(col) && !admin) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required to modify this collection.' });
    }
    const isPersonal = PERSONAL_COLLECTIONS.has(col);
    const verifiedEmail = isPersonal ? extractVerifiedEmailFromRequest(req) : null;
    if (isPersonal && !verifiedEmail) {
      return res.status(401).json({ ok: false, error: 'Authentication required to modify personal collection.' });
    }
    const incomingList: any[] = Array.isArray(req.body?.items)
      ? req.body.items
      : req.body?.item && typeof req.body.item === 'object'
      ? [req.body.item]
      : req.body && typeof req.body === 'object' && (req.body.id || req.body.setting_key)
      ? [req.body]
      : [];

    if (incomingList.length === 0) {
      return res.status(400).json({ ok: false, error: 'No item payload provided' });
    }
    if (incomingList.length > 500) {
      return res.status(400).json({ ok: false, error: 'Batch size exceeds maximum limit of 500 items.' });
    }

    const nextCollections = { ...liveCatalogCache.collections };
    const currentList: any[] = Array.isArray(nextCollections[col]) ? [...nextCollections[col]] : [];
    const deletedSet = new Set<string>(liveCatalogCache.deletedIds || []);
    let writtenCount = 0;

    for (const rawItem of incomingList) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const { _cached_at: _omitCachedAt, ...cleanRaw } = rawItem;
      const itemKey =
        col === 'app_settings'
          ? String(cleanRaw.setting_key || cleanRaw.id || '').trim()
          : String(cleanRaw.id || '').trim();
      if (!itemKey) continue;

      const idx = currentList.findIndex((existing) =>
        col === 'app_settings'
          ? String(existing?.setting_key || existing?.id || '') === itemKey
          : String(existing?.id || '') === itemKey
      );

      if (isPersonal && verifiedEmail && !admin) {
        // Prevent cross-user IDOR overwrite or spoofing another user's email
        const claimedOwner = getRecordOwnerEmail(cleanRaw);
        if (claimedOwner && claimedOwner !== verifiedEmail) {
          return res.status(403).json({ ok: false, error: 'Forbidden: cannot write personal data for another account.' });
        }
        if (idx >= 0) {
          const existingOwner = getRecordOwnerEmail(currentList[idx]);
          if (existingOwner && existingOwner !== verifiedEmail) {
            return res.status(403).json({ ok: false, error: 'Forbidden: cannot overwrite another user record.' });
          }
        }
        if (col === 'account_data') {
          cleanRaw.account_email = verifiedEmail;
        } else {
          cleanRaw.user_email = verifiedEmail;
        }
        cleanRaw.created_by = verifiedEmail;
      }

      deletedSet.delete(itemKey);
      if (cleanRaw.id) deletedSet.delete(String(cleanRaw.id));

      if (idx >= 0) {
        const { _cached_at: _oldCachedAt, ...cleanExisting } = currentList[idx] || {};
        currentList[idx] = { ...cleanExisting, ...cleanRaw };
      } else {
        currentList.unshift(cleanRaw);
      }
      writtenCount++;
    }

    if (writtenCount === 0) {
      return res.status(400).json({ ok: false, error: 'Payload items missing required id or setting_key' });
    }

    nextCollections[col] = currentList;
    const nextStore: LiveCatalogStore = {
      collections: nextCollections,
      deletedIds: Array.from(deletedSet),
      updatedAt: new Date().toISOString(),
    };

    const writeResult = await writeLiveCatalogStoreAsync(nextStore, { catalogChanged: !isPersonal });
    if (!writeResult.ok) {
      return res.status(500).json({
        ok: false,
        verified: false,
        collection: col,
        error: writeResult.error || 'Failed to persist catalog store to disk',
      });
    }

    if (ADMIN_WRITE_COLLECTIONS.has(col)) {
      logAuditEvent({
        event: `catalog_upsert_${col}`,
        actor: extractVerifiedEmailFromRequest(req) || 'admin',
        outcome: 'success',
        resource: col,
        ip: getClientIp(req),
        details: { count: writtenCount },
      });
    }

    return res.json({
      ok: true,
      verified: true,
      collection: col,
      count: writtenCount,
      updatedAt: nextStore.updatedAt,
    });
  });

  app.delete('/api/catalog-store/:collection/:id', async (req, res) => {
    const col = String(req.params.collection || '').trim();
    const targetId = String(req.params.id || '').trim();
    if (!CATALOG_COLLECTIONS.has(col) || !targetId) {
      return res.status(400).json({ ok: false, error: 'Invalid collection or id' });
    }
    const admin = isAdminRequest(req);
    if (ADMIN_WRITE_COLLECTIONS.has(col) && !admin) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required to delete from this collection.' });
    }
    const isPersonal = PERSONAL_COLLECTIONS.has(col);
    const verifiedEmail = isPersonal ? extractVerifiedEmailFromRequest(req) : null;
    if (isPersonal && !verifiedEmail) {
      return res.status(401).json({ ok: false, error: 'Authentication required to delete personal record.' });
    }

    const nextCollections = { ...liveCatalogCache.collections };
    const currentList: any[] = Array.isArray(nextCollections[col]) ? nextCollections[col] : [];

    if (isPersonal && verifiedEmail && !admin) {
      const targetItem = currentList.find((item) => item && String(item.id || '') === targetId);
      if (targetItem) {
        const ownerEmail = getRecordOwnerEmail(targetItem);
        if (ownerEmail && ownerEmail !== verifiedEmail) {
          return res.status(403).json({ ok: false, error: 'Forbidden: cannot delete another user record.' });
        }
      }
    }

    nextCollections[col] = currentList.filter((item) => {
      if (!item) return false;
      if (String(item.id || '') === targetId) return false;
      if (col === 'app_settings' && String(item.setting_key || '') === targetId) return false;
      return true;
    });

    const nextDeletedIds =
      col !== 'app_settings' && !isPersonal
        ? Array.from(new Set([...(liveCatalogCache.deletedIds || []), targetId]))
        : [...(liveCatalogCache.deletedIds || [])];

    const nextStore: LiveCatalogStore = {
      collections: nextCollections,
      deletedIds: nextDeletedIds,
      updatedAt: new Date().toISOString(),
    };

    const writeResult = await writeLiveCatalogStoreAsync(nextStore, { catalogChanged: !isPersonal });
    if (!writeResult.ok) {
      return res.status(500).json({
        ok: false,
        verified: false,
        collection: col,
        error: writeResult.error || 'Failed to persist deletion to disk',
      });
    }

    if (ADMIN_WRITE_COLLECTIONS.has(col)) {
      logAuditEvent({
        event: `catalog_delete_${col}`,
        actor: extractVerifiedEmailFromRequest(req) || 'admin',
        outcome: 'success',
        resource: `${col}/${targetId}`,
        ip: getClientIp(req),
      });
    }

    return res.json({ ok: true, verified: true, collection: col, deletedId: targetId, updatedAt: nextStore.updatedAt });
  });

  // SSRF Validator for external URLs passed to proxy endpoints (including DNS IP verification & redirect checks)
  function isPrivateOrBlockedIp(ip: string): boolean {
    const clean = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (!clean) return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrBlockedIp(clean.slice(7));
    }
    const ipv4Match = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
      const [, a, b, c, d] = ipv4Match.map(Number);
      if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true;
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 198 && (b === 18 || b === 19)) ||
        a >= 224
      ) {
        return true;
      }
      return false;
    }
    // IPv6 checks
    if (
      clean === '::' ||
      clean === '::1' ||
      clean.startsWith('fc') ||
      clean.startsWith('fd') ||
      clean.startsWith('fe8') ||
      clean.startsWith('fe9') ||
      clean.startsWith('fea') ||
      clean.startsWith('feb') ||
      clean.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }

  function isSafeExternalUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      if (parsed.username || parsed.password) return false;
      const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (
        !host ||
        host === 'localhost' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        host.endsWith('.localhost') ||
        host === 'metadata.google.internal'
      ) {
        return false;
      }
      if (net.isIP(host) && isPrivateOrBlockedIp(host)) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  const safeDnsCache = new Map<string, { safe: boolean; expiresAt: number }>();
  async function resolveAndValidateExternalUrl(rawUrl: string): Promise<boolean> {
    if (!isSafeExternalUrl(rawUrl)) return false;
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (net.isIP(host)) {
        return !isPrivateOrBlockedIp(host);
      }
      const cached = safeDnsCache.get(host);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.safe;
      }
      const records = await dns.promises.lookup(host, { all: true });
      const safe = Array.isArray(records) && records.length > 0 && records.every((rec) => !isPrivateOrBlockedIp(rec.address));
      if (safeDnsCache.size > 200) {
        const oldest = safeDnsCache.keys().next().value;
        if (oldest) safeDnsCache.delete(oldest);
      }
      safeDnsCache.set(host, { safe, expiresAt: Date.now() + 60 * 1000 });
      return safe;
    } catch {
      return false;
    }
  }

  async function fetchSafeExternal(
    rawUrl: string,
    init: RequestInit = {},
    maxRedirects = 2,
    timeoutMs = 15000
  ): Promise<Response> {
    let currentUrl = rawUrl;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const ok = await resolveAndValidateExternalUrl(currentUrl);
      if (!ok) {
        throw new Error('Blocked unsafe external URL or private network address');
      }
      const signal = init.signal || AbortSignal.timeout(timeoutMs);
      const res = await fetch(currentUrl, { ...init, signal, redirect: 'manual' });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc || hop === maxRedirects) {
          throw new Error('Too many or invalid redirects');
        }
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      return res;
    }
    throw new Error('Redirect limit exceeded');
  }

  const proxyIpBuckets = new Map<string, number[]>();
  const checkProxyRateLimit = (ip: string, maxPerWindow = 60, windowMs = 60 * 1000): boolean => {
    const now = Date.now();
    if (proxyIpBuckets.size > 5000) {
      for (const [k, tsList] of proxyIpBuckets.entries()) {
        const fresh = tsList.filter((t) => now - t < windowMs);
        if (fresh.length === 0) proxyIpBuckets.delete(k);
        else proxyIpBuckets.set(k, fresh);
      }
      if (proxyIpBuckets.size > 5000) {
        const oldest = proxyIpBuckets.keys().next().value;
        if (oldest) proxyIpBuckets.delete(oldest);
      }
    }
    const list = (proxyIpBuckets.get(ip) || []).filter((t) => now - t < windowMs);
    if (list.length >= maxPerWindow) return false;
    list.push(now);
    proxyIpBuckets.set(ip, list);
    return true;
  };

  function isAllowedImageProxyHost(rawUrl: string): boolean {
    if (!isSafeExternalUrl(rawUrl)) return false;
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'youtube.com' ||
        host.endsWith('.youtube.com') ||
        host === 'ytimg.com' ||
        host.endsWith('.ytimg.com') ||
        host === 'ggpht.com' ||
        host.endsWith('.ggpht.com') ||
        host.endsWith('.googleusercontent.com') ||
        host === 'firebasestorage.googleapis.com' ||
        host === 'storage.googleapis.com' ||
        host === 'images.unsplash.com' ||
        host === 'images.pexels.com' ||
        host === 'upload.wikimedia.org' ||
        host === 'archive.org' ||
        host.endsWith('.archive.org') ||
        host.endsWith('.supabase.co') ||
        host.endsWith('.supabase.in') ||
        host === 'drive.google.com' ||
        host === 'www.dropbox.com' ||
        host === 'dropbox.com' ||
        host.endsWith('.dropboxusercontent.com') ||
        host === 'github.com' ||
        host.endsWith('.githubusercontent.com') ||
        host === 'cloud.appwrite.io' ||
        host.endsWith('.appwrite.io')
      );
    } catch {
      return false;
    }
  }

  function isAllowedVideoStreamUrl(rawUrl: string): boolean {
    if (!isSafeExternalUrl(rawUrl)) return false;
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      if (
        host.endsWith('.googlevideo.com') ||
        host === 'googlevideo.com' ||
        host.endsWith('.youtube.com') ||
        host === 'youtube.com' ||
        host.endsWith('.ytimg.com') ||
        host.endsWith('.ggpht.com') ||
        host === 'firebasestorage.googleapis.com' ||
        host === 'storage.googleapis.com' ||
        host.endsWith('.supabase.co') ||
        host.endsWith('.supabase.in') ||
        host === 'archive.org' ||
        host.endsWith('.archive.org') ||
        host === 'drive.google.com' ||
        host.endsWith('.googleusercontent.com') ||
        host === 'www.dropbox.com' ||
        host === 'dropbox.com' ||
        host.endsWith('.dropboxusercontent.com') ||
        host === 'github.com' ||
        host.endsWith('.githubusercontent.com') ||
        host === 'cloud.appwrite.io' ||
        host.endsWith('.appwrite.io')
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  // Persistent server disk storage for uploaded PDF books (uses PERSISTENT_DATA_DIR/books_storage when mounted,
  // otherwise falls back to workspace data-export/books_storage)
  const PRIMARY_BOOKS_STORAGE_DIR = persistentDataRoot
    ? path.join(persistentDataRoot, 'books_storage')
    : path.join(__dirname, 'data-export', 'books_storage');
  const FALLBACK_BOOKS_STORAGE_DIR = path.join('/tmp', 'dar_books_storage');
  let BOOKS_STORAGE_DIR = PRIMARY_BOOKS_STORAGE_DIR;
  try {
    if (!fs.existsSync(PRIMARY_BOOKS_STORAGE_DIR)) {
      fs.mkdirSync(PRIMARY_BOOKS_STORAGE_DIR, { recursive: true });
    }
  } catch (e) {
    BOOKS_STORAGE_DIR = FALLBACK_BOOKS_STORAGE_DIR;
  }
  try {
    if (!fs.existsSync(FALLBACK_BOOKS_STORAGE_DIR)) {
      fs.mkdirSync(FALLBACK_BOOKS_STORAGE_DIR, { recursive: true });
    }
  } catch {}

  const resolveSafePdfPath = (baseDir: string, fileId: string): string | null => {
    const cleanId = String(fileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanId) return null;
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(resolvedBase, `${cleanId}.pdf`);
    if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;
    return resolvedTarget;
  };

  const resolveWritablePdfPath = (fileId: string): { targetPath: string; fallbackPath: string } | null => {
    const primary = resolveSafePdfPath(BOOKS_STORAGE_DIR, fileId);
    const fallback = resolveSafePdfPath(FALLBACK_BOOKS_STORAGE_DIR, fileId);
    if (!primary && !fallback) return null;
    return {
      targetPath: primary || fallback!,
      fallbackPath: fallback || primary!,
    };
  };

  const hasPdfSignature = (buf: Buffer): boolean => {
    if (!buf || buf.length < 5) return false;
    const slice = buf.subarray(0, Math.min(buf.length, 1024));
    return slice.includes(Buffer.from('%PDF-'));
  };

  const MAX_PDF_UPLOAD_BYTES = 150 * 1024 * 1024; // Matches firebaseStorage.js and storage.rules (150 MB)

  app.post('/api/upload-pdf', express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '150mb' }), async (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      logAuditEvent({ event: 'pdf_upload', actor: extractVerifiedEmailFromRequest(req) || 'anonymous', outcome: 'denied', resource: 'book_pdf', ip });
      return res.status(401).json({ ok: false, error: 'Admin authentication required to upload books.' });
    }
    try {
      const rawId = String(req.query.fileId || `book_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
      const paths = resolveWritablePdfPath(rawId);
      if (!rawId || !paths) return res.status(400).json({ ok: false, status: 'failed', error: 'Invalid fileId' });
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || []);
      if (buf.length > MAX_PDF_UPLOAD_BYTES) {
        logAuditEvent({ event: 'pdf_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'failure', resource: `book_pdf/${rawId}`, ip, details: { reason: 'file_too_large', size: buf.length } });
        return res.status(413).json({ ok: false, status: 'failed', error: 'PDF exceeds maximum allowed size (150 MB).' });
      }
      if (buf.length < 64 || !hasPdfSignature(buf)) {
        logAuditEvent({ event: 'pdf_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'failure', resource: `book_pdf/${rawId}`, ip, details: { reason: 'invalid_signature' } });
        return res.status(400).json({ ok: false, status: 'failed', error: 'Invalid PDF file signature (%PDF- required)' });
      }
      let targetPath = paths.targetPath;
      try {
        await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
        await fs.promises.writeFile(targetPath, buf);
      } catch {
        targetPath = paths.fallbackPath;
        await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
        await fs.promises.writeFile(targetPath, buf);
      }
      // Verify file persisted cleanly with exact expected byte size
      const stat = await fs.promises.stat(targetPath);
      if (!stat.isFile() || stat.size !== buf.length) {
        logAuditEvent({ event: 'pdf_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'failure', resource: `book_pdf/${rawId}`, ip, details: { reason: 'size_mismatch' } });
        return res.status(500).json({ ok: false, status: 'failed', error: 'Stored PDF verification failed' });
      }
      logAuditEvent({ event: 'pdf_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'success', resource: `book_pdf/${rawId}`, ip, details: { size: stat.size } });
      return res.json({
        ok: true,
        verified: true,
        status: 'uploaded',
        fileId: rawId,
        size: stat.size,
        url: `/api/book-pdf/${rawId}`,
      });
    } catch {
      logAuditEvent({ event: 'pdf_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'failure', resource: 'book_pdf', ip });
      return res.status(500).json({ ok: false, status: 'failed', error: 'Failed to store PDF on server' });
    }
  });

  // Chunked PDF upload (<= 12 MB per chunk, total <= 150 MB) to work through reverse-proxy limits (e.g. 32 MB Cloud Run) with minimal RAM
  app.post('/api/upload-pdf-chunk', express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '12mb' }), async (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      logAuditEvent({ event: 'pdf_upload_chunk', actor: extractVerifiedEmailFromRequest(req) || 'anonymous', outcome: 'denied', resource: 'book_pdf', ip });
      return res.status(401).json({ ok: false, error: 'Admin authentication required to upload books.' });
    }
    const rawId = String(req.query.fileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const paths = resolveWritablePdfPath(rawId);
    if (!rawId || !paths) {
      return res.status(400).json({ ok: false, error: 'Invalid fileId' });
    }
    const chunkIndex = Number(req.query.chunkIndex);
    const totalChunks = Number(req.query.totalChunks);
    const expectedTotalSize = Number(req.query.totalSize || 0);
    if (
      !Number.isInteger(chunkIndex) ||
      !Number.isInteger(totalChunks) ||
      totalChunks < 1 ||
      totalChunks > 128 ||
      chunkIndex < 0 ||
      chunkIndex >= totalChunks
    ) {
      return res.status(400).json({ ok: false, error: 'Invalid chunkIndex or totalChunks' });
    }
    if (expectedTotalSize > MAX_PDF_UPLOAD_BYTES) {
      return res.status(413).json({ ok: false, error: 'PDF exceeds maximum allowed size (150 MB).' });
    }
    const chunkBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || []);
    if (chunkBuf.length === 0) {
      return res.status(400).json({ ok: false, error: 'Empty PDF chunk' });
    }

    const primaryPartPath = `${paths.targetPath}.upload.part`;
    const fallbackPartPath = `${paths.fallbackPath}.upload.part`;
    let activeTargetPath = paths.targetPath;
    let partPath = primaryPartPath;
    if (chunkIndex > 0 && !fs.existsSync(primaryPartPath) && fs.existsSync(fallbackPartPath)) {
      activeTargetPath = paths.fallbackPath;
      partPath = fallbackPartPath;
    }

    try {
      if (chunkIndex === 0) {
        if (chunkBuf.length < 5 || !hasPdfSignature(chunkBuf)) {
          return res.status(400).json({ ok: false, error: 'Invalid PDF file signature (%PDF- required)' });
        }
        try {
          await fs.promises.mkdir(path.dirname(partPath), { recursive: true });
          await fs.promises.writeFile(partPath, chunkBuf);
        } catch {
          activeTargetPath = paths.fallbackPath;
          partPath = fallbackPartPath;
          await fs.promises.mkdir(path.dirname(partPath), { recursive: true });
          await fs.promises.writeFile(partPath, chunkBuf);
        }
      } else {
        if (!fs.existsSync(partPath)) {
          return res.status(409).json({ ok: false, error: 'Missing initial PDF chunk; please retry upload.' });
        }
        const curStat = await fs.promises.stat(partPath);
        if (curStat.size + chunkBuf.length > MAX_PDF_UPLOAD_BYTES) {
          await fs.promises.unlink(partPath).catch(() => {});
          return res.status(413).json({ ok: false, error: 'PDF exceeds maximum allowed size (150 MB).' });
        }
        await fs.promises.appendFile(partPath, chunkBuf);
      }

      if (chunkIndex < totalChunks - 1) {
        return res.json({ ok: true, partial: true, chunkIndex, totalChunks });
      }

      const finalStat = await fs.promises.stat(partPath);
      if (finalStat.size < 64 || (expectedTotalSize > 0 && finalStat.size !== expectedTotalSize)) {
        await fs.promises.unlink(partPath).catch(() => {});
        return res.status(500).json({ ok: false, error: 'Uploaded PDF chunk size mismatch' });
      }
      await fs.promises.rename(partPath, activeTargetPath);
      logAuditEvent({
        event: 'pdf_upload',
        actor: extractVerifiedEmailFromRequest(req) || 'admin',
        outcome: 'success',
        resource: `book_pdf/${rawId}`,
        ip,
        details: { size: finalStat.size, chunked: true, totalChunks },
      });
      return res.json({
        ok: true,
        verified: true,
        status: 'uploaded',
        fileId: rawId,
        size: finalStat.size,
        url: `/api/book-pdf/${rawId}`,
      });
    } catch {
      if (chunkIndex === totalChunks - 1) {
        await fs.promises.unlink(partPath).catch(() => {});
      }
      return res.status(500).json({ ok: false, status: 'failed', error: 'Failed to store PDF chunk on server' });
    }
  });

  // ─── Free Permanent Cloud Media Storage Pool (Archive.org + GitHub Releases + Appwrite Cloud + Mega.nz + Supabase) ─
  const cloudStorageConfigPath = path.join(runtimeDataDir, '.cloud_storage_config.json');
  interface RuntimeCloudStorageConfig {
    archiveAccessKey?: string;
    archiveSecretKey?: string;
    archiveItemPrefix?: string;
    githubToken?: string;
    githubRepo?: string;
    githubTag?: string;
    appwriteEndpoint?: string;
    appwriteProjectId?: string;
    appwriteApiKey?: string;
    appwriteBucketId?: string;
    megaEmail?: string;
    megaPassword?: string;
    supabaseUrl?: string;
    supabaseServiceKey?: string;
    supabaseBucket?: string;
    updatedAt?: string;
  }

  const readRuntimeCloudConfig = (): RuntimeCloudStorageConfig => {
    try {
      if (fs.existsSync(cloudStorageConfigPath)) {
        const parsed = JSON.parse(fs.readFileSync(cloudStorageConfigPath, 'utf-8'));
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  };

  let runtimeCloudConfigCache: RuntimeCloudStorageConfig = readRuntimeCloudConfig();
  const writeRuntimeCloudConfig = (next: RuntimeCloudStorageConfig) => {
    const dir = path.dirname(cloudStorageConfigPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${cloudStorageConfigPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpPath, cloudStorageConfigPath);
    runtimeCloudConfigCache = next;
  };

  const getSupabaseStorageConfig = () => {
    const rawUrl = (runtimeCloudConfigCache.supabaseUrl || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const url = rawUrl.replace(/\/storage\/v1(?:\/.*)?$/i, '');
    const serviceKey = (runtimeCloudConfigCache.supabaseServiceKey || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const bucket = (runtimeCloudConfigCache.supabaseBucket || process.env.SUPABASE_BUCKET || 'dar-al-tawhid-media')
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '-');
    return { enabled: Boolean(url && serviceKey), url, serviceKey, bucket };
  };

  const getGithubStorageConfig = () => {
    const token = (runtimeCloudConfigCache.githubToken || process.env.GITHUB_STORAGE_TOKEN || '').trim();
    const repo = (runtimeCloudConfigCache.githubRepo || process.env.GITHUB_STORAGE_REPO || '')
      .trim()
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/\.git$/i, '')
      .replace(/^\/+|\/+$/g, '');
    const tag = (runtimeCloudConfigCache.githubTag || process.env.GITHUB_STORAGE_TAG || 'media-assets').trim() || 'media-assets';
    const validRepo = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo);
    return { enabled: Boolean(token && validRepo), token, repo, tag };
  };

  const getArchiveStorageConfig = () => {
    const accessKey = (runtimeCloudConfigCache.archiveAccessKey || process.env.ARCHIVE_S3_ACCESS_KEY || '').trim();
    const secretKey = (runtimeCloudConfigCache.archiveSecretKey || process.env.ARCHIVE_S3_SECRET_KEY || '').trim();
    const explicitPrefix = (runtimeCloudConfigCache.archiveItemPrefix || process.env.ARCHIVE_ITEM_PREFIX || '').trim();
    const acctSuffix = accessKey ? crypto.createHash('sha256').update(accessKey).digest('hex').slice(0, 8) : '';
    const rawPrefix =
      explicitPrefix && explicitPrefix.toLowerCase() !== 'dar-al-tawhid-library'
        ? explicitPrefix
        : acctSuffix
        ? `dar-al-tawhid-${acctSuffix}`
        : 'dar-al-tawhid-library';
    const itemPrefix =
      rawPrefix
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '-')
        .slice(0, 60) || 'dar-al-tawhid-library';
    return { enabled: Boolean(accessKey && secretKey), accessKey, secretKey, itemPrefix };
  };

  const getAppwriteStorageConfig = () => {
    let endpoint = (runtimeCloudConfigCache.appwriteEndpoint || process.env.APPWRITE_ENDPOINT || 'https://cloud.appwrite.io/v1').trim().replace(/\/+$/, '');
    if (endpoint && !/^https?:\/\//i.test(endpoint)) {
      endpoint = `https://${endpoint}`;
    }
    if (endpoint && !/\/v1$/i.test(endpoint)) {
      endpoint = `${endpoint}/v1`;
    }
    const projectId = (runtimeCloudConfigCache.appwriteProjectId || process.env.APPWRITE_PROJECT_ID || '').trim();
    const apiKey = (runtimeCloudConfigCache.appwriteApiKey || process.env.APPWRITE_API_KEY || '').trim();
    const bucketId = (runtimeCloudConfigCache.appwriteBucketId || process.env.APPWRITE_BUCKET_ID || '').trim();
    return { enabled: Boolean(endpoint && projectId && apiKey && bucketId), endpoint, projectId, apiKey, bucketId };
  };

  const getMegaStorageConfig = () => {
    const email = (runtimeCloudConfigCache.megaEmail || process.env.MEGA_EMAIL || '').trim();
    const password = (runtimeCloudConfigCache.megaPassword || process.env.MEGA_PASSWORD || '').trim();
    return { enabled: Boolean(email && password), email, password };
  };

  // Automatic bridge to Render production backend when running in AI Studio / local dev without local cloud env keys
  const isRenderRuntime = Boolean(
    process.env.RENDER ||
      process.env.RENDER_SERVICE_ID ||
      process.env.RENDER_EXTERNAL_URL
  );
  const RENDER_BRIDGE_URL = (process.env.RENDER_BRIDGE_URL || 'https://dar-al-tawed.onrender.com')
    .trim()
    .replace(/\/+$/, '');

  let cachedRenderStatus: { data: any; expiresAt: number } = { data: null, expiresAt: 0 };
  const fetchRenderBridgeStatus = async (force = false): Promise<any | null> => {
    if (isRenderRuntime || !RENDER_BRIDGE_URL) return null;
    if (!force && cachedRenderStatus.data && Date.now() < cachedRenderStatus.expiresAt) {
      return cachedRenderStatus.data;
    }
    try {
      const res = await fetch(`${RENDER_BRIDGE_URL}/api/storage/status`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok) {
        cachedRenderStatus = { data: cachedRenderStatus.data, expiresAt: Date.now() + 8000 };
        return cachedRenderStatus.data;
      }
      const data: any = await res.json().catch(() => null);
      if (data?.ok && data?.providers) {
        cachedRenderStatus = { data, expiresAt: Date.now() + 60000 };
        return data;
      }
    } catch {
      cachedRenderStatus = { data: cachedRenderStatus.data, expiresAt: Date.now() + 8000 };
    }
    return cachedRenderStatus.data;
  };

  let cachedRenderSession: { token: string; expiresAt: number } = { token: '', expiresAt: 0 };
  const getRenderBridgeSessionToken = async (req?: express.Request, forceRefresh = false): Promise<string> => {
    if (isRenderRuntime || !RENDER_BRIDGE_URL) return '';
    const headerFbToken = String(req?.headers?.['x-firebase-id-token'] || '').trim();
    if (headerFbToken.length >= 32) {
      rememberAdminFirebaseToken(headerFbToken);
    }
    if (!forceRefresh && cachedRenderSession.token && Date.now() < cachedRenderSession.expiresAt) {
      return cachedRenderSession.token;
    }
    const idToken =
      (headerFbToken.length >= 32 ? headerFbToken : '') ||
      (cachedAdminFirebaseToken.token && Date.now() < cachedAdminFirebaseToken.expiresAt ? cachedAdminFirebaseToken.token : '');
    if (!idToken) return '';
    try {
      const res = await fetch(`${RENDER_BRIDGE_URL}/api/auth/exchange-firebase-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(45000),
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.ok && data?.sessionToken) {
        cachedRenderSession = {
          token: String(data.sessionToken),
          expiresAt: Date.now() + 45 * 60 * 1000,
        };
        return cachedRenderSession.token;
      }
    } catch {}
    return '';
  };

  const renderHasProvider = (remoteStatus: any, providerId: string): boolean => {
    const p = remoteStatus?.providers || {};
    if (providerId === 'archive_org') return Boolean(p.archiveOrg);
    if (providerId === 'github_releases') return Boolean(p.githubReleases);
    if (providerId === 'appwrite') return Boolean(p.appwrite);
    if (providerId === 'mega') return Boolean(p.mega);
    if (providerId === 'supabase') return Boolean(p.supabase);
    if (providerId === 'auto') {
      return Boolean(p.archiveOrg || p.githubReleases || p.appwrite || p.mega || p.supabase);
    }
    return false;
  };

  const ALLOWED_CLOUD_PROVIDERS = new Set([
    'auto',
    'archive_org',
    'github_releases',
    'appwrite',
    'mega',
    'supabase',
  ]);

  let supabaseBucketReady = false;
  const ensureSupabasePublicBucket = async () => {
    const cfg = getSupabaseStorageConfig();
    if (!cfg.enabled) throw new Error('Supabase Storage is not configured');
    if (supabaseBucketReady) return cfg;
    const createRes = await fetch(`${cfg.url}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
      },
      body: JSON.stringify({
        id: cfg.bucket,
        name: cfg.bucket,
        public: true,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (createRes.ok || createRes.status === 409) {
      supabaseBucketReady = true;
      return cfg;
    }
    const errText = await createRes.text().catch(() => '');
    if (errText.toLowerCase().includes('already exists') || errText.toLowerCase().includes('duplicate')) {
      supabaseBucketReady = true;
      return cfg;
    }
    throw new Error(`Supabase bucket error (${createRes.status}): ${errText.slice(0, 140)}`);
  };

  const sanitizeCloudMediaPath = (folderRaw: string, fileNameRaw: string) => {
    const folder = String(folderRaw || 'files').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'files';
    const rawName = String(fileNameRaw || `file_${Date.now()}`).trim();
    const extMatch = rawName.match(/(\.[a-zA-Z0-9]{1,8})$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : '';
    const base = rawName
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 64) || 'media';
    const unique = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    return `${folder}/${base}_${unique}${ext}`;
  };

  type CloudUploadSource = {
    filePath?: string;
    buffer?: Buffer;
    size: number;
    fileName: string;
    folder: string;
    contentType: string;
  };

  const readUploadSlice = async (src: CloudUploadSource, start: number, endExclusive: number): Promise<Buffer> => {
    if (src.buffer) {
      return src.buffer.subarray(start, endExclusive);
    }
    if (!src.filePath) {
      throw new Error('Missing upload source');
    }
    const len = endExclusive - start;
    const buf = Buffer.allocUnsafe(len);
    const handle = await fs.promises.open(src.filePath, 'r');
    try {
      let totalRead = 0;
      while (totalRead < len) {
        const { bytesRead } = await handle.read(buf, totalRead, len - totalRead, start + totalRead);
        if (bytesRead === 0) break;
        totalRead += bytesRead;
      }
      return totalRead === len ? buf : buf.subarray(0, totalRead);
    } finally {
      await handle.close();
    }
  };

  const buildUploadBody = (src: CloudUploadSource): any => {
    if (src.buffer) {
      return new Uint8Array(src.buffer);
    }
    if (src.filePath) {
      return Readable.toWeb(fs.createReadStream(src.filePath)) as any;
    }
    throw new Error('Missing upload body');
  };

  async function uploadToArchiveOrg(src: CloudUploadSource, timeoutMs = 15 * 60 * 1000): Promise<{ provider: 'archive_org'; url: string; resource: string }> {
    const cfg = getArchiveStorageConfig();
    if (!cfg.enabled) throw new Error('Archive.org IAS3 is not configured');

    const cleanFolder = String(src.folder || 'media').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20) || 'media';
    const ym = new Date().toISOString().slice(0, 7).replace('-', '');
    const baseItemId = `${cfg.itemPrefix}-${cleanFolder}-${ym}`.toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 80);
    const objectRel = path.basename(sanitizeCloudMediaPath(src.folder, src.fileName));
    const lowerName = src.fileName.toLowerCase();
    const mediatype =
      cleanFolder === 'books' || lowerName.endsWith('.pdf')
        ? 'texts'
        : cleanFolder === 'videos' || /\.(mp4|mov|webm|mkv|avi)$/.test(lowerName)
        ? 'movies'
        : cleanFolder === 'images' || /\.(png|jpe?g|webp|gif)$/.test(lowerName)
        ? 'image'
        : 'data';

    const tryBucketUpload = async (itemId: string) => {
      let targetUrl = `https://s3.us.archive.org/${encodeURIComponent(itemId)}/${encodeURIComponent(objectRel)}`;
      let lastStatus = 0;
      let lastErr = '';

      for (let hop = 0; hop < 4; hop++) {
        const safeOk = await resolveAndValidateExternalUrl(targetUrl);
        if (!safeOk) {
          throw new Error('Blocked unsafe Archive.org redirect target');
        }
        const parsedTarget = new URL(targetUrl);
        const isArchiveHost =
          parsedTarget.hostname === 's3.us.archive.org' ||
          parsedTarget.hostname === 'archive.org' ||
          parsedTarget.hostname.endsWith('.archive.org');
        const headers: Record<string, string> = {
          'Content-Type': src.contentType,
          'Content-Length': String(src.size),
          'x-amz-auto-make-bucket': '1',
          'x-archive-meta-mediatype': mediatype,
          'x-archive-meta-collection': 'opensource',
        };
        if (isArchiveHost) {
          headers.Authorization = `LOW ${cfg.accessKey}:${cfg.secretKey}`;
        }

        const fetchOpts: any = {
          method: 'PUT',
          headers,
          body: buildUploadBody(src),
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs),
        };
        if (!src.buffer) {
          fetchOpts.duplex = 'half';
        }

        const res = await fetch(targetUrl, fetchOpts);
        if (res.status >= 300 && res.status < 400) {
          const loc = res.headers.get('location');
          try { await res.body?.cancel(); } catch {}
          if (!loc) throw new Error(`Archive.org redirect (${res.status}) without location`);
          targetUrl = new URL(loc, targetUrl).toString();
          continue;
        }
        if (res.ok || res.status === 200 || res.status === 201 || res.status === 204) {
          try { await res.body?.cancel(); } catch {}
          const publicUrl = `https://archive.org/download/${encodeURIComponent(itemId)}/${encodeURIComponent(objectRel)}`;
          return { ok: true as const, url: publicUrl, itemId };
        }
        lastStatus = res.status;
        lastErr = (await res.text().catch(() => '')).slice(0, 180);
        break;
      }
      return { ok: false as const, status: lastStatus || 502, err: lastErr || 'Unknown error' };
    };

    const firstAttempt = await tryBucketUpload(baseItemId);
    if (firstAttempt.ok) {
      return { provider: 'archive_org', url: firstAttempt.url, resource: `archive/${firstAttempt.itemId}/${objectRel}` };
    }
    if (firstAttempt.status === 403 || firstAttempt.status === 409) {
      const uniqueBucket = `${baseItemId.slice(0, 56)}-${crypto.randomBytes(4).toString('hex')}`;
      const retryAttempt = await tryBucketUpload(uniqueBucket);
      if (retryAttempt.ok) {
        return { provider: 'archive_org', url: retryAttempt.url, resource: `archive/${retryAttempt.itemId}/${objectRel}` };
      }
      throw new Error(`Archive.org IAS3 upload failed (${retryAttempt.status}): ${retryAttempt.err}`);
    }
    throw new Error(`Archive.org IAS3 upload failed (${firstAttempt.status}): ${firstAttempt.err}`);
  }

  async function uploadToGithubReleases(
    src: CloudUploadSource,
    directStream?: Readable,
    timeoutMs = 15 * 60 * 1000
  ): Promise<{ provider: 'github_releases'; url: string; resource: string }> {
    const gh = getGithubStorageConfig();
    if (!gh.enabled) throw new Error('GitHub Releases storage is not configured');

    const ghHeaders = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${gh.token}`,
      'User-Agent': 'dar-al-tawhid-server',
    };
    let releaseId: number | null = null;
    let releaseErr = '';
    const tagRes = await fetch(`https://api.github.com/repos/${gh.repo}/releases/tags/${encodeURIComponent(gh.tag)}`, {
      headers: ghHeaders,
      signal: AbortSignal.timeout(12000),
    });
    if (tagRes.ok) {
      const rel: any = await tagRes.json();
      releaseId = rel?.id || null;
    } else if (tagRes.status === 404) {
      const createReleaseAttempt = async () =>
        fetch(`https://api.github.com/repos/${gh.repo}/releases`, {
          method: 'POST',
          headers: { ...ghHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tag_name: gh.tag,
            name: 'Media Assets Storage',
            body: 'Permanent free asset storage for books, videos, and fonts.',
            draft: false,
            prerelease: false,
          }),
          signal: AbortSignal.timeout(12000),
        });
      let createRelRes = await createReleaseAttempt();
      if (createRelRes.ok) {
        const rel: any = await createRelRes.json();
        releaseId = rel?.id || null;
      } else {
        const createJson: any = await createRelRes.json().catch(() => ({}));
        if (createRelRes.status === 422) {
          const recheckTagRes = await fetch(
            `https://api.github.com/repos/${gh.repo}/releases/tags/${encodeURIComponent(gh.tag)}`,
            { headers: ghHeaders, signal: AbortSignal.timeout(12000) }
          ).catch(() => null);
          if (recheckTagRes && recheckTagRes.ok) {
            const rel: any = await recheckTagRes.json().catch(() => null);
            releaseId = rel?.id || null;
          }
        }
        // If repository is completely empty (0 commits), create a tiny README commit first so Releases can attach a tag
        if (!releaseId && (createRelRes.status === 422 || /empty|not_found|reference/i.test(String(createJson?.message || '')))) {
          const readmeRes = await fetch(`https://api.github.com/repos/${gh.repo}/contents/README.md`, {
            method: 'PUT',
            headers: { ...ghHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: 'Initialize media storage repository',
              content: Buffer.from('# Media Storage\n\nBook and media assets storage.\n', 'utf-8').toString('base64'),
            }),
            signal: AbortSignal.timeout(12000),
          }).catch(() => null);
          if (readmeRes && readmeRes.ok) {
            createRelRes = await createReleaseAttempt();
            if (createRelRes.ok) {
              const rel: any = await createRelRes.json();
              releaseId = rel?.id || null;
            }
          }
        }
        if (!releaseId) {
          releaseErr = `HTTP ${createRelRes.status}: ${createJson?.message || 'create failed'}`;
        }
      }
    } else {
      const tagJson: any = await tagRes.json().catch(() => ({}));
      releaseErr = `HTTP ${tagRes.status}: ${tagJson?.message || 'lookup failed'}`;
    }
    if (!releaseId) {
      throw new Error(`Could not resolve or create GitHub Release target (${releaseErr || 'unknown'})`);
    }

    const assetName = path.basename(sanitizeCloudMediaPath(src.folder, src.fileName));
    const useStream = Boolean(directStream || !src.buffer);
    const body = directStream ? (Readable.toWeb(directStream) as any) : buildUploadBody(src);
    const fetchOpts: any = {
      method: 'POST',
      headers: {
        ...ghHeaders,
        'Content-Type': src.contentType,
        'Content-Length': String(src.size),
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (useStream) {
      fetchOpts.duplex = 'half';
    }

    const assetRes = await fetch(
      `https://uploads.github.com/repos/${gh.repo}/releases/${releaseId}/assets?name=${encodeURIComponent(assetName)}`,
      fetchOpts
    );
    const assetJson: any = await assetRes.json().catch(() => ({}));
    if (assetRes.ok && assetJson?.browser_download_url) {
      return {
        provider: 'github_releases',
        url: assetJson.browser_download_url,
        resource: `github/${assetName}`,
      };
    }
    throw new Error(assetJson?.message || `GitHub Releases upload failed (${assetRes.status})`);
  }

  async function uploadToAppwriteCloud(src: CloudUploadSource, chunkTimeoutMs = 120000): Promise<{ provider: 'appwrite'; url: string; resource: string }> {
    const cfg = getAppwriteStorageConfig();
    if (!cfg.enabled) throw new Error('Appwrite Cloud is not configured');

    const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB required Appwrite chunk step
    const safeFileName = path.basename(sanitizeCloudMediaPath(src.folder, src.fileName));
    const endpoint = `${cfg.endpoint}/storage/buckets/${encodeURIComponent(cfg.bucketId)}/files`;
    let uploadedFileId = '';

    const sendAppwriteChunk = async (offset: number, end: number, chunk: Buffer, includePermissions: boolean) => {
      const formData = new FormData();
      formData.append('fileId', offset === 0 ? 'unique()' : uploadedFileId);
      if (offset === 0 && includePermissions) {
        formData.append('permissions[]', 'read("any")');
      }
      formData.append('file', new Blob([new Uint8Array(chunk)], { type: src.contentType }), safeFileName);

      const headers: Record<string, string> = {
        'X-Appwrite-Project': cfg.projectId,
        'X-Appwrite-Key': cfg.apiKey,
      };
      if (src.size > CHUNK_SIZE) {
        headers['Content-Range'] = `bytes ${offset}-${end - 1}/${src.size}`;
      }
      if (offset > 0 && uploadedFileId) {
        headers['X-Appwrite-ID'] = uploadedFileId;
      }

      const upRes = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: formData,
        signal: AbortSignal.timeout(chunkTimeoutMs),
      });
      const upJson: any = await upRes.json().catch(() => ({}));
      return { upRes, upJson };
    };

    for (let offset = 0; offset < src.size; offset += CHUNK_SIZE) {
      const end = Math.min(src.size, offset + CHUNK_SIZE);
      const chunk = await readUploadSlice(src, offset, end);
      let { upRes, upJson } = await sendAppwriteChunk(offset, end, chunk, true);
      if (!upRes.ok && offset === 0 && upRes.status === 400 && /permission|file security/i.test(String(upJson?.message || ''))) {
        ({ upRes, upJson } = await sendAppwriteChunk(offset, end, chunk, false));
      }
      if (!upRes.ok) {
        throw new Error(upJson?.message || `Appwrite upload failed (${upRes.status})`);
      }
      if (upJson?.$id) {
        uploadedFileId = String(upJson.$id);
      }
    }

    if (!uploadedFileId) {
      throw new Error('Appwrite upload succeeded without returning file $id');
    }
    const publicUrl = `${cfg.endpoint}/storage/buckets/${encodeURIComponent(cfg.bucketId)}/files/${encodeURIComponent(uploadedFileId)}/view?project=${encodeURIComponent(cfg.projectId)}`;
    return { provider: 'appwrite', url: publicUrl, resource: `appwrite/${cfg.bucketId}/${uploadedFileId}` };
  }

  async function uploadToMegaNz(src: CloudUploadSource, uploadTimeoutMs = 15 * 60 * 1000): Promise<{ provider: 'mega'; url: string; resource: string }> {
    const cfg = getMegaStorageConfig();
    if (!cfg.enabled) throw new Error('Mega.nz is not configured');

    const safeFileName = path.basename(sanitizeCloudMediaPath(src.folder, src.fileName));
    const storage = new MegaStorage({
      email: cfg.email,
      password: cfg.password,
      autoload: true,
      autologin: true,
    });
    try {
      await Promise.race([
        storage.ready,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Mega.nz login timed out')), 35000)),
      ]);
      const dataStream = src.buffer ? src.buffer : fs.createReadStream(src.filePath!);
      const uploadTask = storage.upload({ name: safeFileName, size: src.size, allowUploadBuffering: true } as any, dataStream as any);
      const uploadedNode = await Promise.race([
        uploadTask.complete,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Mega.nz upload timed out')), uploadTimeoutMs)),
      ]);
      const publicUrl = await uploadedNode.link({ noKey: false });
      if (!publicUrl) {
        throw new Error('Mega.nz did not return a share link');
      }
      return { provider: 'mega', url: String(publicUrl), resource: `mega/${safeFileName}` };
    } finally {
      try {
        storage.close();
      } catch {}
    }
  }

  async function uploadToSupabaseServerSide(src: CloudUploadSource, timeoutMs = 120000): Promise<{ provider: 'supabase'; url: string; resource: string }> {
    if (src.size > 50 * 1024 * 1024) {
      throw new Error('File exceeds Supabase single-object 50 MB limit');
    }
    await ensureSupabasePublicBucket();
    const supa = getSupabaseStorageConfig();
    const objectPath = sanitizeCloudMediaPath(src.folder, src.fileName);
    const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
    const fetchOpts: any = {
      method: 'POST',
      headers: {
        apikey: supa.serviceKey,
        Authorization: `Bearer ${supa.serviceKey}`,
        'Content-Type': src.contentType,
        'Content-Length': String(src.size),
        'x-upsert': 'true',
      },
      body: buildUploadBody(src),
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (!src.buffer) {
      fetchOpts.duplex = 'half';
    }
    const upRes = await fetch(`${supa.url}/storage/v1/object/${encodeURIComponent(supa.bucket)}/${encodedPath}`, fetchOpts);
    if (!upRes.ok) {
      const errTxt = await upRes.text().catch(() => '');
      throw new Error(`Supabase upload failed (${upRes.status}): ${errTxt.slice(0, 140)}`);
    }
    const publicUrl = `${supa.url}/storage/v1/object/public/${encodeURIComponent(supa.bucket)}/${encodedPath}`;
    return { provider: 'supabase', url: publicUrl, resource: `supabase/${objectPath}` };
  }

  async function bridgeUploadToRender(
    src: CloudUploadSource,
    requestedProvider: string,
    req?: express.Request
  ): Promise<{ provider: string; url: string; resource: string }> {
    let renderToken = await getRenderBridgeSessionToken(req, false);
    if (!renderToken) {
      const err: any = new Error('يرجى تسجيل الدخول بحساب المدير عبر Google للربط التلقائي مع خادم Render.');
      err.status = 401;
      throw err;
    }

    const sendToRender = async (token: string, useStreamEndpoint: boolean) => {
      const endpoint = useStreamEndpoint
        ? `${RENDER_BRIDGE_URL}/api/upload-media-stream?folder=${encodeURIComponent(src.folder)}&fileName=${encodeURIComponent(src.fileName)}&provider=${encodeURIComponent(requestedProvider)}`
        : `${RENDER_BRIDGE_URL}/api/upload-media?folder=${encodeURIComponent(src.folder)}&fileName=${encodeURIComponent(src.fileName)}&provider=${encodeURIComponent(requestedProvider)}`;
      const headers: Record<string, string> = {
        'X-Session-Token': token,
        'Content-Type': src.contentType || 'application/octet-stream',
        'Content-Length': String(src.size),
      };
      if (useStreamEndpoint) {
        headers['X-File-Size'] = String(src.size);
      }
      const fetchOpts: any = {
        method: 'POST',
        headers,
        body: buildUploadBody(src),
        signal: AbortSignal.timeout(15 * 60 * 1000),
      };
      if (!src.buffer || useStreamEndpoint) {
        if (!src.buffer) fetchOpts.duplex = 'half';
      }
      return fetch(endpoint, fetchOpts);
    };

    const useBufferedFirst = src.size <= 90 * 1024 * 1024 && Boolean(src.buffer);
    let res = await sendToRender(renderToken, !useBufferedFirst);
    if (res.status === 401) {
      renderToken = await getRenderBridgeSessionToken(req, true);
      if (renderToken) {
        res = await sendToRender(renderToken, !useBufferedFirst);
      }
    }
    if (!res.ok && !useBufferedFirst && src.size <= 90 * 1024 * 1024) {
      res = await sendToRender(renderToken, false);
    }
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !data?.file_url) {
      const err: any = new Error(data?.error || `Render bridge upload failed (HTTP ${res.status})`);
      err.status = res.status >= 400 ? res.status : 502;
      throw err;
    }
    return {
      provider: String(data.provider || requestedProvider),
      url: String(data.file_url),
      resource: `render-bridge/${data.provider || requestedProvider}/${src.fileName}`,
    };
  }

  async function dispatchCloudUpload(
    src: CloudUploadSource,
    requestedProvider: string,
    req?: express.Request
  ): Promise<{ provider: string; url: string; resource: string }> {
    const archive = getArchiveStorageConfig();
    const gh = getGithubStorageConfig();
    const appwrite = getAppwriteStorageConfig();
    const mega = getMegaStorageConfig();
    const supa = getSupabaseStorageConfig();

    const SUPA_SAFE_SERVER_LIMIT = 48 * 1024 * 1024;
    const APPWRITE_FREE_LIMIT = 48 * 1024 * 1024;
    const isAuto = requestedProvider === 'auto';
    const fastFallbackTimeout = 45000;

    const orderedCandidates: Array<{ id: string; enabled: boolean; run: (multi: boolean) => Promise<{ provider: string; url: string; resource: string }> }> =
      !isAuto
        ? [
            { id: 'archive_org', enabled: archive.enabled, run: () => uploadToArchiveOrg(src, 15 * 60 * 1000) },
            { id: 'github_releases', enabled: gh.enabled, run: () => uploadToGithubReleases(src, undefined, 15 * 60 * 1000) },
            { id: 'appwrite', enabled: appwrite.enabled, run: () => uploadToAppwriteCloud(src, 180000) },
            { id: 'mega', enabled: mega.enabled, run: () => uploadToMegaNz(src, 15 * 60 * 1000) },
            { id: 'supabase', enabled: supa.enabled, run: () => uploadToSupabaseServerSide(src, 180000) },
          ].filter((c) => c.id === requestedProvider)
        : [
            { id: 'github_releases', enabled: gh.enabled, run: (multi) => uploadToGithubReleases(src, undefined, multi ? fastFallbackTimeout : 15 * 60 * 1000) },
            { id: 'appwrite', enabled: appwrite.enabled && src.size <= APPWRITE_FREE_LIMIT, run: (multi) => uploadToAppwriteCloud(src, multi ? 25000 : 180000) },
            { id: 'supabase', enabled: supa.enabled && src.size <= SUPA_SAFE_SERVER_LIMIT, run: (multi) => uploadToSupabaseServerSide(src, multi ? fastFallbackTimeout : 180000) },
            { id: 'archive_org', enabled: archive.enabled, run: (multi) => uploadToArchiveOrg(src, multi ? fastFallbackTimeout : 15 * 60 * 1000) },
            { id: 'mega', enabled: mega.enabled, run: (multi) => uploadToMegaNz(src, multi ? fastFallbackTimeout : 15 * 60 * 1000) },
          ];

    const active = orderedCandidates.filter((c) => c.enabled);
    if (active.length === 0) {
      if (!isRenderRuntime) {
        const remoteStatus = await fetchRenderBridgeStatus();
        if (renderHasProvider(remoteStatus, requestedProvider)) {
          return await bridgeUploadToRender(src, requestedProvider, req);
        }
      }
      const msg =
        requestedProvider !== 'auto'
          ? `Selected storage provider (${requestedProvider}) is not configured on the server.`
          : 'No free cloud media provider is configured (ARCHIVE_S3_ACCESS_KEY/SECRET_KEY, GITHUB_STORAGE_TOKEN/REPO, APPWRITE_*, MEGA_*, or SUPABASE_*).';
      const err: any = new Error(msg);
      err.status = 503;
      throw err;
    }

    const errors: string[] = [];
    const hasFallbacks = active.length > 1;
    for (const candidate of active) {
      try {
        return await candidate.run(hasFallbacks);
      } catch (err: any) {
        const reason = String(err?.message || err || 'Unknown error').slice(0, 140);
        errors.push(`${candidate.id}: ${reason}`);
        if (!isAuto) throw err;
      }
    }
    throw new Error(errors.join(' | ') || 'All configured cloud storage uploads failed');
  }

  app.get('/api/storage/status', async (_req, res) => {
    const archive = getArchiveStorageConfig();
    const gh = getGithubStorageConfig();
    const appwrite = getAppwriteStorageConfig();
    const mega = getMegaStorageConfig();
    const supa = getSupabaseStorageConfig();
    const anyMissingLocally = !(archive.enabled && gh.enabled && appwrite.enabled && mega.enabled && supa.enabled);
    const remote = !isRenderRuntime && anyMissingLocally ? await fetchRenderBridgeStatus() : null;
    const rp = remote?.providers || {};

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      providers: {
        archiveOrg: archive.enabled || Boolean(rp.archiveOrg),
        githubReleases: gh.enabled || Boolean(rp.githubReleases),
        appwrite: appwrite.enabled || Boolean(rp.appwrite),
        mega: mega.enabled || Boolean(rp.mega),
        supabase: supa.enabled || Boolean(rp.supabase),
        persistentDisk: Boolean(persistentDataRoot),
        firestoreChunks: true,
      },
      renderBridge: Boolean(remote?.ok),
      limits: {
        archiveMaxBytes: 1900 * 1024 * 1024,
        githubMaxBytes: 1900 * 1024 * 1024,
        appwriteMaxBytes: 1900 * 1024 * 1024,
        megaMaxBytes: 1900 * 1024 * 1024,
        supabaseMaxBytes: 50 * 1024 * 1024,
        supabaseMultipartMaxBytes: 500 * 1024 * 1024,
        firestoreChunkMaxBytes: 15 * 1024 * 1024,
      },
    });
  });

  // Admin-only cloud storage config inspection (returns non-secret values + secret presence flags, never raw keys)
  app.get('/api/storage/config', async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    const archive = getArchiveStorageConfig();
    const gh = getGithubStorageConfig();
    const appwrite = getAppwriteStorageConfig();
    const mega = getMegaStorageConfig();
    const supa = getSupabaseStorageConfig();
    const anyMissingLocally = !(archive.enabled && gh.enabled && appwrite.enabled && mega.enabled && supa.enabled);
    const remote = !isRenderRuntime && anyMissingLocally ? await fetchRenderBridgeStatus() : null;
    const rp = remote?.providers || {};

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      config: {
        archiveOrg: {
          enabled: archive.enabled || Boolean(rp.archiveOrg),
          hasKeys: Boolean(archive.accessKey && archive.secretKey),
          itemPrefix: archive.itemPrefix,
          fromEnv: Boolean(process.env.ARCHIVE_S3_ACCESS_KEY && process.env.ARCHIVE_S3_SECRET_KEY),
          viaRenderBridge: !archive.enabled && Boolean(rp.archiveOrg),
        },
        githubReleases: {
          enabled: gh.enabled || Boolean(rp.githubReleases),
          hasToken: Boolean(gh.token),
          repo: gh.repo,
          tag: gh.tag,
          fromEnv: Boolean(process.env.GITHUB_STORAGE_TOKEN && process.env.GITHUB_STORAGE_REPO),
          viaRenderBridge: !gh.enabled && Boolean(rp.githubReleases),
        },
        appwrite: {
          enabled: appwrite.enabled || Boolean(rp.appwrite),
          hasKey: Boolean(appwrite.apiKey),
          endpoint: appwrite.endpoint,
          projectId: appwrite.projectId,
          bucketId: appwrite.bucketId,
          fromEnv: Boolean(process.env.APPWRITE_PROJECT_ID && process.env.APPWRITE_API_KEY && process.env.APPWRITE_BUCKET_ID),
          viaRenderBridge: !appwrite.enabled && Boolean(rp.appwrite),
        },
        mega: {
          enabled: mega.enabled || Boolean(rp.mega),
          email: mega.email,
          hasPassword: Boolean(mega.password),
          fromEnv: Boolean(process.env.MEGA_EMAIL && process.env.MEGA_PASSWORD),
          viaRenderBridge: !mega.enabled && Boolean(rp.mega),
        },
        supabase: {
          enabled: supa.enabled || Boolean(rp.supabase),
          url: supa.url,
          bucket: supa.bucket,
          hasKey: Boolean(supa.serviceKey),
          fromEnv: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
          viaRenderBridge: !supa.enabled && Boolean(rp.supabase),
        },
      },
    });
  });

  app.post('/api/storage/config', (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    const provider = String(req.body?.provider || '').trim().toLowerCase();
    const clear = Boolean(req.body?.clear);
    const fields = req.body?.fields && typeof req.body.fields === 'object' ? req.body.fields : {};
    if (!['archive_org', 'github_releases', 'appwrite', 'mega', 'supabase'].includes(provider)) {
      return res.status(400).json({ ok: false, error: 'Invalid cloud storage provider.' });
    }
    const next: RuntimeCloudStorageConfig = { ...runtimeCloudConfigCache, updatedAt: new Date().toISOString() };
    const cleanStr = (v: any, max = 512) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

    if (provider === 'archive_org') {
      if (clear) {
        delete next.archiveAccessKey;
        delete next.archiveSecretKey;
        delete next.archiveItemPrefix;
      } else {
        const ak = cleanStr(fields.accessKey, 256);
        const sk = cleanStr(fields.secretKey, 256);
        const prefix = cleanStr(fields.itemPrefix, 80);
        if (ak) next.archiveAccessKey = ak;
        if (sk) next.archiveSecretKey = sk;
        if (prefix) next.archiveItemPrefix = prefix;
        else if (!ak && !next.archiveAccessKey) {
          return res.status(400).json({ ok: false, error: 'أدخل Access Key و Secret Key لحساب Archive.org' });
        }
      }
    } else if (provider === 'github_releases') {
      if (clear) {
        delete next.githubToken;
        delete next.githubRepo;
        delete next.githubTag;
      } else {
        const token = cleanStr(fields.token, 512);
        const repo = cleanStr(fields.repo, 200).replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
        const tag = cleanStr(fields.tag, 80);
        if (repo && !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)) {
          return res.status(400).json({ ok: false, error: 'صيغة المستودع غير صحيحة — اكتبها هكذا: username/repo' });
        }
        if (token) next.githubToken = token;
        if (repo) next.githubRepo = repo;
        if (tag) next.githubTag = tag;
      }
    } else if (provider === 'appwrite') {
      if (clear) {
        delete next.appwriteEndpoint;
        delete next.appwriteProjectId;
        delete next.appwriteApiKey;
        delete next.appwriteBucketId;
      } else {
        const ep = cleanStr(fields.endpoint, 256);
        const pid = cleanStr(fields.projectId, 128);
        const key = cleanStr(fields.apiKey, 512);
        const bid = cleanStr(fields.bucketId, 128);
        if (ep) next.appwriteEndpoint = ep;
        if (pid) next.appwriteProjectId = pid;
        if (key) next.appwriteApiKey = key;
        if (bid) next.appwriteBucketId = bid;
      }
    } else if (provider === 'mega') {
      if (clear) {
        delete next.megaEmail;
        delete next.megaPassword;
      } else {
        const em = cleanStr(fields.email, 256);
        const pw = cleanStr(fields.password, 256);
        if (em) next.megaEmail = em;
        if (pw) next.megaPassword = pw;
      }
    } else if (provider === 'supabase') {
      if (clear) {
        delete next.supabaseUrl;
        delete next.supabaseServiceKey;
        delete next.supabaseBucket;
      } else {
        const url = cleanStr(fields.url, 256).replace(/\/+$/, '');
        const key = cleanStr(fields.serviceKey, 1024);
        const bucket = cleanStr(fields.bucket, 100);
        if (url && !/^https:\/\/[a-z0-9.-]+/i.test(url)) {
          return res.status(400).json({ ok: false, error: 'رابط Supabase غير صالح (يجب أن يبدأ بـ https://)' });
        }
        if (url) next.supabaseUrl = url;
        if (key) next.supabaseServiceKey = key;
        if (bucket) next.supabaseBucket = bucket;
      }
      supabaseBucketReady = false;
    }

    try {
      writeRuntimeCloudConfig(next);
      logAuditEvent({
        event: 'cloud_storage_config_update',
        actor: extractVerifiedEmailFromRequest(req) || 'admin',
        outcome: 'success',
        resource: provider,
        ip,
        details: { clear },
      });
      const archive = getArchiveStorageConfig();
      const gh = getGithubStorageConfig();
      const appwrite = getAppwriteStorageConfig();
      const mega = getMegaStorageConfig();
      const supa = getSupabaseStorageConfig();
      return res.json({
        ok: true,
        providers: {
          archiveOrg: archive.enabled,
          githubReleases: gh.enabled,
          appwrite: appwrite.enabled,
          mega: mega.enabled,
          supabase: supa.enabled,
          persistentDisk: Boolean(persistentDataRoot),
          firestoreChunks: true,
        },
      });
    } catch (e: any) {
      return res.status(500).json({ ok: false, error: e?.message || 'Failed to save cloud storage config' });
    }
  });

  app.post('/api/storage/test', async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    const provider = String(req.body?.provider || '').trim().toLowerCase();
    const isLocallyEnabled =
      (provider === 'archive_org' && getArchiveStorageConfig().enabled) ||
      (provider === 'github_releases' && getGithubStorageConfig().enabled) ||
      (provider === 'appwrite' && getAppwriteStorageConfig().enabled) ||
      (provider === 'mega' && getMegaStorageConfig().enabled) ||
      (provider === 'supabase' && getSupabaseStorageConfig().enabled);

    if (!isLocallyEnabled && !isRenderRuntime) {
      const remoteStatus = await fetchRenderBridgeStatus(true);
      if (renderHasProvider(remoteStatus, provider)) {
        const renderToken = await getRenderBridgeSessionToken(req, false);
        if (renderToken) {
          try {
            const remoteTestRes = await fetch(`${RENDER_BRIDGE_URL}/api/storage/test`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Session-Token': renderToken,
              },
              body: JSON.stringify({ provider }),
              signal: AbortSignal.timeout(25000),
            });
            if (remoteTestRes.status !== 404) {
              const j: any = await remoteTestRes.json().catch(() => ({}));
              return res.status(remoteTestRes.status).json(j);
            }
          } catch {}
        }
        return res.json({
          ok: true,
          message: 'مفاتيح هذا الخادم مربوطة ومفعّلة على خادم Render الرئيسي ✓',
        });
      }
    }

    try {
      if (provider === 'archive_org') {
        const cfg = getArchiveStorageConfig();
        if (!cfg.enabled) return res.status(400).json({ ok: false, error: 'Archive.org غير مربوط بعد' });
        const r = await fetch('https://s3.us.archive.org/', {
          method: 'GET',
          headers: { Authorization: `LOW ${cfg.accessKey}:${cfg.secretKey}` },
          signal: AbortSignal.timeout(12000),
        });
        if (!r.ok && r.status === 403) {
          return res.status(400).json({ ok: false, error: 'مفاتيح Archive.org غير صحيحة (403)' });
        }
        if (!r.ok && r.status >= 400) {
          return res.status(400).json({ ok: false, error: `تعذر التحقق من Archive.org (HTTP ${r.status})` });
        }
        return res.json({ ok: true, message: 'تم الاتصال بـ Archive.org بنجاح ✓' });
      }
      if (provider === 'github_releases') {
        const gh = getGithubStorageConfig();
        if (!gh.enabled) return res.status(400).json({ ok: false, error: 'GitHub Releases غير مربوط بعد' });
        const r = await fetch(`https://api.github.com/repos/${gh.repo}`, {
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${gh.token}`,
            'User-Agent': 'dar-al-tawhid-server',
          },
          signal: AbortSignal.timeout(12000),
        });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok) {
          return res.status(400).json({ ok: false, error: j?.message || `فشل التحقق من GitHub (HTTP ${r.status})` });
        }
        if (j?.permissions && j.permissions.push === false) {
          return res.status(400).json({ ok: false, error: 'الـ Token لا يملك صلاحية الكتابة (Contents/Repo) على المستودع' });
        }
        return res.json({ ok: true, message: `تم الاتصال بمستودع ${gh.repo} بنجاح ✓` });
      }
      if (provider === 'appwrite') {
        const cfg = getAppwriteStorageConfig();
        if (!cfg.enabled) return res.status(400).json({ ok: false, error: 'Appwrite غير مربوط بعد' });
        const r = await fetch(`${cfg.endpoint}/storage/buckets/${encodeURIComponent(cfg.bucketId)}`, {
          headers: {
            'X-Appwrite-Project': cfg.projectId,
            'X-Appwrite-Key': cfg.apiKey,
          },
          signal: AbortSignal.timeout(12000),
        });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok) {
          return res.status(400).json({ ok: false, error: j?.message || `فشل التحقق من Appwrite (HTTP ${r.status})` });
        }
        return res.json({ ok: true, message: `تم الاتصال بحاوية Appwrite (${j?.name || cfg.bucketId}) بنجاح ✓` });
      }
      if (provider === 'mega') {
        const cfg = getMegaStorageConfig();
        if (!cfg.enabled) return res.status(400).json({ ok: false, error: 'Mega.nz غير مربوط بعد' });
        const storage = new MegaStorage({ email: cfg.email, password: cfg.password, autoload: false, autologin: true });
        try {
          await Promise.race([
            storage.ready,
            new Promise((_, reject) => setTimeout(() => reject(new Error('انتهت مهلة تسجيل الدخول إلى Mega.nz')), 25000)),
          ]);
        } finally {
          try { storage.close(); } catch {}
        }
        return res.json({ ok: true, message: 'تم تسجيل الدخول إلى Mega.nz بنجاح ✓' });
      }
      if (provider === 'supabase') {
        await ensureSupabasePublicBucket();
        return res.json({ ok: true, message: 'تم الاتصال بـ Supabase Storage وتجهيز الحاوية بنجاح ✓' });
      }
      return res.status(400).json({ ok: false, error: 'مزود غير معروف' });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'فشل اختبار الاتصال بالمزود' });
    }
  });

  // Returns a direct browser-to-Supabase signed upload URL so large PDFs/Videos upload with 0 Render RAM usage
  app.post('/api/storage/signed-upload-url', async (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    const supa = getSupabaseStorageConfig();
    if (!supa.enabled) {
      if (!isRenderRuntime) {
        const remoteStatus = await fetchRenderBridgeStatus();
        if (renderHasProvider(remoteStatus, 'supabase')) {
          let renderToken = await getRenderBridgeSessionToken(req, false);
          if (!renderToken) {
            return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول بحساب المدير عبر Google للربط مع خادم Render.' });
          }
          const callRemoteSign = (tok: string) =>
            fetch(`${RENDER_BRIDGE_URL}/api/storage/signed-upload-url`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Session-Token': tok,
              },
              body: JSON.stringify(req.body || {}),
              signal: AbortSignal.timeout(45000),
            });
          let rRes = await callRemoteSign(renderToken);
          if (rRes.status === 401) {
            renderToken = await getRenderBridgeSessionToken(req, true);
            if (renderToken) rRes = await callRemoteSign(renderToken);
          }
          const rJson: any = await rRes.json().catch(() => ({}));
          return res.status(rRes.status).json(rJson);
        }
      }
      return res.status(404).json({ ok: false, error: 'Supabase Storage is not configured on the server.' });
    }
    try {
      await ensureSupabasePublicBucket();
      const folder = String(req.body?.folder || 'media');
      const fileName = String(req.body?.fileName || `asset_${Date.now()}`);
      const objectPath = sanitizeCloudMediaPath(folder, fileName);

      const signEndpoint = `${supa.url}/storage/v1/object/upload/sign/${encodeURIComponent(supa.bucket)}/${objectPath
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`;
      const signRes = await fetch(signEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supa.serviceKey,
          Authorization: `Bearer ${supa.serviceKey}`,
          'x-upsert': 'true',
        },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(10000),
      });
      const signData: any = await signRes.json().catch(() => ({}));
      if (!signRes.ok || !signData?.url) {
        return res.status(502).json({
          ok: false,
          error: signData?.message || signData?.error || `Supabase signed URL failed (${signRes.status})`,
        });
      }
      const rawSigned = String(signData.url);
      const signedUrl = rawSigned.startsWith('http')
        ? rawSigned
        : rawSigned.startsWith('/storage/v1')
        ? `${supa.url}${rawSigned}`
        : `${supa.url}/storage/v1${rawSigned.startsWith('/') ? '' : '/'}${rawSigned}`;
      const publicUrl = `${supa.url}/storage/v1/object/public/${encodeURIComponent(supa.bucket)}/${objectPath
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`;
      logAuditEvent({ event: 'cloud_signed_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'success', resource: objectPath, ip });
      return res.json({
        ok: true,
        provider: 'supabase',
        signedUrl,
        token: signData.token || '',
        path: objectPath,
        publicUrl,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to prepare cloud upload URL' });
    }
  });

  // Server-proxied buffered media upload (<= 100 MB) routing across Archive.org / GitHub / Appwrite / Supabase / Mega
  app.post('/api/upload-media', express.raw({ type: '*/*', limit: '105mb' }), async (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required to upload media.' });
    }
    const requestedProvider = String(req.query.provider || 'auto').trim().toLowerCase();
    if (!ALLOWED_CLOUD_PROVIDERS.has(requestedProvider)) {
      return res.status(400).json({ ok: false, error: 'Invalid cloud storage provider.' });
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || []);
    if (buf.length === 0) {
      return res.status(400).json({ ok: false, error: 'Empty upload payload.' });
    }
    const fileName = String(req.query.fileName || `upload_${Date.now()}.bin`);
    const folder = String(req.query.folder || 'media');
    const contentType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim();

    try {
      const uploaded = await dispatchCloudUpload(
        { buffer: buf, size: buf.length, fileName, folder, contentType },
        requestedProvider,
        req
      );
      logAuditEvent({
        event: 'cloud_media_upload',
        actor: extractVerifiedEmailFromRequest(req) || 'admin',
        outcome: 'success',
        resource: uploaded.resource,
        ip,
        details: { size: buf.length, provider: uploaded.provider },
      });
      return res.json({
        ok: true,
        provider: uploaded.provider,
        file_url: uploaded.url,
        url: uploaded.url,
        size: buf.length,
      });
    } catch (err: any) {
      return res.status(err?.status || 502).json({
        ok: false,
        error: err?.message || 'Cloud media upload failed',
      });
    }
  });

  // Streaming upload endpoint for massive books/videos (>50MB to 1.9GB) across Archive.org / GitHub Releases / Appwrite / Mega
  app.post('/api/upload-media-stream', async (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required to upload large media.' });
    }
    const requestedProvider = String(req.query.provider || 'auto').trim().toLowerCase();
    if (!ALLOWED_CLOUD_PROVIDERS.has(requestedProvider)) {
      return res.status(400).json({ ok: false, error: 'Invalid cloud storage provider.' });
    }
    const contentLength = Number(req.headers['x-file-size'] || req.headers['content-length'] || 0);
    if (!Number.isFinite(contentLength) || contentLength <= 0 || contentLength > 1900 * 1024 * 1024) {
      return res.status(400).json({ ok: false, error: 'Valid Content-Length / X-File-Size (<= 1.9 GB) is required for streaming upload.' });
    }
    const fileName = String(req.query.fileName || `upload_${Date.now()}.bin`);
    const folder = String(req.query.folder || 'media');
    const contentType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim();

    const gh = getGithubStorageConfig();

    const canZeroRamGithubDirect =
      gh.enabled && requestedProvider === 'github_releases';

    if (canZeroRamGithubDirect) {
      try {
        const uploaded = await uploadToGithubReleases(
          { size: contentLength, fileName, folder, contentType },
          req
        );
        logAuditEvent({
          event: 'cloud_media_stream_upload',
          actor: extractVerifiedEmailFromRequest(req) || 'admin',
          outcome: 'success',
          resource: uploaded.resource,
          ip,
          details: { size: contentLength, provider: uploaded.provider },
        });
        return res.json({
          ok: true,
          provider: uploaded.provider,
          file_url: uploaded.url,
          url: uploaded.url,
          size: contentLength,
        });
      } catch (err: any) {
        return res.status(502).json({ ok: false, error: err?.message || 'GitHub Releases streaming upload failed' });
      }
    }

    const tmpUploadPath = path.join('/tmp', `dar_cloud_upload_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.tmp`);
    try {
      let receivedBytes = 0;
      const maxAllowed = 1900 * 1024 * 1024;
      await new Promise<void>((resolve, reject) => {
        const ws = fs.createWriteStream(tmpUploadPath);
        req.on('data', (chunk: Buffer) => {
          receivedBytes += chunk.length;
          if (receivedBytes > maxAllowed) {
            req.destroy(new Error('Upload exceeds 1.9 GB limit'));
            ws.destroy();
          }
        });
        ws.on('finish', resolve);
        ws.on('error', reject);
        req.on('error', reject);
        req.pipe(ws);
      });

      if (receivedBytes === 0) {
        return res.status(400).json({ ok: false, error: 'Empty upload stream.' });
      }

      const uploaded = await dispatchCloudUpload(
        { filePath: tmpUploadPath, size: receivedBytes, fileName, folder, contentType },
        requestedProvider,
        req
      );
      logAuditEvent({
        event: 'cloud_media_stream_upload',
        actor: extractVerifiedEmailFromRequest(req) || 'admin',
        outcome: 'success',
        resource: uploaded.resource,
        ip,
        details: { size: receivedBytes, provider: uploaded.provider },
      });
      return res.json({
        ok: true,
        provider: uploaded.provider,
        file_url: uploaded.url,
        url: uploaded.url,
        size: receivedBytes,
      });
    } catch (err: any) {
      return res.status(err?.status || 500).json({
        ok: false,
        error: err?.message || 'Streaming cloud upload failed',
      });
    } finally {
      await fs.promises.unlink(tmpUploadPath).catch(() => {});
    }
  });

  // Chunked cloud media upload (8 MB chunks, <= 1.9 GB total) to bypass reverse-proxy body limits (32 MB Cloud Run / 100 MB Cloudflare)
  app.post('/api/upload-media-chunk', express.raw({ type: '*/*', limit: '12mb' }), async (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required to upload large media.' });
    }
    const requestedProvider = String(req.query.provider || 'auto').trim().toLowerCase();
    if (!ALLOWED_CLOUD_PROVIDERS.has(requestedProvider)) {
      return res.status(400).json({ ok: false, error: 'Invalid cloud storage provider.' });
    }
    const uploadId = String(req.query.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const chunkIndex = Number(req.query.chunkIndex);
    const totalChunks = Number(req.query.totalChunks);
    const expectedTotalSize = Number(req.query.totalSize || 0);
    if (
      !uploadId ||
      !Number.isInteger(chunkIndex) ||
      !Number.isInteger(totalChunks) ||
      totalChunks < 1 ||
      totalChunks > 512 ||
      chunkIndex < 0 ||
      chunkIndex >= totalChunks ||
      expectedTotalSize <= 0 ||
      expectedTotalSize > 1900 * 1024 * 1024
    ) {
      return res.status(400).json({ ok: false, error: 'Invalid chunked cloud upload parameters.' });
    }
    const chunkBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || []);
    if (chunkBuf.length === 0) {
      return res.status(400).json({ ok: false, error: 'Empty upload chunk.' });
    }

    const fileName = String(req.query.fileName || `upload_${Date.now()}.bin`);
    const folder = String(req.query.folder || 'media');
    const contentType = String(req.query.mimeType || 'application/octet-stream').split(';')[0].trim();
    const partPath = path.join('/tmp', `dar_cloud_chunk_${uploadId}.part`);

    try {
      if (chunkIndex === 0) {
        await fs.promises.writeFile(partPath, chunkBuf);
      } else {
        if (!fs.existsSync(partPath)) {
          return res.status(409).json({ ok: false, error: 'Missing initial upload chunk; please retry.' });
        }
        await fs.promises.appendFile(partPath, chunkBuf);
      }

      if (chunkIndex < totalChunks - 1) {
        return res.json({ ok: true, partial: true, chunkIndex, totalChunks });
      }

      const finalStat = await fs.promises.stat(partPath);
      if (finalStat.size !== expectedTotalSize) {
        await fs.promises.unlink(partPath).catch(() => {});
        return res.status(500).json({ ok: false, error: 'Chunked cloud upload size mismatch.' });
      }

      const uploaded = await dispatchCloudUpload(
        { filePath: partPath, size: finalStat.size, fileName, folder, contentType },
        requestedProvider,
        req
      );
      logAuditEvent({
        event: 'cloud_media_stream_upload',
        actor: extractVerifiedEmailFromRequest(req) || 'admin',
        outcome: 'success',
        resource: uploaded.resource,
        ip,
        details: { size: finalStat.size, provider: uploaded.provider, chunked: true, totalChunks },
      });
      await fs.promises.unlink(partPath).catch(() => {});
      return res.json({
        ok: true,
        provider: uploaded.provider,
        file_url: uploaded.url,
        url: uploaded.url,
        size: finalStat.size,
      });
    } catch (err: any) {
      if (chunkIndex === totalChunks - 1) {
        await fs.promises.unlink(partPath).catch(() => {});
      }
      return res.status(err?.status || 500).json({
        ok: false,
        error: err?.message || 'Chunked cloud upload failed',
      });
    }
  });

  // Streaming HTTP 206 Range Proxy for Multipart Cloud Manifests (.darmanifest.json)
  // Allows >50MB-500MB books/videos split into 40MB Supabase parts to stream incrementally with <1MB Render RAM
  const multipartManifestCache = new Map<string, { expiresAt: number; manifest: { contentType: string; totalSize: number; parts: Array<{ url: string; size: number; start: number; end: number }> } }>();
  async function loadMultipartManifest(manifestUrl: string) {
    if (!manifestUrl || !isSafeExternalUrl(manifestUrl)) {
      throw new Error('Invalid multipart manifest URL');
    }
    if (!isAllowedVideoStreamUrl(manifestUrl) && !isAllowedImageProxyHost(manifestUrl)) {
      throw new Error('Multipart manifest host is not allowed');
    }
    const cached = multipartManifestCache.get(manifestUrl);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.manifest;
    }
    const res = await fetchSafeExternal(manifestUrl, { headers: { Accept: 'application/json' } }, 2, 15000);
    if (!res.ok) {
      throw new Error(`Failed to fetch multipart manifest (${res.status})`);
    }
    const raw: any = await res.json();
    if (!raw || !Array.isArray(raw.parts) || raw.parts.length === 0) {
      throw new Error('Malformed multipart manifest');
    }
    let cursor = 0;
    const parts: Array<{ url: string; size: number; start: number; end: number }> = [];
    for (const p of raw.parts) {
      const partUrl = String(p?.url || '').trim();
      const partSize = Number(p?.size || 0);
      if (!partUrl || !Number.isFinite(partSize) || partSize <= 0 || !isSafeExternalUrl(partUrl)) {
        throw new Error('Invalid multipart part entry');
      }
      if (!isAllowedVideoStreamUrl(partUrl) && !isAllowedImageProxyHost(partUrl)) {
        throw new Error('Multipart part host is not allowed');
      }
      parts.push({
        url: partUrl,
        size: partSize,
        start: cursor,
        end: cursor + partSize - 1,
      });
      cursor += partSize;
    }
    const manifest = {
      contentType: String(raw.contentType || 'application/pdf').split(';')[0].trim() || 'application/pdf',
      totalSize: cursor,
      parts,
    };
    if (multipartManifestCache.size >= 60) {
      const oldestKey = multipartManifestCache.keys().next().value;
      if (oldestKey) multipartManifestCache.delete(oldestKey);
    }
    multipartManifestCache.set(manifestUrl, { expiresAt: Date.now() + 10 * 60 * 1000, manifest });
    return manifest;
  }

  app.head('/api/multipart-media', async (req, res) => {
    const manifestUrl = String(req.query.m || '').trim();
    try {
      const manifest = await loadMultipartManifest(manifestUrl);
      res.setHeader('Content-Type', manifest.contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', String(manifest.totalSize));
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).end();
    } catch (err: any) {
      return res.status(400).send(err?.message || 'Invalid multipart manifest');
    }
  });

  app.get('/api/multipart-media', async (req, res) => {
    if (!checkProxyRateLimit(getClientIp(req), 180)) {
      return res.status(429).send('Too many multipart media requests');
    }
    const manifestUrl = String(req.query.m || '').trim();
    try {
      const manifest = await loadMultipartManifest(manifestUrl);
      const totalSize = manifest.totalSize;
      if (totalSize <= 0) {
        return res.status(404).send('Empty multipart asset');
      }

      const rangeHeader = req.headers.range;
      let start = 0;
      let end = totalSize - 1;
      let isPartial = false;

      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
        if (!match) {
          return res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        }
        start = match[1] ? parseInt(match[1], 10) : 0;
        end = match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
        if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start > end || start >= totalSize) {
          return res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        }
        isPartial = true;
      }

      res.status(isPartial ? 206 : 200);
      res.setHeader('Content-Type', manifest.contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', String(end - start + 1));
      res.setHeader('Cache-Control', 'public, max-age=86400');
      if (isPartial) {
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      }

      let aborted = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          aborted = true;
        }
      });

      const overlappingParts = manifest.parts.filter((p) => p.end >= start && p.start <= end);
      for (const part of overlappingParts) {
        if (aborted) break;
        const localStart = Math.max(0, start - part.start);
        const localEnd = Math.min(part.size - 1, end - part.start);
        const upstream = await fetchSafeExternal(
          part.url,
          { headers: { Range: `bytes=${localStart}-${localEnd}` } },
          2,
          30000
        );
        if (!upstream.ok && upstream.status !== 206) {
          throw new Error(`Part fetch failed (${upstream.status})`);
        }
        if (!upstream.body) {
          const buf = Buffer.from(await upstream.arrayBuffer());
          if (!aborted) res.write(buf);
          continue;
        }
        const reader = upstream.body.getReader();
        while (!aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            if (!res.write(Buffer.from(value))) {
              await new Promise<void>((resolve) => {
                const cleanup = () => {
                  res.off('drain', onDrain);
                  res.off('close', onClose);
                };
                const onDrain = () => { cleanup(); resolve(); };
                const onClose = () => { cleanup(); resolve(); };
                res.once('drain', onDrain);
                res.once('close', onClose);
              });
            }
          }
        }
      }
      return res.end();
    } catch (err: any) {
      if (!res.headersSent) {
        return res.status(502).send(err?.message || 'Multipart streaming error');
      }
      return res.end();
    }
  });

  app.delete('/api/book-pdf/:fileId', (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      logAuditEvent({ event: 'pdf_delete', actor: extractVerifiedEmailFromRequest(req) || 'anonymous', outcome: 'denied', resource: 'book_pdf', ip });
      return res.status(401).json({ ok: false, error: 'Admin authentication required to delete books.' });
    }
    try {
      const rawId = String(req.params.fileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!rawId) return res.status(400).json({ ok: false, error: 'Invalid fileId' });
      let removed = false;
      for (const dir of [PRIMARY_BOOKS_STORAGE_DIR, FALLBACK_BOOKS_STORAGE_DIR]) {
        const p = resolveSafePdfPath(dir, rawId);
        if (p && fs.existsSync(p)) {
          try {
            fs.unlinkSync(p);
            removed = true;
          } catch {}
        }
      }
      logAuditEvent({ event: 'pdf_delete', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'success', resource: `book_pdf/${rawId}`, ip, details: { removed } });
      return res.json({ ok: true, fileId: rawId, removed });
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to delete PDF' });
    }
  });

  app.head('/api/book-pdf/:fileId', (req, res) => {
    try {
      const primaryPath = resolveSafePdfPath(PRIMARY_BOOKS_STORAGE_DIR, String(req.params.fileId || ''));
      const fallbackPath = resolveSafePdfPath(FALLBACK_BOOKS_STORAGE_DIR, String(req.params.fileId || ''));
      if (!primaryPath && !fallbackPath) return res.status(400).end();
      const targetPath =
        primaryPath && fs.existsSync(primaryPath)
          ? primaryPath
          : fallbackPath && fs.existsSync(fallbackPath)
          ? fallbackPath
          : '';
      if (!targetPath) return res.status(404).end();
      const stat = fs.statSync(targetPath);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('Accept-Ranges', 'bytes');
      return res.status(200).end();
    } catch {
      return res.status(500).end();
    }
  });

  app.get('/api/book-pdf/:fileId', (req, res) => {
    try {
      const rawId = String(req.params.fileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const queryTitle = String(req.query.title || '')
        .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
        .replace(/\.pdf$/i, '')
        .trim();
      const primaryPath = resolveSafePdfPath(PRIMARY_BOOKS_STORAGE_DIR, rawId);
      const fallbackPath = resolveSafePdfPath(FALLBACK_BOOKS_STORAGE_DIR, rawId);
      if (!rawId || (!primaryPath && !fallbackPath)) return res.status(400).json({ error: 'Invalid fileId' });
      let targetPath =
        primaryPath && fs.existsSync(primaryPath)
          ? primaryPath
          : fallbackPath && fs.existsSync(fallbackPath)
          ? fallbackPath
          : '';

      // If exact fileId is not found on disk, check if any book in liveCatalogCache has a matching title or if another stored PDF exists
      if (!targetPath) {
        try {
          const allStored = fs.existsSync(PRIMARY_BOOKS_STORAGE_DIR)
            ? fs.readdirSync(PRIMARY_BOOKS_STORAGE_DIR).filter((f) => f.endsWith('.pdf'))
            : [];
          const books = Array.isArray(liveCatalogCache.collections?.books)
            ? liveCatalogCache.collections.books
            : [];
          const requestedBook = books.find((b: any) => String(b?.pdf_url || '').includes(rawId));
          const normTitle =
            queryTitle ||
            String(requestedBook?.title || '')
              .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
              .replace(/\.pdf$/i, '')
              .trim();

          if (normTitle && allStored.length > 0) {
            const sibling = books.find((b: any) => {
              const bTitle = String(b?.title || '')
                .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
                .replace(/\.pdf$/i, '')
                .trim();
              if (bTitle !== normTitle) return false;
              const sibId = String(b?.pdf_url || '').replace('firestore://book_files/', '').trim();
              const sibPath = resolveSafePdfPath(PRIMARY_BOOKS_STORAGE_DIR, sibId);
              return Boolean(sibPath && fs.existsSync(sibPath));
            });
            if (sibling) {
              const sibId = String(sibling.pdf_url).replace('firestore://book_files/', '').trim();
              const sibPath = resolveSafePdfPath(PRIMARY_BOOKS_STORAGE_DIR, sibId);
              if (sibPath) targetPath = sibPath;
            }
          }
        } catch {}
      }

      if (!targetPath) {
        return res.status(404).json({ error: 'PDF file not found on local server disk' });
      }
      const stat = fs.statSync(targetPath);
      const fileSize = stat.size;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=86400');

      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
        if (match) {
          const start = match[1] ? parseInt(match[1], 10) : 0;
          const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
          if (!Number.isNaN(start) && !Number.isNaN(end) && start >= 0 && start <= end && start < fileSize) {
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
            res.setHeader('Content-Length', String(end - start + 1));
            const rangeStream = fs.createReadStream(targetPath, { start, end });
            rangeStream.on('error', () => {
              if (!res.headersSent) res.status(404).end();
              else res.end();
            });
            return rangeStream.pipe(res);
          }
        }
      }

      res.setHeader('Content-Length', String(fileSize));
      const fullStream = fs.createReadStream(targetPath);
      fullStream.on('error', () => {
        if (!res.headersSent) res.status(404).end();
        else res.end();
      });
      return fullStream.pipe(res);
    } catch {
      return res.status(500).json({ error: 'Failed to read PDF' });
    }
  });

  // API endpoint to proxy image download for automatic logo upload/storage
  const MAX_PROXY_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB cap
  app.get('/api/proxy-image', async (req, res) => {
    if (!checkProxyRateLimit(getClientIp(req), 60)) {
      return res.status(429).send('Too many image proxy requests');
    }
    const imageUrl = (req.query.url as string || '').trim();
    if (!imageUrl || !isSafeExternalUrl(imageUrl)) {
      return res.status(400).send('Valid external Image URL is required');
    }
    if (!isAllowedImageProxyHost(imageUrl) && !isAdminRequest(req)) {
      return res.status(403).send('Image proxy host is not in the allowed media domain list');
    }
    try {
      const response = await fetchSafeExternal(
        imageUrl,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Referer': 'https://www.youtube.com/',
          },
        },
        2
      );
      if (!response.ok) {
        return res.status(response.status).send('Failed to fetch image');
      }
      const contentType = (response.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
      const SAFE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/x-icon', 'image/vnd.microsoft.icon']);
      if (!SAFE_IMAGE_TYPES.has(contentType)) {
        return res.status(400).send('Invalid or unsupported image content type');
      }
      const contentLen = Number(response.headers.get('content-length') || '0');
      if (contentLen > MAX_PROXY_IMAGE_BYTES) {
        return res.status(413).send('Image exceeds 5 MB limit');
      }
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      if (response.body) {
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            totalBytes += value.byteLength;
            if (totalBytes > MAX_PROXY_IMAGE_BYTES) {
              try { await reader.cancel(); } catch {}
              return res.status(413).send('Image exceeds 5 MB limit');
            }
            chunks.push(Buffer.from(value));
          }
        }
      } else {
        const buf = Buffer.from(await response.arrayBuffer());
        if (buf.length > MAX_PROXY_IMAGE_BYTES) {
          return res.status(413).send('Image exceeds 5 MB limit');
        }
        chunks.push(buf);
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(Buffer.concat(chunks));
    } catch (err: any) {
      console.error('Image proxy error:', err?.message);
      return res.status(500).send('Error proxying image');
    }
  });

  // Streaming PDF proxy for Google Drive / Archive.org / Dropbox / OneDrive / any safe external PDF URL
  const MAX_PROXY_PDF_BYTES = 500 * 1024 * 1024;
  const resolvedDrivePdfCache = new Map<string, { url: string; cookie?: string; expiresAt: number }>();

  function isGoogleDriveUrl(rawUrl: string): boolean {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return (
        host === 'drive.google.com' ||
        host === 'docs.google.com' ||
        host === 'drive.usercontent.google.com' ||
        host.endsWith('.googleusercontent.com')
      );
    } catch {
      return false;
    }
  }

  function extractGoogleDriveFileId(rawUrl: string): string {
    try {
      const parsed = new URL(rawUrl);
      const pathMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})|\/d\/([a-zA-Z0-9_-]{10,})/);
      const id = (pathMatch && (pathMatch[1] || pathMatch[2])) || parsed.searchParams.get('id') || '';
      return /^[a-zA-Z0-9_-]{10,}$/.test(id) ? id : '';
    } catch {
      return '';
    }
  }

  function extractGoogleDriveConfirmUrlFromHtml(html: string, baseUrl: string): string {
    const formMatch = html.match(/<form[^>]*action=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i);
    if (formMatch) {
      try {
        const target = new URL(formMatch[1].replace(/&amp;/g, '&'), baseUrl);
        const inputTags = formMatch[2].match(/<input\b[^>]*>/gi) || [];
        for (const tag of inputTags) {
          const nameM = tag.match(/\bname=["']([^"']+)["']/i);
          const valueM = tag.match(/\bvalue=["']([^"']*)["']/i);
          if (nameM?.[1]) {
            target.searchParams.set(nameM[1], (valueM?.[1] || '').replace(/&amp;/g, '&'));
          }
        }
        if (target.searchParams.has('id')) {
          if (!target.searchParams.has('confirm')) target.searchParams.set('confirm', 't');
          return target.toString();
        }
      } catch {}
    }
    const hrefMatch = html.match(/href=["']([^"']*(?:confirm=|export=download)[^"']+)["']/i);
    if (hrefMatch) {
      try {
        return new URL(hrefMatch[1].replace(/&amp;/g, '&'), baseUrl).toString();
      } catch {}
    }
    const uuidMatch = html.match(/\bname=["']uuid["'][^>]*\bvalue=["']([^"']+)["']/i)
      || html.match(/\bvalue=["']([^"']+)["'][^>]*\bname=["']uuid["']/i)
      || html.match(/[?&]uuid=([a-zA-Z0-9_-]+)/i);
    const fileId = extractGoogleDriveFileId(baseUrl);
    if (fileId && uuidMatch?.[1]) {
      return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t&uuid=${encodeURIComponent(uuidMatch[1])}`;
    }
    return '';
  }

  async function fetchExternalWithHeaderTimeout(
    rawUrl: string,
    method: 'GET' | 'HEAD',
    baseHeaders: Record<string, string>,
    maxRedirects = 6,
    headerTimeoutMs = 25000
  ): Promise<{ response: Response; finalUrl: string; cookieHeader: string }> {
    let currentUrl = rawUrl;
    const cookieJar = new Map<string, string>();
    const absorbSetCookies = (res: Response) => {
      const headersAny = res.headers as any;
      const list: string[] =
        typeof headersAny.getSetCookie === 'function'
          ? headersAny.getSetCookie()
          : res.headers.get('set-cookie')
          ? [String(res.headers.get('set-cookie'))]
          : [];
      for (const rawCookie of list) {
        const pair = rawCookie.split(';')[0]?.trim();
        const eqIdx = pair ? pair.indexOf('=') : -1;
        if (eqIdx > 0) {
          cookieJar.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
        }
      }
    };
    const buildCookieHeader = () =>
      Array.from(cookieJar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');

    for (let hop = 0; hop <= maxRedirects; hop++) {
      const safe = await resolveAndValidateExternalUrl(currentUrl);
      if (!safe) {
        throw new Error('Blocked unsafe external URL or private network address');
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), headerTimeoutMs);
      const reqHeaders: Record<string, string> = { ...baseHeaders };
      const cookieStr = buildCookieHeader();
      if (cookieStr && !reqHeaders.Cookie) {
        reqHeaders.Cookie = cookieStr;
      }
      let res: Response;
      try {
        res = await fetch(currentUrl, {
          method,
          headers: reqHeaders,
          signal: controller.signal,
          redirect: 'manual',
        });
      } finally {
        clearTimeout(timer);
      }
      absorbSetCookies(res);
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        try {
          await res.body?.cancel();
        } catch {}
        if (!loc || hop === maxRedirects) {
          throw new Error('Too many or invalid redirects');
        }
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      return { response: res, finalUrl: currentUrl, cookieHeader: buildCookieHeader() };
    }
    throw new Error('Redirect limit exceeded');
  }

  function isGoogleSignInRedirect(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'accounts.google.com' &&
        (parsed.pathname.toLowerCase().includes('/servicelogin') ||
          parsed.pathname.toLowerCase().includes('/signin') ||
          parsed.pathname.toLowerCase().includes('/accountchooser'))
      );
    } catch {
      return false;
    }
  }

  async function openExternalPdfStream(
    rawUrl: string,
    method: 'GET' | 'HEAD',
    clientRange?: string
  ): Promise<{ upstream: Response; finalUrl: string; errorCode?: string }> {
    let normalizedInput = rawUrl;
    if (isGoogleDriveUrl(rawUrl)) {
      const fileId = extractGoogleDriveFileId(rawUrl);
      if (fileId && !rawUrl.includes('/export?format=pdf') && !rawUrl.includes('drive.usercontent.google.com/download')) {
        let resourceKey = '';
        try {
          resourceKey = new URL(rawUrl).searchParams.get('resourcekey') || '';
        } catch {}
        normalizedInput = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t${resourceKey ? `&resourcekey=${encodeURIComponent(resourceKey)}` : ''}`;
      }
    }
    const cachedDrive = isGoogleDriveUrl(normalizedInput) ? resolvedDrivePdfCache.get(normalizedInput) : undefined;
    let targetUrl = cachedDrive && cachedDrive.expiresAt > Date.now() ? cachedDrive.url : normalizedInput;
    const baseHeaders: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'application/pdf,application/octet-stream,*/*;q=0.8',
    };
    if (cachedDrive?.cookie) {
      baseHeaders.Cookie = cachedDrive.cookie;
    }
    if (clientRange) {
      baseHeaders.Range = clientRange;
    }

    let attempt = await fetchExternalWithHeaderTimeout(targetUrl, method, baseHeaders, 6, 25000);
    let upstream = attempt.response;
    if (isGoogleSignInRedirect(attempt.finalUrl || '') || ((upstream.status === 401 || upstream.status === 403) && isGoogleDriveUrl(targetUrl))) {
      try { await upstream.body?.cancel(); } catch {}
      return { upstream, finalUrl: attempt.finalUrl, errorCode: 'DRIVE_NOT_PUBLIC' };
    }
    const ct = (upstream.headers.get('content-type') || '').toLowerCase();

    // Google Drive large files (>100MB) may return an HTML virus-scan confirmation form with dynamic uuid/confirm tokens
    if (ct.includes('text/html') && isGoogleDriveUrl(attempt.finalUrl || targetUrl)) {
      let html = '';
      if (method === 'HEAD') {
        try { await upstream.body?.cancel(); } catch {}
        const htmlAttempt = await fetchExternalWithHeaderTimeout(
          attempt.finalUrl || targetUrl,
          'GET',
          { ...baseHeaders, Range: 'bytes=0-131071' },
          6,
          25000
        );
        html = await htmlAttempt.response.text();
        attempt = { ...htmlAttempt, finalUrl: htmlAttempt.finalUrl };
      } else {
        html = await upstream.text();
      }
      const confirmUrl = extractGoogleDriveConfirmUrlFromHtml(html.slice(0, 524288), attempt.finalUrl || targetUrl);
      if (confirmUrl && isSafeExternalUrl(confirmUrl)) {
        const retryHeaders = { ...baseHeaders };
        if (attempt.cookieHeader) retryHeaders.Cookie = attempt.cookieHeader;
        if (clientRange) retryHeaders.Range = clientRange;
        else delete retryHeaders.Range;
        const confirmed = await fetchExternalWithHeaderTimeout(confirmUrl, method, retryHeaders, 6, 25000);
        if (resolvedDrivePdfCache.size >= 100) {
          const oldest = resolvedDrivePdfCache.keys().next().value;
          if (oldest) resolvedDrivePdfCache.delete(oldest);
        }
        resolvedDrivePdfCache.set(normalizedInput, {
          url: confirmed.finalUrl || confirmUrl,
          cookie: confirmed.cookieHeader || attempt.cookieHeader || undefined,
          expiresAt: Date.now() + 10 * 60 * 1000,
        });
        return { upstream: confirmed.response, finalUrl: confirmed.finalUrl || confirmUrl };
      }
    }

    return { upstream, finalUrl: attempt.finalUrl };
  }

  function isDisallowedNonPdfContentType(ct: string): boolean {
    const clean = ct.toLowerCase();
    return (
      clean.includes('text/html') ||
      clean.includes('application/xhtml+xml') ||
      clean.includes('application/json') ||
      clean.includes('text/javascript') ||
      clean.includes('application/javascript')
    );
  }

  // Serve bundled pdfjs-dist cmaps and standard_fonts locally so Arabic/Unicode fonts never stall on external CDNs
  const pdfjsPkgDir = path.join(__dirname, 'node_modules', 'pdfjs-dist');
  for (const subDir of ['cmaps', 'standard_fonts']) {
    const fullSubDir = path.join(pdfjsPkgDir, subDir);
    if (fs.existsSync(fullSubDir)) {
      app.use(
        `/pdfjs/${subDir}`,
        express.static(fullSubDir, {
          maxAge: '30d',
          immutable: true,
        })
      );
    }
  }

  const PROXY_PDF_DISK_CACHE_DIR = path.join('/tmp', 'dar_proxy_pdf_cache');
  const MAX_PROXY_DISK_CACHE_BYTES = 500 * 1024 * 1024; // 500 MB LRU disk cache for proxied books
  const MAX_WARMABLE_PDF_BYTES = 150 * 1024 * 1024; // Only persist external books <= 150 MB to tmp disk
  try {
    if (!fs.existsSync(PROXY_PDF_DISK_CACHE_DIR)) {
      fs.mkdirSync(PROXY_PDF_DISK_CACHE_DIR, { recursive: true });
    }
  } catch {}

  const isMegaNzUrl = (rawUrl: string): boolean => {
    try {
      const u = new URL(String(rawUrl || '').trim());
      const h = u.hostname.toLowerCase();
      return (
        (h === 'mega.nz' || h.endsWith('.mega.nz') || h === 'mega.co.nz' || h.endsWith('.mega.co.nz') || h === 'mega.io' || h.endsWith('.mega.io')) &&
        (u.pathname.includes('/file/') || u.hash.startsWith('#!') || u.pathname.includes('#!'))
      );
    } catch {
      return false;
    }
  };

  const canonicalizeProxyPdfUrl = (rawUrl: string): string => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return '';
    if (isGoogleDriveUrl(trimmed)) {
      const fileId = extractGoogleDriveFileId(trimmed);
      if (fileId && !trimmed.includes('/export?format=pdf')) {
        let resourceKey = '';
        try {
          resourceKey = new URL(trimmed).searchParams.get('resourcekey') || '';
        } catch {}
        return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t${resourceKey ? `&resourcekey=${encodeURIComponent(resourceKey)}` : ''}`;
      }
    }
    return trimmed;
  };

  const getProxyDiskCachePath = (canonicalUrl: string): string => {
    const hash = crypto.createHash('sha256').update(canonicalUrl).digest('hex');
    return path.join(PROXY_PDF_DISK_CACHE_DIR, `${hash}.pdf`);
  };

  const pruneProxyDiskCacheIfNeeded = async (protectPath?: string) => {
    try {
      const entries = await fs.promises.readdir(PROXY_PDF_DISK_CACHE_DIR);
      const stats: Array<{ fullPath: string; size: number; mtimeMs: number }> = [];
      let totalSize = 0;
      const now = Date.now();
      for (const name of entries) {
        const fullPath = path.join(PROXY_PDF_DISK_CACHE_DIR, name);
        try {
          const st = await fs.promises.stat(fullPath);
          if (!st.isFile()) continue;
          // Clean up stale abandoned .tmp files (> 10 min old)
          if (name.endsWith('.tmp') && now - st.mtimeMs > 10 * 60 * 1000) {
            await fs.promises.unlink(fullPath).catch(() => {});
            continue;
          }
          if (!name.endsWith('.pdf')) continue;
          totalSize += st.size;
          stats.push({ fullPath, size: st.size, mtimeMs: st.mtimeMs });
        } catch {}
      }
      if (totalSize <= MAX_PROXY_DISK_CACHE_BYTES) return;
      stats.sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const item of stats) {
        if (totalSize <= MAX_PROXY_DISK_CACHE_BYTES * 0.85) break;
        if (protectPath && item.fullPath === protectPath) continue;
        await fs.promises.unlink(item.fullPath).catch(() => {});
        totalSize -= item.size;
      }
    } catch {}
  };

  const inFlightDiskWarms = new Map<string, Promise<string | null>>();

  const warmExternalPdfToDisk = (rawUrl: string): Promise<string | null> => {
    const canonical = canonicalizeProxyPdfUrl(rawUrl);
    if (!canonical || !isSafeExternalUrl(canonical)) return Promise.resolve(null);
    const cachePath = getProxyDiskCachePath(canonical);
    try {
      if (fs.existsSync(cachePath)) {
        const st = fs.statSync(cachePath);
        if (st.isFile() && st.size > 64) {
          return Promise.resolve(cachePath);
        }
      }
    } catch {}
    const existing = inFlightDiskWarms.get(canonical);
    if (existing) return existing;

    const job = (async (): Promise<string | null> => {
      const tmpPath = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
      try {
        const { upstream, errorCode } = await openExternalPdfStream(canonical, 'GET');
        if (errorCode || !upstream.ok) {
          try { await upstream.body?.cancel(); } catch {}
          return null;
        }
        const ct = (upstream.headers.get('content-type') || 'application/pdf').toLowerCase();
        if (isDisallowedNonPdfContentType(ct)) {
          try { await upstream.body?.cancel(); } catch {}
          return null;
        }
        const expectedLen = Number(upstream.headers.get('content-length') || '0');
        if (expectedLen > MAX_WARMABLE_PDF_BYTES) {
          try { await upstream.body?.cancel(); } catch {}
          return null;
        }
        if (!upstream.body) {
          const buf = Buffer.from(await upstream.arrayBuffer());
          if (buf.length < 64 || buf.length > MAX_WARMABLE_PDF_BYTES || !hasPdfSignature(buf)) {
            return null;
          }
          await fs.promises.writeFile(tmpPath, buf);
          await fs.promises.rename(tmpPath, cachePath);
          void pruneProxyDiskCacheIfNeeded(cachePath);
          return cachePath;
        }
        const reader = upstream.body.getReader();
        const ws = fs.createWriteStream(tmpPath);
        let written = 0;
        let firstValidated = false;
        const headChunks: Buffer[] = [];
        let headLen = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value || value.byteLength === 0) continue;
            const buf = Buffer.from(value);
            written += buf.length;
            if (written > MAX_WARMABLE_PDF_BYTES) {
              throw new Error('Exceeds warmable limit');
            }
            if (!firstValidated) {
              headChunks.push(buf);
              headLen += buf.length;
              if (headLen >= 512) {
                const head = Buffer.concat(headChunks);
                if (!hasPdfSignature(head) && !ct.includes('application/pdf')) {
                  throw new Error('Not a PDF');
                }
                firstValidated = true;
              }
            }
            if (!ws.write(buf)) {
              await new Promise<void>((resolve) => ws.once('drain', resolve));
            }
          }
          await new Promise<void>((resolve, reject) => {
            ws.end(() => resolve());
            ws.on('error', reject);
          });
          if (!firstValidated && headLen > 0) {
            const head = Buffer.concat(headChunks);
            if (!hasPdfSignature(head) && !ct.includes('application/pdf')) {
              throw new Error('Not a PDF');
            }
          }
          if (written < 64 || (expectedLen > 0 && written !== expectedLen)) {
            throw new Error('Incomplete warm download');
          }
          await fs.promises.rename(tmpPath, cachePath);
          void pruneProxyDiskCacheIfNeeded(cachePath);
          return cachePath;
        } catch (err) {
          try { await reader.cancel(); } catch {}
          try { ws.destroy(); } catch {}
          await fs.promises.unlink(tmpPath).catch(() => {});
          return null;
        }
      } catch {
        await fs.promises.unlink(tmpPath).catch(() => {});
        return null;
      } finally {
        inFlightDiskWarms.delete(canonical);
      }
    })();

    inFlightDiskWarms.set(canonical, job);
    return job;
  };

  const warmMegaFileToDisk = (rawUrl: string): Promise<string | null> => {
    const canonical = String(rawUrl || '').trim();
    if (!canonical || !isMegaNzUrl(canonical)) return Promise.resolve(null);
    const cachePath = getProxyDiskCachePath(canonical);
    try {
      if (fs.existsSync(cachePath)) {
        const st = fs.statSync(cachePath);
        if (st.isFile() && st.size > 64) {
          return Promise.resolve(cachePath);
        }
      }
    } catch {}
    const existing = inFlightDiskWarms.get(canonical);
    if (existing) return existing;

    const job = (async (): Promise<string | null> => {
      const tmpPath = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
      try {
        const mFile = MegaFile.fromURL(canonical);
        await Promise.race([
          mFile.loadAttributes(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Mega attribute load timeout')), 20000)),
        ]);
        const expectedLen = Number(mFile.size || 0);
        if (mFile.directory || expectedLen < 64 || expectedLen > MAX_PROXY_PDF_BYTES) {
          return null;
        }
        const dlStream = mFile.download({ maxConnections: 2 });
        const ws = fs.createWriteStream(tmpPath);
        let written = 0;
        let firstValidated = false;
        const headChunks: Buffer[] = [];
        let headLen = 0;

        await new Promise<void>((resolve, reject) => {
          dlStream.on('data', (chunk: Buffer) => {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            written += buf.length;
            if (written > MAX_PROXY_PDF_BYTES) {
              dlStream.destroy(new Error('Mega PDF exceeds limit'));
              ws.destroy();
              return;
            }
            if (!firstValidated) {
              headChunks.push(buf);
              headLen += buf.length;
              if (headLen >= 512) {
                const head = Buffer.concat(headChunks);
                if (!hasPdfSignature(head)) {
                  dlStream.destroy(new Error('Not a PDF file'));
                  ws.destroy();
                  return;
                }
                firstValidated = true;
              }
            }
            ws.write(buf);
          });
          dlStream.on('end', () => ws.end());
          dlStream.on('error', (e: any) => {
            ws.destroy();
            reject(e);
          });
          ws.on('finish', resolve);
          ws.on('error', reject);
        });

        if (!firstValidated && headLen > 0) {
          const head = Buffer.concat(headChunks);
          if (!hasPdfSignature(head)) {
            throw new Error('Not a PDF file');
          }
        }
        if (written < 64 || (expectedLen > 0 && written !== expectedLen)) {
          throw new Error('Incomplete Mega PDF download');
        }
        await fs.promises.rename(tmpPath, cachePath);
        void pruneProxyDiskCacheIfNeeded(cachePath);
        return cachePath;
      } catch {
        await fs.promises.unlink(tmpPath).catch(() => {});
        return null;
      } finally {
        inFlightDiskWarms.delete(canonical);
      }
    })();

    inFlightDiskWarms.set(canonical, job);
    return job;
  };

  app.head('/api/proxy-pdf', async (req, res) => {
    if (!checkProxyRateLimit(getClientIp(req), 400)) {
      return res.status(429).end();
    }
    const rawPdfUrl = (req.query.url as string || '').trim();
    if (!rawPdfUrl || !isSafeExternalUrl(rawPdfUrl)) {
      return res.status(400).end();
    }
    const pdfUrl = canonicalizeProxyPdfUrl(rawPdfUrl);
    try {
      // Fast local SSD disk cache hit (< 1ms)
      let diskPath = getProxyDiskCachePath(pdfUrl);
      if (!fs.existsSync(diskPath) && isMegaNzUrl(pdfUrl)) {
        const warmed = await warmMegaFileToDisk(pdfUrl);
        if (!warmed) return res.status(502).end();
        diskPath = warmed;
      }
      if (fs.existsSync(diskPath)) {
        const stat = fs.statSync(diskPath);
        if (stat.isFile() && stat.size > 64) {
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Content-Length', String(stat.size));
          return res.status(200).end();
        }
      }

      let result = await openExternalPdfStream(pdfUrl, 'HEAD');
      if (result.errorCode === 'DRIVE_NOT_PUBLIC') {
        res.setHeader('X-Proxy-Error-Code', 'DRIVE_NOT_PUBLIC');
        return res.status(403).end();
      }
      let { upstream } = result;
      if (upstream.status === 405 || upstream.status === 501) {
        try { await upstream.body?.cancel(); } catch {}
        result = await openExternalPdfStream(pdfUrl, 'GET', 'bytes=0-0');
        if (result.errorCode === 'DRIVE_NOT_PUBLIC') {
          res.setHeader('X-Proxy-Error-Code', 'DRIVE_NOT_PUBLIC');
          return res.status(403).end();
        }
        upstream = result.upstream;
      }
      try { await upstream.body?.cancel(); } catch {}
      if (!upstream.ok && upstream.status !== 206) {
        return res.status(upstream.status).end();
      }
      const ct = (upstream.headers.get('content-type') || 'application/pdf').toLowerCase();
      if (isDisallowedNonPdfContentType(ct)) {
        return res.status(422).end();
      }
      const contentRange = upstream.headers.get('content-range') || '';
      const rangeTotalMatch = contentRange.match(/\/(\d+)$/);
      const cl = rangeTotalMatch ? Number(rangeTotalMatch[1]) : Number(upstream.headers.get('content-length') || '0');
      if (cl > MAX_PROXY_PDF_BYTES) {
        return res.status(413).end();
      }
      if (cl > 0 && cl <= MAX_WARMABLE_PDF_BYTES) {
        void warmExternalPdfToDisk(pdfUrl);
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const acceptRanges = upstream.headers.get('accept-ranges') || (upstream.status === 206 ? 'bytes' : '');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      if (cl > 0) res.setHeader('Content-Length', String(cl));
      return res.status(200).end();
    } catch {
      return res.status(502).end();
    }
  });

  const pdfChunkCache = new Map<string, { url: string; start: number; end: number; total: number; buf: Buffer; acceptRanges: string; expiresAt: number }>();
  const inFlightPdfRanges = new Map<string, Promise<{ buf: Buffer; start: number; end: number; total: number; acceptRanges: string } | null>>();
  let pdfChunkCacheBytes = 0;
  const MAX_PDF_CHUNK_CACHE_BYTES = 48 * 1024 * 1024;
  const MAX_SINGLE_CACHED_CHUNK_BYTES = 2 * 1024 * 1024;

  const parseContentRangeBounds = (header: string | null): { start: number; end: number; total: number } | null => {
    if (!header) return null;
    const m = header.match(/bytes\s+(\d+)-(\d+)\/(\d+)/i);
    if (!m) return null;
    const start = Number(m[1]);
    const end = Number(m[2]);
    const total = Number(m[3]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(total) || end < start || total <= 0) {
      return null;
    }
    return { start, end, total };
  };

  const parseRequestRangeBounds = (rangeHeader: string | undefined): { start: number; end: number } | null => {
    if (!rangeHeader) return null;
    const m = rangeHeader.match(/^bytes=(\d+)-(\d+)$/i);
    if (!m) return null;
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
    return { start, end };
  };

  const putPdfChunkCache = (key: string, entry: { url: string; start: number; end: number; total: number; buf: Buffer; acceptRanges: string; expiresAt: number }) => {
    if (!entry.buf || entry.buf.length === 0 || entry.buf.length > MAX_SINGLE_CACHED_CHUNK_BYTES) return;
    const existing = pdfChunkCache.get(key);
    if (existing) {
      pdfChunkCacheBytes -= existing.buf.length;
      pdfChunkCache.delete(key);
    }
    while (pdfChunkCacheBytes + entry.buf.length > MAX_PDF_CHUNK_CACHE_BYTES && pdfChunkCache.size > 0) {
      const oldestKey = pdfChunkCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = pdfChunkCache.get(oldestKey);
      if (oldest) pdfChunkCacheBytes -= oldest.buf.length;
      pdfChunkCache.delete(oldestKey);
    }
    pdfChunkCache.set(key, entry);
    pdfChunkCacheBytes += entry.buf.length;
  };

  const findCachedSubRange = (url: string, reqRange: string | undefined) => {
    const parsed = parseRequestRangeBounds(reqRange);
    if (!parsed) return null;
    const now = Date.now();
    for (const [key, entry] of pdfChunkCache.entries()) {
      if (entry.expiresAt <= now) {
        pdfChunkCacheBytes -= entry.buf.length;
        pdfChunkCache.delete(key);
        continue;
      }
      if (entry.url === url && entry.start <= parsed.start && entry.end >= parsed.end) {
        pdfChunkCache.delete(key);
        pdfChunkCache.set(key, entry);
        const offsetStart = parsed.start - entry.start;
        const offsetEnd = parsed.end - entry.start + 1;
        return {
          buf: entry.buf.subarray(offsetStart, offsetEnd),
          contentRange: `bytes ${parsed.start}-${parsed.end}/${entry.total}`,
          acceptRanges: entry.acceptRanges || 'bytes',
        };
      }
    }
    return null;
  };

  const fetchAndCacheRangeEntry = (
    canonicalUrl: string,
    rangeHeader: string
  ): Promise<{ buf: Buffer; start: number; end: number; total: number; acceptRanges: string } | null> => {
    const key = `${canonicalUrl}::${rangeHeader}`;
    const existing = inFlightPdfRanges.get(key);
    if (existing) return existing;

    const promise = (async () => {
      try {
        const { upstream, errorCode } = await openExternalPdfStream(canonicalUrl, 'GET', rangeHeader);
        if (errorCode || upstream.status !== 206) {
          try { await upstream.body?.cancel(); } catch {}
          return null;
        }
        const cr = upstream.headers.get('content-range');
        const bounds = parseContentRangeBounds(cr);
        if (!bounds || (bounds.end - bounds.start + 1) > MAX_SINGLE_CACHED_CHUNK_BYTES) {
          try { await upstream.body?.cancel(); } catch {}
          return null;
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.length > 0 && buf.length <= MAX_SINGLE_CACHED_CHUNK_BYTES) {
          const entry = {
            url: canonicalUrl,
            start: bounds.start,
            end: bounds.start + buf.length - 1,
            total: bounds.total,
            buf,
            acceptRanges: upstream.headers.get('accept-ranges') || 'bytes',
            expiresAt: Date.now() + 15 * 60 * 1000,
          };
          putPdfChunkCache(key, entry);
          return entry;
        }
        return null;
      } catch {
        return null;
      } finally {
        inFlightPdfRanges.delete(key);
      }
    })();

    inFlightPdfRanges.set(key, promise);
    return promise;
  };

  const findInFlightCoveringRange = (canonicalUrl: string, reqRange: string | undefined) => {
    const parsed = parseRequestRangeBounds(reqRange);
    if (!parsed) return null;
    for (const [key, promise] of inFlightPdfRanges.entries()) {
      if (!key.startsWith(`${canonicalUrl}::bytes=`)) continue;
      const rangePart = key.slice(canonicalUrl.length + 2);
      const flightBounds = parseRequestRangeBounds(rangePart);
      if (flightBounds && flightBounds.start <= parsed.start && flightBounds.end >= parsed.end) {
        return { promise, parsed };
      }
    }
    return null;
  };

  const prefetchTailChunkInBackground = (canonicalUrl: string, total: number) => {
    const TAIL_SIZE = 1024 * 1024;
    if (!total || total <= TAIL_SIZE) return;
    const start = Math.max(0, total - TAIL_SIZE);
    const end = total - 1;
    const tailRange = `bytes=${start}-${end}`;
    if (findCachedSubRange(canonicalUrl, tailRange) || findInFlightCoveringRange(canonicalUrl, tailRange)) return;
    void fetchAndCacheRangeEntry(canonicalUrl, tailRange);
  };

  app.get('/api/proxy-pdf', async (req, res) => {
    if (!checkProxyRateLimit(getClientIp(req), 400)) {
      return res.status(429).send('Too many PDF proxy requests');
    }
    const rawPdfUrl = (req.query.url as string || '').trim();
    if (!rawPdfUrl || !isSafeExternalUrl(rawPdfUrl)) {
      return res.status(400).send('Valid external PDF URL is required');
    }
    const pdfUrl = canonicalizeProxyPdfUrl(rawPdfUrl);
    let resolveInFlightRange: ((val: { buf: Buffer; start: number; end: number; total: number; acceptRanges: string } | null) => void) | null = null;
    try {
      const rangeReq = req.headers.range ? String(req.headers.range).trim() : undefined;

      // 0. Fast local SSD disk cache hit (serves both full 200 and 206 Range in 1-5ms at >100MB/s)
      let diskPath = getProxyDiskCachePath(pdfUrl);
      if (!fs.existsSync(diskPath) && isMegaNzUrl(pdfUrl)) {
        const warmed = await warmMegaFileToDisk(pdfUrl);
        if (!warmed) {
          return res.status(502).send('Failed to download/decrypt Mega.nz PDF');
        }
        diskPath = warmed;
      }
      if (fs.existsSync(diskPath)) {
        try {
          const stat = fs.statSync(diskPath);
          if (stat.isFile() && stat.size > 64) {
            const fileSize = stat.size;
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Accept-Ranges', 'bytes');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            if (rangeReq) {
              const match = /^bytes=(\d*)-(\d*)$/.exec(rangeReq);
              if (match) {
                const start = match[1] ? parseInt(match[1], 10) : 0;
                const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
                if (!Number.isNaN(start) && !Number.isNaN(end) && start >= 0 && start <= end && start < fileSize) {
                  res.status(206);
                  res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
                  res.setHeader('Content-Length', String(end - start + 1));
                  const rs = fs.createReadStream(diskPath, { start, end });
                  rs.on('error', () => { if (!res.headersSent) res.status(404).end(); else res.end(); });
                  return rs.pipe(res);
                }
              }
            }
            res.status(200);
            res.setHeader('Content-Length', String(fileSize));
            const fsFull = fs.createReadStream(diskPath);
            fsFull.on('error', () => { if (!res.headersSent) res.status(404).end(); else res.end(); });
            return fsFull.pipe(res);
          }
        } catch {}
      }

      const cacheKey = rangeReq ? `${pdfUrl}::${rangeReq}` : '';
      if (rangeReq) {
        const hit = findCachedSubRange(pdfUrl, rangeReq);
        if (hit) {
          res.status(206);
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.setHeader('Accept-Ranges', hit.acceptRanges);
          res.setHeader('Content-Range', hit.contentRange);
          res.setHeader('Content-Length', String(hit.buf.length));
          return res.end(hit.buf);
        }

        // Coalesce with any already in-flight range request (e.g. background tail prefetch!) so Drive isn't hit twice
        const inFlight = findInFlightCoveringRange(pdfUrl, rangeReq);
        if (inFlight) {
          const resolved = await inFlight.promise;
          if (resolved && resolved.start <= inFlight.parsed.start && resolved.end >= inFlight.parsed.end) {
            const slice = resolved.buf.subarray(
              inFlight.parsed.start - resolved.start,
              inFlight.parsed.end - resolved.start + 1
            );
            res.status(206);
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            res.setHeader('Accept-Ranges', resolved.acceptRanges || 'bytes');
            res.setHeader('Content-Range', `bytes ${inFlight.parsed.start}-${inFlight.parsed.end}/${resolved.total}`);
            res.setHeader('Content-Length', String(slice.length));
            return res.end(slice);
          }
        }
      }

      // If this request is a <= 2 MB small Range fetch and not in cache/flight, register it in inFlightPdfRanges so concurrent callers coalesce
      const reqRangeBounds = parseRequestRangeBounds(rangeReq);
      const isSmallRange = Boolean(reqRangeBounds && (reqRangeBounds.end - reqRangeBounds.start + 1) <= MAX_SINGLE_CACHED_CHUNK_BYTES);
      if (isSmallRange && cacheKey && !inFlightPdfRanges.has(cacheKey)) {
        const regPromise = new Promise<{ buf: Buffer; start: number; end: number; total: number; acceptRanges: string } | null>((resolve) => {
          resolveInFlightRange = resolve;
        });
        inFlightPdfRanges.set(cacheKey, regPromise);
        regPromise.finally(() => {
          if (inFlightPdfRanges.get(cacheKey) === regPromise) {
            inFlightPdfRanges.delete(cacheKey);
          }
        });
      }

      const { upstream, errorCode } = await openExternalPdfStream(pdfUrl, 'GET', rangeReq);
      if (errorCode === 'DRIVE_NOT_PUBLIC') {
        resolveInFlightRange?.(null);
        res.setHeader('X-Proxy-Error-Code', 'DRIVE_NOT_PUBLIC');
        return res.status(403).send('Google Drive file is private or restricted. Please change sharing to Anyone with the link.');
      }
      if (!upstream.ok && upstream.status !== 206) {
        resolveInFlightRange?.(null);
        try { await upstream.body?.cancel(); } catch {}
        return res.status(upstream.status).send('Failed to fetch external PDF');
      }
      const ct = (upstream.headers.get('content-type') || 'application/pdf').toLowerCase();
      if (isDisallowedNonPdfContentType(ct)) {
        resolveInFlightRange?.(null);
        try { await upstream.body?.cancel(); } catch {}
        return res.status(422).send('External URL returned an HTML confirmation or non-PDF page instead of a direct PDF file');
      }
      const cl = Number(upstream.headers.get('content-length') || '0');
      if (cl > MAX_PROXY_PDF_BYTES) {
        resolveInFlightRange?.(null);
        try { await upstream.body?.cancel(); } catch {}
        return res.status(413).send('PDF exceeds 500 MB proxy limit');
      }

      const contentRange = upstream.headers.get('content-range');
      const parsedBounds = parseContentRangeBounds(contentRange);
      const acceptRanges = upstream.headers.get('accept-ranges') || (upstream.status === 206 ? 'bytes' : '');
      const startsAtZero = !rangeReq || /^bytes=0-/i.test(rangeReq);

      // Kick off parallel tail prefetch + full SSD disk cache warm on initial probe so subsequent reads/downloads take ~2ms
      if (startsAtZero && upstream.status === 206 && parsedBounds && parsedBounds.total > 1024 * 1024) {
        prefetchTailChunkInBackground(pdfUrl, parsedBounds.total);
        if (parsedBounds.total <= MAX_WARMABLE_PDF_BYTES) {
          void warmExternalPdfToDisk(pdfUrl);
        }
      }

      if (!upstream.body) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.length > MAX_PROXY_PDF_BYTES) {
          resolveInFlightRange?.(null);
          return res.status(413).end();
        }
        if (startsAtZero && !hasPdfSignature(buf) && !ct.includes('application/pdf')) {
          resolveInFlightRange?.(null);
          return res.status(422).send('External URL did not return a valid PDF document');
        }
        if (cacheKey && upstream.status === 206 && parsedBounds) {
          const entry = {
            url: pdfUrl,
            start: parsedBounds.start,
            end: parsedBounds.start + buf.length - 1,
            total: parsedBounds.total,
            buf,
            acceptRanges: acceptRanges || 'bytes',
            expiresAt: Date.now() + 15 * 60 * 1000,
          };
          putPdfChunkCache(cacheKey, entry);
          resolveInFlightRange?.(entry);
        } else {
          resolveInFlightRange?.(null);
        }
        res.status(upstream.status === 206 ? 206 : 200);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
        if (contentRange) res.setHeader('Content-Range', contentRange);
        res.setHeader('Content-Length', String(buf.length));
        return res.end(buf);
      }

      const reader = upstream.body.getReader();
      let aborted = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          aborted = true;
          resolveInFlightRange?.(null);
          try { reader.cancel(); } catch {}
        }
      });

      let firstChunk: Buffer | null = null;
      if (startsAtZero && !ct.includes('application/pdf')) {
        // Peek first bytes to guarantee non-PDF payloads (HTML/JSON/text) are blocked cleanly before streaming
        const peekChunks: Buffer[] = [];
        let peekLen = 0;
        while (peekLen < 512 && !aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            const b = Buffer.from(value);
            peekChunks.push(b);
            peekLen += b.length;
          }
        }
        firstChunk = peekChunks.length > 0 ? Buffer.concat(peekChunks) : Buffer.alloc(0);
        if (firstChunk.length > 0 && !hasPdfSignature(firstChunk)) {
          resolveInFlightRange?.(null);
          try { await reader.cancel(); } catch {}
          return res.status(422).send('External URL did not return a valid PDF document');
        }
      }

      if (aborted) {
        resolveInFlightRange?.(null);
        return res.end();
      }

      const shouldCacheChunk = Boolean(
        cacheKey &&
          upstream.status === 206 &&
          contentRange &&
          cl > 0 &&
          cl <= MAX_SINGLE_CACHED_CHUNK_BYTES
      );
      const cachedParts: Buffer[] = [];

      res.status(upstream.status === 206 ? 206 : 200);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (cl > 0) res.setHeader('Content-Length', String(cl));
      res.flushHeaders?.();

      let streamedBytes = 0;
      if (firstChunk && firstChunk.length > 0) {
        streamedBytes += firstChunk.length;
        if (shouldCacheChunk) cachedParts.push(firstChunk);
        res.write(firstChunk);
      }

      while (!aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          const chunkBuf = Buffer.from(value);
          streamedBytes += chunkBuf.byteLength;
          if (streamedBytes > MAX_PROXY_PDF_BYTES) {
            try { await reader.cancel(); } catch {}
            break;
          }
          if (shouldCacheChunk && streamedBytes <= MAX_SINGLE_CACHED_CHUNK_BYTES) {
            cachedParts.push(chunkBuf);
          }
          if (!res.write(chunkBuf)) {
            await new Promise<void>((resolve) => {
              const cleanup = () => {
                res.off('drain', onDrain);
                res.off('close', onClose);
              };
              const onDrain = () => { cleanup(); resolve(); };
              const onClose = () => { cleanup(); resolve(); };
              res.once('drain', onDrain);
              res.once('close', onClose);
            });
          }
        }
      }
      if (!aborted && shouldCacheChunk && parsedBounds && cachedParts.length > 0 && streamedBytes <= MAX_SINGLE_CACHED_CHUNK_BYTES) {
        const mergedBuf = Buffer.concat(cachedParts);
        const entry = {
          url: pdfUrl,
          start: parsedBounds.start,
          end: parsedBounds.start + mergedBuf.length - 1,
          total: parsedBounds.total,
          buf: mergedBuf,
          acceptRanges: acceptRanges || 'bytes',
          expiresAt: Date.now() + 15 * 60 * 1000,
        };
        putPdfChunkCache(cacheKey, entry);
        resolveInFlightRange?.(entry);
      } else {
        resolveInFlightRange?.(null);
      }
      return res.end();
    } catch {
      try {
        resolveInFlightRange?.(null);
      } catch {}
      if (!res.headersSent) {
        return res.status(502).send('Error proxying PDF');
      }
      return res.end();
    }
  });

  // Staggered background warming of published external PDFs so first reader open & downloads hit local SSD cache
  setTimeout(() => {
    (async () => {
      const books = Array.isArray(liveCatalogCache.collections?.books)
        ? liveCatalogCache.collections.books
        : [];
      const externalUrls = books
        .filter((b: any) => b && (!b.status || b.status === 'published') && typeof b.pdf_url === 'string' && /^https?:\/\//i.test(b.pdf_url))
        .map((b: any) => canonicalizeProxyPdfUrl(b.pdf_url))
        .filter((u: string) => Boolean(u) && isSafeExternalUrl(u))
        .slice(0, 6);
      for (const target of externalUrls) {
        await warmExternalPdfToDisk(target).catch(() => null);
      }
    })().catch(() => {});
  }, 1500);

  // Resolve latest signed AAB bundle on disk
  const AAB_CANDIDATE_PATHS = [
    path.join(__dirname, 'artifacts', 'dar-al-tawhid.aab'),
    path.join(__dirname, 'artifacts', 'dar-al-uloom.aab'),
    path.join(__dirname, 'android', 'app', 'build', 'outputs', 'bundle', 'release', 'dar-al-tawhid.aab'),
    path.join(__dirname, 'android', 'app', 'build', 'outputs', 'bundle', 'release', 'dar-al-uloom.aab'),
    path.join(__dirname, 'android', 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab'),
  ];
  const resolveAabFile = (): { filePath: string; stat: fs.Stats } | null => {
    for (const candidate of AAB_CANDIDATE_PATHS) {
      try {
        if (fs.existsSync(candidate)) {
          const stat = fs.statSync(candidate);
          if (stat.isFile() && stat.size > 0) {
            return { filePath: candidate, stat };
          }
        }
      } catch {
        // continue checking next candidate
      }
    }
    return null;
  };

  const EXPECTED_PLAY_SHA1 = 'BE:F3:8C:A3:10:0F:08:59:D1:1D:3D:28:26:56:24:9F:44:DA:CA:7F';
  const PERSISTENT_KEYSTORE_JSON = path.join(__dirname, 'data-export', '.signing-keystore.json');
  const PERSISTENT_KEYSTORE_FILE = path.join(__dirname, 'data-export', 'release.keystore');
  const PERSISTENT_PEM_FILE = path.join(__dirname, 'data-export', 'upload_certificate.pem');

  const resolveKeytoolBin = () => {
    for (const candidate of ['/opt/jdk21/bin/keytool', '/tmp/build-tools/jdk21/bin/keytool', 'keytool']) {
      try {
        if (candidate === 'keytool' || fs.existsSync(candidate)) return candidate;
      } catch {}
    }
    return 'keytool';
  };

  const resolveJarsignerBin = () => {
    for (const candidate of ['/opt/jdk21/bin/jarsigner', '/tmp/build-tools/jdk21/bin/jarsigner', 'jarsigner']) {
      try {
        if (candidate === 'jarsigner' || fs.existsSync(candidate)) return candidate;
      } catch {}
    }
    return 'jarsigner';
  };

  const extractSigningCertPemFromAab = async (aabFilePath: string): Promise<string> => {
    const { execFile } = await import('child_process');
    const { promisify } = await import('util');
    const execFileAsync = promisify(execFile);
    const { stdout: listOut } = await execFileAsync('unzip', ['-Z1', aabFilePath], { timeout: 6000 });
    const sigEntry = listOut
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((name) => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(name));
    if (!sigEntry) return '';
    const { stdout: derBuf } = await execFileAsync('unzip', ['-p', aabFilePath, sigEntry], {
      encoding: 'buffer',
      maxBuffer: 2 * 1024 * 1024,
      timeout: 8000,
    });
    const { spawn } = await import('child_process');
    return await new Promise<string>((resolve) => {
      const proc = spawn('openssl', ['pkcs7', '-inform', 'DER', '-print_certs'], {
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const outChunks: Buffer[] = [];
      const timer = setTimeout(() => {
        try { proc.kill(); } catch {}
        resolve('');
      }, 6000);
      proc.stdout.on('data', (c: Buffer) => outChunks.push(c));
      proc.on('error', () => { clearTimeout(timer); resolve(''); });
      proc.on('close', () => {
        clearTimeout(timer);
        const raw = Buffer.concat(outChunks).toString('utf-8');
        const m = raw.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/);
        resolve(m ? `${m[0]}\n` : '');
      });
      proc.stdin.end(derBuf);
    });
  };

  const getAabSigningFingerprint = async (aabFilePath: string): Promise<{ sha1: string; sha256: string }> => {
    try {
      const { execFile, spawn } = await import('child_process');
      const { promisify } = await import('util');
      const execFileAsync = promisify(execFile);
      try {
        const { stdout } = await execFileAsync(resolveKeytoolBin(), ['-printcert', '-jarfile', aabFilePath], {
          timeout: 8000,
        });
        const sha1Match = stdout.match(/SHA1:\s*([0-9A-F:]{59})/i);
        const sha256Match = stdout.match(/SHA256:\s*([0-9A-F:]{95})/i);
        if (sha1Match) {
          return {
            sha1: sha1Match[1].toUpperCase(),
            sha256: sha256Match ? sha256Match[1].toUpperCase() : '',
          };
        }
      } catch {}

      // Fallback using shell-free unzip + openssl (always installed in Linux containers)
      const certPem = await extractSigningCertPemFromAab(aabFilePath);
      if (certPem) {
        const sslOut = await new Promise<string>((resolve) => {
          const proc = spawn('openssl', ['x509', '-noout', '-fingerprint', '-sha1', '-sha256'], {
            stdio: ['pipe', 'pipe', 'ignore'],
          });
          const chunks: Buffer[] = [];
          const timer = setTimeout(() => {
            try { proc.kill(); } catch {}
            resolve('');
          }, 5000);
          proc.stdout.on('data', (c: Buffer) => chunks.push(c));
          proc.on('error', () => { clearTimeout(timer); resolve(''); });
          proc.on('close', () => {
            clearTimeout(timer);
            resolve(Buffer.concat(chunks).toString('utf-8'));
          });
          proc.stdin.end(certPem);
        });
        const s1 = sslOut.match(/sha1 Fingerprint=([0-9A-F:]{59})/i);
        const s256 = sslOut.match(/sha256 Fingerprint=([0-9A-F:]{95})/i);
        if (s1) {
          return {
            sha1: s1[1].toUpperCase(),
            sha256: s256 ? s256[1].toUpperCase() : '',
          };
        }
      }
    } catch {}
    if (fs.existsSync(PERSISTENT_KEYSTORE_JSON)) {
      try {
        const saved = JSON.parse(fs.readFileSync(PERSISTENT_KEYSTORE_JSON, 'utf-8'));
        if (saved?.sha1) return { sha1: saved.sha1, sha256: saved.sha256 || '' };
      } catch {}
    }
    return { sha1: '', sha256: '' };
  };

  // Auto-restore persistent signing keystore if saved previously
  try {
    if (fs.existsSync(PERSISTENT_KEYSTORE_JSON) && !fs.existsSync(PERSISTENT_KEYSTORE_FILE)) {
      const saved = JSON.parse(fs.readFileSync(PERSISTENT_KEYSTORE_JSON, 'utf-8'));
      if (saved?.keystoreBase64) {
        fs.writeFileSync(PERSISTENT_KEYSTORE_FILE, Buffer.from(saved.keystoreBase64, 'base64'));
      }
    }
  } catch {}

  app.get('/api/aab-info', async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const found = resolveAabFile();
    if (!found) {
      return res.json({
        available: false,
        fileName: 'dar-al-tawhid.aab',
        sizeBytes: 0,
        sizeMB: '0',
        updatedAt: null,
        versionCode: 5,
        versionName: '1.5',
        sha1: '',
        expectedSha1: EXPECTED_PLAY_SHA1,
        matchesExpectedKey: false,
        hasPersistentKeystore: fs.existsSync(PERSISTENT_KEYSTORE_FILE),
      });
    }
    const [fp, verInfo] = await Promise.all([
      getAabSigningFingerprint(found.filePath),
      readAabVersionInfo(found.filePath),
    ]);
    return res.json({
      available: true,
      fileName: 'dar-al-tawhid.aab',
      sizeBytes: found.stat.size,
      sizeMB: (found.stat.size / (1024 * 1024)).toFixed(2),
      updatedAt: found.stat.mtime.toISOString(),
      versionCode: verInfo.versionCode,
      versionName: verInfo.versionName,
      sha1: fp.sha1,
      sha256: fp.sha256,
      expectedSha1: EXPECTED_PLAY_SHA1,
      matchesExpectedKey: fp.sha1 === EXPECTED_PLAY_SHA1,
      hasPersistentKeystore: fs.existsSync(PERSISTENT_KEYSTORE_FILE),
    });
  });

  // POST /api/update-aab-version: Bump or set versionCode & versionName inside dar-al-tawhid.aab and re-sign with permanent Google Play upload key
  app.post('/api/update-aab-version', async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    try {
      syncLiveCatalogToDataExportFiles();
      const found = resolveAabFile();
      if (!found) {
        return res.status(404).json({ ok: false, error: 'ملف AAB غير موجود على الخادم' });
      }
      const currentVer = await readAabVersionInfo(found.filePath);
      const requestedCode = Number(req.body?.versionCode);
      const nextCode =
        !isNaN(requestedCode) && requestedCode >= 1
          ? Math.floor(requestedCode)
          : currentVer.versionCode + 1;
      const nextName =
        req.body?.versionName && String(req.body.versionName).trim()
          ? String(req.body.versionName).trim()
          : `1.${nextCode}`;

      const storePass = String(process.env.KEYSTORE_PASSWORD || req.body?.keystorePassword || '').trim();
      if (!storePass) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى ضبط KEYSTORE_PASSWORD في متغيرات البيئة الآمنة أو إدخال كلمة مرور المفتاح لإعادة التوقيع.',
        });
      }

      const targetPaths = AAB_CANDIDATE_PATHS;

      const distPath = path.join(__dirname, 'dist');
      const updatedVer = await rebuildAndSignAabWithOpenSsl({
        sourceAabPath: found.filePath,
        outputAabPaths: targetPaths,
        keystorePath: PERSISTENT_KEYSTORE_FILE,
        keystorePassword: storePass,
        newVersionCode: nextCode,
        newVersionName: nextName,
        distDir: fs.existsSync(distPath) ? distPath : undefined,
      });

      // Keep android/app/build.gradle synchronized
      try {
        const gradlePath = path.join(__dirname, 'android', 'app', 'build.gradle');
        if (fs.existsSync(gradlePath)) {
          let gradleText = fs.readFileSync(gradlePath, 'utf-8');
          gradleText = gradleText
            .replace(/versionCode\s+\d+/, `versionCode ${updatedVer.versionCode}`)
            .replace(/versionName\s+"[^"]+"/, `versionName "${updatedVer.versionName}"`);
          fs.writeFileSync(gradlePath, gradleText, 'utf-8');
        }
      } catch {}

      const fp = await getAabSigningFingerprint(found.filePath);
      const updatedStat = fs.statSync(found.filePath);
      return res.json({
        ok: true,
        versionCode: updatedVer.versionCode,
        versionName: updatedVer.versionName,
        sha1: fp.sha1,
        sha256: fp.sha256,
        expectedSha1: EXPECTED_PLAY_SHA1,
        matchesExpectedKey: fp.sha1 === EXPECTED_PLAY_SHA1,
        sizeMB: (updatedStat.size / (1024 * 1024)).toFixed(2),
        updatedAt: updatedStat.mtime.toISOString(),
      });
    } catch (e: any) {
      return res.status(500).json({
        ok: false,
        error: e?.message || 'تعذر تحديث رقم إصدار ملف AAB',
      });
    }
  });

  // GET /api/download-upload-pem: Download upload_certificate.pem for 1-click Google Play Console Upload Key Reset
  app.get('/api/download-upload-pem', async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    try {
      if (fs.existsSync(PERSISTENT_PEM_FILE) && fs.statSync(PERSISTENT_PEM_FILE).size > 100) {
        res.setHeader('Content-Type', 'application/x-pem-file');
        res.setHeader('Content-Disposition', 'attachment; filename="upload_certificate.pem"');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.sendFile(PERSISTENT_PEM_FILE);
      }
      const foundAab = resolveAabFile();
      if (foundAab) {
        const certPem = await extractSigningCertPemFromAab(foundAab.filePath);
        if (certPem.length > 100) {
          fs.writeFileSync(PERSISTENT_PEM_FILE, certPem, { encoding: 'utf-8', mode: 0o600 });
          res.setHeader('Content-Type', 'application/x-pem-file');
          res.setHeader('Content-Disposition', 'attachment; filename="upload_certificate.pem"');
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          return res.sendFile(PERSISTENT_PEM_FILE);
        }
      }
      return res.status(404).json({ ok: false, error: 'شهادة PEM غير متوفرة' });
    } catch (e: any) {
      return res.status(500).json({ ok: false, error: e?.message || 'تعذر تصدير شهادة PEM' });
    }
  });

  // POST /api/resign-aab: Re-sign the built AAB with the user's original Google Play upload keystore AND save it permanently for all future builds
  app.post('/api/resign-aab', async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    try {
      const found = resolveAabFile();
      if (!found) {
        return res.status(404).json({ ok: false, error: 'ملف AAB الأساسي غير موجود على الخادم' });
      }
      const { keystoreBase64, keystorePassword, keyAlias, keyPassword } = req.body || {};
      if (!keystoreBase64 || typeof keystoreBase64 !== 'string') {
        return res.status(400).json({ ok: false, error: 'يرجى اختيار ملف مفتاح التوقيع (release.keystore أو .jks)' });
      }
      const storePass = String(keystorePassword || '').trim();
      if (!storePass) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال كلمة مرور ملف المفتاح (Keystore Password)' });
      }
      const cleanBase64 = keystoreBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      const keystoreBuf = Buffer.from(cleanBase64, 'base64');
      if (keystoreBuf.length < 64) {
        return res.status(400).json({ ok: false, error: 'ملف المفتاح المرفق غير صالح أو فارغ' });
      }

      const tmpKeystorePath = `/tmp/user_upload_${Date.now()}.keystore`;
      const tmpAabPath = `/tmp/resigning_${Date.now()}.aab`;
      fs.writeFileSync(tmpKeystorePath, keystoreBuf);

      const { execFile } = await import('child_process');
      const { promisify } = await import('util');
      const execFileAsync = promisify(execFile);

      try {
        let resolvedAlias = String(keyAlias || '').trim() || 'daraluloom';
        let aliasMatches: string[] = [];
        const effectiveKeyPass = String(keyPassword || '').trim() || storePass;

        // Try jarsigner if available, otherwise use OpenSSL CMS PKCS12 signer
        let signedViaOpenSsl = false;
        try {
          const signingEnv = {
            ...process.env,
            AAB_KEYTOOL_STOREPASS: storePass,
            AAB_JARSIGNER_KEYPASS: effectiveKeyPass,
          };
          const { stdout } = await execFileAsync(
            resolveKeytoolBin(),
            ['-list', '-v', '-keystore', tmpKeystorePath, '-storepass:env', 'AAB_KEYTOOL_STOREPASS'],
            { timeout: 10000, env: signingEnv }
          );
          aliasMatches = Array.from(stdout.matchAll(/Alias name:\s*([^\r\n]+)/gi)).map((m) => m[1].trim());
          if (!keyAlias && aliasMatches[0]) {
            resolvedAlias = aliasMatches[0];
          }
          fs.copyFileSync(found.filePath, tmpAabPath);
          try {
            await execFileAsync('zip', ['-d', tmpAabPath, 'META-INF/*.SF', 'META-INF/*.RSA', 'META-INF/*.DSA', 'META-INF/*.EC'], {
              timeout: 10000,
            });
          } catch {}
          await execFileAsync(
            resolveJarsignerBin(),
            [
              '-sigalg',
              'SHA256withRSA',
              '-digestalg',
              'SHA-256',
              '-keystore',
              tmpKeystorePath,
              '-storepass:env',
              'AAB_KEYTOOL_STOREPASS',
              '-keypass:env',
              'AAB_JARSIGNER_KEYPASS',
              tmpAabPath,
              resolvedAlias,
            ],
            { timeout: 25000, env: signingEnv }
          );
        } catch {
          await rebuildAndSignAabWithOpenSsl({
            sourceAabPath: found.filePath,
            outputAabPaths: [tmpAabPath],
            keystorePath: tmpKeystorePath,
            keystorePassword: storePass,
          });
          signedViaOpenSsl = true;
        }
        void signedViaOpenSsl;

        // 4. Verify signature and extract new SHA-1 fingerprint
        const newFp = await getAabSigningFingerprint(tmpAabPath);
        if (!newFp.sha1) {
          return res.status(400).json({
            ok: false,
            error: 'فشل التحقق من التوقيع الجديد بعد عملية التوقيع',
          });
        }

        // 5. Overwrite internal AAB output locations (never public/) & never persist uploaded keystore or passwords on disk
        const targetPaths = AAB_CANDIDATE_PATHS;
        for (const tp of targetPaths) {
          try {
            const dir = path.dirname(tp);
            if (fs.existsSync(dir)) {
              fs.copyFileSync(tmpAabPath, tp);
            }
          } catch {}
        }

        const updatedStat = fs.statSync(found.filePath);
        return res.json({
          ok: true,
          aliasUsed: resolvedAlias,
          detectedAliases: aliasMatches,
          sha1: newFp.sha1,
          sha256: newFp.sha256,
          expectedSha1: EXPECTED_PLAY_SHA1,
          matchesExpectedKey: newFp.sha1 === EXPECTED_PLAY_SHA1,
          sizeMB: (updatedStat.size / (1024 * 1024)).toFixed(2),
          updatedAt: updatedStat.mtime.toISOString(),
          savedPermanently: false,
        });
      } finally {
        try {
          if (fs.existsSync(tmpKeystorePath)) fs.unlinkSync(tmpKeystorePath);
          if (fs.existsSync(tmpAabPath)) fs.unlinkSync(tmpAabPath);
        } catch {}
      }
    } catch (e: any) {
      return res.status(400).json({
        ok: false,
        error: 'فشل توقيع ملف AAB — تحقق من اسم الـ Alias وكلمة المرور',
        details: String(e?.stderr || e?.message || ''),
      });
    }
  });

  const handleAabDownload = (req: express.Request, res: express.Response) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ success: false, error: 'Admin authentication required.' });
    }
    const found = resolveAabFile();
    if (!found) {
      return res.status(404).json({
        success: false,
        error: 'ملف AAB غير متوفر حالياً. يرجى بناء الحزمة أولاً.',
      });
    }

    const { filePath, stat } = found;
    const totalSize = stat.size;

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="dar-al-tawhid.aab"');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length, Content-Range, Accept-Ranges');

    if (req.method === 'HEAD') {
      res.setHeader('Content-Length', String(totalSize));
      return res.status(200).end();
    }

    const rangeHeader = req.headers.range;
    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/, '').split('-');
      const start = rawStart ? parseInt(rawStart, 10) : 0;
      const end = rawEnd ? Math.min(parseInt(rawEnd, 10), totalSize - 1) : totalSize - 1;
      if (isNaN(start) || isNaN(end) || start > end || start >= totalSize) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        return res.status(416).end();
      }
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(chunkSize));
      const stream = fs.createReadStream(filePath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      return stream.pipe(res);
    }

    res.status(200);
    res.setHeader('Content-Length', String(totalSize));
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    return stream.pipe(res);
  };

  app.get('/api/download-aab', handleAabDownload);
  app.head('/api/download-aab', handleAabDownload);
  app.get('/dar-al-tawhid.aab', handleAabDownload);
  app.head('/dar-al-tawhid.aab', handleAabDownload);
  app.get('/dar-al-uloom.aab', handleAabDownload);
  app.head('/dar-al-uloom.aab', handleAabDownload);

  // Android Trusted Web Activity (TWA) Digital Asset Links endpoint
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const defaultFingerprints = [
      '94:64:9A:DB:A1:40:4D:33:0E:A3:6C:25:BF:38:32:3F:5E:FF:9D:94:02:51:A2:85:C8:15:9E:81:23:30:96:C5',
      'C6:2F:2F:85:66:42:D8:64:A7:0B:48:06:B5:93:DC:F4:9D:CD:F6:30:60:28:0C:6B:60:96:BB:0C:51:45:54:9E',
    ];
    const extraFingerprints = String(process.env.TWA_SHA256_FINGERPRINTS || '')
      .split(',')
      .map((fp) => fp.trim().toUpperCase())
      .filter((fp) => /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/.test(fp));
    const fingerprints = Array.from(new Set([...defaultFingerprints, ...extraFingerprints]));

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.daraltawhid.app',
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  // Independent, server-authoritative Competitions System API
  app.use(
    '/api/competitions',
    createCompetitionsRouter({
      runtimeDataDir,
      extractVerifiedEmailFromRequest,
      isAdminRequest,
      getClientIp,
      checkProxyRateLimit,
      logAuditEvent: (req, action, details) => {
        logAuditEvent({
          event: `comp_${action}`,
          actor: extractVerifiedEmailFromRequest(req) || 'anonymous',
          outcome: 'success',
          resource: 'competitions',
          ip: getClientIp(req),
          details,
        });
      },
    })
  );

  // Unmatched /api/* endpoints should return JSON 404 instead of SPA index.html
  app.use('/api', (_req, res) => {
    return res.status(404).json({ ok: false, error: 'API endpoint not found' });
  });

  // Vite middleware setup for development (non-blocking port bind)
  if (process.env.NODE_ENV !== 'production') {
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        optimizeDeps: {
          entries: ['index.html'],
        },
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          watch: {
            ignored: [
              '**/runtime-data/**',
              '**/data-export/**',
              '**/android/**',
              '**/dist/**',
              '**/artifacts/**',
            ],
          },
        },
        appType: 'spa',
      })
    );
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        return vite.middlewares(req, res, next);
      } catch (err) {
        return next(err);
      }
    });
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const baseName = path.basename(filePath);
          if (filePath.endsWith('.mjs')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          }
          if (baseName === 'index.html' || baseName === 'sw.js' || baseName === 'manifest.json' || baseName === 'precache-manifest.json') {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      })
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Determine port: dev preview requires port 3000; Cloud Run production honors injected PORT (defaulting to 3000)
  const portArgIdx = process.argv.indexOf('--port');
  const cliPort = portArgIdx !== -1 && process.argv[portArgIdx + 1] ? Number(process.argv[portArgIdx + 1]) : null;
  const envPort = process.env.PORT ? Number(process.env.PORT) : NaN;
  const PORT =
    cliPort ||
    (process.env.NODE_ENV === 'production' && Number.isFinite(envPort) && envPort > 0
      ? envPort
      : 3000);

  const hostArgIdx = process.argv.indexOf('--host');
  const HOST = hostArgIdx !== -1 && process.argv[hostArgIdx + 1] ? process.argv[hostArgIdx + 1] : '0.0.0.0';

  const server = app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
    logSmtpStatusOnStart();
  });

  server.on('error', (err: any) => {
    console.error('Server listen error:', err);
  });

  const gracefulShutdown = () => {
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2500).unref();
  };
  process.once('SIGTERM', gracefulShutdown);
  process.once('SIGINT', gracefulShutdown);
}

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});

