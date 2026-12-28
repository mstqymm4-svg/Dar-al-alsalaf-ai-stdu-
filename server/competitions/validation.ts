import type {
  CompetitionMode,
  CompetitionRole,
  CompetitionStatus,
  NotificationType,
  RegistrationStatus,
} from './types.ts';

export const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const VALID_MODES: CompetitionMode[] = ['remote', 'in_person'];

export const VALID_STATUSES: CompetitionStatus[] = [
  'draft',
  'published',
  'registration_open',
  'registration_closed',
  'ongoing',
  'completed',
  'cancelled',
  'archived',
];

export const PUBLIC_VISIBLE_STATUSES: CompetitionStatus[] = [
  'published',
  'registration_open',
  'registration_closed',
  'ongoing',
  'completed',
  'cancelled',
];

export const VALID_ROLES: CompetitionRole[] = [
  'system_admin',
  'competitions_manager',
  'organizer',
  'venue_supervisor',
  'data_reviewer',
];

export const VALID_REGISTRATION_STATUSES: RegistrationStatus[] = [
  'pending',
  'approved',
  'rejected',
  'cancelled',
];

export const VALID_NOTIFICATION_TYPES: NotificationType[] = [
  'new_competition',
  'registration_open',
  'registration_confirmed',
  'registration_rejected',
  'registration_cancelled',
  'reminder',
  'rescheduled',
  'cancelled',
  'participation_instructions',
  'results_announced',
  'competition_ended',
  'announcement',
];

export function isValidId(id: unknown): id is string {
  return typeof id === 'string' && SAFE_ID_RE.test(id);
}

export function cleanText(value: unknown, maxLen = 400): string {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function cleanMultilineText(value: unknown, maxLen = 4000): string {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function sanitizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 180 || !EMAIL_RE.test(email)) return null;
  return email;
}

export function sanitizeImageUrl(value: unknown): string {
  const s = cleanText(value, 1000);
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeExternalUrl(value: unknown): string {
  const s = cleanText(value, 1000);
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeIsoDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizeNumericString(value: unknown): string {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[٬\u066C\s]+/g, '')
    .replace(/[,\u066B]/g, '.')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .trim();
}

export function validateCoordinates(
  latValue: unknown,
  lngValue: unknown
): { ok: true; lat: number; lng: number } | { ok: false; error: string } {
  const latStr = normalizeNumericString(latValue);
  const lngStr = normalizeNumericString(lngValue);
  if (!latStr || !lngStr) {
    return { ok: false, error: 'يجب إدخال خط العرض وخط الطول للموقع الجغرافي' };
  }
  const lat = Number(latStr);
  const lng = Number(lngStr);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { ok: false, error: 'خط العرض غير صالح (يجب أن يكون بين -90 و 90)' };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { ok: false, error: 'خط الطول غير صالح (يجب أن يكون بين -180 و 180)' };
  }
  return {
    ok: true,
    lat: Math.round(lat * 1_000_000) / 1_000_000,
    lng: Math.round(lng * 1_000_000) / 1_000_000,
  };
}

export function parsePagination(
  query: Record<string, unknown>,
  defaultLimit = 20,
  maxLimit = 100
): { page: number; limit: number; offset: number } {
  const page = clampInt(query.page, 1, 10_000, 1);
  const limit = clampInt(query.limit, 1, maxLimit, defaultLimit);
  return { page, limit, offset: (page - 1) * limit };
}

export function paginate<T>(items: T[], page: number, limit: number) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * limit;
  return {
    items: items.slice(offset, offset + limit),
    pagination: {
      page: safePage,
      limit,
      total,
      totalPages,
      hasNext: safePage < totalPages,
      hasPrev: safePage > 1,
    },
  };
}
