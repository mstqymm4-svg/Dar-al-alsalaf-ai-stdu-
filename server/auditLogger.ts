import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export type AuditOutcome = 'success' | 'failure' | 'denied';

export interface AuditLogEntry {
  id: string;
  requestId: string;
  timestamp: string;
  event: string;
  actor: string;
  outcome: AuditOutcome;
  resource: string;
  ip: string;
  details?: Record<string, string | number | boolean | null>;
}

const persistentBaseDir = (process.env.PERSISTENT_DATA_DIR || '').trim();
const AUDIT_LOG_PATH = persistentBaseDir
  ? path.resolve(persistentBaseDir, 'runtime-data', 'audit_logs.jsonl')
  : path.resolve(process.cwd(), 'runtime-data', 'audit_logs.jsonl');
const MAX_MEMORY_LOGS = 500;
const SENSITIVE_KEY_RE = /(password|pass|otp|token|secret|key|authorization|cookie|credential|hash)/i;

const recentLogs: AuditLogEntry[] = [];

function loadRecentLogsFromDisk() {
  try {
    if (!fs.existsSync(AUDIT_LOG_PATH)) return;
    const raw = fs.readFileSync(AUDIT_LOG_PATH, 'utf-8');
    const lines = raw.split('\n').filter(Boolean);
    const tail = lines.slice(-MAX_MEMORY_LOGS);
    for (const line of tail) {
      try {
        const parsed = JSON.parse(line) as AuditLogEntry;
        if (parsed && parsed.event && parsed.timestamp) {
          recentLogs.push(parsed);
        }
      } catch {
        // Skip malformed line safely
      }
    }
  } catch {
    // Non-fatal on boot
  }
}

loadRecentLogsFromDisk();

function sanitizeDetails(
  details?: Record<string, unknown>
): Record<string, string | number | boolean | null> | undefined {
  if (!details || typeof details !== 'object') return undefined;
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(details)) {
    if (SENSITIVE_KEY_RE.test(k)) continue;
    if (v === null || v === undefined) {
      out[k] = null;
    } else if (typeof v === 'boolean' || typeof v === 'number') {
      out[k] = Number.isFinite(v) || typeof v === 'boolean' ? v : null;
    } else if (typeof v === 'string') {
      out[k] = v.slice(0, 240);
    } else {
      out[k] = String(v).slice(0, 120);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function logAuditEvent(input: {
  event: string;
  actor?: string | null;
  outcome: AuditOutcome;
  resource?: string;
  ip?: string;
  requestId?: string;
  details?: Record<string, unknown>;
}): AuditLogEntry {
  const entry: AuditLogEntry = {
    id: `aud_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    requestId: input.requestId || crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    event: String(input.event || 'unknown').slice(0, 80),
    actor: String(input.actor || 'anonymous').trim().toLowerCase().slice(0, 256),
    outcome: input.outcome,
    resource: String(input.resource || '').slice(0, 200),
    ip: String(input.ip || 'unknown').slice(0, 64),
    details: sanitizeDetails(input.details),
  };

  recentLogs.unshift(entry);
  if (recentLogs.length > MAX_MEMORY_LOGS) {
    recentLogs.length = MAX_MEMORY_LOGS;
  }

  try {
    const dir = path.dirname(AUDIT_LOG_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.appendFileSync(AUDIT_LOG_PATH, `${JSON.stringify(entry)}\n`, {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch {
    // Keep server running if disk write temporarily fails
  }

  return entry;
}

export function getRecentAuditLogs(options?: {
  limit?: number;
  event?: string;
  outcome?: string;
}): AuditLogEntry[] {
  const max = Math.min(Math.max(Number(options?.limit) || 100, 1), MAX_MEMORY_LOGS);
  const eventFilter = String(options?.event || '').trim().toLowerCase();
  const outcomeFilter = String(options?.outcome || '').trim().toLowerCase();

  return recentLogs
    .filter((entry) => {
      if (eventFilter && !entry.event.toLowerCase().includes(eventFilter)) return false;
      if (outcomeFilter && entry.outcome !== outcomeFilter) return false;
      return true;
    })
    .slice(0, max);
}

export function isAuditLogReady(): boolean {
  try {
    const dir = path.dirname(AUDIT_LOG_PATH);
    if (!fs.existsSync(dir)) return true;
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}
