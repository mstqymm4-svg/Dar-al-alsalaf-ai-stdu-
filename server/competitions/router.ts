import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import {
  ALL_COMPETITION_ROLES,
  canAccessCompetitionScope,
  hasPermission,
  resolveStaffContext,
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  type Permission,
  type StaffContext,
} from './rbac.ts';
import {
  CompetitionsStore,
  makeCertificateCode,
  makeCheckInCode,
  makeId,
  makeUserKey,
} from './store.ts';
import type {
  AttendanceStatus,
  Competition,
  CompetitionAward,
  CompetitionCertificate,
  CompetitionMode,
  CompetitionRegistration,
  CompetitionsDatabase,
  CompetitionStatus,
  CompetitionVenue,
  NotificationType,
  RegistrationStatus,
} from './types.ts';
import {
  clampInt,
  cleanMultilineText,
  cleanText,
  isValidId,
  paginate,
  parsePagination,
  PUBLIC_VISIBLE_STATUSES,
  sanitizeEmail,
  sanitizeExternalUrl,
  sanitizeImageUrl,
  sanitizeIsoDate,
  VALID_MODES,
  VALID_NOTIFICATION_TYPES,
  VALID_REGISTRATION_STATUSES,
  VALID_ROLES,
  VALID_STATUSES,
  validateCoordinates,
} from './validation.ts';

export interface CompetitionsRouterDeps {
  runtimeDataDir: string;
  extractVerifiedEmailFromRequest: (req: Request) => Promise<string | null> | string | null;
  isAdminRequest: (req: Request) => Promise<boolean> | boolean;
  getClientIp: (req: Request) => string;
  checkProxyRateLimit: (
    key: string,
    maxRequests?: number,
    windowMs?: number
  ) => boolean | { allowed: boolean };
  logAuditEvent?: (
    req: Request,
    action: string,
    details?: Record<string, unknown>
  ) => void | Promise<void>;
}

function isRateAllowed(result: boolean | { allowed: boolean }): boolean {
  return typeof result === 'boolean' ? result : Boolean(result?.allowed);
}

function computeRegistrationCounts(db: CompetitionsDatabase, competitionId: string) {
  let total = 0;
  let pending = 0;
  let approved = 0;
  let rejected = 0;
  let cancelled = 0;
  for (const r of db.registrations) {
    if (r.competitionId !== competitionId) continue;
    total++;
    if (r.status === 'pending') pending++;
    else if (r.status === 'approved') approved++;
    else if (r.status === 'rejected') rejected++;
    else if (r.status === 'cancelled') cancelled++;
  }
  const activeCount = pending + approved;
  return { total, pending, approved, rejected, cancelled, activeCount };
}

function computeAttendanceCounts(db: CompetitionsDatabase, competitionId: string) {
  let present = 0;
  let absent = 0;
  for (const a of db.attendance) {
    if (a.competitionId !== competitionId) continue;
    if (a.status === 'present') present++;
    else if (a.status === 'absent') absent++;
  }
  return { present, absent, total: present + absent };
}

function serializePublicCompetition(
  db: CompetitionsDatabase,
  comp: Competition,
  opts?: {
    myRegistration?: CompetitionRegistration | null;
    isStaff?: boolean;
  }
) {
  const category = db.categories.find((c) => c.id === comp.categoryId) || null;
  const counts = computeRegistrationCounts(db, comp.id);
  const remainingSeats =
    comp.maxSeats !== null ? Math.max(0, comp.maxSeats - counts.activeCount) : null;
  const showSeats = db.settings.showRemainingSeatsPublicly;

  const myReg = opts?.myRegistration || null;
  const canSeeRemoteUrl =
    Boolean(opts?.isStaff) ||
    !comp.remoteDetails?.showUrlOnlyWhenApproved ||
    myReg?.status === 'approved';

  const nowMs = Date.now();
  const openMs = comp.registrationOpenAt ? Date.parse(comp.registrationOpenAt) : null;
  const deadlineMs = comp.registrationDeadline ? Date.parse(comp.registrationDeadline) : null;
  const beforeOpen = openMs !== null && !Number.isNaN(openMs) && nowMs < openMs;
  const afterDeadline = deadlineMs !== null && !Number.isNaN(deadlineMs) && nowMs > deadlineMs;
  const isFull = remainingSeats !== null && remainingSeats <= 0;

  const registrationOpenNow =
    comp.status === 'registration_open' && !beforeOpen && !afterDeadline && !isFull;

  return {
    id: comp.id,
    mode: comp.mode,
    title: comp.title,
    shortDescription: comp.shortDescription,
    fullDescription: comp.fullDescription,
    categoryId: comp.categoryId,
    categoryName: category?.nameAr || 'عام',
    categoryIcon: category?.icon || 'Trophy',
    organizer: comp.organizer,
    coverImageUrl: comp.coverImageUrl,
    status: comp.status,
    startAt: comp.startAt,
    endAt: comp.endAt,
    registrationOpenAt: comp.registrationOpenAt,
    registrationDeadline: comp.registrationDeadline,
    participationTerms: comp.participationTerms,
    contactDetails: comp.contactDetails,
    requiresApproval: comp.requiresApproval,
    featured: comp.featured,
    maxSeats: showSeats ? comp.maxSeats : null,
    remainingSeats: showSeats ? remainingSeats : null,
    isFull,
    registrationOpenNow,
    registeredCount: counts.approved + counts.pending,
    remoteDetails:
      comp.mode === 'remote' && comp.remoteDetails
        ? {
            method: comp.remoteDetails.method,
            platform: comp.remoteDetails.platform,
            participationUrl: canSeeRemoteUrl ? comp.remoteDetails.participationUrl : '',
            urlRestricted:
              Boolean(comp.remoteDetails.participationUrl) && !canSeeRemoteUrl,
            showUrlOnlyWhenApproved: comp.remoteDetails.showUrlOnlyWhenApproved,
            entryInstructions: comp.remoteDetails.entryInstructions,
            windowStartAt: comp.remoteDetails.windowStartAt,
            windowEndAt: comp.remoteDetails.windowEndAt,
          }
        : null,
    inPersonDetails:
      comp.mode === 'in_person' && comp.inPersonDetails
        ? {
            venueId: comp.inPersonDetails.venueId,
            venueName: comp.inPersonDetails.venueName,
            country: comp.inPersonDetails.country,
            city: comp.inPersonDetails.city,
            address: comp.inPersonDetails.address,
            lat: comp.inPersonDetails.lat,
            lng: comp.inPersonDetails.lng,
            venueImageUrl: comp.inPersonDetails.venueImageUrl,
            accessInstructions: comp.inPersonDetails.accessInstructions,
            attendanceConditions: comp.inPersonDetails.attendanceConditions,
            checkInMethod: comp.inPersonDetails.checkInMethod,
          }
        : null,
    createdAt: comp.createdAt,
    updatedAt: comp.updatedAt,
  };
}

function serializeMyRegistration(reg: CompetitionRegistration) {
  return {
    id: reg.id,
    competitionId: reg.competitionId,
    mode: reg.mode,
    displayName: reg.displayName,
    city: reg.city,
    status: reg.status,
    rejectionReason: reg.rejectionReason,
    checkInCode: reg.status === 'approved' && reg.mode === 'in_person' ? reg.checkInCode : null,
    reviewedAt: reg.reviewedAt,
    createdAt: reg.createdAt,
    updatedAt: reg.updatedAt,
  };
}

function serializeAdminRegistration(
  db: CompetitionsDatabase,
  reg: CompetitionRegistration
) {
  const comp = db.competitions.find((c) => c.id === reg.competitionId);
  const att = db.attendance.find((a) => a.registrationId === reg.id);
  return {
    id: reg.id,
    competitionId: reg.competitionId,
    competitionTitle: comp?.title || 'مسابقة محذوفة',
    mode: reg.mode,
    userKey: reg.userKey,
    userEmail: reg.userEmail,
    displayName: reg.displayName,
    phone: reg.phone,
    city: reg.city,
    notes: reg.notes,
    status: reg.status,
    rejectionReason: reg.rejectionReason,
    hasCheckInCode: Boolean(reg.checkInCode),
    attendanceStatus: att?.status || null,
    checkedInAt: att?.checkedInAt || null,
    reviewedBy: reg.reviewedBy,
    reviewedAt: reg.reviewedAt,
    createdAt: reg.createdAt,
    updatedAt: reg.updatedAt,
  };
}

function safeIdempotencyKey(req: Request): string {
  const raw = req.headers['idempotency-key'];
  if (typeof raw !== 'string') return '';
  const k = raw.trim();
  return /^[a-zA-Z0-9_-]{8,120}$/.test(k) ? k : '';
}

function getEffectiveVenueFields(
  db: CompetitionsDatabase,
  body: Record<string, unknown>
):
  | {
      ok: true;
      data: NonNullable<Competition['inPersonDetails']>;
    }
  | { ok: false; error: string } {
  const venueIdRaw = typeof body.venueId === 'string' && body.venueId.trim() ? body.venueId.trim() : null;
  let linkedVenue: CompetitionVenue | undefined;
  if (venueIdRaw) {
    if (!isValidId(venueIdRaw)) {
      return { ok: false, error: 'معرف الموقع غير صالح' };
    }
    linkedVenue = db.venues.find((v) => v.id === venueIdRaw);
    if (!linkedVenue) {
      return { ok: false, error: 'الموقع المحدد غير موجود' };
    }
  }

  const venueName = cleanText(body.venueName, 160) || linkedVenue?.name || '';
  const country = cleanText(body.country, 100) || linkedVenue?.country || '';
  const city = cleanText(body.city, 100) || linkedVenue?.city || '';
  const address = cleanText(body.address, 400) || linkedVenue?.address || '';
  const venueImageUrl =
    sanitizeImageUrl(body.venueImageUrl) || linkedVenue?.imageUrl || '';
  const accessInstructions = cleanMultilineText(body.accessInstructions, 2000);
  const attendanceConditions = cleanMultilineText(body.attendanceConditions, 2000);
  const checkInRaw = cleanText(body.checkInMethod, 20);
  const checkInMethod: 'manual' | 'qr' | 'both' =
    checkInRaw === 'manual' || checkInRaw === 'qr' || checkInRaw === 'both'
      ? checkInRaw
      : 'both';

  const latInput =
    body.lat !== undefined && body.lat !== '' ? body.lat : linkedVenue?.lat;
  const lngInput =
    body.lng !== undefined && body.lng !== '' ? body.lng : linkedVenue?.lng;
  const coords = validateCoordinates(latInput, lngInput);
  if (!coords.ok) return { ok: false, error: coords.error };
  if (!venueName) return { ok: false, error: 'يجب تحديد اسم المكان/الموقع للمسابقة الحضورية' };
  if (!country || !city) return { ok: false, error: 'يجب تحديد الدولة والمدينة للمسابقة الحضورية' };

  return {
    ok: true,
    data: {
      venueId: linkedVenue ? linkedVenue.id : null,
      venueName,
      country,
      city,
      address,
      lat: coords.lat,
      lng: coords.lng,
      venueImageUrl,
      accessInstructions,
      attendanceConditions,
      checkInMethod,
    },
  };
}

function getEffectiveRemoteFields(body: Record<string, unknown>):
  | {
      ok: true;
      data: NonNullable<Competition['remoteDetails']>;
    }
  | { ok: false; error: string } {
  const method = cleanText(body.method, 160);
  const platform = cleanText(body.platform, 160);
  const rawUrl = cleanText(body.participationUrl, 1000);
  const participationUrl = rawUrl ? sanitizeExternalUrl(rawUrl) : '';
  if (rawUrl && !participationUrl) {
    return { ok: false, error: 'رابط المشاركة غير صالح (يجب أن يبدأ بـ https:// أو http://)' };
  }
  const entryInstructions = cleanMultilineText(body.entryInstructions, 2500);
  const windowStartAt = sanitizeIsoDate(body.windowStartAt);
  const windowEndAt = sanitizeIsoDate(body.windowEndAt);
  if (windowStartAt && windowEndAt && Date.parse(windowEndAt) < Date.parse(windowStartAt)) {
    return { ok: false, error: 'وقت إغلاق المشاركة يجب أن يكون بعد وقت الفتح' };
  }
  return {
    ok: true,
    data: {
      method,
      platform,
      participationUrl,
      showUrlOnlyWhenApproved: Boolean(body.showUrlOnlyWhenApproved),
      entryInstructions,
      windowStartAt,
      windowEndAt,
    },
  };
}

