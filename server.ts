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
import { readAabVersionInfo, rebuildAndSignAabWithOpenSsl } from './server/aabSigner.ts';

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
          urlPath.startsWith('/api/proxy-image') ||
          urlPath.startsWith('/api/youtube-download')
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
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range, If-Range, X-Session-Token, X-Firebase-Id-Token, X-Device-Session-Id');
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

  // ─── Contact Us Endpoint (Validates, Saves to DB, and Delivers Email) ───────
  const handleSendContactMessage = async (req: express.Request, res: express.Response) => {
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
    const sessionId = String(req.query.sessionId || 'current_device').trim();
    if (email !== 'guest@local' && !hasAuthorizedSessionForEmail(req, email)) {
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
      writeLiveCatalogStore(liveCatalogCache, { catalogChanged: false });
    }

    const userSessions = sessions
      .filter((s: any) => String(s?.email || '').toLowerCase() === email)
      .map((s: any) => ({
        ...s,
        isCurrent: String(s.sessionId) === sessionId,
      }));

    // Never mint or return a fresh sessionToken on GET /api/auth/sessions
    return res.json({
      ok: true,
      sessions: userSessions,
    });
  });

  app.post('/api/auth/revoke-sessions', (req, res) => {
    const { email, currentSessionId, targetSessionId, revokeAll } = req.body || {};
    const cleanEmail = String(email || 'guest@local').trim().toLowerCase();
    if (cleanEmail !== 'guest@local' && !hasAuthorizedSessionForEmail(req, cleanEmail)) {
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

  // YouTube metadata extractor helper functions
  const decodeHtml = (html: string) => {
    return html
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&#x27;/g, "'")
      .trim();
  };

  const parseIsoDuration = (durationStr: string): string => {
    const match = durationStr.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!match) return '';
    const hours = match[1] ? parseInt(match[1], 10) : 0;
    const minutes = match[2] ? parseInt(match[2], 10) : 0;
    const seconds = match[3] ? parseInt(match[3], 10) : 0;
    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  };

  const formatSeconds = (totalSecs: number): string => {
    if (!totalSecs || isNaN(totalSecs)) return '';
    const h = Math.floor(totalSecs / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    const s = Math.floor(totalSecs % 60);
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const extractYoutubeVideoId = (url: string): string | null => {
    if (!url) return null;
    const trimmed = url.trim();
    const patterns = [
      /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i,
      /[?&]v=([a-zA-Z0-9_-]{11})/i,
      /^([a-zA-Z0-9_-]{11})$/,
    ];
    for (const p of patterns) {
      const m = trimmed.match(p);
      if (m) return m[1];
    }
    return null;
  };

  // In-memory cache for resolved direct MP4 stream URLs (valid for 25 minutes)
  const streamCache = new Map<string, { streamUrl: string; mimeType: string; contentLength?: string; expiresAt: number }>();

  const resolveYoutubeMp4Stream = async (videoId: string) => {
    const cached = streamCache.get(videoId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached;
    }

    const clients: Array<{
      clientName: string;
      clientVersion: string;
      clientId: string;
      userAgent: string;
      extra?: Record<string, any>;
    }> = [
      {
        clientName: 'ANDROID_VR',
        clientVersion: '1.60.19',
        clientId: '28',
        userAgent: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
        extra: {
          deviceMake: 'Oculus',
          deviceModel: 'Quest 3',
          androidSdkVersion: 32,
          osName: 'Android',
          osVersion: '12L',
        },
      },
      {
        clientName: 'IOS',
        clientVersion: '19.45.4',
        clientId: '5',
        userAgent: 'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)',
        extra: {
          deviceMake: 'Apple',
          deviceModel: 'iPhone16,2',
          osName: 'iPhone',
          osVersion: '18.1.0.22B83',
        },
      },
      {
        clientName: 'ANDROID',
        clientVersion: '19.44.38',
        clientId: '3',
        userAgent: 'com.google.android.youtube/19.44.38 (Linux; U; Android 14) gzip',
        extra: {
          androidSdkVersion: 34,
          osName: 'Android',
          osVersion: '14',
        },
      },
    ];

    for (const client of clients) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3200);
      try {
        const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': client.userAgent,
            'X-YouTube-Client-Name': client.clientId,
            'X-YouTube-Client-Version': client.clientVersion,
            'Origin': 'https://www.youtube.com',
          },
          body: JSON.stringify({
            videoId,
            context: {
              client: {
                clientName: client.clientName,
                clientVersion: client.clientVersion,
                hl: 'ar',
                gl: 'SA',
                ...(client.extra || {}),
              },
            },
            contentCheckOk: true,
            racyCheckOk: true,
          }),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (playerRes.ok) {
          const data: any = await playerRes.json();
          const formats: any[] = data?.streamingData?.formats || [];
          const adaptiveFormats: any[] = data?.streamingData?.adaptiveFormats || [];
          // Pick combined video+audio MP4 format (itag 18 = 360p MP4, itag 22 = 720p MP4)
          const mp4Formats = formats.filter(
            (f) => f?.url && typeof f.mimeType === 'string' && f.mimeType.includes('video/mp4') && f.audioQuality
          );
          mp4Formats.sort((a, b) => (b.height || 0) - (a.height || 0));
          const best =
            mp4Formats[0] ||
            formats.find((f) => f?.url) ||
            adaptiveFormats.find((f) => f?.url && typeof f.mimeType === 'string' && f.mimeType.includes('video/mp4'));
          if (best?.url) {
            const entry = {
              streamUrl: best.url,
              mimeType: (best.mimeType || 'video/mp4').split(';')[0],
              contentLength: best.contentLength ? String(best.contentLength) : undefined,
              expiresAt: Date.now() + 25 * 60 * 1000,
            };
            streamCache.set(videoId, entry);
            return entry;
          }
        }
      } catch {
        clearTimeout(timeoutId);
        // Try next client
      }
    }
    return null;
  };

  app.get('/api/youtube-stream', async (req, res) => {
    const rawId = ((req.query.id as string) || (req.query.url as string) || '').trim();
    const videoId = extractYoutubeVideoId(rawId);
    if (!videoId) {
      return res.status(400).json({ success: false, error: 'Valid YouTube videoId required' });
    }

    const resolved = await resolveYoutubeMp4Stream(videoId);
    if (resolved) {
      const proxyUrl = `/api/youtube-download?id=${encodeURIComponent(videoId)}`;
      return res.json({
        success: true,
        videoId,
        streamUrl: resolved.streamUrl,
        proxyUrl,
        url: proxyUrl,
        mimeType: resolved.mimeType,
        contentLength: resolved.contentLength,
      });
    }

    return res.json({ success: false, videoId });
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
  const checkProxyRateLimit = (ip: string, maxPerMin = 60): boolean => {
    const now = Date.now();
    const list = (proxyIpBuckets.get(ip) || []).filter((t) => now - t < 60 * 1000);
    if (list.length >= maxPerMin) return false;
    list.push(now);
    proxyIpBuckets.set(ip, list);
    return true;
  };

  function isAllowedYoutubeUrl(rawUrl: string): boolean {
    if (!isSafeExternalUrl(rawUrl)) return false;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'youtube.com' ||
        host === 'www.youtube.com' ||
        host === 'm.youtube.com' ||
        host === 'music.youtube.com' ||
        host === 'youtu.be' ||
        host === 'www.youtu.be'
      );
    } catch {
      return false;
    }
  }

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
        host.endsWith('.githubusercontent.com')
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
        host.endsWith('.githubusercontent.com')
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

  const MAX_PDF_UPLOAD_BYTES = 150 * 1024 * 1024; // Matches firebaseStorage.js and storage.rules (150 MB)

  app.post('/api/upload-pdf', express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '150mb' }), async (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      logAuditEvent({ event: 'pdf_upload', actor: extractVerifiedEmailFromRequest(req) || 'anonymous', outcome: 'denied', resource: 'book_pdf', ip });
      return res.status(401).json({ ok: false, error: 'Admin authentication required to upload books.' });
    }
    try {
      const rawId = String(req.query.fileId || `book_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
      const targetPath = resolveSafePdfPath(BOOKS_STORAGE_DIR, rawId);
      if (!rawId || !targetPath) return res.status(400).json({ ok: false, status: 'failed', error: 'Invalid fileId' });
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || []);
      if (buf.length > MAX_PDF_UPLOAD_BYTES) {
        logAuditEvent({ event: 'pdf_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'failure', resource: `book_pdf/${rawId}`, ip, details: { reason: 'file_too_large', size: buf.length } });
        return res.status(413).json({ ok: false, status: 'failed', error: 'PDF exceeds maximum allowed size (150 MB).' });
      }
      if (buf.length < 64 || buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
        logAuditEvent({ event: 'pdf_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'failure', resource: `book_pdf/${rawId}`, ip, details: { reason: 'invalid_signature' } });
        return res.status(400).json({ ok: false, status: 'failed', error: 'Invalid PDF file signature (%PDF- required)' });
      }
      await fs.promises.writeFile(targetPath, buf);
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

  // ─── Free Permanent Cloud Media Storage (Supabase Storage + GitHub Releases) ─
  const getSupabaseStorageConfig = () => {
    const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const bucket = (process.env.SUPABASE_BUCKET || 'dar-al-tawhid-media').trim().replace(/[^a-zA-Z0-9._-]/g, '-');
    return { enabled: Boolean(url && serviceKey), url, serviceKey, bucket };
  };

  const getGithubStorageConfig = () => {
    const token = (process.env.GITHUB_STORAGE_TOKEN || '').trim();
    const repo = (process.env.GITHUB_STORAGE_REPO || '').trim().replace(/^\/+|\/+$/g, '');
    const tag = (process.env.GITHUB_STORAGE_TAG || 'media-assets').trim();
    return { enabled: Boolean(token && repo && repo.includes('/')), token, repo, tag };
  };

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

  app.get('/api/storage/status', (_req, res) => {
    const supa = getSupabaseStorageConfig();
    const gh = getGithubStorageConfig();
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      providers: {
        supabase: supa.enabled,
        githubReleases: gh.enabled,
        persistentDisk: Boolean(persistentDataRoot),
        firestoreChunks: true,
      },
      limits: {
        supabaseMaxBytes: 50 * 1024 * 1024,
        supabaseMultipartMaxBytes: 500 * 1024 * 1024,
        githubMaxBytes: 500 * 1024 * 1024,
        firestoreChunkMaxBytes: 15 * 1024 * 1024,
      },
    });
  });

  // Returns a direct browser-to-Supabase signed upload URL so large PDFs/Videos upload with 0 Render RAM usage
  app.post('/api/storage/signed-upload-url', async (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required.' });
    }
    const supa = getSupabaseStorageConfig();
    if (!supa.enabled) {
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

  // Server-proxied media upload (supports GitHub Releases up to 100 MB or Supabase up to 50 MB)
  app.post('/api/upload-media', express.raw({ type: '*/*', limit: '105mb' }), async (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required to upload media.' });
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || []);
    if (buf.length === 0) {
      return res.status(400).json({ ok: false, error: 'Empty upload payload.' });
    }
    const fileName = String(req.query.fileName || `upload_${Date.now()}.bin`);
    const folder = String(req.query.folder || 'media');
    const contentType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim();

    const supa = getSupabaseStorageConfig();
    const gh = getGithubStorageConfig();

    // 1. Prefer Supabase Storage for files <= 50 MB
    if (supa.enabled && buf.length <= 50 * 1024 * 1024) {
      try {
        await ensureSupabasePublicBucket();
        const objectPath = sanitizeCloudMediaPath(folder, fileName);
        const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
        const upRes = await fetch(`${supa.url}/storage/v1/object/${encodeURIComponent(supa.bucket)}/${encodedPath}`, {
          method: 'POST',
          headers: {
            apikey: supa.serviceKey,
            Authorization: `Bearer ${supa.serviceKey}`,
            'Content-Type': contentType,
            'x-upsert': 'true',
          },
          body: new Uint8Array(buf),
          signal: AbortSignal.timeout(120000),
        });
        if (upRes.ok) {
          const publicUrl = `${supa.url}/storage/v1/object/public/${encodeURIComponent(supa.bucket)}/${encodedPath}`;
          logAuditEvent({ event: 'cloud_media_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'success', resource: `supabase/${objectPath}`, ip, details: { size: buf.length } });
          return res.json({ ok: true, provider: 'supabase', file_url: publicUrl, url: publicUrl, size: buf.length });
        }
      } catch {}
    }

    // 2. Fallback / large files: GitHub Releases permanent CDN (free up to 2 GB per asset, 100 MB via proxy)
    if (gh.enabled) {
      try {
        const ghHeaders = {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${gh.token}`,
          'User-Agent': 'dar-al-tawhid-server',
        };
        let releaseId: number | null = null;
        const tagRes = await fetch(`https://api.github.com/repos/${gh.repo}/releases/tags/${encodeURIComponent(gh.tag)}`, { headers: ghHeaders });
        if (tagRes.ok) {
          const rel: any = await tagRes.json();
          releaseId = rel?.id || null;
        } else if (tagRes.status === 404) {
          const createRelRes = await fetch(`https://api.github.com/repos/${gh.repo}/releases`, {
            method: 'POST',
            headers: { ...ghHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tag_name: gh.tag,
              name: 'Media Assets Storage',
              body: 'Permanent free asset storage for books, videos, and fonts.',
              draft: false,
              prerelease: false,
            }),
          });
          if (createRelRes.ok) {
            const rel: any = await createRelRes.json();
            releaseId = rel?.id || null;
          }
        }
        if (releaseId) {
          const assetName = path.basename(sanitizeCloudMediaPath(folder, fileName));
          const assetRes = await fetch(
            `https://uploads.github.com/repos/${gh.repo}/releases/${releaseId}/assets?name=${encodeURIComponent(assetName)}`,
            {
              method: 'POST',
              headers: {
                ...ghHeaders,
                'Content-Type': contentType,
              },
              body: new Uint8Array(buf),
              signal: AbortSignal.timeout(180000),
            }
          );
          const assetJson: any = await assetRes.json().catch(() => ({}));
          if (assetRes.ok && assetJson?.browser_download_url) {
            logAuditEvent({ event: 'cloud_media_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'success', resource: `github/${assetName}`, ip, details: { size: buf.length } });
            return res.json({
              ok: true,
              provider: 'github_releases',
              file_url: assetJson.browser_download_url,
              url: assetJson.browser_download_url,
              size: buf.length,
            });
          }
        }
      } catch {}
    }

    return res.status(503).json({
      ok: false,
      error: 'No permanent cloud media provider is configured (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or GITHUB_STORAGE_TOKEN + GITHUB_STORAGE_REPO).',
    });
  });

  // Zero-RAM streaming upload endpoint for massive books/videos (>50MB to 1.5GB) via GitHub Releases
  app.post('/api/upload-media-stream', async (req, res) => {
    const ip = getClientIp(req);
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Admin authentication required to upload large media.' });
    }
    const gh = getGithubStorageConfig();
    if (!gh.enabled) {
      return res.status(503).json({ ok: false, error: 'GitHub Releases storage is not configured on the server.' });
    }
    const contentLength = Number(req.headers['x-file-size'] || req.headers['content-length'] || 0);
    if (!Number.isFinite(contentLength) || contentLength <= 0 || contentLength > 1900 * 1024 * 1024) {
      return res.status(400).json({ ok: false, error: 'Valid Content-Length / X-File-Size (<= 1.9 GB) is required for streaming upload.' });
    }
    const fileName = String(req.query.fileName || `upload_${Date.now()}.bin`);
    const folder = String(req.query.folder || 'media');
    const contentType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim();

    try {
      const ghHeaders = {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${gh.token}`,
        'User-Agent': 'dar-al-tawhid-server',
      };
      let releaseId: number | null = null;
      const tagRes = await fetch(`https://api.github.com/repos/${gh.repo}/releases/tags/${encodeURIComponent(gh.tag)}`, { headers: ghHeaders });
      if (tagRes.ok) {
        const rel: any = await tagRes.json();
        releaseId = rel?.id || null;
      } else if (tagRes.status === 404) {
        const createRelRes = await fetch(`https://api.github.com/repos/${gh.repo}/releases`, {
          method: 'POST',
          headers: { ...ghHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tag_name: gh.tag,
            name: 'Media Assets Storage',
            body: 'Permanent free asset storage for large books, videos, and fonts.',
            draft: false,
            prerelease: false,
          }),
        });
        if (createRelRes.ok) {
          const rel: any = await createRelRes.json();
          releaseId = rel?.id || null;
        }
      }
      if (!releaseId) {
        return res.status(502).json({ ok: false, error: 'Could not resolve or create GitHub Release target.' });
      }
      const assetName = path.basename(sanitizeCloudMediaPath(folder, fileName));
      const assetRes = await fetch(
        `https://uploads.github.com/repos/${gh.repo}/releases/${releaseId}/assets?name=${encodeURIComponent(assetName)}`,
        {
          method: 'POST',
          headers: {
            ...ghHeaders,
            'Content-Type': contentType,
            'Content-Length': String(contentLength),
          },
          body: Readable.toWeb(req) as any,
          duplex: 'half',
          signal: AbortSignal.timeout(15 * 60 * 1000),
        } as any
      );
      const assetJson: any = await assetRes.json().catch(() => ({}));
      if (assetRes.ok && assetJson?.browser_download_url) {
        logAuditEvent({ event: 'cloud_media_stream_upload', actor: extractVerifiedEmailFromRequest(req) || 'admin', outcome: 'success', resource: `github/${assetName}`, ip, details: { size: contentLength } });
        return res.json({
          ok: true,
          provider: 'github_releases',
          file_url: assetJson.browser_download_url,
          url: assetJson.browser_download_url,
          size: contentLength,
        });
      }
      return res.status(assetRes.status || 502).json({
        ok: false,
        error: assetJson?.message || `GitHub Releases streaming upload failed (${assetRes.status})`,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Streaming cloud upload failed' });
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
            res.write(Buffer.from(value));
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
            return fs.createReadStream(targetPath, { start, end }).pipe(res);
          }
        }
      }

      res.setHeader('Content-Length', String(fileSize));
      return fs.createReadStream(targetPath).pipe(res);
    } catch (e: any) {
      return res.status(500).json({ error: e?.message || 'Failed to read PDF' });
    }
  });

  // Proxy download endpoint for saving videos offline into IndexedDB
  app.get('/api/youtube-download', async (req, res) => {
    if (!checkProxyRateLimit(getClientIp(req), 30)) {
      return res.status(429).json({ success: false, error: 'Too many requests. Please slow down.' });
    }
    const rawId = ((req.query.id as string) || (req.query.url as string) || '').trim();
    const directUrl = ((req.query.directUrl as string) || '').trim();

    let targetStreamUrl = '';
    let mimeType = 'video/mp4';

    if (directUrl && isAllowedVideoStreamUrl(directUrl)) {
      targetStreamUrl = directUrl;
    } else if (directUrl) {
      return res.status(400).json({ success: false, error: 'Disallowed direct video stream URL' });
    } else {
      const videoId = extractYoutubeVideoId(rawId);
      if (!videoId) {
        return res.status(400).json({ success: false, error: 'Valid video ID or URL required' });
      }
      const resolved = await resolveYoutubeMp4Stream(videoId);
      if (!resolved?.streamUrl) {
        return res.status(404).json({ success: false, error: 'Unable to resolve direct video stream' });
      }
      targetStreamUrl = resolved.streamUrl;
      mimeType = resolved.mimeType || 'video/mp4';
    }

    try {
      const headers: Record<string, string> = {
        'User-Agent': 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
        'Accept': '*/*',
      };
      if (req.headers.range) {
        headers['Range'] = req.headers.range;
      }

      const MAX_VIDEO_DOWNLOAD_BYTES = 250 * 1024 * 1024; // 250 MB safety cap
      const upstream = await fetchSafeExternal(targetStreamUrl, { headers }, 2, 30000);
      if (!upstream.ok && upstream.status !== 206) {
        return res.status(upstream.status).json({ success: false, error: 'Upstream video stream error' });
      }
      const upstreamLen = Number(upstream.headers.get('content-length') || '0');
      if (upstreamLen > MAX_VIDEO_DOWNLOAD_BYTES) {
        return res.status(413).json({ success: false, error: 'Video exceeds maximum download size limit' });
      }

      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || mimeType);
      res.setHeader('Accept-Ranges', 'bytes');
      const len = upstream.headers.get('content-length');
      if (len) res.setHeader('Content-Length', len);
      const range = upstream.headers.get('content-range');
      if (range) res.setHeader('Content-Range', range);

      if (!upstream.body) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.length > MAX_VIDEO_DOWNLOAD_BYTES) {
          return res.status(413).end();
        }
        return res.end(buf);
      }

      const reader = upstream.body.getReader();
      let streamedBytes = 0;
      res.on('close', () => {
        if (!res.writableEnded) {
          try {
            reader.cancel();
          } catch {}
        }
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          streamedBytes += value.byteLength;
          if (streamedBytes > MAX_VIDEO_DOWNLOAD_BYTES) {
            try { await reader.cancel(); } catch {}
            break;
          }
          res.write(Buffer.from(value));
        }
      }
      return res.end();
    } catch (err: any) {
      if (!res.headersSent) {
        return res.status(500).json({ success: false, error: err?.message || 'Download stream failed' });
      }
      return res.end();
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
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!contentType.startsWith('image/')) {
        return res.status(400).send('Invalid image content type');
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

  function hasPdfSignature(buf: Buffer): boolean {
    const slice = buf.subarray(0, Math.min(buf.length, 1024));
    return slice.includes(Buffer.from('%PDF-'));
  }

  app.head('/api/proxy-pdf', async (req, res) => {
    if (!checkProxyRateLimit(getClientIp(req), 400)) {
      return res.status(429).end();
    }
    const pdfUrl = (req.query.url as string || '').trim();
    if (!pdfUrl || !isSafeExternalUrl(pdfUrl)) {
      return res.status(400).end();
    }
    try {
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

  app.get('/api/proxy-pdf', async (req, res) => {
    if (!checkProxyRateLimit(getClientIp(req), 400)) {
      return res.status(429).send('Too many PDF proxy requests');
    }
    const pdfUrl = (req.query.url as string || '').trim();
    if (!pdfUrl || !isSafeExternalUrl(pdfUrl)) {
      return res.status(400).send('Valid external PDF URL is required');
    }
    try {
      const rangeReq = req.headers.range ? String(req.headers.range) : undefined;
      const { upstream, errorCode } = await openExternalPdfStream(pdfUrl, 'GET', rangeReq);
      if (errorCode === 'DRIVE_NOT_PUBLIC') {
        res.setHeader('X-Proxy-Error-Code', 'DRIVE_NOT_PUBLIC');
        return res.status(403).send('Google Drive file is private or restricted. Please change sharing to Anyone with the link.');
      }
      if (!upstream.ok && upstream.status !== 206) {
        try { await upstream.body?.cancel(); } catch {}
        return res.status(upstream.status).send('Failed to fetch external PDF');
      }
      const ct = (upstream.headers.get('content-type') || 'application/pdf').toLowerCase();
      if (isDisallowedNonPdfContentType(ct)) {
        try { await upstream.body?.cancel(); } catch {}
        return res.status(422).send('External URL returned an HTML confirmation or non-PDF page instead of a direct PDF file');
      }
      const cl = Number(upstream.headers.get('content-length') || '0');
      if (cl > MAX_PROXY_PDF_BYTES) {
        try { await upstream.body?.cancel(); } catch {}
        return res.status(413).send('PDF exceeds 500 MB proxy limit');
      }

      const contentRange = upstream.headers.get('content-range');
      const acceptRanges = upstream.headers.get('accept-ranges') || (upstream.status === 206 ? 'bytes' : '');
      const startsAtZero = !rangeReq || /^bytes=0-/i.test(rangeReq.trim());

      if (!upstream.body) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.length > MAX_PROXY_PDF_BYTES) return res.status(413).end();
        if (startsAtZero && !hasPdfSignature(buf) && !ct.includes('application/pdf')) {
          return res.status(422).send('External URL did not return a valid PDF document');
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
          try { await reader.cancel(); } catch {}
          return res.status(422).send('External URL did not return a valid PDF document');
        }
      }

      if (aborted) return res.end();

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
        res.write(firstChunk);
      }

      while (!aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          streamedBytes += value.byteLength;
          if (streamedBytes > MAX_PROXY_PDF_BYTES) {
            try { await reader.cancel(); } catch {}
            break;
          }
          res.write(Buffer.from(value));
        }
      }
      return res.end();
    } catch (err: any) {
      if (!res.headersSent) {
        return res.status(502).send(err?.message || 'Error proxying PDF');
      }
      return res.end();
    }
  });

  // API endpoint to fetch YouTube video or channel metadata automatically
  app.get('/api/youtube-meta', async (req, res) => {
    const targetUrl = (req.query.url as string || '').trim();
    const requestedType = (req.query.type as string || 'auto').toLowerCase();

    if (!targetUrl) {
      return res.status(400).json({ success: false, error: 'URL is required' });
    }

    const videoId = extractYoutubeVideoId(targetUrl);
    const isChannel = requestedType === 'channel' || (!videoId && (targetUrl.includes('/@') || targetUrl.includes('/channel/') || targetUrl.includes('/c/') || targetUrl.startsWith('@')));

    const fetchHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept-Language': 'ar,en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    };

    // ──────────────── Handle Channel Metadata ────────────────
    if (isChannel) {
      let channelUrl = targetUrl;
      if (channelUrl.startsWith('@')) {
        channelUrl = `https://www.youtube.com/${channelUrl}`;
      } else if (!channelUrl.startsWith('http')) {
        channelUrl = `https://www.youtube.com/@${channelUrl}`;
      }

      if (!isAllowedYoutubeUrl(channelUrl)) {
        return res.status(400).json({ success: false, error: 'Only official YouTube URLs are allowed' });
      }

      try {
        const response = await fetch(channelUrl, {
          headers: fetchHeaders,
          signal: AbortSignal.timeout(10000),
        });
        const html = await response.text();

        // Extract channel name
        let name = '';
        const titleMatch = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i) ||
                           html.match(/<meta\s+name="title"\s+content="([^"]+)"/i) ||
                           html.match(/<title>([^<]+?)(?:\s*-\s*YouTube)?<\/title>/i);
        if (titleMatch) {
          name = decodeHtml(titleMatch[1]);
        }

        // Extract channel logo/avatar
        let channel_logo = '';
        const imageMatch = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i) ||
                           html.match(/<link\s+rel="image_src"\s+href="([^"]+)"/i) ||
                           html.match(/"channelMetadataRenderer":[\s\S]*?"avatar":\s*\{\s*"thumbnails":\s*\[\s*\{\s*"url":\s*"([^"]+)"/i) ||
                           html.match(/"avatar":\s*\{\s*"thumbnails":\s*\[\s*\{\s*"url":\s*"([^"]+)"/i) ||
                           html.match(/\\?"avatar\\?":\s*\{\s*\\?"thumbnails\\?":\s*\[\s*\{\s*\\?"url\\?":\s*\\?"([^"\\]+)\\?"/i) ||
                           html.match(/"thumbnail":\s*\{\s*"thumbnails":\s*\[\s*\{\s*"url":\s*"([^"]+)"/i);
        if (imageMatch) {
          channel_logo = imageMatch[1].replace(/\\u0026/g, '&');
          if (channel_logo.startsWith('//')) {
            channel_logo = 'https:' + channel_logo;
          }
          // Upgrade thumbnail resolution if it has =s88 or =s48 to high quality =s512
          channel_logo = channel_logo.replace(/=s\d+(-c-k-c0x[0-9a-f]+-no-rj)?/i, '=s512-c-k-c0x00ffffff-no-rj');
        }

        // Extract description
        let description = '';
        const descMatch = html.match(/<meta\s+property="og:description"\s+content="([^"]+)"/i) ||
                          html.match(/<meta\s+name="description"\s+content="([^"]+)"/i);
        if (descMatch) {
          description = decodeHtml(descMatch[1]);
        }

        return res.json({
          success: true,
          type: 'channel',
          name: name || '',
          channel_logo: channel_logo || '',
          description: description || '',
          youtube_url: channelUrl,
        });
      } catch (err: any) {
        console.error('Failed to fetch channel meta:', err?.message);
        const handleMatch = channelUrl.match(/@([a-zA-Z0-9_.-]+)/);
        const guessedName = handleMatch ? handleMatch[1] : '';
        return res.json({
          success: true,
          type: 'channel',
          name: guessedName,
          channel_logo: '',
          description: '',
          youtube_url: channelUrl,
          fallback: true,
        });
      }
    }

    // ──────────────── Handle Video Metadata ────────────────
    if (!videoId) {
      return res.status(400).json({ success: false, error: 'Invalid YouTube URL or ID' });
    }

    const isShort = targetUrl.includes('/shorts/');
    const canonicalVideoUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const defaultThumbnail = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
    const hqThumbnail = `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;

    let title = '';
    let channel_name = '';
    let channel_url = '';
    let duration = '';
    let duration_seconds = 0;
    let description = '';

    // Step 1: Query YouTube oEmbed (fast, reliable, official)
    try {
      const oembedRes = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalVideoUrl)}&format=json`, {
        headers: fetchHeaders,
        signal: AbortSignal.timeout(8000),
      });
      if (oembedRes.ok) {
        const oembedData: any = await oembedRes.json();
        title = oembedData.title || '';
        channel_name = oembedData.author_name || '';
        channel_url = oembedData.author_url || '';
      }
    } catch (e: any) {
      console.warn('oEmbed fetch error:', e?.message);
    }

    // Step 2: Fetch watch page HTML to extract duration, description and channel if missing
    try {
      const pageRes = await fetch(canonicalVideoUrl, {
        headers: fetchHeaders,
        signal: AbortSignal.timeout(10000),
      });
      if (pageRes.ok) {
        const pageHtml = await pageRes.text();

        // 1. Duration extraction
        const isoMatch = pageHtml.match(/itemprop="duration"\s+content="([^"]+)"/i);
        if (isoMatch && isoMatch[1]) {
          duration = parseIsoDuration(isoMatch[1]);
        }

        if (!duration) {
          const lenMatch = pageHtml.match(/"lengthSeconds":"(\d+)"/i);
          if (lenMatch && lenMatch[1]) {
            duration_seconds = parseInt(lenMatch[1], 10);
            duration = formatSeconds(duration_seconds);
          }
        }

        if (!duration) {
          const msMatch = pageHtml.match(/"approxDurationMs":"(\d+)"/i);
          if (msMatch && msMatch[1]) {
            duration_seconds = Math.round(parseInt(msMatch[1], 10) / 1000);
            duration = formatSeconds(duration_seconds);
          }
        }

        // 2. Title fallback
        if (!title) {
          const tMatch = pageHtml.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i) ||
                         pageHtml.match(/<meta\s+name="title"\s+content="([^"]+)"/i);
          if (tMatch) title = decodeHtml(tMatch[1]);
        }

        // 3. Channel name fallback
        if (!channel_name) {
          const chMatch = pageHtml.match(/<link\s+itemprop="name"\s+content="([^"]+)"/i) ||
                          pageHtml.match(/"ownerChannelName":"([^"]+)"/i) ||
                          pageHtml.match(/"author":"([^"]+)"/i);
          if (chMatch) channel_name = decodeHtml(chMatch[1]);
        }

        // 4. Description
        const descMatch = pageHtml.match(/<meta\s+property="og:description"\s+content="([^"]+)"/i) ||
                          pageHtml.match(/"shortDescription":"([^"]+)"/i);
        if (descMatch) {
          description = decodeHtml(descMatch[1].replace(/\\n/g, '\n'));
        }
      }
    } catch (e: any) {
      console.warn('Watch page fetch error:', e?.message);
    }

    const detectedShort = isShort || (duration_seconds > 0 && duration_seconds <= 60);

    return res.json({
      success: true,
      type: 'video',
      videoId,
      title: title || '',
      channel_name: channel_name || '',
      channel_url: channel_url || '',
      duration: duration || (detectedShort ? '0:60' : ''),
      duration_seconds,
      description: description || '',
      thumbnail: defaultThumbnail,
      thumbnail_hq: hqThumbnail,
      video_type: detectedShort ? 'short' : 'normal',
      youtube_url: detectedShort ? `https://www.youtube.com/shorts/${videoId}` : canonicalVideoUrl,
    });
  });

  // API endpoint to extract videos and/or Shorts from a YouTube channel
  app.get('/api/youtube-channel-videos', async (req, res) => {
    const rawUrl = (req.query.url as string || '').trim();
    const limitParam = (req.query.limit as string || '30').trim().toLowerCase();
    const typeParam = (req.query.type as string || 'all').trim().toLowerCase();
    const isAll = limitParam === 'all' || limitParam === 'جميع' || limitParam === '0' || limitParam === 'كل';
    const parsedLimit = parseInt(limitParam, 10);
    const limit = isAll ? 500 : (isNaN(parsedLimit) ? 30 : Math.min(Math.max(parsedLimit, 1), 500));

    if (!rawUrl) {
      return res.status(400).json({ success: false, error: 'Channel URL is required' });
    }

    let channelUrl = rawUrl;
    if (channelUrl.startsWith('@')) {
      channelUrl = `https://www.youtube.com/${channelUrl}`;
    } else if (!channelUrl.startsWith('http')) {
      channelUrl = `https://www.youtube.com/@${channelUrl}`;
    }

    if (!isAllowedYoutubeUrl(channelUrl)) {
      return res.status(400).json({ success: false, error: 'Only official YouTube channel URLs are allowed' });
    }

    const urlImpliesShorts = /\/shorts\/?$/i.test(channelUrl);
    const contentType = typeParam === 'shorts' || typeParam === 'short' || (typeParam === 'all' && urlImpliesShorts)
      ? 'shorts'
      : typeParam === 'videos' || typeParam === 'normal'
      ? 'videos'
      : 'all';

    const baseUrl = channelUrl.replace(/\/(videos|featured|shorts|playlists|community|streams|live)\/?$/i, '');
    const videosPageUrl = `${baseUrl}/videos`;
    const shortsPageUrl = `${baseUrl}/shorts`;

    const fetchHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept-Language': 'ar,en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    };

    try {
      let channelName = '';
      let channelId = '';
      const videos: any[] = [];
      const seenVideoIds = new Set<string>();

      const extractChannelIdentity = (htmlStr: string) => {
        if (!channelName) {
          const titleMatch = htmlStr.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i) ||
                             htmlStr.match(/<meta\s+name="title"\s+content="([^"]+)"/i) ||
                             htmlStr.match(/<title>([^<]+?)(?:\s*-\s*YouTube)?<\/title>/i);
          if (titleMatch) {
            channelName = decodeHtml(titleMatch[1]);
          }
        }
        if (!channelId) {
          const channelIdMatch = htmlStr.match(/"channelId":"(UC[a-zA-Z0-9_-]+)"/i) ||
                                 htmlStr.match(/<meta\s+itemprop="channelId"\s+content="(UC[a-zA-Z0-9_-]+)"/i) ||
                                 htmlStr.match(/"externalId":"(UC[a-zA-Z0-9_-]+)"/i);
          if (channelIdMatch) {
            channelId = channelIdMatch[1];
          }
        }
      };

      // Strategy A: Regular Videos (when contentType is 'videos' or 'all')
      if (contentType === 'videos' || contentType === 'all') {
        try {
          const response = await fetch(videosPageUrl, {
            headers: fetchHeaders,
            signal: AbortSignal.timeout(10000),
          });
          if (response.ok) {
            const html = await response.text();
            extractChannelIdentity(html);

            const videoRendererRegex = /"videoRenderer":\s*\{([\s\S]*?)(?="videoRenderer"|"continuationItemRenderer"|\}\}\]\}|\}\]\}|,\s*"trackingParams")/g;
            let match;
            while ((match = videoRendererRegex.exec(html)) !== null && videos.length < limit) {
              const block = match[1];
              const idMatch = block.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
              if (!idMatch) continue;
              const vId = idMatch[1];
              if (seenVideoIds.has(vId)) continue;
              seenVideoIds.add(vId);

              let vTitle = '';
              const titleM = block.match(/"title":\s*\{\s*"runs":\s*\[\s*\{\s*"text":"([^"]+)"/i) ||
                             block.match(/"title":\s*\{\s*"simpleText":"([^"]+)"/i);
              if (titleM) {
                vTitle = decodeHtml(titleM[1]);
              }

              let vDuration = '';
              const lenM = block.match(/"lengthText":\s*\{\s*"simpleText":"([^"]+)"/i) ||
                           block.match(/"lengthText":\s*\{\s*"accessibility":\s*\{\s*"accessibilityData":\s*\{\s*"label":"([^"]+)"/i);
              if (lenM) {
                vDuration = lenM[1];
              }

              let vDesc = '';
              const descM = block.match(/"descriptionSnippet":\s*\{\s*"runs":\s*\[\s*\{\s*"text":"([^"]+)"/i);
              if (descM) {
                vDesc = decodeHtml(descM[1]);
              }

              videos.push({
                videoId: vId,
                youtube_url: `https://www.youtube.com/watch?v=${vId}`,
                title: vTitle || '',
                duration: vDuration,
                thumbnail: `https://img.youtube.com/vi/${vId}/hqdefault.jpg`,
                channel_name: channelName,
                video_type: 'normal',
                description: vDesc,
              });
            }
          }
        } catch (vidErr) {
          console.warn('Regular videos page fetch error:', vidErr);
        }
      }

      // Strategy B: Fetch Shorts page (when contentType is 'shorts' or 'all')
      if ((contentType === 'shorts' || contentType === 'all') && videos.length < limit) {
        try {
          const shortsRes = await fetch(shortsPageUrl, {
            headers: fetchHeaders,
            signal: AbortSignal.timeout(10000),
          });
          if (shortsRes.ok) {
            const shortsHtml = await shortsRes.text();
            extractChannelIdentity(shortsHtml);

            // 1. Modern YouTube shortsLockupViewModel format
            const lockupRegex = /"shortsLockupViewModel":\s*\{([\s\S]*?)(?="shortsLockupViewModel"|"continuationItemRenderer"|\}\}\}\}\])/g;
            let lockupMatch;
            while ((lockupMatch = lockupRegex.exec(shortsHtml)) !== null && videos.length < limit) {
              const lBlock = lockupMatch[1];
              const idMatch =
                lBlock.match(/"videoId":"([a-zA-Z0-9_-]{11})"/) ||
                lBlock.match(/shorts-shelf-item-([a-zA-Z0-9_-]{11})/) ||
                lBlock.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
              if (!idMatch) continue;
              const rId = idMatch[1];
              if (seenVideoIds.has(rId)) continue;
              seenVideoIds.add(rId);

              let rTitle = '';
              const primaryTextM = lBlock.match(/"overlayMetadata":\s*\{\s*"primaryText":\s*\{\s*"content":"([^"]+)"/i) ||
                                   lBlock.match(/"primaryText":\s*\{\s*"content":"([^"]+)"/i);
              if (primaryTextM) {
                rTitle = decodeHtml(primaryTextM[1]);
              } else {
                const accM = lBlock.match(/"accessibilityText":"([^"]+)"/i);
                if (accM) {
                  rTitle = decodeHtml(
                    accM[1]
                      .replace(/,\s*[\d.,]+\s*(?:ألف|مليون|ألف مشاهدة|مشاهدة|views|K views|M views).*$/i, '')
                      .replace(/\s*-\s*(?:play Short|تشغيل Short).*$/i, '')
                      .trim()
                  );
                }
              }

              let rThumb = `https://img.youtube.com/vi/${rId}/hqdefault.jpg`;
              const thumbM = lBlock.match(/"url":"(https:\/\/i\.ytimg\.com\/vi\/[^"]+)"/i);
              if (thumbM && thumbM[1]) {
                rThumb = thumbM[1].replace(/\\u0026/g, '&');
              }

              videos.push({
                videoId: rId,
                youtube_url: `https://www.youtube.com/shorts/${rId}`,
                title: rTitle || '',
                duration: '0:60',
                thumbnail: rThumb,
                channel_name: channelName,
                video_type: 'short',
                description: '',
              });
            }

            // 2. Legacy reelItemRenderer format
            const reelRegex = /"reelItemRenderer":\s*\{([\s\S]*?)(?="reelItemRenderer"|"continuationItemRenderer"|\}\}\]\}|\}\]\}|,\s*"trackingParams")/g;
            let reelMatch;
            while ((reelMatch = reelRegex.exec(shortsHtml)) !== null && videos.length < limit) {
              const rBlock = reelMatch[1];
              const rIdMatch = rBlock.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
              if (!rIdMatch) continue;
              const rId = rIdMatch[1];
              if (seenVideoIds.has(rId)) continue;
              seenVideoIds.add(rId);

              let rTitle = '';
              const rTitleM = rBlock.match(/"headline":\s*\{\s*"simpleText":"([^"]+)"/i) ||
                              rBlock.match(/"headline":\s*\{\s*"runs":\s*\[\s*\{\s*"text":"([^"]+)"/i);
              if (rTitleM) rTitle = decodeHtml(rTitleM[1]);

              videos.push({
                videoId: rId,
                youtube_url: `https://www.youtube.com/shorts/${rId}`,
                title: rTitle || '',
                duration: '0:60',
                thumbnail: `https://img.youtube.com/vi/${rId}/hqdefault.jpg`,
                channel_name: channelName,
                video_type: 'short',
                description: '',
              });
            }

            // 3. Fallback: scan reelWatchEndpoint if still empty
            if (videos.length < limit) {
              const endpointRegex = /"reelWatchEndpoint":\s*\{\s*"videoId":"([a-zA-Z0-9_-]{11})"/g;
              let epMatch;
              while ((epMatch = endpointRegex.exec(shortsHtml)) !== null && videos.length < limit) {
                const rId = epMatch[1];
                if (seenVideoIds.has(rId)) continue;
                seenVideoIds.add(rId);
                videos.push({
                  videoId: rId,
                  youtube_url: `https://www.youtube.com/shorts/${rId}`,
                  title: '',
                  duration: '0:60',
                  thumbnail: `https://img.youtube.com/vi/${rId}/hqdefault.jpg`,
                  channel_name: channelName,
                  video_type: 'short',
                  description: '',
                });
              }
            }
          }
        } catch (shortsErr) {
          console.warn('Shorts page fetch error:', shortsErr);
        }
      }

      // Strategy C: If regular videos requested and still < limit, check RSS feed
      if (contentType !== 'shorts' && videos.length < limit && channelId) {
        try {
          const rssRes = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, {
            headers: fetchHeaders,
            signal: AbortSignal.timeout(10000),
          });
          if (rssRes.ok) {
            const xml = await rssRes.text();
            const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
            let entryMatch;
            while ((entryMatch = entryRegex.exec(xml)) !== null && videos.length < limit) {
              const entry = entryMatch[1];
              const idM = entry.match(/<yt:videoId>([a-zA-Z0-9_-]{11})<\/yt:videoId>/);
              if (!idM) continue;
              const vId = idM[1];
              if (seenVideoIds.has(vId)) continue;
              seenVideoIds.add(vId);

              const titleM = entry.match(/<title>([^<]+)<\/title>/);
              const descM = entry.match(/<media:description>([\s\S]*?)<\/media:description>/);

              videos.push({
                videoId: vId,
                youtube_url: `https://www.youtube.com/watch?v=${vId}`,
                title: titleM ? decodeHtml(titleM[1]) : '',
                duration: '',
                thumbnail: `https://img.youtube.com/vi/${vId}/hqdefault.jpg`,
                channel_name: channelName,
                video_type: 'normal',
                description: descM ? decodeHtml(descM[1]).slice(0, 300) : '',
              });
            }
          }
        } catch (rssErr) {
          console.warn('RSS feed fetch error:', rssErr);
        }
      }

      // Enrich any items missing title or channel_name via YouTube oEmbed
      const itemsNeedingMeta = videos.filter((v) => !v.title || !v.channel_name).slice(0, 40);
      if (itemsNeedingMeta.length > 0) {
        await Promise.all(
          itemsNeedingMeta.map(async (item) => {
            try {
              const oRes = await fetch(
                `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${item.videoId}`)}&format=json`,
                { headers: fetchHeaders, signal: AbortSignal.timeout(7000) }
              );
              if (oRes.ok) {
                const oData: any = await oRes.json();
                if (!item.title && oData.title) item.title = oData.title;
                if (!item.channel_name && oData.author_name) {
                  item.channel_name = oData.author_name;
                  if (!channelName) channelName = oData.author_name;
                }
              }
            } catch {}
            if (!item.title) {
              item.title = item.video_type === 'short' ? `مقطع قصير ${item.videoId}` : `فيديو ${item.videoId}`;
            }
            if (!item.channel_name && channelName) {
              item.channel_name = channelName;
            }
          })
        );
      }

      for (const item of videos) {
        if (!item.channel_name && channelName) item.channel_name = channelName;
        if (!item.title) {
          item.title = item.video_type === 'short' ? `مقطع قصير ${item.videoId}` : `فيديو ${item.videoId}`;
        }
      }

      return res.json({
        success: true,
        channel_name: channelName,
        channel_id: channelId,
        channel_url: baseUrl,
        count: videos.length,
        is_all: isAll,
        videos,
      });
    } catch (err: any) {
      console.error('Error fetching channel videos:', err?.message);
      return res.status(500).json({ success: false, error: err?.message || 'Failed to fetch channel videos' });
    }
  });

  // API endpoint to check if any of the given YouTube channels are currently LIVE
  app.post('/api/check-live-streams', async (req, res) => {
    if (!checkProxyRateLimit(`live:${getClientIp(req)}`, 20)) {
      return res.status(429).json({ success: false, error: 'Too many live stream checks. Please wait.' });
    }
    const rawChannels = req.body?.channels;
    if (!Array.isArray(rawChannels) || rawChannels.length === 0) {
      return res.json({ success: true, liveStreams: [] });
    }
    const channels = rawChannels.slice(0, 15);

    const fetchHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept-Language': 'ar,en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    };

    const liveStreams: any[] = [];

    const checkChannelLive = async (ch: { id?: string; name?: string; youtube_url?: string }) => {
      const chName = (ch.name || '').trim();
      const isDemo = chName.includes('تجريبي') || chName.includes('Demo') || (ch.youtube_url || '').includes('demo');
      if (isDemo) {
        const demoVideoId = 'jfKfPfyJRdk';
        return {
          id: `live_demo_${ch.id || '1'}`,
          videoId: demoVideoId,
          title: `${chName} - بث تجريبي مباشر الآن`,
          channel_id: ch.id || '',
          channel_name: chName || 'قناة البث التجريبي',
          youtube_url: ch.youtube_url || `https://www.youtube.com/watch?v=${demoVideoId}`,
          thumbnail: `https://img.youtube.com/vi/${demoVideoId}/hqdefault.jpg`,
          video_type: 'live',
          is_live: true,
          duration: 'مباشر',
        };
      }

      let channelUrl = (ch.youtube_url || '').trim();
      if (!channelUrl) return null;

      if (channelUrl.startsWith('@')) {
        channelUrl = `https://www.youtube.com/${channelUrl}`;
      } else if (!channelUrl.startsWith('http')) {
        channelUrl = `https://www.youtube.com/@${channelUrl}`;
      }

      if (!isAllowedYoutubeUrl(channelUrl)) return null;

      const baseUrl = channelUrl.replace(/\/(videos|featured|shorts|playlists|community|live)\/?$/, '');
      const livePageUrl = `${baseUrl}/live`;

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);

        const response = await fetch(livePageUrl, {
          headers: fetchHeaders,
          redirect: 'follow',
          signal: controller.signal,
        });
        clearTimeout(timeout);

        if (!response.ok) return null;

        const html = await response.text();

        const isLive =
          html.includes('"isLive":true') ||
          html.includes('"isLiveContent":true') ||
          html.includes('BADGE_STYLE_TYPE_LIVE_NOW') ||
          html.includes('"status":"LIVE"') ||
          html.includes('"LIVE_NOW"');

        if (!isLive) return null;

        const finalUrl = response.url || '';
        const vIdMatch =
          finalUrl.match(/[?&]v=([a-zA-Z0-9_-]{11})/) ||
          html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);

        if (!vIdMatch) return null;
        const videoId = vIdMatch[1];

        let title = '';
        const titleMatch =
          html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i) ||
          html.match(/<title>([^<]+?)(?:\s*-\s*YouTube)?<\/title>/i) ||
          html.match(/"title":\s*\{\s*"runs":\s*\[\s*\{\s*"text":"([^"]+)"/i);
        if (titleMatch) title = decodeHtml(titleMatch[1]);

        return {
          id: `live_${videoId}`,
          videoId,
          title: title || `${ch.name || 'بث مباشر'} - مباشر الآن`,
          channel_id: ch.id || '',
          channel_name: ch.name || '',
          youtube_url: `https://www.youtube.com/watch?v=${videoId}`,
          thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
          video_type: 'live',
          is_live: true,
          duration: 'مباشر',
        };
      } catch {
        return null;
      }
    };

    try {
      const results = await Promise.all(channels.map((ch) => checkChannelLive(ch)));
      for (const item of results) {
        if (item) liveStreams.push(item);
      }
      return res.json({ success: true, liveStreams });
    } catch {
      return res.json({ success: true, liveStreams: [] });
    }
  });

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

  const getAabSigningFingerprint = async (aabFilePath: string): Promise<{ sha1: string; sha256: string }> => {
    try {
      const { execFile, exec } = await import('child_process');
      const { promisify } = await import('util');
      const execFileAsync = promisify(execFile);
      const execAsync = promisify(exec);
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

      // Fallback using unzip + openssl (always installed in Linux containers)
      const { stdout: sslOut } = await execAsync(
        `unzip -p "${aabFilePath}" "META-INF/*.RSA" "META-INF/*.DSA" "META-INF/*.EC" 2>/dev/null | openssl pkcs7 -inform DER -print_certs 2>/dev/null | openssl x509 -noout -fingerprint -sha1 -sha256 2>/dev/null`,
        { timeout: 8000 }
      );
      const s1 = sslOut.match(/sha1 Fingerprint=([0-9A-F:]{59})/i);
      const s256 = sslOut.match(/sha256 Fingerprint=([0-9A-F:]{95})/i);
      if (s1) {
        return {
          sha1: s1[1].toUpperCase(),
          sha256: s256 ? s256[1].toUpperCase() : '',
        };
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
        const { exec } = await import('child_process');
        const { promisify } = await import('util');
        const execAsync = promisify(exec);
        await execAsync(
          `unzip -p "${foundAab.filePath}" "META-INF/*.RSA" 2>/dev/null | openssl pkcs7 -inform DER -print_certs 2>/dev/null | sed -n '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/p' > "${PERSISTENT_PEM_FILE}"`,
          { timeout: 8000 }
        );
        if (fs.existsSync(PERSISTENT_PEM_FILE) && fs.statSync(PERSISTENT_PEM_FILE).size > 100) {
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
          if (baseName === 'index.html' || baseName === 'sw.js' || baseName === 'manifest.json') {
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

