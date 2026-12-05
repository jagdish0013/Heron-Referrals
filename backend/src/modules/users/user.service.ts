import { Op, type WhereOptions } from 'sequelize';

import { AppError } from '../../common/errors.js';
import { RefreshToken, User } from '../../database/models.js';
import { hashPassword } from '../../utils/password.js';

import { toUserDto, type UserDto } from './user.dto.js';
import type { CreateUserInput, ListUsersQuery, UpdateUserInput } from './user.schema.js';

export interface PaginatedUsersResult {
  data: UserDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export async function listOrganisationUsers(
  organisationId: number,
  query: ListUsersQuery,
): Promise<PaginatedUsersResult> {
  const where: WhereOptions<User> = {
    organisationId,
  };

  if (query.role) {
    where.role = query.role;
  }

  if (query.isActive !== undefined) {
    where.isActive = query.isActive;
  }

  if (query.search && query.search.length > 0) {
    const pattern = `%${query.search}%`;
    Object.assign(where, {
      [Op.or]: [
        { firstName: { [Op.iLike]: pattern } },
        { lastName: { [Op.iLike]: pattern } },
        { email: { [Op.iLike]: pattern } },
      ],
    });
  }

  const offset = (query.page - 1) * query.limit;
  const { rows, count } = await User.findAndCountAll({
    where,
    order: [
      ['createdAt', 'DESC'],
      ['email', 'ASC'],
    ],
    limit: query.limit,
    offset,
  });

  const totalPages = Math.max(1, Math.ceil(count / query.limit));

  return {
    data: rows.map(toUserDto),
    pagination: {
      page: query.page,
      limit: query.limit,
      total: count,
      totalPages,
    },
  };
}

export async function getOrganisationUserById(
  organisationId: number,
  userId: number,
): Promise<UserDto> {
  const user = await User.findOne({
    where: {
      id: userId,
      organisationId,
    },
  });

  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  return toUserDto(user);
}

export async function createOrganisationUser(
  organisationId: number,
  input: CreateUserInput,
): Promise<UserDto> {
  const normalizedEmail = input.email.trim().toLowerCase();

  const existing = await User.findOne({
    where: {
      organisationId,
      email: normalizedEmail,
    },
  });

  if (existing) {
    throw new AppError(
      'A user with this email already exists in this organisation',
      409,
      'EMAIL_ALREADY_EXISTS',
    );
  }

  const passwordHash = await hashPassword(input.password);

  const created = await User.create({
    organisationId,
    firstName: input.firstName,
    lastName: input.lastName,
    email: normalizedEmail,
    passwordHash,
    role: input.role,
    timezone: input.timezone,
    isActive: input.isActive,
  });

  return toUserDto(created);
}

export async function updateOrganisationUser(
  organisationId: number,
  actorUserId: number,
  targetUserId: number,
  input: UpdateUserInput,
): Promise<UserDto> {
  const user = await User.findOne({
    where: {
      id: targetUserId,
      organisationId,
    },
  });

  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  if (targetUserId === actorUserId && input.role !== undefined && input.role !== user.role) {
    throw new AppError('You cannot change your own role', 400, 'CANNOT_CHANGE_OWN_ROLE');
  }

  if (input.email !== undefined) {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (normalizedEmail !== user.email) {
      const duplicate = await User.findOne({
        where: {
          organisationId,
          email: normalizedEmail,
          id: { [Op.ne]: targetUserId },
        },
      });
      if (duplicate) {
        throw new AppError(
          'A user with this email already exists in this organisation',
          409,
          'EMAIL_ALREADY_EXISTS',
        );
      }
      user.email = normalizedEmail;
    }
  }

  if (input.firstName !== undefined) {
    user.firstName = input.firstName;
  }
  if (input.lastName !== undefined) {
    user.lastName = input.lastName;
  }
  if (input.role !== undefined) {
    user.role = input.role;
  }
  if (input.timezone !== undefined) {
    user.timezone = input.timezone;
  }

  await user.save();
  return toUserDto(user);
}

export async function updateOrganisationUserStatus(
  organisationId: number,
  actorUserId: number,
  targetUserId: number,
  isActive: boolean,
): Promise<UserDto> {
  if (targetUserId === actorUserId && !isActive) {
    throw new AppError('You cannot deactivate your own account', 400, 'CANNOT_DEACTIVATE_SELF');
  }

  const user = await User.findOne({
    where: {
      id: targetUserId,
      organisationId,
    },
  });

  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  user.isActive = isActive;
  await user.save();

  if (!isActive) {
    await RefreshToken.update(
      { revokedAt: new Date() },
      {
        where: {
          userId: targetUserId,
          organisationId,
          revokedAt: null,
        },
      },
    );
  }

  return toUserDto(user);
}