export function createCompetitionsRouter(deps: CompetitionsRouterDeps) {
  const router = express.Router();
  const store = new CompetitionsStore(deps.runtimeDataDir);

  router.use(express.json({ limit: '512kb' }));

  const checkLimit = (req: Request, bucket: string, max: number, windowMs = 60_000) => {
    const ip = deps.getClientIp(req) || 'unknown';
    return isRateAllowed(deps.checkProxyRateLimit(`comp:${bucket}:${ip}`, max, windowMs));
  };

  const getVerifiedUser = async (req: Request): Promise<string | null> => {
    try {
      const email = await deps.extractVerifiedEmailFromRequest(req);
      return email ? sanitizeEmail(email) : null;
    } catch {
      return null;
    }
  };

  const getPlatformAdmin = async (req: Request): Promise<boolean> => {
    try {
      return Boolean(await deps.isAdminRequest(req));
    } catch {
      return false;
    }
  };

  const getStaff = async (req: Request, db: CompetitionsDatabase): Promise<StaffContext | null> => {
    const [email, isAdmin] = await Promise.all([
      getVerifiedUser(req),
      getPlatformAdmin(req),
    ]);
    return resolveStaffContext(db, email, isAdmin);
  };

  const requireAuth = async (req: Request, res: Response): Promise<string | null> => {
    const email = await getVerifiedUser(req);
    if (!email) {
      res.status(401).json({ ok: false, error: 'يجب تسجيل الدخول أولاً للمتابعة' });
      return null;
    }
    return email;
  };

  const requireStaffPerm = async (
    req: Request,
    res: Response,
    db: CompetitionsDatabase,
    perm: Permission
  ): Promise<StaffContext | null> => {
    const email = await getVerifiedUser(req);
    if (!email) {
      res.status(401).json({ ok: false, error: 'المصادقة مطلوبة للوصول إلى لوحة إدارة المسابقات' });
      return null;
    }
    const isAdmin = await getPlatformAdmin(req);
    const staff = resolveStaffContext(db, email, isAdmin);
    if (!staff) {
      res.status(403).json({ ok: false, error: 'ليس لديك صلاحية للوصول إلى إدارة المسابقات' });
      return null;
    }
    if (!hasPermission(staff, perm)) {
      res.status(403).json({ ok: false, error: 'دورك الحالي لا يملك الصلاحية لتنفيذ هذا الإجراء' });
      return null;
    }
    return staff;
  };

  const handleError = (err: unknown, res: Response) => {
    console.error('[CompetitionsAPI]', err);
    return res.status(500).json({ ok: false, error: 'حدث خطأ داخلي في نظام المسابقات' });
  };

  const asyncRoute =
    (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
    (req: Request, res: Response, next: NextFunction) => {
      Promise.resolve(fn(req, res, next)).catch((err) => handleError(err, res));
    };

  // ── 1. PUBLIC METADATA ──────────────────────────────────────────────────
  router.get(
    '/meta',
    asyncRoute(async (req, res) => {
      if (!checkLimit(req, 'meta', 120)) {
        return res.status(429).json({ ok: false, error: 'عدد الطلبات مرتفع جداً، حاول بعد قليل' });
      }
      const [userEmail, isPlatformAdmin] = await Promise.all([
        getVerifiedUser(req),
        getPlatformAdmin(req),
      ]);
      const data = await store.read((db) => {
        const staff = resolveStaffContext(db, userEmail, isPlatformAdmin);
        const visibleComps = db.competitions.filter((c) =>
          PUBLIC_VISIBLE_STATUSES.includes(c.status)
        );
        const remoteCount = visibleComps.filter((c) => c.mode === 'remote').length;
        const inPersonCount = visibleComps.filter((c) => c.mode === 'in_person').length;
        const activeCategories = db.categories
          .filter((c) => c.active)
          .sort((a, b) => a.order - b.order);

        return {
          systemEnabled: db.settings.systemEnabled,
          remoteEnabled: db.settings.remoteEnabled,
          inPersonEnabled: db.settings.inPersonEnabled,
          allowSelfCancellation: db.settings.allowSelfCancellation,
          showRemainingSeatsPublicly: db.settings.showRemainingSeatsPublicly,
          defaultGlobeAutoRotate: db.settings.defaultGlobeAutoRotate,
          categories: activeCategories.map((c) => ({
            id: c.id,
            nameAr: c.nameAr,
            description: c.description,
            icon: c.icon,
            order: c.order,
          })),
          counts: {
            remote: remoteCount,
            inPerson: inPersonCount,
            total: visibleComps.length,
          },
          isAuthenticated: Boolean(userEmail),
          staff: staff
            ? {
                role: staff.role,
                roleLabelAr: ROLE_LABELS_AR[staff.role],
                permissions: staff.permissions,
              }
            : null,
        };
      });
      return res.json({ ok: true, ...data });
    })
  );

  // ── 2. PUBLIC LIST (remote | in_person) ─────────────────────────────────
  router.get(
    '/list',
    asyncRoute(async (req, res) => {
      if (!checkLimit(req, 'list', 120)) {
        return res.status(429).json({ ok: false, error: 'عدد الطلبات مرتفع جداً' });
      }
      const modeParam = cleanText(req.query.mode, 20);
      const mode: CompetitionMode | null =
        modeParam === 'remote' || modeParam === 'in_person' ? modeParam : null;
      const categoryId = cleanText(req.query.category, 80);
      const statusParam = cleanText(req.query.status, 30);
      const search = cleanText(req.query.search, 120).toLowerCase();
      const { page, limit } = parsePagination(req.query as Record<string, unknown>, 24, 100);

      const userEmail = await getVerifiedUser(req);
      const data = await store.read((db) => {
        let items = db.competitions.filter((c) => PUBLIC_VISIBLE_STATUSES.includes(c.status));
        if (mode) items = items.filter((c) => c.mode === mode);
        if (categoryId && isValidId(categoryId)) {
          items = items.filter((c) => c.categoryId === categoryId);
        }
        if (statusParam && VALID_STATUSES.includes(statusParam as CompetitionStatus)) {
          items = items.filter((c) => c.status === statusParam);
        }
        if (search) {
          items = items.filter(
            (c) =>
              c.title.toLowerCase().includes(search) ||
              c.shortDescription.toLowerCase().includes(search) ||
              c.organizer.toLowerCase().includes(search) ||
              (c.inPersonDetails?.city || '').toLowerCase().includes(search) ||
              (c.inPersonDetails?.country || '').toLowerCase().includes(search) ||
              (c.inPersonDetails?.venueName || '').toLowerCase().includes(search)
          );
        }

        // Sort: registration_open & ongoing first, then featured, then nearest startAt
        const statusRank: Record<string, number> = {
          registration_open: 0,
          ongoing: 1,
          published: 2,
          registration_closed: 3,
          completed: 4,
          cancelled: 5,
        };
        items.sort((a, b) => {
          const ra = statusRank[a.status] ?? 9;
          const rb = statusRank[b.status] ?? 9;
          if (ra !== rb) return ra - rb;
          if (a.featured !== b.featured) return a.featured ? -1 : 1;
          return (b.updatedAt || '').localeCompare(a.updatedAt || '');
        });

        const paged = paginate(items, page, limit);
        const mapped = paged.items.map((c) => {
          const myReg = userEmail
            ? db.registrations.find(
                (r) =>
                  r.competitionId === c.id &&
                  r.userEmail === userEmail &&
                  r.status !== 'cancelled'
              ) || null
            : null;
          return {
            ...serializePublicCompetition(db, c, { myRegistration: myReg }),
            myRegistration: myReg ? serializeMyRegistration(myReg) : null,
          };
        });

        return { items: mapped, pagination: paged.pagination };
      });

      return res.json({ ok: true, ...data });
    })
  );

  // ── 3. PUBLIC GLOBE MARKERS (ONLY real in-person competitions with valid coords)
  router.get(
    '/venues',
    asyncRoute(async (req, res) => {
      if (!checkLimit(req, 'venues', 120)) {
        return res.status(429).json({ ok: false, error: 'عدد الطلبات مرتفع جداً' });
      }
      const data = await store.read((db) => {
        const comps = db.competitions.filter(
          (c) =>
            c.mode === 'in_person' &&
            PUBLIC_VISIBLE_STATUSES.includes(c.status) &&
            c.inPersonDetails &&
            Number.isFinite(c.inPersonDetails.lat) &&
            Number.isFinite(c.inPersonDetails.lng)
        );
        return comps.map((c) => {
          const det = c.inPersonDetails!;
          const cat = db.categories.find((x) => x.id === c.categoryId);
          const counts = computeRegistrationCounts(db, c.id);
          const remainingSeats =
            c.maxSeats !== null ? Math.max(0, c.maxSeats - counts.activeCount) : null;
          const available =
            c.status === 'registration_open' ||
            c.status === 'published' ||
            c.status === 'ongoing';
          return {
            competitionId: c.id,
            title: c.title,
            shortDescription: c.shortDescription,
            categoryName: cat?.nameAr || 'عام',
            status: c.status,
            available,
            startAt: c.startAt,
            endAt: c.endAt,
            registrationDeadline: c.registrationDeadline,
            attendanceConditions: det.attendanceConditions,
            venueId: det.venueId,
            venueName: det.venueName,
            country: det.country,
            city: det.city,
            address: det.address,
            lat: det.lat,
            lng: det.lng,
            venueImageUrl: det.venueImageUrl || c.coverImageUrl,
            remainingSeats: db.settings.showRemainingSeatsPublicly ? remainingSeats : null,
            maxSeats: db.settings.showRemainingSeatsPublicly ? c.maxSeats : null,
          };
        });
      });
      return res.json({ ok: true, items: data });
    })
  );

  // ── 4. USER HISTORY, CERTIFICATES & NOTIFICATIONS ───────────────────────
  router.get(
    '/history/me',
    asyncRoute(async (req, res) => {
      const userEmail = await requireAuth(req, res);
      if (!userEmail) return;
      const data = await store.read((db) => {
        const registrations = db.registrations
          .filter((r) => r.userEmail === userEmail)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((r) => {
            const comp = db.competitions.find((c) => c.id === r.competitionId);
            const att = db.attendance.find((a) => a.registrationId === r.id);
            const awardMatches = db.awards
              .filter((a) => a.competitionId === r.competitionId)
              .flatMap((a) =>
                a.winners
                  .filter((w) => w.registrationId === r.id)
                  .map((w) => ({
                    awardTitle: a.title,
                    rankLabel: a.rankLabel,
                    rank: w.rank,
                  }))
              );
            return {
              ...serializeMyRegistration(r),
              competitionTitle: comp?.title || 'مسابقة',
              competitionStatus: comp?.status || 'archived',
              startAt: comp?.startAt || null,
              city: r.city || comp?.inPersonDetails?.city || '',
              venueName: comp?.inPersonDetails?.venueName || '',
              platform: comp?.remoteDetails?.platform || '',
              attendanceStatus: att?.status || null,
              checkedInAt: att?.checkedInAt || null,
              awards: awardMatches,
            };
          });

        const certificates = db.certificates
          .filter((c) => c.userEmail === userEmail && !c.revoked)
          .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
          .map((c) => ({
            id: c.id,
            code: c.code,
            kind: c.kind,
            competitionId: c.competitionId,
            competitionTitle: c.competitionTitle,
            competitionMode: c.competitionMode,
            categoryName: c.categoryName,
            recipientName: c.recipientName,
            rank: c.rank,
            awardTitle: c.awardTitle,
            issuedAt: c.issuedAt,
          }));

        return { registrations, certificates };
      });
      return res.json({ ok: true, ...data });
    })
  );

  router.get(
    '/certificates/me',
    asyncRoute(async (req, res) => {
      const userEmail = await requireAuth(req, res);
      if (!userEmail) return;
      const items = await store.read((db) =>
        db.certificates
          .filter((c) => c.userEmail === userEmail && !c.revoked)
          .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
          .map((c) => ({
            id: c.id,
            code: c.code,
            kind: c.kind,
            competitionId: c.competitionId,
            competitionTitle: c.competitionTitle,
            competitionMode: c.competitionMode,
            categoryName: c.categoryName,
            recipientName: c.recipientName,
            rank: c.rank,
            awardTitle: c.awardTitle,
            issuedAt: c.issuedAt,
          }))
      );
      return res.json({ ok: true, items });
    })
  );

  router.get(
    '/certificates/verify/:code',
    asyncRoute(async (req, res) => {
      if (!checkLimit(req, 'verify-cert', 60)) {
        return res.status(429).json({ ok: false, error: 'عدد المحاولات مرتفع جداً' });
      }
      const code = cleanText(req.params.code, 40).toUpperCase();
      if (!/^DAT-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) {
        return res.status(400).json({ ok: false, error: 'صيغة رمز الشهادة غير صحيحة' });
      }
      const cert = await store.read((db) =>
        db.certificates.find((c) => c.code.toUpperCase() === code)
      );
      if (!cert) {
        return res.status(404).json({ ok: false, error: 'لم يتم العثور على شهادة بهذا الرمز' });
      }
      return res.json({
        ok: true,
        valid: !cert.revoked,
        certificate: {
          code: cert.code,
          kind: cert.kind,
          competitionTitle: cert.competitionTitle,
          competitionMode: cert.competitionMode,
          categoryName: cert.categoryName,
          recipientName: cert.recipientName,
          rank: cert.rank,
          awardTitle: cert.awardTitle,
          revoked: cert.revoked,
          revokedReason: cert.revoked ? cert.revokedReason : '',
          issuedAt: cert.issuedAt,
        },
      });
    })
  );

  router.get(
    '/notifications/me',
    asyncRoute(async (req, res) => {
      const userEmail = await requireAuth(req, res);
      if (!userEmail) return;
      const items = await store.read((db) => {
        const myRegs = db.registrations.filter(
          (r) => r.userEmail === userEmail && r.status !== 'cancelled'
        );
        const myCompIds = new Set(myRegs.map((r) => r.competitionId));
        const approvedCompIds = new Set(
          myRegs.filter((r) => r.status === 'approved').map((r) => r.competitionId)
        );
        return db.notifications
          .filter((n) => {
            if (n.targetAudience === 'all') return true;
            if (n.targetAudience === 'user') return n.targetUserEmail === userEmail;
            if (n.targetAudience === 'registered') {
              return n.competitionId ? myCompIds.has(n.competitionId) : myRegs.length > 0;
            }
            if (n.targetAudience === 'approved') {
              return n.competitionId
                ? approvedCompIds.has(n.competitionId)
                : approvedCompIds.size > 0;
            }
            return false;
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 60)
          .map((n) => ({
            id: n.id,
            competitionId: n.competitionId,
            type: n.type,
            title: n.title,
            body: n.body,
            read: n.readBy.includes(userEmail),
            createdAt: n.createdAt,
          }));
      });
      return res.json({ ok: true, items });
    })
  );

  router.post(
    '/notifications/:id/read',
    asyncRoute(async (req, res) => {
      const userEmail = await requireAuth(req, res);
      if (!userEmail) return;
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف الإشعار غير صالح' });
      const found = await store.mutate((db) => {
        const n = db.notifications.find((x) => x.id === id);
        if (!n) return false;
        if (!n.readBy.includes(userEmail)) n.readBy.push(userEmail);
        return true;
      });
      if (!found) return res.status(404).json({ ok: false, error: 'الإشعار غير موجود' });
      return res.json({ ok: true });
    })
  );

  // ── 5. ADMIN / STAFF RBAC ENDPOINTS ─────────────────────────────────────
  // Placed BEFORE /:id so Express never treats /admin as a competition id!

  router.get(
    '/admin/me-role',
    asyncRoute(async (req, res) => {
      const [userEmail, isAdmin] = await Promise.all([
        getVerifiedUser(req),
        getPlatformAdmin(req),
      ]);
      if (!userEmail) {
        return res.status(401).json({ ok: false, error: 'المصادقة مطلوبة' });
      }
      const staff = await store.read((db) => resolveStaffContext(db, userEmail, isAdmin));
      if (!staff) {
        return res.status(403).json({ ok: false, error: 'ليس لديك صلاحية إدارة المسابقات' });
      }
      return res.json({
        ok: true,
        staff: {
          email: staff.email,
          role: staff.role,
          roleLabelAr: ROLE_LABELS_AR[staff.role],
          displayName: staff.displayName,
          permissions: staff.permissions,
          isPlatformAdmin: staff.isPlatformAdmin,
        },
        rolesCatalog: ALL_COMPETITION_ROLES.map((r) => ({
          id: r,
          labelAr: ROLE_LABELS_AR[r],
          permissions: ROLE_PERMISSIONS[r],
        })),
      });
    })
  );

  // Section 1: Overview
  router.get(
    '/admin/overview',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'overview.view');
        if (!staff) return null;
        const comps = db.competitions;
        const total = comps.length;
        const inPerson = comps.filter((c) => c.mode === 'in_person').length;
        const remote = comps.filter((c) => c.mode === 'remote').length;
        const active = comps.filter((c) =>
          ['published', 'registration_open', 'ongoing'].includes(c.status)
        ).length;
        const upcoming = comps.filter((c) => {
          if (['cancelled', 'archived', 'completed'].includes(c.status)) return false;
          if (!c.startAt) return c.status === 'published' || c.status === 'registration_open';
          return Date.parse(c.startAt) > Date.now();
        }).length;
        const completed = comps.filter((c) => c.status === 'completed').length;
        const cancelled = comps.filter((c) => c.status === 'cancelled').length;

        const totalRegistrations = db.registrations.length;
        const pendingRegistrations = db.registrations.filter((r) => r.status === 'pending').length;
        const approvedRegistrations = db.registrations.filter((r) => r.status === 'approved').length;
        const uniqueParticipants = new Set(
          db.registrations.filter((r) => r.status !== 'cancelled').map((r) => r.userEmail)
        ).size;

        const presentCount = db.attendance.filter((a) => a.status === 'present').length;
        const absentCount = db.attendance.filter((a) => a.status === 'absent').length;
        const totalAttendanceRecords = presentCount + absentCount;
        const attendanceRate =
          totalAttendanceRecords > 0
            ? Math.round((presentCount / totalAttendanceRecords) * 100)
            : 0;

        const recentCompetitions = [...comps]
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, 6)
          .map((c) => {
            const counts = computeRegistrationCounts(db, c.id);
            return {
              id: c.id,
              title: c.title,
              mode: c.mode,
              status: c.status,
              startAt: c.startAt,
              registrations: counts.total,
              approved: counts.approved,
            };
          });

        const recentLogs = hasPermission(staff, 'audit.view')
          ? [...db.auditLogs].reverse().slice(0, 8)
          : [];

        return {
          kpis: {
            totalCompetitions: total,
            inPersonCompetitions: inPerson,
            remoteCompetitions: remote,
            activeCompetitions: active,
            upcomingCompetitions: upcoming,
            completedCompetitions: completed,
            cancelledCompetitions: cancelled,
            totalRegistrations,
            pendingRegistrations,
            approvedRegistrations,
            uniqueParticipants,
            presentCount,
            absentCount,
            attendanceRate,
            venuesCount: db.venues.length,
            certificatesCount: db.certificates.filter((c) => !c.revoked).length,
          },
          recentCompetitions,
          recentLogs,
        };
      });
      if (!result) return;
      return res.json({ ok: true, ...result });
    })
  );

  // Sections 2, 3, 4: Competitions List (All / In-Person / Remote)
  router.get(
    '/admin/competitions',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'competitions.view');
        if (!staff) return null;

        const modeParam = cleanText(req.query.mode, 20);
        const statusParam = cleanText(req.query.status, 30);
        const categoryId = cleanText(req.query.category, 80);
        const dateFrom = sanitizeIsoDate(req.query.dateFrom);
        const dateTo = sanitizeIsoDate(req.query.dateTo);
        const search = cleanText(req.query.search, 120).toLowerCase();
        const { page, limit } = parsePagination(req.query as Record<string, unknown>, 20, 100);

        let items = db.competitions.filter((c) =>
          canAccessCompetitionScope(staff, c.id, c.inPersonDetails?.venueId)
        );
        if (modeParam === 'remote' || modeParam === 'in_person') {
          items = items.filter((c) => c.mode === modeParam);
        }
        if (statusParam && VALID_STATUSES.includes(statusParam as CompetitionStatus)) {
          items = items.filter((c) => c.status === statusParam);
        }
        if (categoryId && isValidId(categoryId)) {
          items = items.filter((c) => c.categoryId === categoryId);
        }
        if (dateFrom) {
          const fromMs = Date.parse(dateFrom);
          items = items.filter((c) => c.startAt && Date.parse(c.startAt) >= fromMs);
        }
        if (dateTo) {
          const toMs = Date.parse(dateTo);
          items = items.filter((c) => c.startAt && Date.parse(c.startAt) <= toMs);
        }
        if (search) {
          items = items.filter(
            (c) =>
              c.title.toLowerCase().includes(search) ||
              c.organizer.toLowerCase().includes(search) ||
              (c.inPersonDetails?.venueName || '').toLowerCase().includes(search) ||
              (c.inPersonDetails?.city || '').toLowerCase().includes(search) ||
              (c.remoteDetails?.platform || '').toLowerCase().includes(search)
          );
        }
        items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const paged = paginate(items, page, limit);
        return {
          items: paged.items.map((c) => {
            const cat = db.categories.find((x) => x.id === c.categoryId);
            const registrationStats = computeRegistrationCounts(db, c.id);
            const attendanceStats = computeAttendanceCounts(db, c.id);
            const awardsCount = db.awards.filter((a) => a.competitionId === c.id).length;
            const certificatesCount = db.certificates.filter((x) => x.competitionId === c.id).length;
            return {
              ...c,
              categoryName: cat?.nameAr || 'عام',
              registrationStats,
              attendanceStats,
              relationCounts: {
                registrations: registrationStats.total,
                activeRegistrations: registrationStats.activeCount,
                attendance: attendanceStats.total,
                awards: awardsCount,
                certificates: certificatesCount,
              },
            };
          }),
          pagination: paged.pagination,
        };
      });
      if (!result) return;
      return res.json({ ok: true, ...result });
    })
  );

  // Section 5: Create Competition (remote | in_person ONLY)
  router.post(
    '/admin/competitions',
    asyncRoute(async (req, res) => {
      const ip = deps.getClientIp(req);
      const idempKey = safeIdempotencyKey(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'competitions.create');
        if (!staff) return { handled: true as const };

        if (idempKey) {
          const prev = db.idempotency.find(
            (x) => x.key === idempKey && x.userEmail === staff.email
          );
          if (prev) {
            return {
              status: prev.responseStatus,
              competition: (prev.responseBody as { competition?: Competition })?.competition,
              duplicatePrevented: true,
            };
          }
        }

        const body = (req.body || {}) as Record<string, unknown>;
        const modeRaw = cleanText(body.mode, 20);
        if (!VALID_MODES.includes(modeRaw as CompetitionMode)) {
          return {
            status: 400,
            error: 'نوع المسابقة غير صالح (المسموح فقط: remote عن بُعد أو in_person حضوري)',
          };
        }
        const mode = modeRaw as CompetitionMode;
        const title = cleanText(body.title, 180);
        if (title.length < 3) {
          return { status: 400, error: 'يجب إدخال عنوان واضح للمسابقة (3 أحرف على الأقل)' };
        }
        let categoryId = cleanText(body.categoryId, 80) || 'general';
        if (!db.categories.some((c) => c.id === categoryId) && categoryId.startsWith('cat_')) {
          const stripped = categoryId.slice(4);
          if (db.categories.some((c) => c.id === stripped)) categoryId = stripped;
        }
        if (!db.categories.some((c) => c.id === categoryId)) {
          return { status: 400, error: 'التصنيف المحدد غير موجود' };
        }
        const statusRaw = cleanText(body.status, 30) || 'draft';
        const status: CompetitionStatus = VALID_STATUSES.includes(statusRaw as CompetitionStatus)
          ? (statusRaw as CompetitionStatus)
          : 'draft';

        const startAt = sanitizeIsoDate(body.startAt);
        const endAt = sanitizeIsoDate(body.endAt);
        if (startAt && endAt && Date.parse(endAt) < Date.parse(startAt)) {
          return { status: 400, error: 'تاريخ النهاية يجب أن يكون بعد تاريخ البداية' };
        }
        const registrationOpenAt = sanitizeIsoDate(body.registrationOpenAt);
        const registrationDeadline = sanitizeIsoDate(body.registrationDeadline);
        if (
          registrationOpenAt &&
          registrationDeadline &&
          Date.parse(registrationDeadline) < Date.parse(registrationOpenAt)
        ) {
          return { status: 400, error: 'الموعد النهائي للتسجيل يجب أن يكون بعد تاريخ فتح التسجيل' };
        }

        const maxSeats =
          body.maxSeats === null || body.maxSeats === undefined || body.maxSeats === ''
            ? null
            : clampInt(body.maxSeats, 1, 100_000, 1);

        let remoteDetails: Competition['remoteDetails'] = null;
        let inPersonDetails: Competition['inPersonDetails'] = null;
        if (mode === 'remote') {
          const parsed = getEffectiveRemoteFields(
            (body.remoteDetails || body) as Record<string, unknown>
          );
          if (!parsed.ok) return { status: 400, error: parsed.error };
          remoteDetails = parsed.data;
        } else {
          const parsed = getEffectiveVenueFields(
            db,
            (body.inPersonDetails || body) as Record<string, unknown>
          );
          if (!parsed.ok) return { status: 400, error: parsed.error };
          inPersonDetails = parsed.data;
        }

        const now = new Date().toISOString();
        const comp: Competition = {
          id: makeId('cmp'),
          mode,
          title,
          shortDescription: cleanText(body.shortDescription, 320),
          fullDescription: cleanMultilineText(body.fullDescription, 6000),
          categoryId,
          organizer: cleanText(body.organizer, 160) || 'دار التوحيد',
          coverImageUrl: sanitizeImageUrl(body.coverImageUrl),
          status,
          startAt,
          endAt,
          registrationOpenAt,
          registrationDeadline,
          participationTerms: cleanMultilineText(body.participationTerms, 3000),
          contactDetails: cleanText(body.contactDetails, 400),
          maxSeats,
          requiresApproval:
            body.requiresApproval !== undefined
              ? Boolean(body.requiresApproval)
              : db.settings.defaultRequiresApproval,
          featured: Boolean(body.featured),
          remoteDetails,
          inPersonDetails,
          createdBy: staff.email,
          updatedBy: staff.email,
          createdAt: now,
          updatedAt: now,
        };
        db.competitions.push(comp);

        if (
          db.settings.notifyOnNewCompetition &&
          (status === 'published' || status === 'registration_open')
        ) {
          store.addNotificationDedup(db, {
            competitionId: comp.id,
            type: 'new_competition',
            title: `مسابقة جديدة: ${comp.title}`,
            body:
              comp.shortDescription ||
              `تم نشر مسابقة ${mode === 'in_person' ? 'حضورية' : 'عن بُعد'} جديدة في قسم المسابقات.`,
            targetAudience: 'all',
            targetUserEmail: null,
            dedupKey: `new_comp:${comp.id}`,
            createdBy: staff.email,
          });
        }

        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'competition.create',
          targetType: 'competition',
          targetId: comp.id,
          details: `إنشاء مسابقة (${mode === 'in_person' ? 'حضورية' : 'عن بُعد'}): ${comp.title}`,
          ip,
        });
        if (idempKey) {
          db.idempotency.push({
            key: idempKey,
            userEmail: staff.email,
            responseStatus: 201,
            responseBody: { ok: true, competition: comp },
            createdAt: now,
          });
        }
        return { status: 201, competition: comp };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.status(outcome.status || 201).json({
        ok: true,
        competition: outcome.competition,
        duplicatePrevented: Boolean((outcome as { duplicatePrevented?: boolean }).duplicatePrevented),
      });
    })
  );

  // Update Competition
  router.put(
    '/admin/competitions/:id',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف المسابقة غير صالح' });
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'competitions.edit');
        if (!staff) return { handled: true as const };
        const comp = db.competitions.find((c) => c.id === id);
        if (!comp) return { status: 404, error: 'المسابقة غير موجودة' };
        if (!canAccessCompetitionScope(staff, comp.id, comp.inPersonDetails?.venueId)) {
          return { status: 403, error: 'ليس لديك صلاحية تعديل هذه المسابقة' };
        }
        const body = (req.body || {}) as Record<string, unknown>;
        const mode: CompetitionMode =
          body.mode === 'remote' || body.mode === 'in_person' ? body.mode : comp.mode;

        const title = body.title !== undefined ? cleanText(body.title, 180) : comp.title;
        if (title.length < 3) {
          return { status: 400, error: 'عنوان المسابقة قصير جداً' };
        }
        let categoryId =
          body.categoryId !== undefined ? cleanText(body.categoryId, 80) : comp.categoryId;
        if (!db.categories.some((c) => c.id === categoryId) && categoryId.startsWith('cat_')) {
          const stripped = categoryId.slice(4);
          if (db.categories.some((c) => c.id === stripped)) categoryId = stripped;
        }
        if (!db.categories.some((c) => c.id === categoryId)) {
          return { status: 400, error: 'التصنيف المحدد غير موجود' };
        }

        const startAt = body.startAt !== undefined ? sanitizeIsoDate(body.startAt) : comp.startAt;
        const endAt = body.endAt !== undefined ? sanitizeIsoDate(body.endAt) : comp.endAt;
        if (startAt && endAt && Date.parse(endAt) < Date.parse(startAt)) {
          return { status: 400, error: 'تاريخ النهاية يجب أن يكون بعد تاريخ البداية' };
        }

        const registrationOpenAt =
          body.registrationOpenAt !== undefined
            ? sanitizeIsoDate(body.registrationOpenAt)
            : comp.registrationOpenAt;
        const registrationDeadline =
          body.registrationDeadline !== undefined
            ? sanitizeIsoDate(body.registrationDeadline)
            : comp.registrationDeadline;
        if (
          registrationOpenAt &&
          registrationDeadline &&
          Date.parse(registrationDeadline) < Date.parse(registrationOpenAt)
        ) {
          return { status: 400, error: 'الموعد النهائي للتسجيل يجب أن يكون بعد تاريخ فتح التسجيل' };
        }

        let remoteDetails = comp.remoteDetails;
        let inPersonDetails = comp.inPersonDetails;
        if (mode === 'remote') {
          const incomingRemote = (body.remoteDetails || body) as Record<string, unknown>;
          const mergedRemote = comp.remoteDetails
            ? { ...comp.remoteDetails, ...incomingRemote }
            : incomingRemote;
          const parsed = getEffectiveRemoteFields(mergedRemote);
          if (!parsed.ok) return { status: 400, error: parsed.error };
          remoteDetails = parsed.data;
          inPersonDetails = null;
        } else {
          const incomingVenue = (body.inPersonDetails || body) as Record<string, unknown>;
          const mergedVenue = comp.inPersonDetails
            ? { ...comp.inPersonDetails, ...incomingVenue }
            : incomingVenue;
          const parsed = getEffectiveVenueFields(db, mergedVenue);
          if (!parsed.ok) return { status: 400, error: parsed.error };
          inPersonDetails = parsed.data;
          remoteDetails = null;
        }

        const oldStartAt = comp.startAt;
        comp.mode = mode;
        comp.title = title;
        if (body.status !== undefined) {
          const nextStatus = cleanText(body.status, 30) as CompetitionStatus;
          if (!VALID_STATUSES.includes(nextStatus)) {
            return { status: 400, error: 'حالة المسابقة غير صالحة' };
          }
          if (nextStatus !== comp.status && !hasPermission(staff, 'competitions.status')) {
            return { status: 403, error: 'ليس لديك صلاحية تغيير حالة المسابقة' };
          }
          comp.status = nextStatus;
        }
        if (body.shortDescription !== undefined) {
          comp.shortDescription = cleanText(body.shortDescription, 320);
        }
        if (body.fullDescription !== undefined) {
          comp.fullDescription = cleanMultilineText(body.fullDescription, 6000);
        }
        comp.categoryId = categoryId;
        if (body.organizer !== undefined) {
          comp.organizer = cleanText(body.organizer, 160) || 'دار التوحيد';
        }
        if (body.coverImageUrl !== undefined) {
          comp.coverImageUrl = sanitizeImageUrl(body.coverImageUrl);
        }
        comp.startAt = startAt;
        comp.endAt = endAt;
        comp.registrationOpenAt = registrationOpenAt;
        comp.registrationDeadline = registrationDeadline;
        if (body.participationTerms !== undefined) {
          comp.participationTerms = cleanMultilineText(body.participationTerms, 3000);
        }
        if (body.contactDetails !== undefined) {
          comp.contactDetails = cleanText(body.contactDetails, 400);
        }
        if (body.maxSeats !== undefined) {
          comp.maxSeats =
            body.maxSeats === null || body.maxSeats === ''
              ? null
              : clampInt(body.maxSeats, 1, 100_000, 1);
        }
        if (body.requiresApproval !== undefined) {
          comp.requiresApproval = Boolean(body.requiresApproval);
        }
        if (body.featured !== undefined) comp.featured = Boolean(body.featured);
        comp.remoteDetails = remoteDetails;
        comp.inPersonDetails = inPersonDetails;
        comp.updatedBy = staff.email;
        comp.updatedAt = new Date().toISOString();

        if (
          db.settings.notifyOnCancellationOrReschedule &&
          oldStartAt &&
          startAt &&
          oldStartAt !== startAt
        ) {
          store.addNotificationDedup(db, {
            competitionId: comp.id,
            type: 'rescheduled',
            title: `تحديث موعد: ${comp.title}`,
            body: 'تم تعديل موعد المسابقة، يرجى مراجعة صفحة التفاصيل للاطلاع على الموعد الجديد.',
            targetAudience: 'registered',
            targetUserEmail: null,
            dedupKey: `reschedule:${comp.id}:${startAt}`,
            createdBy: staff.email,
          });
        }

        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'competition.update',
          targetType: 'competition',
          targetId: comp.id,
          details: `تعديل مسابقة: ${comp.title}`,
          ip,
        });
        return { status: 200, competition: comp };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true, competition: outcome.competition });
    })
  );

  // Transition Competition Status
  router.post(
    '/admin/competitions/:id/status',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف غير صالح' });
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'competitions.status');
        if (!staff) return { handled: true as const };
        const comp = db.competitions.find((c) => c.id === id);
        if (!comp) return { status: 404, error: 'المسابقة غير موجودة' };
        const newStatus = cleanText(req.body?.status, 30) as CompetitionStatus;
        if (!VALID_STATUSES.includes(newStatus)) {
          return { status: 400, error: 'حالة المسابقة غير صالحة' };
        }
        const prev = comp.status;
        comp.status = newStatus;
        comp.updatedBy = staff.email;
        comp.updatedAt = new Date().toISOString();

        if (newStatus === 'registration_open' && prev !== 'registration_open') {
          store.addNotificationDedup(db, {
            competitionId: comp.id,
            type: 'registration_open',
            title: `فتح التسجيل: ${comp.title}`,
            body: 'التسجيل مفتوح الآن للمشاركة في المسابقة.',
            targetAudience: 'all',
            targetUserEmail: null,
            dedupKey: `reg_open:${comp.id}:${new Date().toISOString().slice(0, 10)}`,
            createdBy: staff.email,
          });
        } else if (
          newStatus === 'cancelled' &&
          prev !== 'cancelled' &&
          db.settings.notifyOnCancellationOrReschedule
        ) {
          store.addNotificationDedup(db, {
            competitionId: comp.id,
            type: 'cancelled',
            title: `إلغاء مسابقة: ${comp.title}`,
            body: cleanText(req.body?.reason, 300) || 'تم إلغاء المسابقة من قبل الإدارة.',
            targetAudience: 'registered',
            targetUserEmail: null,
            dedupKey: `cancel:${comp.id}`,
            createdBy: staff.email,
          });
        } else if (newStatus === 'completed' && prev !== 'completed') {
          store.addNotificationDedup(db, {
            competitionId: comp.id,
            type: 'competition_ended',
            title: `انتهاء مسابقة: ${comp.title}`,
            body: 'تم إغلاق المسابقة وإكمالها بنجاح.',
            targetAudience: 'registered',
            targetUserEmail: null,
            dedupKey: `completed:${comp.id}`,
            createdBy: staff.email,
          });
        }

        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'competition.status',
          targetType: 'competition',
          targetId: comp.id,
          details: `تغيير حالة المسابقة من ${prev} إلى ${newStatus}`,
          ip,
        });
        return { status: 200, competition: comp };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true, competition: outcome.competition });
    })
  );

  // Safe Delete Competition (checks ALL linked records before deleting)
  router.delete(
    '/admin/competitions/:id',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف غير صالح' });
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'competitions.delete');
        if (!staff) return { handled: true as const };
        const idx = db.competitions.findIndex((c) => c.id === id);
        if (idx === -1) return { status: 404, error: 'المسابقة غير موجودة' };
        const comp = db.competitions[idx];

        const regCount = db.registrations.filter((r) => r.competitionId === id).length;
        const attCount = db.attendance.filter((a) => a.competitionId === id).length;
        const awardCount = db.awards.filter((a) => a.competitionId === id).length;
        const certCount = db.certificates.filter((c) => c.competitionId === id).length;
        const totalLinks = regCount + attCount + awardCount + certCount;

        const mode = cleanText(req.query.mode, 20);
        // Logical delete / archive preserving all linked historical records
        if (mode === 'archive') {
          const prevStatus = comp.status;
          comp.status = 'archived';
          comp.updatedBy = staff.email;
          comp.updatedAt = new Date().toISOString();
          store.appendAudit(db, {
            actorEmail: staff.email,
            actorRole: staff.role,
            action: 'competition.archive',
            targetType: 'competition',
            targetId: id,
            details: `أرشفة المسابقة بدلاً من الحذف (من ${prevStatus} إلى archived): ${comp.title}`,
            ip,
          });
          return { status: 200, archived: true, competition: comp };
        }

        if (totalLinks > 0) {
          return {
            status: 409,
            error: `لا يمكن حذف المسابقة نهائياً لارتباطها بسجلات محفوظة (${regCount} تسجيل، ${attCount} حضور، ${awardCount} جائزة، ${certCount} شهادة). استخدم خيار الأرشفة للحفاظ على سلامة البيانات.`,
            relations: {
              registrations: regCount,
              attendance: attCount,
              awards: awardCount,
              certificates: certCount,
            },
          };
        }

        const [removed] = db.competitions.splice(idx, 1);
        // Clean up orphan notifications linked strictly to this empty competition
        const removedNotifs = db.notifications.filter((n) => n.competitionId === id).length;
        if (removedNotifs > 0) {
          db.notifications = db.notifications.filter((n) => n.competitionId !== id);
        }

        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'competition.delete',
          targetType: 'competition',
          targetId: id,
          details: `حذف مسابقة نهائياً: ${removed.title}${removedNotifs ? ` (تنظيف ${removedNotifs} إشعار مرتبط)` : ''}`,
          ip,
        });
        return { status: 200, deleted: true, removedNotifications: removedNotifs };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({
          ok: false,
          error: outcome.error,
          relations: (outcome as { relations?: unknown }).relations,
        });
      }
      return res.json({
        ok: true,
        archived: Boolean((outcome as { archived?: boolean }).archived),
        deleted: Boolean((outcome as { deleted?: boolean }).deleted),
      });
    })
  );

  // Categories Management
  router.get(
    '/admin/categories',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'competitions.view');
        if (!staff) return null;
        return [...db.categories].sort((a, b) => a.order - b.order);
      });
      if (!result) return;
      return res.json({ ok: true, items: result });
    })
  );

  router.post(
    '/admin/categories',
    asyncRoute(async (req, res) => {
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'categories.manage');
        if (!staff) return { handled: true as const };
        const nameAr = cleanText(req.body?.nameAr, 100);
        if (nameAr.length < 2) return { status: 400, error: 'اسم التصنيف مطلوب' };
        const now = new Date().toISOString();
        const cat = {
          id: makeId('cat'),
          nameAr,
          description: cleanText(req.body?.description, 300),
          icon: cleanText(req.body?.icon, 40) || 'Trophy',
          order: clampInt(req.body?.order, 1, 999, db.categories.length + 1),
          active: req.body?.active !== false,
          createdAt: now,
          updatedAt: now,
        };
        db.categories.push(cat);
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'category.create',
          targetType: 'category',
          targetId: cat.id,
          details: `إضافة تصنيف: ${cat.nameAr}`,
          ip,
        });
        return { status: 201, category: cat };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.status(201).json({ ok: true, category: outcome.category });
    })
  );

  // Section 6: Venues CRUD
  router.get(
    '/admin/venues',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'venues.view');
        if (!staff) return null;
        const search = cleanText(req.query.search, 120).toLowerCase();
        let items = [...db.venues];
        if (search) {
          items = items.filter(
            (v) =>
              v.name.toLowerCase().includes(search) ||
              v.city.toLowerCase().includes(search) ||
              v.country.toLowerCase().includes(search)
          );
        }
        return items
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((v) => ({
            ...v,
            linkedCompetitionsCount: db.competitions.filter(
              (c) => c.inPersonDetails?.venueId === v.id
            ).length,
          }));
      });
      if (!result) return;
      return res.json({ ok: true, items: result });
    })
  );

  router.post(
    '/admin/venues',
    asyncRoute(async (req, res) => {
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'venues.manage');
        if (!staff) return { handled: true as const };
        const body = (req.body || {}) as Record<string, unknown>;
        const name = cleanText(body.name, 160);
        const country = cleanText(body.country, 100);
        const city = cleanText(body.city, 100);
        if (!name || !country || !city) {
          return { status: 400, error: 'اسم الموقع والدولة والمدينة حقول إلزامية' };
        }
        const coords = validateCoordinates(body.lat, body.lng);
        if (!coords.ok) return { status: 400, error: coords.error };

        // Duplicate guard (same name + city + country)
        const dup = db.venues.some(
          (v) =>
            v.name.trim().toLowerCase() === name.toLowerCase() &&
            v.city.trim().toLowerCase() === city.toLowerCase() &&
            v.country.trim().toLowerCase() === country.toLowerCase()
        );
        if (dup) {
          return { status: 409, error: 'يوجد موقع مسجل بنفس الاسم والمدينة والدولة بالفعل' };
        }

        const now = new Date().toISOString();
        const venue: CompetitionVenue = {
          id: makeId('ven'),
          name,
          country,
          city,
          address: cleanText(body.address, 400),
          lat: coords.lat,
          lng: coords.lng,
          imageUrl: sanitizeImageUrl(body.imageUrl),
          capacity:
            body.capacity === null || body.capacity === '' || body.capacity === undefined
              ? null
              : clampInt(body.capacity, 1, 500_000, 1),
          directionsNote: cleanMultilineText(body.directionsNote, 1200),
          contactInfo: cleanText(body.contactInfo, 300),
          active: body.active !== false,
          createdBy: staff.email,
          createdAt: now,
          updatedAt: now,
        };
        db.venues.push(venue);
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'venue.create',
          targetType: 'venue',
          targetId: venue.id,
          details: `إضافة موقع جغرافي: ${venue.name} (${venue.city}، ${venue.country})`,
          ip,
        });
        return { status: 201, venue };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.status(201).json({ ok: true, venue: outcome.venue });
    })
  );

  router.put(
    '/admin/venues/:id',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف الموقع غير صالح' });
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'venues.manage');
        if (!staff) return { handled: true as const };
        const venue = db.venues.find((v) => v.id === id);
        if (!venue) return { status: 404, error: 'الموقع غير موجود' };
        const body = (req.body || {}) as Record<string, unknown>;
        const name = body.name !== undefined ? cleanText(body.name, 160) : venue.name;
        const country = body.country !== undefined ? cleanText(body.country, 100) : venue.country;
        const city = body.city !== undefined ? cleanText(body.city, 100) : venue.city;
        if (!name || !country || !city) {
          return { status: 400, error: 'اسم الموقع والدولة والمدينة مطلوبة' };
        }
        const coords = validateCoordinates(
          body.lat !== undefined ? body.lat : venue.lat,
          body.lng !== undefined ? body.lng : venue.lng
        );
        if (!coords.ok) return { status: 400, error: coords.error };

        venue.name = name;
        venue.country = country;
        venue.city = city;
        if (body.address !== undefined) venue.address = cleanText(body.address, 400);
        venue.lat = coords.lat;
        venue.lng = coords.lng;
        if (body.imageUrl !== undefined) venue.imageUrl = sanitizeImageUrl(body.imageUrl);
        if (body.capacity !== undefined) {
          venue.capacity =
            body.capacity === null || body.capacity === ''
              ? null
              : clampInt(body.capacity, 1, 500_000, 1);
        }
        if (body.directionsNote !== undefined) {
          venue.directionsNote = cleanMultilineText(body.directionsNote, 1200);
        }
        if (body.contactInfo !== undefined) {
          venue.contactInfo = cleanText(body.contactInfo, 300);
        }
        if (body.active !== undefined) venue.active = Boolean(body.active);
        venue.updatedAt = new Date().toISOString();

        // Sync linked competitions' venue coordinates & name so globe stays accurate
        for (const c of db.competitions) {
          if (c.inPersonDetails?.venueId === venue.id) {
            c.inPersonDetails.venueName = venue.name;
            c.inPersonDetails.country = venue.country;
            c.inPersonDetails.city = venue.city;
            c.inPersonDetails.address = venue.address;
            c.inPersonDetails.lat = venue.lat;
            c.inPersonDetails.lng = venue.lng;
            if (!c.inPersonDetails.venueImageUrl && venue.imageUrl) {
              c.inPersonDetails.venueImageUrl = venue.imageUrl;
            }
          }
        }

        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'venue.update',
          targetType: 'venue',
          targetId: venue.id,
          details: `تحديث موقع: ${venue.name}`,
          ip,
        });
        return { status: 200, venue };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true, venue: outcome.venue });
    })
  );

  router.delete(
    '/admin/venues/:id',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف الموقع غير صالح' });
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'venues.manage');
        if (!staff) return { handled: true as const };
        const linked = db.competitions.filter((c) => c.inPersonDetails?.venueId === id).length;
        if (linked > 0) {
          return {
            status: 409,
            error: `لا يمكن حذف الموقع لارتباطه بـ ${linked} مسابقة حالياً.`,
          };
        }
        const idx = db.venues.findIndex((v) => v.id === id);
        if (idx === -1) return { status: 404, error: 'الموقع غير موجود' };
        const [removed] = db.venues.splice(idx, 1);
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'venue.delete',
          targetType: 'venue',
          targetId: id,
          details: `حذف موقع: ${removed.name}`,
          ip,
        });
        return { status: 200 };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true });
    })
  );

  // Section 7: Registrations & Participants
  const ALLOWED_MAP_HOSTS = new Set([
    'maps.app.goo.gl',
    'goo.gl',
    'google.com',
    'www.google.com',
    'maps.google.com',
    'maps.apple.com',
    'openstreetmap.org',
    'www.openstreetmap.org',
  ]);

  const isAllowedMapHost = (hostname: string): boolean => {
    const h = hostname.toLowerCase();
    return ALLOWED_MAP_HOSTS.has(h) || /^maps\.google\.[a-z.]{2,6}$/.test(h) || /^(?:www\.)?google\.[a-z.]{2,6}$/.test(h);
  };

  const extractCoordsFromUrl = (rawUrl: string): { lat: number; lng: number } | null => {
    const decoded = (() => {
      try {
        return decodeURIComponent(rawUrl);
      } catch {
        return rawUrl;
      }
    })();
    const patterns = [
      /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
      /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
      /[?&](?:q|ll|query|destination|center|sll)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/i,
      /[?&]mlat=(-?\d{1,2}\.\d+)[^#]*[?&]mlon=(-?\d{1,3}\.\d+)/i,
      /#map=\d+\/(-?\d{1,2}\.\d+)\/(-?\d{1,3}\.\d+)/,
    ];
    for (const re of patterns) {
      const m = decoded.match(re);
      if (m) {
        const lat = Number(m[1]);
        const lng = Number(m[2]);
        if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
          return { lat, lng };
        }
      }
    }
    return null;
  };

  const reverseGeocodeNominatim = async (lat: number, lng: number) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&accept-language=ar,en&addressdetails=1`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'DarAlTawhid/1.0 (competitions-location-picker)' },
        signal: controller.signal,
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        name?: string;
        display_name?: string;
        address?: Record<string, string>;
      };
      const addr = data?.address || {};
      return {
        name: cleanText(data?.name || '', 120),
        country: cleanText(addr.country || '', 100),
        city: cleanText(addr.city || addr.town || addr.village || addr.state || addr.county || '', 100),
        address: cleanText(data?.display_name || '', 240),
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  router.get(
    '/admin/geocode',
    asyncRoute(async (req, res) => {
      if (!checkLimit(req, 'geocode', 30, 60_000)) {
        return res.status(429).json({ ok: false, error: 'محاولات بحث كثيرة، انتظر لحظة' });
      }
      const allowed = await store.read(async (db) => Boolean(await getStaff(req, db)));
      if (!allowed) return res.status(403).json({ ok: false, error: 'غير مصرح' });

      const q = cleanText(req.query.q, 160);
      if (q.length < 2) return res.json({ ok: true, items: [] });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&limit=6&addressdetails=1&accept-language=ar,en`;
        const resp = await fetch(url, {
          headers: { 'User-Agent': 'DarAlTawhid/1.0 (competitions-location-picker)' },
          signal: controller.signal,
        });
        if (!resp.ok) return res.json({ ok: true, items: [] });
        const rows = (await resp.json()) as Array<{
          lat?: string;
          lon?: string;
          name?: string;
          display_name?: string;
          address?: Record<string, string>;
        }>;
        const items = (Array.isArray(rows) ? rows : [])
          .map((r) => {
            const lat = Number(r.lat);
            const lng = Number(r.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            const addr = r.address || {};
            const city = cleanText(addr.city || addr.town || addr.village || addr.state || addr.county || '', 100);
            const country = cleanText(addr.country || '', 100);
            const name = cleanText(r.name || (r.display_name || '').split(',')[0] || '', 120);
            return {
              name,
              city,
              country,
              address: cleanText(r.display_name || '', 240),
              lat: Number(lat.toFixed(6)),
              lng: Number(lng.toFixed(6)),
            };
          })
          .filter(Boolean);
        return res.json({ ok: true, items });
      } catch {
        return res.json({ ok: true, items: [] });
      } finally {
        clearTimeout(timer);
      }
    })
  );

  router.get(
    '/admin/reverse-geocode',
    asyncRoute(async (req, res) => {
      if (!checkLimit(req, 'revgeo', 30, 60_000)) {
        return res.status(429).json({ ok: false, error: 'محاولات كثيرة، انتظر لحظة' });
      }
      const allowed = await store.read(async (db) => Boolean(await getStaff(req, db)));
      if (!allowed) return res.status(403).json({ ok: false, error: 'غير مصرح' });

      const coords = validateCoordinates(req.query.lat, req.query.lng);
      if (!coords.ok) return res.status(400).json({ ok: false, error: coords.error });
      const info = await reverseGeocodeNominatim(coords.lat, coords.lng);
      return res.json({ ok: true, lat: coords.lat, lng: coords.lng, ...(info || {}) });
    })
  );

  router.post(
    '/admin/resolve-map-link',
    asyncRoute(async (req, res) => {
      if (!checkLimit(req, 'maplink', 20, 60_000)) {
        return res.status(429).json({ ok: false, error: 'محاولات كثيرة، انتظر لحظة' });
      }
      const allowed = await store.read(async (db) => Boolean(await getStaff(req, db)));
      if (!allowed) return res.status(403).json({ ok: false, error: 'غير مصرح' });

      const rawUrl = cleanText(req.body?.url, 1000);
      if (!rawUrl) return res.status(400).json({ ok: false, error: 'الرابط مطلوب' });

      let currentUrl: URL;
      try {
        currentUrl = new URL(rawUrl);
      } catch {
        return res.status(400).json({ ok: false, error: 'رابط الخريطة غير صالح' });
      }
      if ((currentUrl.protocol !== 'https:' && currentUrl.protocol !== 'http:') || !isAllowedMapHost(currentUrl.hostname)) {
        return res.status(400).json({ ok: false, error: 'يُقبل فقط رابط خرائط Google أو Apple أو OpenStreetMap' });
      }

      let resolved = currentUrl.href;
      let coords = extractCoordsFromUrl(resolved);

      if (!coords) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        try {
          let hops = 0;
          while (hops < 5 && !coords) {
            const resp = await fetch(resolved, {
              method: 'GET',
              redirect: 'manual',
              headers: { 'User-Agent': 'DarAlTawhid/1.0' },
              signal: controller.signal,
            });
            const loc = resp.headers.get('location');
            if (!loc) {
              if (resp.url && resp.url !== resolved) {
                resolved = resp.url;
                coords = extractCoordsFromUrl(resolved);
              }
              break;
            }
            const nextUrl = new URL(loc, resolved);
            if ((nextUrl.protocol !== 'https:' && nextUrl.protocol !== 'http:') || !isAllowedMapHost(nextUrl.hostname)) {
              break;
            }
            resolved = nextUrl.href;
            coords = extractCoordsFromUrl(resolved);
            hops++;
          }
        } catch {
          // fall through to not-found check
        } finally {
          clearTimeout(timer);
        }
      }

      if (!coords) {
        return res.status(422).json({ ok: false, error: 'تعذر استخراج الموقع من الرابط، ابحث بالاسم أو الصق الإحداثيات' });
      }

      const info = await reverseGeocodeNominatim(coords.lat, coords.lng);
      return res.json({
        ok: true,
        lat: Number(coords.lat.toFixed(6)),
        lng: Number(coords.lng.toFixed(6)),
        ...(info || {}),
      });
    })
  );

  router.get(
    '/admin/registrations',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'registrations.view');
        if (!staff) return null;
        const competitionId = cleanText(req.query.competitionId, 80);
        const statusParam = cleanText(req.query.status, 30);
        const modeParam = cleanText(req.query.mode, 20);
        const search = cleanText(req.query.search, 120).toLowerCase();
        const { page, limit } = parsePagination(req.query as Record<string, unknown>, 25, 100);

        let items = db.registrations.filter((r) => {
          const comp = db.competitions.find((c) => c.id === r.competitionId);
          return canAccessCompetitionScope(staff, r.competitionId, comp?.inPersonDetails?.venueId);
        });
        if (competitionId && isValidId(competitionId)) {
          items = items.filter((r) => r.competitionId === competitionId);
        }
        if (statusParam && VALID_REGISTRATION_STATUSES.includes(statusParam as RegistrationStatus)) {
          items = items.filter((r) => r.status === statusParam);
        }
        if (modeParam === 'remote' || modeParam === 'in_person') {
          items = items.filter((r) => r.mode === modeParam);
        }
        if (search) {
          items = items.filter(
            (r) =>
              r.displayName.toLowerCase().includes(search) ||
              r.userEmail.toLowerCase().includes(search) ||
              r.city.toLowerCase().includes(search) ||
              r.phone.toLowerCase().includes(search)
          );
        }
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const paged = paginate(items, page, limit);
        return {
          items: paged.items.map((r) => serializeAdminRegistration(db, r)),
          pagination: paged.pagination,
        };
      });
      if (!result) return;
      return res.json({ ok: true, ...result });
    })
  );

  router.post(
    '/admin/registrations/:id/review',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف التسجيل غير صالح' });
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'registrations.review');
        if (!staff) return { handled: true as const };
        const reg = db.registrations.find((r) => r.id === id);
        if (!reg) return { status: 404, error: 'طلب التسجيل غير موجود' };
        const comp = db.competitions.find((c) => c.id === reg.competitionId);
        if (!canAccessCompetitionScope(staff, reg.competitionId, comp?.inPersonDetails?.venueId)) {
          return { status: 403, error: 'ليس لديك صلاحية مراجعة تسجيلات هذه المسابقة' };
        }
        const status = cleanText(req.body?.status, 20) as RegistrationStatus;
        if (!['approved', 'rejected', 'cancelled', 'pending'].includes(status)) {
          return { status: 400, error: 'حالة التسجيل غير صالحة' };
        }
        const reason = cleanText(req.body?.reason, 400);
        if (status === 'rejected' && !reason) {
          return { status: 400, error: 'يجب توضيح سبب رفض طلب التسجيل' };
        }
        if (status === 'approved' && !reg.checkInCode && reg.mode === 'in_person') {
          reg.checkInCode = makeCheckInCode();
        }
        reg.status = status;
        reg.rejectionReason = status === 'rejected' || status === 'cancelled' ? reason : '';
        reg.reviewedBy = staff.email;
        reg.reviewedAt = new Date().toISOString();
        reg.updatedAt = reg.reviewedAt;

        if (status === 'approved' && db.settings.notifyOnRegistrationConfirmed) {
          store.addNotificationDedup(db, {
            competitionId: reg.competitionId,
            type: 'registration_confirmed',
            title: `تم قبول تسجيلك في ${comp?.title || 'المسابقة'}`,
            body:
              reg.mode === 'in_person'
                ? 'تم قبول تسجيلك بنجاح. يمكنك الآن عرض تذكرة الحضور (QR) من صفحة المسابقة أو سجل تسجيلاتي.'
                : 'تم قبول تسجيلك بنجاح. يمكنك مراجعة تعليمات ورابط المشاركة في صفحة المسابقة.',
            targetAudience: 'user',
            targetUserEmail: reg.userEmail,
            dedupKey: `reg_approved:${reg.id}`,
            createdBy: staff.email,
          });
        } else if (status === 'rejected') {
          store.addNotificationDedup(db, {
            competitionId: reg.competitionId,
            type: 'registration_rejected',
            title: `تحديث حول طلب تسجيلك في ${comp?.title || 'المسابقة'}`,
            body: `تعذّر قبول الطلب. السبب: ${reason}`,
            targetAudience: 'user',
            targetUserEmail: reg.userEmail,
            dedupKey: `reg_rejected:${reg.id}:${reg.reviewedAt}`,
            createdBy: staff.email,
          });
        }

        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: `registration.${status}`,
          targetType: 'registration',
          targetId: reg.id,
          details: `تحديث حالة تسجيل ${reg.displayName} إلى ${status}${reason ? ` (${reason})` : ''}`,
          ip,
        });
        return { status: 200, registration: serializeAdminRegistration(db, reg) };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true, registration: outcome.registration });
    })
  );

  router.get(
    '/admin/participants/:userKey/history',
    asyncRoute(async (req, res) => {
      const userKey = cleanText(req.params.userKey, 32);
      if (!/^[a-f0-9]{8,32}$/.test(userKey)) {
        return res.status(400).json({ ok: false, error: 'معرف المشارك غير صالح' });
      }
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'registrations.view');
        if (!staff) return null;
        const regs = db.registrations
          .filter((r) => r.userKey === userKey)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        if (regs.length === 0) return { items: [], certificates: [] };
        const email = regs[0].userEmail;
        return {
          participant: {
            displayName: regs[0].displayName,
            email,
            city: regs[0].city,
            phone: regs[0].phone,
          },
          items: regs.map((r) => serializeAdminRegistration(db, r)),
          certificates: db.certificates.filter((c) => c.userEmail === email),
        };
      });
      if (!result) return;
      return res.json({ ok: true, ...result });
    })
  );

  // Section 8: Attendance & Secure QR Check-In
  router.get(
    '/admin/attendance',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'attendance.view');
        if (!staff) return null;
        const competitionId = cleanText(req.query.competitionId, 80);
        if (!competitionId || !isValidId(competitionId)) {
          return { items: [], summary: { approved: 0, present: 0, absent: 0, pending: 0 } };
        }
        const comp = db.competitions.find((c) => c.id === competitionId);
        if (!comp) return { status: 404, error: 'المسابقة غير موجودة' };
        if (!canAccessCompetitionScope(staff, comp.id, comp.inPersonDetails?.venueId)) {
          return { status: 403, error: 'ليس لديك صلاحية عرض حضور هذه المسابقة' };
        }
        const search = cleanText(req.query.search, 120).toLowerCase();
        let regs = db.registrations.filter(
          (r) => r.competitionId === competitionId && r.status === 'approved'
        );
        if (search) {
          regs = regs.filter(
            (r) =>
              r.displayName.toLowerCase().includes(search) ||
              r.userEmail.toLowerCase().includes(search) ||
              r.checkInCode.toLowerCase().includes(search)
          );
        }
        const rows = regs.map((r) => {
          const att = db.attendance.find((a) => a.registrationId === r.id);
          return {
            registrationId: r.id,
            competitionId: r.competitionId,
            displayName: r.displayName,
            userEmail: r.userEmail,
            phone: r.phone,
            city: r.city,
            checkInCode: r.checkInCode,
            attendanceStatus: att?.status || null,
            method: att?.method || null,
            checkedInAt: att?.checkedInAt || null,
            supervisorName: att?.supervisorName || null,
            note: att?.note || '',
            history: att?.history || [],
          };
        });
        const present = rows.filter((x) => x.attendanceStatus === 'present').length;
        const absent = rows.filter((x) => x.attendanceStatus === 'absent').length;
        return {
          items: rows,
          summary: {
            approved: rows.length,
            present,
            absent,
            pending: rows.length - present - absent,
          },
        };
      });
      if (!result) return;
      if ('error' in result) {
        return res.status(result.status as number).json({ ok: false, error: result.error });
      }
      return res.json({ ok: true, ...result });
    })
  );

  router.post(
    '/admin/attendance/mark',
    asyncRoute(async (req, res) => {
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'attendance.mark');
        if (!staff) return { handled: true as const };
        const registrationId = cleanText(req.body?.registrationId, 80);
        const status = cleanText(req.body?.status, 20) as AttendanceStatus;
        const note = cleanText(req.body?.note, 300);
        if (!isValidId(registrationId)) {
          return { status: 400, error: 'معرف التسجيل غير صالح' };
        }
        if (status !== 'present' && status !== 'absent') {
          return { status: 400, error: 'حالة الحضور يجب أن تكون present أو absent' };
        }
        const reg = db.registrations.find((r) => r.id === registrationId);
        if (!reg || reg.status !== 'approved') {
          return { status: 404, error: 'لا يوجد تسجيل معتمد بهذا المعرف' };
        }
        const comp = db.competitions.find((c) => c.id === reg.competitionId);
        if (!canAccessCompetitionScope(staff, reg.competitionId, comp?.inPersonDetails?.venueId)) {
          return { status: 403, error: 'ليس لديك صلاحية تسجيل الحضور لهذه المسابقة' };
        }
        const now = new Date().toISOString();
        let att = db.attendance.find((a) => a.registrationId === reg.id);
        const histEntry = {
          status,
          method: 'manual' as const,
          supervisorEmail: staff.email,
          supervisorName: staff.displayName,
          note,
          timestamp: now,
        };
        if (!att) {
          att = {
            id: reg.id,
            competitionId: reg.competitionId,
            registrationId: reg.id,
            userEmail: reg.userEmail,
            displayName: reg.displayName,
            status,
            method: 'manual',
            checkedInAt: now,
            supervisorEmail: staff.email,
            supervisorName: staff.displayName,
            note,
            history: [histEntry],
            updatedAt: now,
          };
          db.attendance.push(att);
        } else {
          att.status = status;
          att.method = 'manual';
          att.checkedInAt = now;
          att.supervisorEmail = staff.email;
          att.supervisorName = staff.displayName;
          att.note = note;
          att.history.push(histEntry);
          att.updatedAt = now;
        }
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: `attendance.${status}`,
          targetType: 'attendance',
          targetId: reg.id,
          details: `تسجيل ${status === 'present' ? 'حضور' : 'غياب'} يدوي للمشارك ${reg.displayName}`,
          ip,
        });
        return { status: 200, attendance: att };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true, attendance: outcome.attendance });
    })
  );

  router.post(
    '/admin/attendance/check-in-qr',
    asyncRoute(async (req, res) => {
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'attendance.qr');
        if (!staff) return { handled: true as const };
        const competitionId = cleanText(req.body?.competitionId, 80);
        const code = cleanText(req.body?.code, 60).toUpperCase();
        if (!isValidId(competitionId) || !/^CHK-[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6}$/.test(code)) {
          return { status: 400, error: 'صيغة رمز QR غير صالحة' };
        }
        const comp = db.competitions.find((c) => c.id === competitionId);
        if (!comp) return { status: 404, error: 'المسابقة غير موجودة' };
        if (!canAccessCompetitionScope(staff, comp.id, comp.inPersonDetails?.venueId)) {
          return { status: 403, error: 'ليس لديك صلاحية التحقق من حضور هذه المسابقة' };
        }
        const reg = db.registrations.find((r) => r.checkInCode.toUpperCase() === code);
        if (!reg) {
          return { status: 404, error: 'رمز التذكرة غير مسجل في النظام' };
        }
        if (reg.competitionId !== competitionId) {
          return { status: 400, error: 'هذا الرمز يخص مسابقة أخرى وليس المسابقة المحددة' };
        }
        if (reg.status !== 'approved') {
          return { status: 403, error: 'لا يمكن تسجيل الحضور لأن حالة التسجيل ليست معتمدة' };
        }
        const existing = db.attendance.find((a) => a.registrationId === reg.id);
        const alreadyPresent = existing?.status === 'present';
        const now = new Date().toISOString();
        const histEntry = {
          status: 'present' as const,
          method: 'qr' as const,
          supervisorEmail: staff.email,
          supervisorName: staff.displayName,
          note: alreadyPresent ? 'إعادة مسح رمز QR' : 'تحقق عبر رمز QR',
          timestamp: now,
        };
        let att = existing;
        if (!att) {
          att = {
            id: reg.id,
            competitionId: reg.competitionId,
            registrationId: reg.id,
            userEmail: reg.userEmail,
            displayName: reg.displayName,
            status: 'present',
            method: 'qr',
            checkedInAt: now,
            supervisorEmail: staff.email,
            supervisorName: staff.displayName,
            note: histEntry.note,
            history: [histEntry],
            updatedAt: now,
          };
          db.attendance.push(att);
        } else {
          att.status = 'present';
          att.method = 'qr';
          att.checkedInAt = now;
          att.supervisorEmail = staff.email;
          att.supervisorName = staff.displayName;
          att.note = histEntry.note;
          att.history.push(histEntry);
          att.updatedAt = now;
        }
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'attendance.qr_checkin',
          targetType: 'attendance',
          targetId: reg.id,
          details: `تأكيد حضور عبر QR للمشارك ${reg.displayName}`,
          ip,
        });
        return {
          status: 200,
          alreadyPresent,
          participantName: reg.displayName,
          attendance: att,
        };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({
        ok: true,
        alreadyPresent: outcome.alreadyPresent,
        participantName: outcome.participantName,
        attendance: outcome.attendance,
      });
    })
  );

  // Section 9: Staff Roles & RBAC
  router.get(
    '/admin/roles',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'roles.view');
        if (!staff) return null;
        return {
          items: [...db.roles].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
          catalog: ALL_COMPETITION_ROLES.map((r) => ({
            id: r,
            labelAr: ROLE_LABELS_AR[r],
            permissions: ROLE_PERMISSIONS[r],
          })),
        };
      });
      if (!result) return;
      return res.json({ ok: true, ...result });
    })
  );

  router.post(
    '/admin/roles',
    asyncRoute(async (req, res) => {
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'roles.manage');
        if (!staff) return { handled: true as const };
        const email = sanitizeEmail(req.body?.email);
        const role = cleanText(req.body?.role, 40);
        if (!email) return { status: 400, error: 'البريد الإلكتروني غير صالح' };
        if (!VALID_ROLES.includes(role as (typeof VALID_ROLES)[number])) {
          return { status: 400, error: 'الدور الوظيفي غير صالح' };
        }
        const displayName = cleanText(req.body?.displayName, 120) || ROLE_LABELS_AR[role as (typeof VALID_ROLES)[number]];
        const assignedVenueIds = Array.isArray(req.body?.assignedVenueIds)
          ? req.body.assignedVenueIds.filter((x: unknown): x is string => isValidId(x))
          : [];
        const assignedCompetitionIds = Array.isArray(req.body?.assignedCompetitionIds)
          ? req.body.assignedCompetitionIds.filter((x: unknown): x is string => isValidId(x))
          : [];
        const now = new Date().toISOString();
        const existing = db.roles.find((r) => r.email === email);
        if (existing) {
          existing.role = role as (typeof VALID_ROLES)[number];
          existing.displayName = displayName;
          existing.assignedVenueIds = assignedVenueIds;
          existing.assignedCompetitionIds = assignedCompetitionIds;
          existing.active = req.body?.active !== false;
          existing.updatedAt = now;
          store.appendAudit(db, {
            actorEmail: staff.email,
            actorRole: staff.role,
            action: 'role.update',
            targetType: 'role',
            targetId: existing.id,
            details: `تحديث صلاحية ${email} إلى ${ROLE_LABELS_AR[existing.role]}`,
            ip,
          });
          return { status: 200, roleAssignment: existing };
        }
        const created = {
          id: makeId('rol'),
          email,
          displayName,
          role: role as (typeof VALID_ROLES)[number],
          assignedVenueIds,
          assignedCompetitionIds,
          active: true,
          assignedBy: staff.email,
          createdAt: now,
          updatedAt: now,
        };
        db.roles.push(created);
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'role.assign',
          targetType: 'role',
          targetId: created.id,
          details: `تعيين ${email} بدور ${ROLE_LABELS_AR[created.role]}`,
          ip,
        });
        return { status: 201, roleAssignment: created };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.status(outcome.status).json({ ok: true, roleAssignment: outcome.roleAssignment });
    })
  );

  router.delete(
    '/admin/roles/:id',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف غير صالح' });
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'roles.manage');
        if (!staff) return { handled: true as const };
        const idx = db.roles.findIndex((r) => r.id === id);
        if (idx === -1) return { status: 404, error: 'التعيين غير موجود' };
        if (db.roles[idx].email === staff.email && !staff.isPlatformAdmin) {
          return { status: 400, error: 'لا يمكنك سحب صلاحيتك بنفسك' };
        }
        const [removed] = db.roles.splice(idx, 1);
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'role.revoke',
          targetType: 'role',
          targetId: id,
          details: `إلغاء صلاحية ${removed.email} (${ROLE_LABELS_AR[removed.role]})`,
          ip,
        });
        return { status: 200 };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true });
    })
  );

  // Section 10: Reports & Analytics (Real DB aggregations)
  router.get(
    '/admin/reports',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'reports.view');
        if (!staff) return null;
        const fromIso = sanitizeIsoDate(req.query.from);
        const toIso = sanitizeIsoDate(req.query.to);
        const modeParam = cleanText(req.query.mode, 20);
        const statusParam = cleanText(req.query.status, 30);

        let comps = [...db.competitions];
        if (modeParam === 'remote' || modeParam === 'in_person') {
          comps = comps.filter((c) => c.mode === modeParam);
        }
        if (statusParam && VALID_STATUSES.includes(statusParam as CompetitionStatus)) {
          comps = comps.filter((c) => c.status === statusParam);
        }
        if (fromIso) {
          const fromMs = Date.parse(fromIso);
          comps = comps.filter((c) => Date.parse(c.createdAt) >= fromMs);
        }
        if (toIso) {
          const toMs = Date.parse(toIso);
          comps = comps.filter((c) => Date.parse(c.createdAt) <= toMs);
        }

        const compIds = new Set(comps.map((c) => c.id));
        const regs = db.registrations.filter((r) => compIds.has(r.competitionId));
        const att = db.attendance.filter((a) => compIds.has(a.competitionId));

        const present = att.filter((a) => a.status === 'present').length;
        const absent = att.filter((a) => a.status === 'absent').length;
        const attTotal = present + absent;

        const remoteComps = comps.filter((c) => c.mode === 'remote');
        const inPersonComps = comps.filter((c) => c.mode === 'in_person');

        // Active venues ranking
        const venueCounts = new Map<string, { name: string; city: string; country: string; competitions: number; registrations: number }>();
        for (const c of inPersonComps) {
          if (!c.inPersonDetails) continue;
          const key = c.inPersonDetails.venueId || `${c.inPersonDetails.venueName}|${c.inPersonDetails.city}`;
          const prev = venueCounts.get(key) || {
            name: c.inPersonDetails.venueName,
            city: c.inPersonDetails.city,
            country: c.inPersonDetails.country,
            competitions: 0,
            registrations: 0,
          };
          prev.competitions += 1;
          prev.registrations += regs.filter((r) => r.competitionId === c.id && r.status !== 'cancelled').length;
          venueCounts.set(key, prev);
        }

        // Registration timeline grouped by YYYY-MM
        const monthlyMap = new Map<string, number>();
        for (const r of regs) {
          const key = (r.createdAt || '').slice(0, 7);
          if (!key) continue;
          monthlyMap.set(key, (monthlyMap.get(key) || 0) + 1);
        }
        const timeline = [...monthlyMap.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([month, count]) => ({ month, count }));

        // Per-competition performance
        const competitionPerformance = comps.map((c) => {
          const cRegs = regs.filter((r) => r.competitionId === c.id);
          const cAtt = att.filter((a) => a.competitionId === c.id);
          const cPresent = cAtt.filter((a) => a.status === 'present').length;
          const cAbsent = cAtt.filter((a) => a.status === 'absent').length;
          return {
            id: c.id,
            title: c.title,
            mode: c.mode,
            status: c.status,
            registrations: cRegs.length,
            approved: cRegs.filter((r) => r.status === 'approved').length,
            present: cPresent,
            absent: cAbsent,
            attendancePercent:
              cPresent + cAbsent > 0 ? Math.round((cPresent / (cPresent + cAbsent)) * 100) : 0,
          };
        });

        return {
          totals: {
            competitions: comps.length,
            remote: remoteComps.length,
            inPerson: inPersonComps.length,
            registrations: regs.length,
            approved: regs.filter((r) => r.status === 'approved').length,
            pending: regs.filter((r) => r.status === 'pending').length,
            rejected: regs.filter((r) => r.status === 'rejected').length,
            cancelled: regs.filter((r) => r.status === 'cancelled').length,
            uniqueParticipants: new Set(regs.map((r) => r.userEmail)).size,
            present,
            absent,
            attendancePercent: attTotal > 0 ? Math.round((present / attTotal) * 100) : 0,
            absencePercent: attTotal > 0 ? Math.round((absent / attTotal) * 100) : 0,
          },
          comparison: {
            remote: {
              competitions: remoteComps.length,
              registrations: regs.filter((r) => r.mode === 'remote').length,
            },
            inPerson: {
              competitions: inPersonComps.length,
              registrations: regs.filter((r) => r.mode === 'in_person').length,
            },
          },
          topVenues: [...venueCounts.values()]
            .sort((a, b) => b.registrations - a.registrations || b.competitions - a.competitions)
            .slice(0, 10),
          timeline,
          competitionPerformance,
        };
      });
      if (!result) return;
      return res.json({ ok: true, ...result });
    })
  );

  // Section 11: Awards & Certificates
  router.get(
    '/admin/awards',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'awards.view');
        if (!staff) return null;
        const competitionId = cleanText(req.query.competitionId, 80);
        let items = [...db.awards];
        if (competitionId && isValidId(competitionId)) {
          items = items.filter((a) => a.competitionId === competitionId);
        }
        return items
          .sort((a, b) => a.rankOrder - b.rankOrder)
          .map((a) => ({
            ...a,
            competitionTitle:
              db.competitions.find((c) => c.id === a.competitionId)?.title || 'مسابقة',
          }));
      });
      if (!result) return;
      return res.json({ ok: true, items: result });
    })
  );

  router.post(
    '/admin/awards',
    asyncRoute(async (req, res) => {
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'awards.manage');
        if (!staff) return { handled: true as const };
        const competitionId = cleanText(req.body?.competitionId, 80);
        const title = cleanText(req.body?.title, 160);
        if (!isValidId(competitionId) || !db.competitions.some((c) => c.id === competitionId)) {
          return { status: 400, error: 'المسابقة المحددة غير صالحة' };
        }
        if (title.length < 2) return { status: 400, error: 'عنوان الجائزة مطلوب' };
        const now = new Date().toISOString();
        const award: CompetitionAward = {
          id: makeId('awd'),
          competitionId,
          title,
          description: cleanText(req.body?.description, 500),
          rankLabel: cleanText(req.body?.rankLabel, 80) || 'المركز الأول',
          rankOrder: clampInt(req.body?.rankOrder, 1, 100, 1),
          maxWinners: clampInt(req.body?.maxWinners, 1, 50, 1),
          winners: [],
          createdBy: staff.email,
          createdAt: now,
          updatedAt: now,
        };
        db.awards.push(award);
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'award.create',
          targetType: 'award',
          targetId: award.id,
          details: `إضافة جائزة: ${award.title}`,
          ip,
        });
        return { status: 201, award };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.status(201).json({ ok: true, award: outcome.award });
    })
  );

  router.post(
    '/admin/awards/:id/assign-winner',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف الجائزة غير صالح' });
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'awards.manage');
        if (!staff) return { handled: true as const };
        const award = db.awards.find((a) => a.id === id);
        if (!award) return { status: 404, error: 'الجائزة غير موجودة' };
        const registrationId = cleanText(req.body?.registrationId, 80);
        const reg = db.registrations.find(
          (r) => r.id === registrationId && r.competitionId === award.competitionId
        );
        if (!reg) {
          return { status: 404, error: 'التسجيل المحدد غير مرتبط بهذه المسابقة' };
        }
        if (award.winners.some((w) => w.registrationId === reg.id)) {
          return { status: 409, error: 'تم تعيين هذا المشارك كفائز بهذه الجائزة مسبقاً' };
        }
        if (award.winners.length >= award.maxWinners) {
          return { status: 400, error: 'تم بلوغ الحد الأقصى لعدد الفائزين بهذه الجائزة' };
        }
        const rank = clampInt(req.body?.rank, 1, 100, award.rankOrder);
        award.winners.push({
          registrationId: reg.id,
          userEmail: reg.userEmail,
          displayName: reg.displayName,
          rank,
          note: cleanText(req.body?.note, 300),
          assignedAt: new Date().toISOString(),
          assignedBy: staff.email,
        });
        award.updatedAt = new Date().toISOString();

        const comp = db.competitions.find((c) => c.id === award.competitionId);
        store.addNotificationDedup(db, {
          competitionId: award.competitionId,
          type: 'results_announced',
          title: `إعلان الفائزين: ${comp?.title || 'المسابقة'}`,
          body: `مبارك! تم اختيارك ضمن الفائزين بجائزة «${award.title}» (${award.rankLabel}).`,
          targetAudience: 'user',
          targetUserEmail: reg.userEmail,
          dedupKey: `winner:${award.id}:${reg.id}`,
          createdBy: staff.email,
        });

        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'award.assign_winner',
          targetType: 'award',
          targetId: award.id,
          details: `تعيين الفائز ${reg.displayName} في جائزة ${award.title}`,
          ip,
        });
        return { status: 200, award };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true, award: outcome.award });
    })
  );

  router.delete(
    '/admin/awards/:id',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف الجائزة غير صالح' });
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'awards.manage');
        if (!staff) return { handled: true as const };
        const idx = db.awards.findIndex((a) => a.id === id);
        if (idx === -1) return { status: 404, error: 'الجائزة غير موجودة' };
        const [removed] = db.awards.splice(idx, 1);
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'award.delete',
          targetType: 'award',
          targetId: id,
          details: `حذف جائزة: ${removed.title}`,
          ip,
        });
        return { status: 200 };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true });
    })
  );

  router.get(
    '/admin/certificates',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'certificates.view');
        if (!staff) return null;
        const { page, limit } = parsePagination(req.query as Record<string, unknown>, 25, 100);
        const search = cleanText(req.query.search, 120).toLowerCase();
        let items = [...db.certificates];
        if (search) {
          items = items.filter(
            (c) =>
              c.code.toLowerCase().includes(search) ||
              c.recipientName.toLowerCase().includes(search) ||
              c.competitionTitle.toLowerCase().includes(search)
          );
        }
        items.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
        return paginate(items, page, limit);
      });
      if (!result) return;
      return res.json({ ok: true, ...result });
    })
  );

  router.post(
    '/admin/certificates/issue',
    asyncRoute(async (req, res) => {
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'certificates.issue');
        if (!staff) return { handled: true as const };
        const registrationId = cleanText(req.body?.registrationId, 80);
        const kind = req.body?.kind === 'winner' ? 'winner' : 'participation';
        const reg = db.registrations.find((r) => r.id === registrationId);
        if (!reg) return { status: 404, error: 'التسجيل المحدد غير موجود' };
        const comp = db.competitions.find((c) => c.id === reg.competitionId);
        if (!comp) return { status: 404, error: 'المسابقة غير موجودة' };
        const cat = db.categories.find((c) => c.id === comp.categoryId);

        let code = makeCertificateCode();
        while (db.certificates.some((c) => c.code === code)) {
          code = makeCertificateCode();
        }
        const cert: CompetitionCertificate = {
          id: makeId('crt'),
          code,
          kind,
          competitionId: comp.id,
          competitionTitle: comp.title,
          competitionMode: comp.mode,
          categoryName: cat?.nameAr || 'عام',
          registrationId: reg.id,
          userEmail: reg.userEmail,
          recipientName: cleanText(req.body?.recipientName, 140) || reg.displayName,
          rank:
            kind === 'winner' && req.body?.rank
              ? clampInt(req.body.rank, 1, 100, 1)
              : null,
          awardTitle: cleanText(req.body?.awardTitle, 160),
          revoked: false,
          revokedReason: '',
          revokedBy: null,
          revokedAt: null,
          issuedBy: staff.email,
          issuedAt: new Date().toISOString(),
        };
        db.certificates.push(cert);
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'certificate.issue',
          targetType: 'certificate',
          targetId: cert.id,
          details: `إصدار شهادة (${kind}) رمز ${cert.code} إلى ${cert.recipientName}`,
          ip,
        });
        return { status: 201, certificate: cert };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.status(201).json({ ok: true, certificate: outcome.certificate });
    })
  );

  router.post(
    '/admin/certificates/:id/revoke',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف الشهادة غير صالح' });
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'certificates.revoke');
        if (!staff) return { handled: true as const };
        const cert = db.certificates.find((c) => c.id === id);
        if (!cert) return { status: 404, error: 'الشهادة غير موجودة' };
        cert.revoked = true;
        cert.revokedReason = cleanText(req.body?.reason, 300) || 'تم إلغاء الشهادة من الإدارة';
        cert.revokedBy = staff.email;
        cert.revokedAt = new Date().toISOString();
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'certificate.revoke',
          targetType: 'certificate',
          targetId: cert.id,
          details: `إلغاء شهادة ${cert.code}: ${cert.revokedReason}`,
          ip,
        });
        return { status: 200, certificate: cert };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true, certificate: outcome.certificate });
    })
  );

  // Section 12: Notifications Management
  router.get(
    '/admin/notifications',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'notifications.view');
        if (!staff) return null;
        const { page, limit } = parsePagination(req.query as Record<string, unknown>, 25, 100);
        const sorted = [...db.notifications].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
        return paginate(sorted, page, limit);
      });
      if (!result) return;
      return res.json({ ok: true, ...result });
    })
  );

  router.post(
    '/admin/notifications',
    asyncRoute(async (req, res) => {
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'notifications.manage');
        if (!staff) return { handled: true as const };
        const typeRaw = cleanText(req.body?.type, 40) || 'announcement';
        const type: NotificationType = VALID_NOTIFICATION_TYPES.includes(typeRaw as NotificationType)
          ? (typeRaw as NotificationType)
          : 'announcement';
        const title = cleanText(req.body?.title, 180);
        const body = cleanMultilineText(req.body?.body, 1200);
        if (title.length < 3 || body.length < 3) {
          return { status: 400, error: 'عنوان الإشعار ومحتواه مطلوبان' };
        }
        const audienceRaw = cleanText(req.body?.targetAudience, 20);
        const targetAudience: 'all' | 'registered' | 'approved' | 'user' =
          audienceRaw === 'registered' || audienceRaw === 'approved' || audienceRaw === 'user'
            ? audienceRaw
            : 'all';
        const competitionId =
          typeof req.body?.competitionId === 'string' && isValidId(req.body.competitionId)
            ? req.body.competitionId
            : null;
        const targetUserEmail =
          targetAudience === 'user' ? sanitizeEmail(req.body?.targetUserEmail) : null;
        if (targetAudience === 'user' && !targetUserEmail) {
          return { status: 400, error: 'يجب تحديد بريد مستخدم صالح عند الإرسال لمستخدم محدد' };
        }
        const customKey = cleanText(req.body?.dedupKey, 120);
        const dedupKey =
          customKey ||
          `${type}:${competitionId || 'all'}:${targetAudience}:${title.toLowerCase()}:${new Date().toISOString().slice(0, 13)}`;
        const added = store.addNotificationDedup(db, {
          competitionId,
          type,
          title,
          body,
          targetAudience,
          targetUserEmail,
          dedupKey,
          createdBy: staff.email,
        });
        if (!added) {
          return { status: 409, error: 'تم إرسال إشعار مطابق مؤخراً (تم منع التكرار تلقائياً)' };
        }
        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'notification.create',
          targetType: 'notification',
          targetId: dedupKey,
          details: `إرسال إشعار (${type}): ${title}`,
          ip,
        });
        return { status: 201 };
      });
      if ('handled' in outcome) return;
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.status(201).json({ ok: true });
    })
  );

  // Section 13: Settings
  router.get(
    '/admin/settings',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'settings.view');
        if (!staff) return null;
        return db.settings;
      });
      if (!result) return;
      return res.json({ ok: true, settings: result });
    })
  );

  router.put(
    '/admin/settings',
    asyncRoute(async (req, res) => {
      const ip = deps.getClientIp(req);
      const outcome = await store.mutate(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'settings.manage');
        if (!staff) return { handled: true as const };
        const body = (req.body || {}) as Record<string, unknown>;
        const s = db.settings;
        const boolKeys = [
          'systemEnabled',
          'remoteEnabled',
          'inPersonEnabled',
          'defaultRequiresApproval',
          'allowSelfCancellation',
          'showRemainingSeatsPublicly',
          'autoIssueQrOnApproval',
          'notifyOnNewCompetition',
          'notifyOnRegistrationConfirmed',
          'notifyOnCancellationOrReschedule',
          'defaultGlobeAutoRotate',
        ] as const;
        for (const k of boolKeys) {
          if (typeof body[k] === 'boolean') s[k] = body[k];
        }
        if (body.certificateIssuerName !== undefined) {
          s.certificateIssuerName = cleanText(body.certificateIssuerName, 160);
        }
        if (body.certificateFooterNote !== undefined) {
          s.certificateFooterNote = cleanText(body.certificateFooterNote, 300);
        }
        if (body.supportContactEmail !== undefined) {
          const email = cleanText(body.supportContactEmail, 160);
          s.supportContactEmail = email ? sanitizeEmail(email) || '' : '';
        }
        if (body.supportContactPhone !== undefined) {
          s.supportContactPhone = cleanText(body.supportContactPhone, 60);
        }
        s.updatedBy = staff.email;
        s.updatedAt = new Date().toISOString();

        store.appendAudit(db, {
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'settings.update',
          targetType: 'settings',
          targetId: 'competition_settings',
          details: 'تحديث إعدادات نظام المسابقات',
          ip,
        });
        return { status: 200, settings: s };
      });
      if ('handled' in outcome) return;
      return res.json({ ok: true, settings: outcome.settings });
    })
  );

  // Section 14: Immutable Audit Logs (READ-ONLY!)
  router.get(
    '/admin/audit-logs',
    asyncRoute(async (req, res) => {
      const result = await store.read(async (db) => {
        const staff = await requireStaffPerm(req, res, db, 'audit.view');
        if (!staff) return null;
        const { page, limit } = parsePagination(req.query as Record<string, unknown>, 30, 100);
        const actionFilter = cleanText(req.query.action, 60).toLowerCase();
        const search = cleanText(req.query.search, 120).toLowerCase();
        let items = [...db.auditLogs].reverse();
        if (actionFilter) {
          items = items.filter((l) => l.action.toLowerCase().includes(actionFilter));
        }
        if (search) {
          items = items.filter(
            (l) =>
              l.actorEmail.toLowerCase().includes(search) ||
              l.details.toLowerCase().includes(search) ||
              l.targetId.toLowerCase().includes(search)
          );
        }
        return paginate(items, page, limit);
      });
      if (!result) return;
      return res.json({ ok: true, ...result });
    })
  );

  // ── 6. COMPETITION DETAIL & REGISTRATION ────────────────────────────────
  router.get(
    '/:id',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      if (!isValidId(id)) {
        return res.status(404).json({ ok: false, error: 'المسابقة غير موجودة' });
      }
      const userEmail = await getVerifiedUser(req);
      const isAdmin = await getPlatformAdmin(req);
      const data = await store.read((db) => {
        const comp = db.competitions.find((c) => c.id === id);
        if (!comp) return null;
        const staff = resolveStaffContext(db, userEmail, isAdmin);
        if (!PUBLIC_VISIBLE_STATUSES.includes(comp.status) && !staff) return null;
        const myReg = userEmail
          ? db.registrations.find(
              (r) =>
                r.competitionId === comp.id &&
                r.userEmail === userEmail &&
                r.status !== 'cancelled'
            ) || null
          : null;
        const myAttendance = myReg
          ? db.attendance.find((a) => a.registrationId === myReg.id) || null
          : null;
        const awards = db.awards
          .filter((a) => a.competitionId === comp.id)
          .sort((a, b) => a.rankOrder - b.rankOrder)
          .map((a) => ({
            id: a.id,
            title: a.title,
            description: a.description,
            rankLabel: a.rankLabel,
            winners: a.winners.map((w) => ({
              displayName: w.displayName,
              rank: w.rank,
            })),
          }));

        return {
          competition: serializePublicCompetition(db, comp, {
            myRegistration: myReg,
            isStaff: Boolean(staff),
          }),
          myRegistration: myReg ? serializeMyRegistration(myReg) : null,
          myAttendance: myAttendance
            ? { status: myAttendance.status, checkedInAt: myAttendance.checkedInAt }
            : null,
          awards,
        };
      });
      if (!data) return res.status(404).json({ ok: false, error: 'المسابقة غير موجودة' });
      return res.json({ ok: true, ...data });
    })
  );

  router.post(
    '/:id/register',
    asyncRoute(async (req, res) => {
      if (!checkLimit(req, 'register', 30)) {
        return res.status(429).json({ ok: false, error: 'عدد المحاولات مرتفع جداً، حاول لاحقاً' });
      }
      const userEmail = await requireAuth(req, res);
      if (!userEmail) return;
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف المسابقة غير صالح' });
      const idempKey = safeIdempotencyKey(req);

      const outcome = await store.mutate((db) => {
        if (idempKey) {
          const prev = db.idempotency.find(
            (x) => x.key === idempKey && x.userEmail === userEmail
          );
          if (prev) return { status: prev.responseStatus, body: prev.responseBody };
        }
        const comp = db.competitions.find((c) => c.id === id);
        if (!comp || !PUBLIC_VISIBLE_STATUSES.includes(comp.status)) {
          return { status: 404, error: 'المسابقة غير متاحة حالياً' };
        }
        if (comp.status !== 'registration_open') {
          return { status: 400, error: 'التسجيل غير مفتوح لهذه المسابقة حالياً' };
        }
        const nowMs = Date.now();
        if (comp.registrationOpenAt && nowMs < Date.parse(comp.registrationOpenAt)) {
          return { status: 400, error: 'لم يبدأ موعد التسجيل في هذه المسابقة بعد' };
        }
        if (comp.registrationDeadline && nowMs > Date.parse(comp.registrationDeadline)) {
          return { status: 400, error: 'انتهى الموعد النهائي للتسجيل في هذه المسابقة' };
        }

        // Duplicate prevention
        const existingActive = db.registrations.find(
          (r) =>
            r.competitionId === id &&
            r.userEmail === userEmail &&
            r.status !== 'cancelled'
        );
        if (existingActive) {
          return { status: 409, error: 'لديك تسجيل قائم بالفعل في هذه المسابقة' };
        }

        const counts = computeRegistrationCounts(db, id);
        if (comp.maxSeats !== null && counts.activeCount >= comp.maxSeats) {
          return { status: 400, error: 'اكتمل العدد الأقصى للمقاعد في هذه المسابقة' };
        }

        const displayName = cleanText(req.body?.displayName, 140);
        if (displayName.length < 2) {
          return { status: 400, error: 'يرجى إدخال الاسم الكامل للمشارك' };
        }
        const phone = cleanText(req.body?.phone, 40);
        const city = cleanText(req.body?.city, 100);
        const notes = cleanText(req.body?.notes, 500);
        const status: RegistrationStatus = comp.requiresApproval ? 'pending' : 'approved';
        const now = new Date().toISOString();

        const reg: CompetitionRegistration = {
          id: makeId('reg'),
          competitionId: id,
          mode: comp.mode,
          userEmail,
          userKey: makeUserKey(userEmail),
          displayName,
          phone,
          city,
          notes,
          status,
          rejectionReason: '',
          checkInCode: comp.mode === 'in_person' ? makeCheckInCode() : '',
          reviewedBy: comp.requiresApproval ? null : 'system',
          reviewedAt: comp.requiresApproval ? null : now,
          createdAt: now,
          updatedAt: now,
        };
        db.registrations.push(reg);

        if (status === 'approved' && db.settings.notifyOnRegistrationConfirmed) {
          store.addNotificationDedup(db, {
            competitionId: comp.id,
            type: 'registration_confirmed',
            title: `تم تأكيد تسجيلك في ${comp.title}`,
            body:
              comp.mode === 'in_person'
                ? 'تم قبول تسجيلك مباشرة. احتفظ بتذكرة الحضور (QR) عند الحضور إلى الموقع.'
                : 'تم قبول تسجيلك بنجاح. يمكنك متابعة تعليمات المشاركة من صفحة المسابقة.',
            targetAudience: 'user',
            targetUserEmail: userEmail,
            dedupKey: `reg_confirmed:${reg.id}`,
            createdBy: 'system',
          });
        }

        const responseBody = { ok: true, registration: serializeMyRegistration(reg) };
        if (idempKey) {
          db.idempotency.push({
            key: idempKey,
            userEmail,
            responseStatus: 201,
            responseBody,
            createdAt: now,
          });
        }
        return { status: 201, body: responseBody };
      });

      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.status(outcome.status).json(outcome.body);
    })
  );

  router.post(
    '/:id/cancel-registration',
    asyncRoute(async (req, res) => {
      const userEmail = await requireAuth(req, res);
      if (!userEmail) return;
      const id = req.params.id;
      if (!isValidId(id)) return res.status(400).json({ ok: false, error: 'معرف المسابقة غير صالح' });
      const outcome = await store.mutate((db) => {
        if (!db.settings.allowSelfCancellation) {
          return { status: 403, error: 'إلغاء التسجيل الذاتي غير مفعّل حالياً، تواصل مع الإدارة' };
        }
        const reg = db.registrations.find(
          (r) =>
            r.competitionId === id &&
            r.userEmail === userEmail &&
            r.status !== 'cancelled'
        );
        if (!reg) return { status: 404, error: 'لا يوجد تسجيل نشط لإلغائه' };
        reg.status = 'cancelled';
        reg.rejectionReason = 'إلغاء ذاتي من المشارك';
        reg.updatedAt = new Date().toISOString();
        return { status: 200 };
      });
      if ('error' in outcome) {
        return res.status(outcome.status).json({ ok: false, error: outcome.error });
      }
      return res.json({ ok: true });
    })
  );

  return router;
}
