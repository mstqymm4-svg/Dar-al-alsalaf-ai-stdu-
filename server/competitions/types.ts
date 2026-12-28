// ──────────────────────────────────────────────────────────────────────────
// Dar Al Tawhid — Competitions System Types (Remote & In-Person ONLY)
// Zero electronic quiz / question-editor types.
// ──────────────────────────────────────────────────────────────────────────

export type CompetitionMode = 'remote' | 'in_person';

export type CompetitionStatus =
  | 'draft'
  | 'published'
  | 'registration_open'
  | 'registration_closed'
  | 'ongoing'
  | 'completed'
  | 'cancelled'
  | 'archived';

export type CompetitionRole =
  | 'system_admin'
  | 'competitions_manager'
  | 'organizer'
  | 'venue_supervisor'
  | 'data_reviewer';

export type RegistrationStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export type AttendanceStatus = 'present' | 'absent';

export type AttendanceMethod = 'manual' | 'qr';

export type CertificateKind = 'participation' | 'winner';

export type NotificationType =
  | 'new_competition'
  | 'registration_open'
  | 'registration_confirmed'
  | 'registration_rejected'
  | 'registration_cancelled'
  | 'reminder'
  | 'rescheduled'
  | 'cancelled'
  | 'participation_instructions'
  | 'results_announced'
  | 'competition_ended'
  | 'announcement';

export interface CompetitionCategory {
  id: string;
  nameAr: string;
  description: string;
  icon: string;
  order: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CompetitionVenue {
  id: string;
  name: string;
  country: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  imageUrl: string;
  capacity: number | null;
  directionsNote: string;
  contactInfo: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompetitionRemoteDetails {
  method: string; // e.g., منصة البث المباشر / اجتماع مرئي / تقديم مشروع
  platform: string; // e.g., Zoom / YouTube Live / بوابة خارجية
  participationUrl: string; // validated http/https URL, optional
  showUrlOnlyWhenApproved: boolean;
  entryInstructions: string;
  windowStartAt: string | null;
  windowEndAt: string | null;
}

export interface CompetitionInPersonDetails {
  venueId: string | null;
  venueName: string;
  country: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  venueImageUrl: string;
  accessInstructions: string;
  attendanceConditions: string;
  checkInMethod: 'manual' | 'qr' | 'both';
}

export interface Competition {
  id: string;
  mode: CompetitionMode;
  title: string;
  shortDescription: string;
  fullDescription: string;
  categoryId: string;
  organizer: string;
  coverImageUrl: string;
  status: CompetitionStatus;
  startAt: string | null;
  endAt: string | null;
  registrationOpenAt: string | null;
  registrationDeadline: string | null;
  participationTerms: string;
  contactDetails: string;
  maxSeats: number | null; // null = unlimited
  requiresApproval: boolean;
  featured: boolean;
  remoteDetails: CompetitionRemoteDetails | null;
  inPersonDetails: CompetitionInPersonDetails | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompetitionRegistration {
  id: string;
  competitionId: string;
  mode: CompetitionMode;
  userEmail: string;
  userKey: string; // sha256/normalized key for lookups without exposing raw email in public paths
  displayName: string;
  phone: string;
  city: string;
  notes: string;
  status: RegistrationStatus;
  rejectionReason: string;
  checkInCode: string; // Cryptographic QR token for in-person check-in
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceHistoryEntry {
  status: AttendanceStatus;
  method: AttendanceMethod;
  supervisorEmail: string;
  supervisorName: string;
  note: string;
  timestamp: string;
}

export interface CompetitionAttendance {
  id: string; // same as registrationId
  competitionId: string;
  registrationId: string;
  userEmail: string;
  displayName: string;
  status: AttendanceStatus;
  method: AttendanceMethod;
  checkedInAt: string;
  supervisorEmail: string;
  supervisorName: string;
  note: string;
  history: AttendanceHistoryEntry[];
  updatedAt: string;
}

export interface CompetitionRoleAssignment {
  id: string;
  email: string;
  displayName: string;
  role: CompetitionRole;
  assignedVenueIds: string[]; // optional scope for venue_supervisor
  assignedCompetitionIds: string[]; // optional scope for organizer
  active: boolean;
  assignedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompetitionAwardWinner {
  registrationId: string;
  userEmail: string;
  displayName: string;
  rank: number;
  note: string;
  assignedAt: string;
  assignedBy: string;
}

export interface CompetitionAward {
  id: string;
  competitionId: string;
  title: string;
  description: string;
  rankLabel: string;
  rankOrder: number;
  maxWinners: number;
  winners: CompetitionAwardWinner[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompetitionCertificate {
  id: string;
  code: string; // DAT-XXXX-XXXX-XXXX
  kind: CertificateKind;
  competitionId: string;
  competitionTitle: string;
  competitionMode: CompetitionMode;
  categoryName: string;
  registrationId: string;
  userEmail: string;
  recipientName: string;
  rank: number | null;
  awardTitle: string;
  revoked: boolean;
  revokedReason: string;
  revokedBy: string | null;
  revokedAt: string | null;
  issuedBy: string;
  issuedAt: string;
}

export interface CompetitionNotification {
  id: string;
  competitionId: string | null;
  type: NotificationType;
  title: string;
  body: string;
  targetAudience: 'all' | 'registered' | 'approved' | 'user';
  targetUserEmail: string | null;
  dedupKey: string;
  readBy: string[];
  createdBy: string;
  createdAt: string;
}

export interface CompetitionSettings {
  systemEnabled: boolean;
  remoteEnabled: boolean;
  inPersonEnabled: boolean;
  defaultRequiresApproval: boolean;
  allowSelfCancellation: boolean;
  showRemainingSeatsPublicly: boolean;
  autoIssueQrOnApproval: boolean;
  certificateIssuerName: string;
  certificateFooterNote: string;
  supportContactEmail: string;
  supportContactPhone: string;
  notifyOnNewCompetition: boolean;
  notifyOnRegistrationConfirmed: boolean;
  notifyOnCancellationOrReschedule: boolean;
  defaultGlobeAutoRotate: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface CompetitionAuditLog {
  id: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  ip: string;
  createdAt: string;
}

export interface IdempotencyRecord {
  key: string;
  userEmail: string;
  responseStatus: number;
  responseBody: unknown;
  createdAt: string;
}

export interface CompetitionsDatabase {
  version: number;
  categories: CompetitionCategory[];
  venues: CompetitionVenue[];
  competitions: Competition[];
  registrations: CompetitionRegistration[];
  attendance: CompetitionAttendance[];
  roles: CompetitionRoleAssignment[];
  awards: CompetitionAward[];
  certificates: CompetitionCertificate[];
  notifications: CompetitionNotification[];
  settings: CompetitionSettings;
  auditLogs: CompetitionAuditLog[];
  idempotency: IdempotencyRecord[];
}
