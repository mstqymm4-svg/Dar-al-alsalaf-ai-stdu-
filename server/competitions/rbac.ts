import type { CompetitionRole, CompetitionsDatabase } from './types.ts';

export type Permission =
  | 'overview.view'
  | 'competitions.view'
  | 'competitions.create'
  | 'competitions.edit'
  | 'competitions.status'
  | 'competitions.delete'
  | 'categories.manage'
  | 'venues.view'
  | 'venues.manage'
  | 'registrations.view'
  | 'registrations.review'
  | 'attendance.view'
  | 'attendance.mark'
  | 'attendance.qr'
  | 'roles.view'
  | 'roles.manage'
  | 'reports.view'
  | 'awards.view'
  | 'awards.manage'
  | 'certificates.view'
  | 'certificates.issue'
  | 'certificates.revoke'
  | 'notifications.view'
  | 'notifications.manage'
  | 'settings.view'
  | 'settings.manage'
  | 'audit.view';

export const ROLE_LABELS_AR: Record<CompetitionRole, string> = {
  system_admin: 'مدير النظام',
  competitions_manager: 'مدير المسابقات',
  organizer: 'منظم',
  venue_supervisor: 'مشرف موقع',
  data_reviewer: 'مراجع بيانات',
};

export const ALL_COMPETITION_ROLES: CompetitionRole[] = [
  'system_admin',
  'competitions_manager',
  'organizer',
  'venue_supervisor',
  'data_reviewer',
];

const ALL_PERMISSIONS: Permission[] = [
  'overview.view',
  'competitions.view',
  'competitions.create',
  'competitions.edit',
  'competitions.status',
  'competitions.delete',
  'categories.manage',
  'venues.view',
  'venues.manage',
  'registrations.view',
  'registrations.review',
  'attendance.view',
  'attendance.mark',
  'attendance.qr',
  'roles.view',
  'roles.manage',
  'reports.view',
  'awards.view',
  'awards.manage',
  'certificates.view',
  'certificates.issue',
  'certificates.revoke',
  'notifications.view',
  'notifications.manage',
  'settings.view',
  'settings.manage',
  'audit.view',
];

export const ROLE_PERMISSIONS: Record<CompetitionRole, Permission[]> = {
  system_admin: [...ALL_PERMISSIONS],
  competitions_manager: [
    'overview.view',
    'competitions.view',
    'competitions.create',
    'competitions.edit',
    'competitions.status',
    'categories.manage',
    'venues.view',
    'venues.manage',
    'registrations.view',
    'registrations.review',
    'attendance.view',
    'attendance.mark',
    'attendance.qr',
    'roles.view',
    'reports.view',
    'awards.view',
    'awards.manage',
    'certificates.view',
    'certificates.issue',
    'certificates.revoke',
    'notifications.view',
    'notifications.manage',
    'settings.view',
    'audit.view',
  ],
  organizer: [
    'overview.view',
    'competitions.view',
    'competitions.create',
    'competitions.edit',
    'venues.view',
    'registrations.view',
    'registrations.review',
    'attendance.view',
    'attendance.mark',
    'attendance.qr',
    'reports.view',
    'awards.view',
    'certificates.view',
    'notifications.view',
    'notifications.manage',
  ],
  venue_supervisor: [
    'overview.view',
    'competitions.view',
    'venues.view',
    'registrations.view',
    'attendance.view',
    'attendance.mark',
    'attendance.qr',
  ],
  data_reviewer: [
    'overview.view',
    'competitions.view',
    'venues.view',
    'registrations.view',
    'attendance.view',
    'reports.view',
    'awards.view',
    'certificates.view',
    'notifications.view',
    'audit.view',
  ],
};

export interface StaffContext {
  email: string;
  role: CompetitionRole;
  displayName: string;
  permissions: Permission[];
  isPlatformAdmin: boolean;
  assignedVenueIds: string[];
  assignedCompetitionIds: string[];
}

export function resolveStaffContext(
  db: CompetitionsDatabase,
  verifiedEmail: string | null,
  isPlatformAdmin: boolean
): StaffContext | null {
  if (!verifiedEmail) return null;
  const normalized = verifiedEmail.trim().toLowerCase();

  if (isPlatformAdmin) {
    return {
      email: normalized,
      role: 'system_admin',
      displayName: 'مدير النظام',
      permissions: ROLE_PERMISSIONS.system_admin,
      isPlatformAdmin: true,
      assignedVenueIds: [],
      assignedCompetitionIds: [],
    };
  }

  const assignment = db.roles.find(
    (r) => r.active && r.email.trim().toLowerCase() === normalized
  );
  if (!assignment) return null;

  return {
    email: normalized,
    role: assignment.role,
    displayName: assignment.displayName || ROLE_LABELS_AR[assignment.role],
    permissions: ROLE_PERMISSIONS[assignment.role] || [],
    isPlatformAdmin: false,
    assignedVenueIds: Array.isArray(assignment.assignedVenueIds) ? assignment.assignedVenueIds : [],
    assignedCompetitionIds: Array.isArray(assignment.assignedCompetitionIds)
      ? assignment.assignedCompetitionIds
      : [],
  };
}

export function hasPermission(staff: StaffContext | null, perm: Permission): boolean {
  if (!staff) return false;
  return staff.permissions.includes(perm);
}

export function canAccessCompetitionScope(
  staff: StaffContext,
  competitionId: string,
  venueId?: string | null
): boolean {
  if (
    staff.role === 'system_admin' ||
    staff.role === 'competitions_manager' ||
    staff.role === 'data_reviewer'
  ) {
    return true;
  }
  if (staff.role === 'organizer') {
    if (staff.assignedCompetitionIds.length === 0) return true;
    return staff.assignedCompetitionIds.includes(competitionId);
  }
  if (staff.role === 'venue_supervisor') {
    if (staff.assignedVenueIds.length === 0 && staff.assignedCompetitionIds.length === 0) {
      return true;
    }
    if (staff.assignedCompetitionIds.includes(competitionId)) return true;
    if (venueId && staff.assignedVenueIds.includes(venueId)) return true;
    return false;
  }
  return false;
}
