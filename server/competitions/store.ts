import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CompetitionCategory,
  CompetitionsDatabase,
  CompetitionSettings,
} from './types.ts';

const DB_VERSION = 2;
const MAX_AUDIT_LOGS = 5000;
const MAX_IDEMPOTENCY = 1000;

export function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function makeUserKey(email: string): string {
  return crypto
    .createHash('sha256')
    .update(email.trim().toLowerCase())
    .digest('hex')
    .slice(0, 16);
}

export function makeCheckInCode(): string {
  const raw = crypto.randomBytes(9).toString('hex').toUpperCase();
  return `CHK-${raw.slice(0, 6)}-${raw.slice(6, 12)}-${raw.slice(12, 18)}`;
}

export function makeCertificateCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(12);
  let out = '';
  for (let i = 0; i < 12; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return `DAT-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

export function defaultSettings(): CompetitionSettings {
  return {
    systemEnabled: true,
    remoteEnabled: true,
    inPersonEnabled: true,
    defaultRequiresApproval: false,
    allowSelfCancellation: true,
    showRemainingSeatsPublicly: true,
    autoIssueQrOnApproval: true,
    certificateIssuerName: 'تطبيق دار التوحيد — قسم المسابقات',
    certificateFooterNote: 'شهادة صادرة وموثقة إلكترونياً من منصة دار التوحيد',
    supportContactEmail: '',
    supportContactPhone: '',
    notifyOnNewCompetition: true,
    notifyOnRegistrationConfirmed: true,
    notifyOnCancellationOrReschedule: true,
    defaultGlobeAutoRotate: false,
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  };
}

export function defaultCategories(): CompetitionCategory[] {
  const now = new Date().toISOString();
  const defs = [
    ['quran', 'القرآن الكريم وعلومه', 'مسابقات حفظ وتلاوة وتدبر القرآن الكريم', 'BookOpen', 1],
    ['aqeedah', 'العقيدة الإسلامية', 'مسابقات وبرامج في أصول الإيمان والتوحيد', 'Compass', 2],
    ['hadith', 'الحديث والسنة', 'مسابقات حفظ وفهم السنة النبوية المطهرة', 'ScrollText', 3],
    ['seerah', 'السيرة النبوية', 'برامج ومسابقات في سيرة النبي ﷺ', 'Landmark', 4],
    ['fiqh', 'الفقه وأصوله', 'مسابقات فقهية وتطبيقية ميسرة', 'Scale', 5],
    ['arabic', 'اللغة العربية والأدب', 'مسابقات البلاغة والشعر والخطابة', 'PenTool', 6],
    ['history', 'التاريخ الإسلامي', 'مسابقات في معالم التاريخ والحضارة الإسلامية', 'Globe', 7],
    ['athkar', 'الأذكار والآداب', 'مسابقات في الآداب الشرعية والأذكار اليومية', 'Sparkles', 8],
    ['youth', 'الناشئة والشباب', 'برامج تنافسية تربوية مخصصة للناشئة', 'Flame', 9],
    ['research', 'البحوث والمقالات', 'مسابقات إعداد البحوث العلمية والمقالات المحكمة', 'Layers', 10],
    ['community', 'اللقاءات المجتمعية', 'فعاليات ومسابقات حضورية عامة', 'Flag', 11],
    ['general', 'الثقافة الإسلامية العامة', 'مسابقات ثقافية متنوعة عن بُعد وحضورية', 'Trophy', 12],
  ] as const;

  return defs.map(([id, nameAr, description, icon, order]) => ({
    id,
    nameAr,
    description,
    icon,
    order,
    active: true,
    createdAt: now,
    updatedAt: now,
  }));
}

function emptyDb(): CompetitionsDatabase {
  return {
    version: DB_VERSION,
    categories: defaultCategories(),
    venues: [],
    competitions: [],
    registrations: [],
    attendance: [],
    roles: [],
    awards: [],
    certificates: [],
    notifications: [],
    settings: defaultSettings(),
    auditLogs: [],
    idempotency: [],
  };
}

function normalizeLoadedDb(raw: unknown): CompetitionsDatabase {
  if (!raw || typeof raw !== 'object') return emptyDb();
  const obj = raw as Record<string, unknown>;
  const base = emptyDb();

  // Safe migration from v1 (quiz-era) to v2 (remote & in-person ONLY):
  // Drops quiz-only arrays (questions, attempts, answers, leaderboards, achievements)
  // while preserving valid categories, auditLogs, and certificates/competitions if compatible.
  const categories = Array.isArray(obj.categories) && obj.categories.length > 0
    ? (obj.categories as CompetitionCategory[])
    : base.categories;

  const venues = Array.isArray(obj.venues) ? (obj.venues as CompetitionsDatabase['venues']) : [];

  const rawCompetitions = Array.isArray(obj.competitions) ? obj.competitions : [];
  const competitions: CompetitionsDatabase['competitions'] = rawCompetitions
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object' && typeof (c as Record<string, unknown>).id === 'string'))
    .map((c) => {
      // Only migrate competitions explicitly marked remote/in_person;
      // drop legacy quiz-only fields cleanly.
      const mode: 'remote' | 'in_person' = c.mode === 'in_person' ? 'in_person' : 'remote';
      const now = new Date().toISOString();
      const rawStatus = typeof c.status === 'string' ? c.status : 'draft';
      const validStatuses = new Set([
        'draft',
        'published',
        'registration_open',
        'registration_closed',
        'ongoing',
        'completed',
        'cancelled',
        'archived',
      ]);
      const status = (validStatuses.has(rawStatus)
        ? rawStatus
        : rawStatus === 'open'
        ? 'registration_open'
        : rawStatus === 'ended'
        ? 'completed'
        : 'draft') as CompetitionsDatabase['competitions'][number]['status'];

      return {
        id: String(c.id),
        mode,
        title: typeof c.title === 'string' ? c.title : 'مسابقة',
        shortDescription:
          typeof c.shortDescription === 'string'
            ? c.shortDescription
            : typeof c.description === 'string'
            ? c.description.slice(0, 240)
            : '',
        fullDescription:
          typeof c.fullDescription === 'string'
            ? c.fullDescription
            : typeof c.description === 'string'
            ? c.description
            : '',
        categoryId: (() => {
          const rawCat = typeof c.categoryId === 'string' ? c.categoryId.trim() : '';
          if (!rawCat) return 'general';
          if (categories.some((cat) => cat.id === rawCat)) return rawCat;
          const stripped = rawCat.startsWith('cat_') ? rawCat.slice(4) : rawCat;
          if (categories.some((cat) => cat.id === stripped)) return stripped;
          return 'general';
        })(),
        organizer: typeof c.organizer === 'string' ? c.organizer : 'دار التوحيد',
        coverImageUrl: typeof c.coverImageUrl === 'string' ? c.coverImageUrl : '',
        status,
        startAt: typeof c.startAt === 'string' ? c.startAt : null,
        endAt: typeof c.endAt === 'string' ? c.endAt : null,
        registrationOpenAt: typeof c.registrationOpenAt === 'string' ? c.registrationOpenAt : null,
        registrationDeadline: typeof c.registrationDeadline === 'string' ? c.registrationDeadline : null,
        participationTerms:
          typeof c.participationTerms === 'string' ? c.participationTerms : '',
        contactDetails: typeof c.contactDetails === 'string' ? c.contactDetails : '',
        maxSeats: typeof c.maxSeats === 'number' && Number.isFinite(c.maxSeats) ? c.maxSeats : null,
        requiresApproval: Boolean(c.requiresApproval),
        featured: Boolean(c.featured),
        remoteDetails:
          mode === 'remote' && c.remoteDetails && typeof c.remoteDetails === 'object'
            ? (c.remoteDetails as CompetitionsDatabase['competitions'][number]['remoteDetails'])
            : mode === 'remote'
            ? {
                method: '',
                platform: '',
                participationUrl: '',
                showUrlOnlyWhenApproved: false,
                entryInstructions: '',
                windowStartAt: typeof c.startAt === 'string' ? c.startAt : null,
                windowEndAt: typeof c.endAt === 'string' ? c.endAt : null,
              }
            : null,
        inPersonDetails:
          mode === 'in_person' && c.inPersonDetails && typeof c.inPersonDetails === 'object'
            ? (c.inPersonDetails as CompetitionsDatabase['competitions'][number]['inPersonDetails'])
            : null,
        createdBy: typeof c.createdBy === 'string' ? c.createdBy : 'system',
        updatedBy: typeof c.updatedBy === 'string' ? c.updatedBy : 'system',
        createdAt: typeof c.createdAt === 'string' ? c.createdAt : now,
        updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : now,
      };
    });

  // Preserve non-quiz legacy certificates cleanly mapped to new schema
  const rawCerts = Array.isArray(obj.certificates) ? obj.certificates : [];
  const certificates: CompetitionsDatabase['certificates'] = rawCerts
    .filter((cert): cert is Record<string, unknown> => Boolean(cert && typeof cert === 'object' && typeof (cert as Record<string, unknown>).code === 'string'))
    .map((cert) => ({
      id: typeof cert.id === 'string' ? cert.id : makeId('cert'),
      code: String(cert.code),
      kind: cert.kind === 'winner' ? 'winner' : 'participation',
      competitionId: typeof cert.competitionId === 'string' ? cert.competitionId : '',
      competitionTitle: typeof cert.competitionTitle === 'string' ? cert.competitionTitle : '',
      competitionMode: cert.competitionMode === 'in_person' ? 'in_person' : 'remote',
      categoryName: typeof cert.categoryName === 'string' ? cert.categoryName : '',
      registrationId: typeof cert.registrationId === 'string' ? cert.registrationId : '',
      userEmail: typeof cert.userEmail === 'string' ? cert.userEmail : '',
      recipientName: typeof cert.recipientName === 'string' ? cert.recipientName : 'مشارك',
      rank: typeof cert.rank === 'number' ? cert.rank : null,
      awardTitle: typeof cert.awardTitle === 'string' ? cert.awardTitle : '',
      revoked: Boolean(cert.revoked),
      revokedReason: typeof cert.revokedReason === 'string' ? cert.revokedReason : '',
      revokedBy: typeof cert.revokedBy === 'string' ? cert.revokedBy : null,
      revokedAt: typeof cert.revokedAt === 'string' ? cert.revokedAt : null,
      issuedBy: typeof cert.issuedBy === 'string' ? cert.issuedBy : 'system',
      issuedAt: typeof cert.issuedAt === 'string' ? cert.issuedAt : new Date().toISOString(),
    }));

  const rawSettings = obj.settings && typeof obj.settings === 'object'
    ? (obj.settings as Partial<CompetitionSettings>)
    : {};

  return {
    version: DB_VERSION,
    categories,
    venues,
    competitions,
    registrations: Array.isArray(obj.registrations)
      ? (obj.registrations as CompetitionsDatabase['registrations'])
      : [],
    attendance: Array.isArray(obj.attendance)
      ? (obj.attendance as CompetitionsDatabase['attendance'])
      : [],
    roles: Array.isArray(obj.roles) ? (obj.roles as CompetitionsDatabase['roles']) : [],
    awards: Array.isArray(obj.awards) ? (obj.awards as CompetitionsDatabase['awards']) : [],
    certificates,
    notifications: Array.isArray(obj.notifications)
      ? (obj.notifications as CompetitionsDatabase['notifications'])
      : [],
    settings: { ...defaultSettings(), ...rawSettings },
    auditLogs: Array.isArray(obj.auditLogs)
      ? (obj.auditLogs as CompetitionsDatabase['auditLogs']).slice(-MAX_AUDIT_LOGS)
      : [],
    idempotency: Array.isArray(obj.idempotency)
      ? (obj.idempotency as CompetitionsDatabase['idempotency']).slice(-MAX_IDEMPOTENCY)
      : [],
  };
}

export class CompetitionsStore {
  private readonly filePath: string;
  private db: CompetitionsDatabase | null = null;
  private loadPromise: Promise<CompetitionsDatabase> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(runtimeDataDir: string) {
    this.filePath = path.join(runtimeDataDir, 'competitions_store.json');
  }

  private async ensureLoaded(): Promise<CompetitionsDatabase> {
    if (this.db) return this.db;
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        try {
          const text = await fs.readFile(this.filePath, 'utf8');
          const parsed = JSON.parse(text);
          const normalized = normalizeLoadedDb(parsed);
          this.db = normalized;
          // If upgrading from v1 quiz schema, persist the cleaned v2 store atomically once
          if (!parsed || parsed.version !== DB_VERSION) {
            await this.persistAtomic(normalized);
          }
          return normalized;
        } catch (err: unknown) {
          const code = (err as { code?: string })?.code;
          if (code === 'ENOENT') {
            const fresh = emptyDb();
            this.db = fresh;
            await this.persistAtomic(fresh);
            return fresh;
          }
          throw err;
        }
      })();
    }
    return this.loadPromise;
  }

  private async persistAtomic(db: CompetitionsDatabase): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    if (db.auditLogs.length > MAX_AUDIT_LOGS) {
      db.auditLogs = db.auditLogs.slice(-MAX_AUDIT_LOGS);
    }
    if (db.idempotency.length > MAX_IDEMPOTENCY) {
      db.idempotency = db.idempotency.slice(-MAX_IDEMPOTENCY);
    }
    const tmpPath = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const payload = JSON.stringify(db, null, 2);
    await fs.writeFile(tmpPath, payload, 'utf8');
    await fs.rename(tmpPath, this.filePath);
  }

  async read<T>(fn: (db: CompetitionsDatabase) => T | Promise<T>): Promise<T> {
    const db = await this.ensureLoaded();
    return fn(db);
  }

  async mutate<T>(fn: (db: CompetitionsDatabase) => T | Promise<T>): Promise<T> {
    const run = async () => {
      const db = await this.ensureLoaded();
      const result = await fn(db);
      await this.persistAtomic(db);
      return result;
    };
    const next = this.writeQueue.then(run, run);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  appendAudit(
    db: CompetitionsDatabase,
    entry: {
      actorEmail: string;
      actorRole: string;
      action: string;
      targetType: string;
      targetId: string;
      details: string;
      ip: string;
    }
  ): void {
    db.auditLogs.push({
      id: makeId('aud'),
      actorEmail: entry.actorEmail,
      actorRole: entry.actorRole,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      details: entry.details.slice(0, 600),
      ip: entry.ip.slice(0, 80),
      createdAt: new Date().toISOString(),
    });
    if (db.auditLogs.length > MAX_AUDIT_LOGS) {
      db.auditLogs = db.auditLogs.slice(-MAX_AUDIT_LOGS);
    }
  }

  addNotificationDedup(
    db: CompetitionsDatabase,
    payload: {
      competitionId: string | null;
      type: CompetitionsDatabase['notifications'][number]['type'];
      title: string;
      body: string;
      targetAudience: CompetitionsDatabase['notifications'][number]['targetAudience'];
      targetUserEmail: string | null;
      dedupKey: string;
      createdBy: string;
    }
  ): boolean {
    if (payload.dedupKey && db.notifications.some((n) => n.dedupKey === payload.dedupKey)) {
      return false;
    }
    db.notifications.push({
      id: makeId('ntf'),
      competitionId: payload.competitionId,
      type: payload.type,
      title: payload.title.slice(0, 180),
      body: payload.body.slice(0, 1200),
      targetAudience: payload.targetAudience,
      targetUserEmail: payload.targetUserEmail ? payload.targetUserEmail.toLowerCase() : null,
      dedupKey: payload.dedupKey,
      readBy: [],
      createdBy: payload.createdBy,
      createdAt: new Date().toISOString(),
    });
    if (db.notifications.length > 2000) {
      db.notifications = db.notifications.slice(-2000);
    }
    return true;
  }
}
