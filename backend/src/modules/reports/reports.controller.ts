import type { NextFunction, Request, Response } from 'express';

import { AppError } from '../../common/errors.js';
import { parseSafeDbInteger } from '../../common/identifiers.js';
import { buildAuditActorFromRequest } from '../../middleware/apiKeyAuth.middleware.js';
import { getAuthenticatedTenantId } from '../../middleware/auth.middleware.js';
import type { ObjectStorageService } from '../../services/storage.service.js';

import type { CreateReportExportBody, ReportDateRangeQuery } from './reports.schema.js';
import {
  createReportExportJob,
  downloadCompletedExportCsv,
  getAverageBookingTimeReport,
  getOrganisationReportExportById,
  getReferralsBySpecialtyAndMonthReport,
  getUrgentReferralsByMonthReport,
  listOrganisationReportExports,
} from './reports.service.js';

export function createReportsControllers(storageService?: ObjectStorageService) {
  return {
    urgentReferrals: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const query = req.query as unknown as ReportDateRangeQuery;
        const report = await getUrgentReferralsByMonthReport(organisationId, query);
        res.status(200).json(report);
      } catch (error) {
        next(error);
      }
    },

    referralsBySpecialty: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const query = req.query as unknown as ReportDateRangeQuery;
        const report = await getReferralsBySpecialtyAndMonthReport(organisationId, query);
        res.status(200).json(report);
      } catch (error) {
        next(error);
      }
    },

    averageBookingTime: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const query = req.query as unknown as ReportDateRangeQuery;
        const report = await getAverageBookingTimeReport(organisationId, query);
        res.status(200).json(report);
      } catch (error) {
        next(error);
      }
    },

    createExport: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        if (!req.auth) {
          next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
          return;
        }
        const body = req.body as CreateReportExportBody;
        const { exportType: _exportType, ...filters } = body;
        const exportJob = await createReportExportJob(
          organisationId,
          { ...buildAuditActorFromRequest(req), actorUserId: req.auth.userId },
          filters,
        );
        res.status(202).json({ exportJob });
      } catch (error) {
        next(error);
      }
    },

    listExports: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const data = await listOrganisationReportExports(organisationId);
        res.status(200).json({ data });
      } catch (error) {
        next(error);
      }
    },

    getExport: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const exportId = parseSafeDbInteger(req.params.id, 'exportId');
        const exportJob = await getOrganisationReportExportById(organisationId, exportId);
        res.status(200).json({ exportJob });
      } catch (error) {
        next(error);
      }
    },

    downloadExport: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        if (!req.auth) {
          next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
          return;
        }
        const exportId = parseSafeDbInteger(req.params.id, 'exportId');
        const { filename, content } = await downloadCompletedExportCsv(
          organisationId,
          exportId,
          { ...buildAuditActorFromRequest(req), actorUserId: req.auth.userId },
          storageService,
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.status(200).send(content);
      } catch (error) {
        next(error);
      }
    },
  };
}
