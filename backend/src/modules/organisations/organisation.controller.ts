import type { NextFunction, Request, Response } from 'express';

import { getAuthenticatedTenantId } from '../../middleware/auth.middleware.js';

import type { UpdateOrganisationInput } from './organisation.schema.js';
import { getOrganisationById, updateOrganisationById } from './organisation.service.js';

export async function getOrganisationController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const organisation = await getOrganisationById(organisationId);
    res.status(200).json({ organisation });
  } catch (error) {
    next(error);
  }
}

export async function updateOrganisationController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const input = req.body as UpdateOrganisationInput;
    const organisation = await updateOrganisationById(organisationId, input);
    res.status(200).json({ organisation });
  } catch (error) {
    next(error);
  }
}
