export type UserRole = 'ADMIN' | 'CLINICIAN' | 'COORDINATOR';

export type Permission =
  | 'PROFILE_READ'
  | 'USERS_VIEW'
  | 'USERS_MANAGE'
  | 'ORGANISATION_SETTINGS_MANAGE'
  | 'CLINICIAN_ACCESS'
  | 'COORDINATOR_ACCESS'
  | 'TRIAGE_NOTES_ACCESS'
  | 'PATIENTS_VIEW'
  | 'PATIENTS_MANAGE'
  | 'REFERRALS_INTAKE_VIEW'
  | 'REFERRALS_INTAKE_MANAGE'
  | 'TRIAGE_RULES_MANAGE'
  | 'TRIAGE_REASSIGN'
  | 'TRIAGE_QUEUE_VIEW'
  | 'TRIAGE_DECIDE'
  | 'REFERRALS_VIEW'
  | 'REFERRALS_BOOK'
  | 'REFERRALS_MARK_SEEN'
  | 'WORKFLOW_HISTORY_VIEW'
  | 'API_KEYS_MANAGE'
  | 'WEBHOOKS_MANAGE'
  | 'AUDIT_LOGS_VIEW'
  | 'REPORTS_VIEW'
  | 'REPORTS_EXPORT';

export interface AuthUser {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  role: UserRole;
  userTimezone: string;
  organisationId: number;
  organisationName: string;
  organisationSlug: string;
  organisationTimezone: string;
  permissions: Permission[];
}

export interface LoginPayload {
  organisationSlug: string;
  email: string;
  password: string;
}

export interface AuthSessionResponse {
  accessToken: string;
  expiresIn: string;
  user: AuthUser;
}

export interface UpdateProfilePayload {
  firstName?: string;
  lastName?: string;
  timezone?: string;
}

export interface UserRecord {
  id: number;
  organisationId: number;
  firstName: string;
  lastName: string;
  email: string;
  role: UserRole;
  timezone: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedUsersResponse {
  data: UserRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ListUsersParams {
  page?: number;
  limit?: number;
  search?: string;
  role?: UserRole | '';
  isActive?: '' | 'true' | 'false';
}

export interface CreateUserPayload {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  role: UserRole;
  timezone: string;
  isActive: boolean;
}

export interface UpdateUserPayload {
  firstName?: string;
  lastName?: string;
  email?: string;
  role?: UserRole;
  timezone?: string;
}

export interface OrganisationSettings {
  id: number;
  name: string;
  slug: string;
  timezone: string;
  urgentDeadlineHours: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateOrganisationPayload {
  name?: string;
  timezone?: string;
  urgentDeadlineHours?: number;
}
