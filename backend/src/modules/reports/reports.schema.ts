import { z } from 'zod';

import { idParamSchema } from '../../common/identifiers.js';
import { REFERRAL_STATES, SPECIALTIES, URGENCY_LEVELS } from '../referrals/referral.types.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const reportDateRangeQuerySchema = z
  .object({
    from: z.string().regex(ISO_DATE_RE, 'from must be YYYY-MM-DD').optional(),
    to: z.string().regex(ISO_DATE_RE, 'to must be YYYY-MM-DD').optional(),
  })
  .refine(
    (data) => {
      if (data.from && data.to) {
        return data.from <= data.to;
      }
      return true;
    },
    { message: 'from date must not be after to date', path: ['from'] },
  );

export const exportJobIdParamsSchema = idParamSchema('export job ID');

export const createReportExportBodySchema = z
  .object({
    exportType: z.enum(['REFERRALS']).optional().default('REFERRALS'),
    from: z.string().regex(ISO_DATE_RE, 'from must be YYYY-MM-DD').optional(),
    to: z.string().regex(ISO_DATE_RE, 'to must be YYYY-MM-DD').optional(),
    state: z.enum(REFERRAL_STATES).optional(),
    specialty: z.enum(SPECIALTIES).optional(),
    urgency: z.enum(URGENCY_LEVELS).optional(),
  })
  .strict()
  .refine(
    (data) => {
      if (data.from && data.to) {
        return data.from <= data.to;
      }
      return true;
    },
    { message: 'from date must not be after to date', path: ['from'] },
  );

export type ReportDateRangeQuery = z.infer<typeof reportDateRangeQuerySchema>;
export type CreateReportExportBody = z.infer<typeof createReportExportBodySchema>;
