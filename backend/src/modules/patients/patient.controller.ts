import type { NextFunction, Request, Response } from 'express';

import { AppError } from '../../common/errors.js';
import { parseSafeDbInteger } from '../../common/identifiers.js';
import { getAuthenticatedTenantId } from '../../middleware/auth.middleware.js';

import type {
  CreatePatientInput,
  ListPatientsQuery,
  UpdatePatientInput,
} from './patient.schema.js';
import {
  createOrganisationPatient,
  getOrganisationPatientById,
  listOrganisationPatients,
  updateOrganisationPatient,
} from './patient.service.js';

export async function listPatientsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const query = req.query as unknown as ListPatientsQuery;
    const result = await listOrganisationPatients(organisationId, query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getPatientController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const patientId = parseSafeDbInteger(req.params.id, 'patientId');
    const patient = await getOrganisationPatientById(organisationId, patientId);
    res.status(200).json({ patient });
  } catch (error) {
    next(error);
  }
}

export async function createPatientController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    const input = req.body as CreatePatientInput;
    const patient = await createOrganisationPatient(organisationId, req.auth.userId, input);
    res.status(201).json({ patient });
  } catch (error) {
    next(error);
  }
}

export async function updatePatientController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    const patientId = parseSafeDbInteger(req.params.id, 'patientId');
    const input = req.body as UpdatePatientInput;
    const patient = await updateOrganisationPatient(
      organisationId,
      req.auth.userId,
      patientId,
      input,
    );
    res.status(200).json({ patient });
  } catch (error) {
    next(error);
  }
}
