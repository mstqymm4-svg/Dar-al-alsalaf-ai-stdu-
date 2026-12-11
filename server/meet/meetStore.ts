import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  MeetingRecord,
  MeetingSettings,
  MeetingType,
  HostMeetingSummary,
  PublicMeetingInfo,
  MeetWsTokenPayload,
} from './meetTypes.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const RUNTIME_DIR = path.join(ROOT_DIR, 'runtime-data');
const PRIMARY_STORE_PATH = path.join(RUNTIME_DIR, 'meet_store.json');
const FALLBACK_STORE_PATH = '/tmp/dar_meet_store.json';
const MEET_UPLOADS_DIR = path.join(RUNTIME_DIR, 'meet_files');

export const DEFAULT_MEETING_SETTINGS: MeetingSettings = {
  waitingRoomEnabled: false,
  isLocked: false,
  allowParticipantUnmute: true,
  allowParticipantCamera: true,
  allowParticipantScreenShare: false,
  allowPublicChat: true,
  allowPrivateChat: true,
  allowFileShare: true,
  allowWhiteboardEdit: false,
};

interface MeetPersistedData {
  meetings: MeetingRecord[];
  updatedAt: string;
}

// Cryptographic signing secret for short-lived MEET WS/wait tokens (persisted safely across restarts)
const MEET_SECRET_PATH = path.join(RUNTIME_DIR, '.meet_token_secret');
function loadOrCreateMeetTokenSecret(): string {
  if (process.env.MEET_TOKEN_SECRET && process.env.MEET_TOKEN_SECRET.trim().length >= 16) {
    return process.env.MEET_TOKEN_SECRET.trim();
  }
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  try {
    if (fs.existsSync(MEET_SECRET_PATH)) {
      const saved = fs.readFileSync(MEET_SECRET_PATH, 'utf-8').trim();
      if (saved.length >= 32) return saved;
    }
    if (!fs.existsSync(RUNTIME_DIR)) fs.mkdirSync(RUNTIME_DIR, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(MEET_SECRET_PATH, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}
const MEET_TOKEN_SECRET = loadOrCreateMeetTokenSecret();

export function ensureMeetUploadsDir(): string {
  try {
    if (!fs.existsSync(MEET_UPLOADS_DIR)) {
      fs.mkdirSync(MEET_UPLOADS_DIR, { recursive: true });
    }
    return MEET_UPLOADS_DIR;
  } catch {
    const tmpDir = '/tmp/dar_meet_files';
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    return tmpDir;
  }
}

export function normalizeMeetingCode(raw: string): string {
  return String(raw || '').replace(/\D+/g, '').slice(0, 12);
}

export function formatMeetingCode(code: string): string {
  const digits = normalizeMeetingCode(code);
  if (digits.length === 9) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return digits.replace(/(\d{3})(?=\d)/g, '$1 ').trim();
}

export function generateMeetingCode(existingCodes: Set<string>): string {
  for (let i = 0; i < 30; i++) {
    // 9-digit unpredictable cryptographic meeting code (100000000 - 999999999)
    const num = crypto.randomInt(100_000_000, 1_000_000_000);
    const code = String(num);
    if (!existingCodes.has(code)) return code;
  }
  return String(crypto.randomInt(100_000_000, 1_000_000_000));
}

export function generatePasscode(): string {
  // 6-digit cryptographically random passcode
  return String(crypto.randomInt(100_000, 1_000_000));
}

export function hashPasscode(plainPasscode: string): string {
  const clean = String(plainPasscode || '').trim();
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasscode(plainPasscode: string, storedHash: string): boolean {
  const clean = String(plainPasscode || '').trim();
  if (!clean || !storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  try {
    const actual = crypto.scryptSync(clean, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function signMeetToken(payload: MeetWsTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', MEET_TOKEN_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyMeetToken(token: string): MeetWsTokenPayload | null {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', MEET_TOKEN_SECRET).update(body).digest('base64url');
  try {
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as MeetWsTokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    if (parsed.role !== 'host' && parsed.role !== 'participant') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function deriveUserUidFromEmail(email: string): string {
  const clean = String(email || '').trim().toLowerCase();
  return 'u_' + crypto.createHash('sha256').update(clean).digest('hex').slice(0, 24);
}

// ─── Passcode Brute-Force Rate Limiter ────────────────────────────────────────
interface RateBucket {
  failures: number[];
  lockedUntil: number;
}
const passcodeRateMap = new Map<string, RateBucket>();
const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

export function checkPasscodeRateLimit(clientIp: string, meetingCode: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const key = `${clientIp}::${normalizeMeetingCode(meetingCode)}`;
  const now = Date.now();
  const bucket = passcodeRateMap.get(key);
  if (!bucket) return { allowed: true, retryAfterSeconds: 0 };
  if (bucket.lockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((bucket.lockedUntil - now) / 1000),
    };
  }
  bucket.failures = bucket.failures.filter((t) => now - t < RATE_WINDOW_MS);
  if (bucket.failures.length === 0) {
    passcodeRateMap.delete(key);
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordFailedPasscodeAttempt(clientIp: string, meetingCode: string): {
  locked: boolean;
  remainingAttempts: number;
  retryAfterSeconds: number;
} {
  const key = `${clientIp}::${normalizeMeetingCode(meetingCode)}`;
  const now = Date.now();
  const bucket = passcodeRateMap.get(key) || { failures: [], lockedUntil: 0 };
  bucket.failures = bucket.failures.filter((t) => now - t < RATE_WINDOW_MS);
  bucket.failures.push(now);
  if (bucket.failures.length >= MAX_FAILED_ATTEMPTS) {
    bucket.lockedUntil = now + LOCKOUT_MS;
    passcodeRateMap.set(key, bucket);
    return {
      locked: true,
      remainingAttempts: 0,
      retryAfterSeconds: Math.ceil(LOCKOUT_MS / 1000),
    };
  }
  passcodeRateMap.set(key, bucket);
  return {
    locked: false,
    remainingAttempts: MAX_FAILED_ATTEMPTS - bucket.failures.length,
    retryAfterSeconds: 0,
  };
}

export function clearPasscodeFailures(clientIp: string, meetingCode: string): void {
  passcodeRateMap.delete(`${clientIp}::${normalizeMeetingCode(meetingCode)}`);
}

// ─── Persistent Isolated Meeting Store ────────────────────────────────────────
class MeetStore {
  private meetings = new Map<string, MeetingRecord>(); // keyed by id
  private codeIndex = new Map<string, string>(); // meetingCode -> id
  private slugIndex = new Map<string, string>(); // inviteSlug -> id

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    for (const filePath of [PRIMARY_STORE_PATH, FALLBACK_STORE_PATH]) {
      try {
        if (fs.existsSync(filePath)) {
          const raw = fs.readFileSync(filePath, 'utf-8');
          const parsed = JSON.parse(raw) as MeetPersistedData;
          if (parsed && Array.isArray(parsed.meetings)) {
            this.meetings.clear();
            this.codeIndex.clear();
            this.slugIndex.clear();
            for (const m of parsed.meetings) {
              if (m && m.id && m.meetingCode) {
                this.meetings.set(m.id, m);
                this.codeIndex.set(normalizeMeetingCode(m.meetingCode), m.id);
                if (m.inviteSlug) this.slugIndex.set(m.inviteSlug, m.id);
              }
            }
            return;
          }
        }
      } catch (err) {
        console.warn('[meet-store] Failed to read persisted store:', err);
      }
    }
  }

  private persist(): void {
    const payload: MeetPersistedData = {
      meetings: Array.from(this.meetings.values()),
      updatedAt: new Date().toISOString(),
    };
    const serialized = JSON.stringify(payload, null, 2);
    for (const targetPath of [PRIMARY_STORE_PATH, FALLBACK_STORE_PATH]) {
      try {
        const dir = path.dirname(targetPath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmp, serialized, 'utf-8');
        fs.renameSync(tmp, targetPath);
        return;
      } catch {
        // try fallback
      }
    }
  }

  createMeeting(params: {
    title: string;
    description?: string;
    hostEmail: string;
    hostName: string;
    type?: MeetingType;
    scheduledStartAt?: string | null;
    maxParticipants?: number;
    settings?: Partial<MeetingSettings>;
    customPasscode?: string;
  }): { meeting: MeetingRecord; plainPasscode: string } {
    const existingCodes = new Set(this.codeIndex.keys());
    const meetingCode = generateMeetingCode(existingCodes);
    const plainPasscode =
      params.customPasscode && /^[0-9a-zA-Z]{4,16}$/.test(params.customPasscode.trim())
        ? params.customPasscode.trim()
        : generatePasscode();

    const now = new Date().toISOString();
    const type: MeetingType =
      params.type === 'scheduled' || params.type === 'reusable' ? params.type : 'instant';
    const id = `meet_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inviteSlug = `${meetingCode}-${crypto.randomBytes(4).toString('hex')}`;
    const cleanEmail = String(params.hostEmail || '').trim().toLowerCase();

    const meeting: MeetingRecord = {
      id,
      meetingCode,
      title: String(params.title || 'DAR AL TAWHID Meeting').trim().slice(0, 200),
      description: String(params.description || '').trim().slice(0, 2000),
      hostUid: deriveUserUidFromEmail(cleanEmail),
      hostEmail: cleanEmail,
      hostName: String(params.hostName || cleanEmail.split('@')[0] || 'Host').trim().slice(0, 120),
      passcodeHash: hashPasscode(plainPasscode),
      passcodeVersion: 1,
      inviteSlug,
      type,
      status: type === 'scheduled' ? 'scheduled' : 'live',
      scheduledStartAt: params.scheduledStartAt ? String(params.scheduledStartAt).slice(0, 64) : null,
      startedAt: type === 'scheduled' ? null : now,
      endedAt: null,
      maxParticipants: Math.min(300, Math.max(2, Number(params.maxParticipants || 300))),
      peakParticipants: 0,
      settings: {
        ...DEFAULT_MEETING_SETTINGS,
        ...(params.settings || {}),
      },
      createdAt: now,
      updatedAt: now,
    };

    this.meetings.set(meeting.id, meeting);
    this.codeIndex.set(meeting.meetingCode, meeting.id);
    this.slugIndex.set(meeting.inviteSlug, meeting.id);
    this.persist();
    return { meeting, plainPasscode };
  }

  getById(id: string): MeetingRecord | null {
    return this.meetings.get(id) || null;
  }

  getByIdentifier(rawIdentifier: string): MeetingRecord | null {
    const clean = String(rawIdentifier || '').trim();
    if (!clean) return null;
    if (this.meetings.has(clean)) return this.meetings.get(clean) || null;
    const bySlug = this.slugIndex.get(clean);
    if (bySlug) return this.meetings.get(bySlug) || null;
    const digits = normalizeMeetingCode(clean);
    if (digits) {
      const byCode = this.codeIndex.get(digits);
      if (byCode) return this.meetings.get(byCode) || null;
    }
    return null;
  }

  listByHostEmail(hostEmail: string): MeetingRecord[] {
    const clean = String(hostEmail || '').trim().toLowerCase();
    const uid = deriveUserUidFromEmail(clean);
    return Array.from(this.meetings.values())
      .filter((m) => m.hostUid === uid || m.hostEmail === clean)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  updateMeeting(id: string, updater: (m: MeetingRecord) => void): MeetingRecord | null {
    const existing = this.meetings.get(id);
    if (!existing) return null;
    updater(existing);
    existing.updatedAt = new Date().toISOString();
    this.meetings.set(id, existing);
    this.persist();
    return existing;
  }

  regeneratePasscode(id: string): { meeting: MeetingRecord; plainPasscode: string } | null {
    const existing = this.meetings.get(id);
    if (!existing) return null;
    const plainPasscode = generatePasscode();
    existing.passcodeHash = hashPasscode(plainPasscode);
    existing.passcodeVersion = (existing.passcodeVersion || 1) + 1;
    existing.updatedAt = new Date().toISOString();
    this.meetings.set(id, existing);
    this.persist();
    return { meeting: existing, plainPasscode };
  }

  deleteMeeting(id: string): boolean {
    const existing = this.meetings.get(id);
    if (!existing) return false;
    this.meetings.delete(id);
    this.codeIndex.delete(existing.meetingCode);
    this.slugIndex.delete(existing.inviteSlug);
    this.persist();
    return true;
  }

  toPublicInfo(m: MeetingRecord, activeParticipants = 0): PublicMeetingInfo {
    return {
      id: m.id,
      meetingCode: m.meetingCode,
      formattedCode: formatMeetingCode(m.meetingCode),
      title: m.title,
      description: m.description,
      hostName: m.hostName,
      type: m.type,
      status: m.status,
      scheduledStartAt: m.scheduledStartAt,
      startedAt: m.startedAt,
      endedAt: m.endedAt,
      maxParticipants: m.maxParticipants,
      activeParticipants,
      waitingRoomEnabled: m.settings.waitingRoomEnabled,
      isLocked: m.settings.isLocked,
      requiresPasscode: true,
    };
  }

  toHostSummary(m: MeetingRecord, activeParticipants = 0): HostMeetingSummary {
    return {
      ...this.toPublicInfo(m, activeParticipants),
      inviteSlug: m.inviteSlug,
      settings: { ...m.settings },
      peakParticipants: m.peakParticipants,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    };
  }
}

export const meetStore = new MeetStore();
