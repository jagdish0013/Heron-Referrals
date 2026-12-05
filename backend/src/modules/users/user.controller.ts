import type { NextFunction, Request, Response } from 'express';

import { AppError } from '../../common/errors.js';
import { parseSafeDbInteger } from '../../common/identifiers.js';
import { getAuthenticatedTenantId } from '../../middleware/auth.middleware.js';

import type {
  CreateUserInput,
  ListUsersQuery,
  UpdateUserInput,
  UpdateUserStatusInput,
} from './user.schema.js';
import {
  createOrganisationUser,
  getOrganisationUserById,
  listOrganisationUsers,
  updateOrganisationUser,
  updateOrganisationUserStatus,
} from './user.service.js';

export async function listUsersController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const query = req.query as unknown as ListUsersQuery;
    const result = await listOrganisationUsers(organisationId, query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getUserController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const userId = parseSafeDbInteger(req.params.id, 'userId');
    const user = await getOrganisationUserById(organisationId, userId);
    res.status(200).json({ user });
  } catch (error) {
    next(error);
  }
}

export async function createUserController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const input = req.body as CreateUserInput;
    const user = await createOrganisationUser(organisationId, input);
    res.status(201).json({ user });
  } catch (error) {
    next(error);
  }
}

export async function updateUserController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    const userId = parseSafeDbInteger(req.params.id, 'userId');
    const input = req.body as UpdateUserInput;
    const user = await updateOrganisationUser(organisationId, req.auth.userId, userId, input);
    res.status(200).json({ user });
  } catch (error) {
    next(error);
  }
}

export async function updateUserStatusController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    const userId = parseSafeDbInteger(req.params.id, 'userId');
    const { isActive } = req.body as UpdateUserStatusInput;
    const user = await updateOrganisationUserStatus(
      organisationId,
      req.auth.userId,
      userId,
      isActive,
    );
    res.status(200).json({ user });
  } catch (error) {
    next(error);
  }
}
