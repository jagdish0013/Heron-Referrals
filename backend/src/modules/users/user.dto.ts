import type { UserRole } from '../../common/permissions.js';

import type { User } from './user.model.js';

export interface UserDto {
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

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    organisationId: user.organisationId,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    role: user.role,
    timezone: user.timezone,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
