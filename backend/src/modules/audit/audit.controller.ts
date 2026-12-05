import type { NextFunction, Request, Response } from 'express';

import { getAuthenticatedTenantId } from '../../middleware/auth.middleware.js';

import type { ListAuditLogsQueryInput } from './audit.schema.js';
import { listOrganisationAuditLogs } from './audit.service.js';

export async function listAuditLogsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const query = req.query as unknown as ListAuditLogsQueryInput;
    const result = await listOrganisationAuditLogs(organisationId, query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
