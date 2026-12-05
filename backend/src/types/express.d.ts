import type { Permission, UserRole } from '../common/permissions.js';
import type { ApiKeyPermission } from '../modules/apiKeys/apiKey.model.js';

export interface AuthContext {
  userId: number;
  organisationId: number;
  role: UserRole;
  email: string;
  firstName: string;
  lastName: string;
  userTimezone: string;
  organisationName: string;
  organisationSlug: string;
  organisationTimezone: string;
  permissions: Permission[];
}

export interface ApiKeyAuthContext {
  apiKeyId: number;
  organisationId: number;
  keyPrefix: string;
  permission: ApiKeyPermission;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      apiKeyAuth?: ApiKeyAuthContext;
    }
  }
}

export {};
