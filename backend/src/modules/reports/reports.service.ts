import { DateTime } from 'luxon';
import { Op, QueryTypes, type WhereOptions } from 'sequelize';

import { AppError } from '../../common/errors.js';
import { env } from '../../config/env.js';
import { sequelize } from '../../database/index.js';
import { Organisation, Patient, Referral, ReportExportJob } from '../../database/models.js';
import { isUrgentReferralOverdue } from '../../services/deadline.service.js';
import {
  defaultStorageService,
  type ObjectStorageService,
} from '../../services/storage.service.js';
import { type AuditActorContext, recordAuditLog } from '../audit/audit.service.js';

import { enqueueReportExport } from './exportQueue.js';
import type { ReportExportFilters, ReportExportStatus } from './reportExportJob.model.js';

export interface UrgentMonthlyReportRow {
  month: string;
  totalUrgentReferrals: number;
  seenByDeadlineCount: number;
  notSeenByDeadlineCount: number;
  awaitingSeenCount: number;
  bookedByDeadlineCount: number;
  bookedLateCount: number;
}

export interface UrgentReferralsReportDto {
  organisationTimezone: string;
  filters: { from: string | null; to: string | null };
  summary: {
    totalUrgentReferrals: number;
    seenByDeadlineCount: number;
    notSeenByDeadlineCount: number;
    awaitingSeenCount: number;
    bookedByDeadlineCount: number;
    bookedLateCount: number;
  };
  months: UrgentMonthlyReportRow[];
  metricLimitation: string;
}

export interface SpecialtyMonthlyReportRow {
  month: string;
  specialty: string;
  referralCount: number;
}

export interface ReferralsBySpecialtyReportDto {
  organisationTimezone: string;
  filters: { from: string | null; to: string | null };
  totalReferrals: number;
  rows: SpecialtyMonthlyReportRow[];
}

export interface AverageBookingTimeRow {
  specialty: string;
  bookedCount: number;
  averageDaysToBooked: number;
}

export interface AverageBookingTimeReportDto {
  organisationTimezone: string;
  filters: { from: string | null; to: string | null };
  totalBookedReferrals: number;
  overallAverageDaysToBooked: number;
  rows: AverageBookingTimeRow[];
  calculationMethod: string;
}

async function resolveOrganisationTimezone(organisationId: number): Promise<string> {
  const org = await Organisation.findByPk(organisationId, { attributes: ['id', 'timezone'] });
  if (!org) {
    throw new AppError('Organisation not found', 404, 'ORGANISATION_NOT_FOUND');
  }
  return org.timezone || 'UTC';
}

function buildOrgDateRangeBoundaries(
  timezone: string,
  from?: string,
  to?: string,
): { startUtc: Date | null; endExclusiveUtc: Date | null } {
  let startUtc: Date | null = null;
  let endExclusiveUtc: Date | null = null;

  if (from) {
    const startDt = DateTime.fromISO(from, { zone: timezone }).startOf('day').toUTC();
    if (!startDt.isValid) {
      throw new AppError('Invalid from date', 400, 'VALIDATION_ERROR');
    }
    startUtc = startDt.toJSDate();
  }

  if (to) {
    const endDt = DateTime.fromISO(to, { zone: timezone }).plus({ days: 1 }).startOf('day').toUTC();
    if (!endDt.isValid) {
      throw new AppError('Invalid to date', 400, 'VALIDATION_ERROR');
    }
    endExclusiveUtc = endDt.toJSDate();
  }

  return { startUtc, endExclusiveUtc };
}

export async function getUrgentReferralsByMonthReport(
  organisationId: number,
  filters: { from?: string; to?: string },
): Promise<UrgentReferralsReportDto> {
  const timezone = await resolveOrganisationTimezone(organisationId);
  const { startUtc, endExclusiveUtc } = buildOrgDateRangeBoundaries(
    timezone,
    filters.from,
    filters.to,
  );

  interface RawUrgentRow {
    month: string;
    total_urgent: string;
    seen_by_deadline: string;
    not_seen_by_deadline: string;
    awaiting_seen: string;
    booked_by_deadline: string;
    booked_late: string;
  }

  const rawRows = await sequelize.query<RawUrgentRow>(
    `
    SELECT
      TO_CHAR(received_at AT TIME ZONE :timezone, 'YYYY-MM') AS month,
      COUNT(*)::text AS total_urgent,
      COUNT(*) FILTER (WHERE seen_at IS NOT NULL AND seen_by_deadline = true)::text AS seen_by_deadline,
      COUNT(*) FILTER (WHERE seen_at IS NOT NULL AND seen_by_deadline = false)::text AS not_seen_by_deadline,
      COUNT(*) FILTER (WHERE seen_at IS NULL)::text AS awaiting_seen,
      COUNT(*) FILTER (WHERE booked_at IS NOT NULL AND booked_late = false)::text AS booked_by_deadline,
      COUNT(*) FILTER (WHERE booked_late = true)::text AS booked_late
    FROM referrals
    WHERE organisation_id = :organisationId
      AND (urgency = 'Urgent' OR triage_priority = 'URGENT')
      AND (:startUtc::timestamptz IS NULL OR received_at >= :startUtc::timestamptz)
      AND (:endExclusiveUtc::timestamptz IS NULL OR received_at < :endExclusiveUtc::timestamptz)
    GROUP BY 1
    ORDER BY 1 ASC;
    `,
    {
      replacements: {
        organisationId,
        timezone,
        startUtc: startUtc ? startUtc.toISOString() : null,
        endExclusiveUtc: endExclusiveUtc ? endExclusiveUtc.toISOString() : null,
      },
      type: QueryTypes.SELECT,
    },
  );

  const months: UrgentMonthlyReportRow[] = rawRows.map((row) => ({
    month: row.month,
    totalUrgentReferrals: Number(row.total_urgent),
    seenByDeadlineCount: Number(row.seen_by_deadline),
    notSeenByDeadlineCount: Number(row.not_seen_by_deadline),
    awaitingSeenCount: Number(row.awaiting_seen),
    bookedByDeadlineCount: Number(row.booked_by_deadline),
    bookedLateCount: Number(row.booked_late),
  }));

  const summary = months.reduce(
    (acc, item) => ({
      totalUrgentReferrals: acc.totalUrgentReferrals + item.totalUrgentReferrals,
      seenByDeadlineCount: acc.seenByDeadlineCount + item.seenByDeadlineCount,
      notSeenByDeadlineCount: acc.notSeenByDeadlineCount + item.notSeenByDeadlineCount,
      awaitingSeenCount: acc.awaitingSeenCount + item.awaitingSeenCount,
      bookedByDeadlineCount: acc.bookedByDeadlineCount + item.bookedByDeadlineCount,
      bookedLateCount: acc.bookedLateCount + item.bookedLateCount,
    }),
    {
      totalUrgentReferrals: 0,
      seenByDeadlineCount: 0,
      notSeenByDeadlineCount: 0,
      awaitingSeenCount: 0,
      bookedByDeadlineCount: 0,
      bookedLateCount: 0,
    },
  );

  return {
    organisationTimezone: timezone,
    filters: { from: filters.from ?? null, to: filters.to ?? null },
    summary,
    months,
    metricLimitation:
      'The workflow configures urgentDeadlineHours as the urgent booking deadline (stored in urgentDeadlineAt) and does not define a separate clinical seen-by deadline. seenByDeadlineCount and notSeenByDeadlineCount measure whether seenAt fell on or before urgentDeadlineAt (with awaitingSeenCount tracked separately), while bookedByDeadlineCount and bookedLateCount report booking deadline compliance.',
  };
}

export async function getReferralsBySpecialtyAndMonthReport(
  organisationId: number,
  filters: { from?: string; to?: string },
): Promise<ReferralsBySpecialtyReportDto> {
  const timezone = await resolveOrganisationTimezone(organisationId);
  const { startUtc, endExclusiveUtc } = buildOrgDateRangeBoundaries(
    timezone,
    filters.from,
    filters.to,
  );

  interface RawSpecialtyRow {
    month: string;
    specialty: string;
    referral_count: string;
  }

  const rawRows = await sequelize.query<RawSpecialtyRow>(
    `
    SELECT
      TO_CHAR(received_at AT TIME ZONE :timezone, 'YYYY-MM') AS month,
      COALESCE(NULLIF(BTRIM(specialty), ''), 'Unspecified') AS specialty,
      COUNT(*)::text AS referral_count
    FROM referrals
    WHERE organisation_id = :organisationId
      AND (:startUtc::timestamptz IS NULL OR received_at >= :startUtc::timestamptz)
      AND (:endExclusiveUtc::timestamptz IS NULL OR received_at < :endExclusiveUtc::timestamptz)
    GROUP BY 1, 2
    ORDER BY 1 ASC, 3 DESC, 2 ASC;
    `,
    {
      replacements: {
        organisationId,
        timezone,
        startUtc: startUtc ? startUtc.toISOString() : null,
        endExclusiveUtc: endExclusiveUtc ? endExclusiveUtc.toISOString() : null,
      },
      type: QueryTypes.SELECT,
    },
  );

  const rows: SpecialtyMonthlyReportRow[] = rawRows.map((row) => ({
    month: row.month,
    specialty: row.specialty,
    referralCount: Number(row.referral_count),
  }));

  const totalReferrals = rows.reduce((sum, row) => sum + row.referralCount, 0);

  return {
    organisationTimezone: timezone,
    filters: { from: filters.from ?? null, to: filters.to ?? null },
    totalReferrals,
    rows,
  };
}

export async function getAverageBookingTimeReport(
  organisationId: number,
  filters: { from?: string; to?: string },
): Promise<AverageBookingTimeReportDto> {
  const timezone = await resolveOrganisationTimezone(organisationId);
  const { startUtc, endExclusiveUtc } = buildOrgDateRangeBoundaries(
    timezone,
    filters.from,
    filters.to,
  );

  interface RawBookingTimeRow {
    specialty: string;
    booked_count: string;
    avg_days: string | null;
  }

  const rawRows = await sequelize.query<RawBookingTimeRow>(
    `
    SELECT
      COALESCE(NULLIF(BTRIM(specialty), ''), 'Unspecified') AS specialty,
      COUNT(*)::text AS booked_count,
      ROUND(AVG(GREATEST(EXTRACT(EPOCH FROM (booked_at - received_at)), 0) / 86400.0)::numeric, 2)::text AS avg_days
    FROM referrals
    WHERE organisation_id = :organisationId
      AND booked_at IS NOT NULL
      AND (:startUtc::timestamptz IS NULL OR received_at >= :startUtc::timestamptz)
      AND (:endExclusiveUtc::timestamptz IS NULL OR received_at < :endExclusiveUtc::timestamptz)
    GROUP BY 1
    ORDER BY 2 DESC, 1 ASC;
    `,
    {
      replacements: {
        organisationId,
        startUtc: startUtc ? startUtc.toISOString() : null,
        endExclusiveUtc: endExclusiveUtc ? endExclusiveUtc.toISOString() : null,
      },
      type: QueryTypes.SELECT,
    },
  );

  const rows: AverageBookingTimeRow[] = rawRows.map((row) => ({
    specialty: row.specialty,
    bookedCount: Number(row.booked_count),
    averageDaysToBooked: row.avg_days ? Number(row.avg_days) : 0,
  }));

  const totalBookedReferrals = rows.reduce((sum, row) => sum + row.bookedCount, 0);
  const weightedSum = rows.reduce((sum, row) => sum + row.averageDaysToBooked * row.bookedCount, 0);
  const overallAverageDaysToBooked =
    totalBookedReferrals > 0 ? Number((weightedSum / totalBookedReferrals).toFixed(2)) : 0;

  return {
    organisationTimezone: timezone,
    filters: { from: filters.from ?? null, to: filters.to ?? null },
    totalBookedReferrals,
    overallAverageDaysToBooked,
    rows,
    calculationMethod:
      'Fractional elapsed days computed from exact UTC timestamps as EXTRACT(EPOCH FROM (booked_at - received_at)) / 86400.0 (rounded to 2 decimal places). Referrals without a booking timestamp (booked_at IS NULL) are excluded. Date-range boundaries apply in the organisation timezone.',
  };
}

export interface ReportExportJobDto {
  id: number;
  organisationId: number;
  requestedByUserId: number;
  exportType: 'REFERRALS';
  filters: ReportExportFilters;
  status: ReportExportStatus;
  recordCount: number | null;
  failureSummary: string | null;
  startedAt: string | null;
  completedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

function toExportJobDto(job: ReportExportJob): ReportExportJobDto {
  return {
    id: job.id,
    organisationId: job.organisationId,
    requestedByUserId: job.requestedByUserId,
    exportType: job.exportType,
    filters: job.filters,
    status: job.status,
    recordCount: job.recordCount,
    failureSummary: job.failureSummary,
    startedAt: job.startedAt ? job.startedAt.toISOString() : null,
    completedAt: job.completedAt ? job.completedAt.toISOString() : null,
    expiresAt: job.expiresAt ? job.expiresAt.toISOString() : null,
    createdAt: job.createdAt.toISOString(),
  };
}

const FORMULA_PREFIX_CHARS = new Set(['=', '+', '-', '@', '\t', '\r']);

export function sanitizeCsvCell(rawValue: string | number | boolean | null | undefined): string {
  if (rawValue === null || rawValue === undefined) {
    return '';
  }

  let text = String(rawValue);
  const firstChar = text.charAt(0);
  const trimmedFirstChar = text.trimStart().charAt(0);
  if (
    text.length > 0 &&
    (FORMULA_PREFIX_CHARS.has(firstChar) ||
      (trimmedFirstChar.length > 0 && FORMULA_PREFIX_CHARS.has(trimmedFirstChar)))
  ) {
    text = `'${text}`;
  }

  if (text.includes('"') || text.includes(',') || text.includes('\n') || text.includes('\r')) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

export async function createReportExportJob(
  organisationId: number,
  actor: AuditActorContext & { actorUserId: number },
  filters: ReportExportFilters,
): Promise<ReportExportJobDto> {
  const created = await sequelize.transaction(async (transaction) => {
    const job = await ReportExportJob.create(
      {
        organisationId,
        requestedByUserId: actor.actorUserId,
        exportType: 'REFERRALS',
        filters,
        status: 'PENDING',
      },
      { transaction },
    );

    await recordAuditLog(
      {
        organisationId,
        actor,
        entityType: 'REFERRAL',
        entityId: job.id,
        action: 'REPORT_EXPORT_REQUESTED',
        afterData: { exportType: 'REFERRALS', filters },
      },
      transaction,
    );

    return job;
  });

  try {
    await enqueueReportExport({ exportJobId: created.id });
  } catch {
    // Worker periodic sweep picks up PENDING jobs if queue dispatch fails.
  }

  return toExportJobDto(created);
}

export async function listOrganisationReportExports(
  organisationId: number,
): Promise<ReportExportJobDto[]> {
  const jobs = await ReportExportJob.findAll({
    where: { organisationId },
    order: [['createdAt', 'DESC']],
    limit: 50,
  });
  return jobs.map(toExportJobDto);
}

export async function getOrganisationReportExportById(
  organisationId: number,
  exportId: number,
): Promise<ReportExportJobDto> {
  const job = await ReportExportJob.findOne({
    where: { id: exportId, organisationId },
  });
  if (!job) {
    throw new AppError('Export job not found', 404, 'EXPORT_NOT_FOUND');
  }
  return toExportJobDto(job);
}

export async function downloadCompletedExportCsv(
  organisationId: number,
  exportId: number,
  actor: AuditActorContext & { actorUserId: number },
  storageService: ObjectStorageService = defaultStorageService,
): Promise<{ filename: string; content: Buffer }> {
  const job = await ReportExportJob.findOne({
    where: { id: exportId, organisationId },
  });

  if (!job) {
    throw new AppError('Export job not found', 404, 'EXPORT_NOT_FOUND');
  }

  if (job.status !== 'COMPLETED' || !job.fileObjectKey) {
    throw new AppError(
      `Export is not ready for download (current status: ${job.status})`,
      409,
      'EXPORT_NOT_READY',
    );
  }

  if (job.expiresAt && job.expiresAt.getTime() <= Date.now()) {
    throw new AppError('This export file has expired', 410, 'EXPORT_EXPIRED');
  }

  const content = storageService.downloadObject
    ? await storageService.downloadObject(job.fileObjectKey)
    : await storageService.downloadPdf(job.fileObjectKey);

  await recordAuditLog({
    organisationId,
    actor,
    entityType: 'REFERRAL',
    entityId: job.id,
    action: 'REPORT_EXPORT_DOWNLOADED',
  });

  return {
    filename: `heron-referrals-export-${String(job.id)}.csv`,
    content,
  };
}

const CSV_HEADER_COLUMNS = [
  'Reference Number',
  'External Reference',
  'Workflow Status',
  'Urgency',
  'Specialty',
  'Patient Name',
  'Patient MRN',
  'Patient DOB',
  'Referring Practice',
  'Referring Doctor',
  'Received At',
  'Urgent Booking Deadline',
  'Overdue',
  'Booking Status',
  'Appointment At',
  'Appointment Reference',
  'Booked At',
  'Booked Late',
  'Seen At',
  'Seen By Deadline',
  'Updated At',
];

export async function processReportExportJob(
  exportJobId: number,
  options: {
    storageService?: ObjectStorageService;
    batchSize?: number;
  } = {},
): Promise<{ processed: boolean; status: ReportExportStatus | 'SKIPPED'; recordCount?: number }> {
  const claimed = await sequelize.transaction(async (transaction) => {
    const job = await ReportExportJob.findByPk(exportJobId, {
      transaction,
      lock: { level: transaction.LOCK.UPDATE, of: ReportExportJob },
      skipLocked: true,
    });
    if (!job || job.status !== 'PENDING') {
      return null;
    }

    await job.update(
      {
        status: 'PROCESSING',
        startedAt: new Date(),
        failureSummary: null,
      },
      { transaction },
    );

    return job;
  });

  if (!claimed) {
    return { processed: false, status: 'SKIPPED' };
  }

  const storageService = options.storageService ?? defaultStorageService;
  const batchSize = options.batchSize ?? env.EXPORT_BATCH_SIZE;

  try {
    const timezone = await resolveOrganisationTimezone(claimed.organisationId);
    const { startUtc, endExclusiveUtc } = buildOrgDateRangeBoundaries(
      timezone,
      claimed.filters.from,
      claimed.filters.to,
    );

    const baseConditions: WhereOptions<Referral>[] = [{ organisationId: claimed.organisationId }];
    if (startUtc) {
      baseConditions.push({ receivedAt: { [Op.gte]: startUtc } });
    }
    if (endExclusiveUtc) {
      baseConditions.push({ receivedAt: { [Op.lt]: endExclusiveUtc } });
    }
    if (claimed.filters.state) {
      baseConditions.push({ state: claimed.filters.state });
    }
    if (claimed.filters.specialty) {
      baseConditions.push({ specialty: claimed.filters.specialty });
    }
    if (claimed.filters.urgency) {
      baseConditions.push({ urgency: claimed.filters.urgency });
    }

    const csvLines: string[] = [CSV_HEADER_COLUMNS.map(sanitizeCsvCell).join(',')];
    let lastReceivedAt: Date | null = null;
    let lastId: number | null = null;
    let totalCount = 0;

    let hasNextBatch = true;
    while (hasNextBatch) {
      const batchConditions = [...baseConditions];
      if (lastReceivedAt && lastId) {
        batchConditions.push({
          [Op.or]: [
            { receivedAt: { [Op.gt]: lastReceivedAt } },
            {
              [Op.and]: [{ receivedAt: lastReceivedAt }, { id: { [Op.gt]: lastId } }],
            },
          ],
        });
      }

      const rows = await Referral.findAll({
        where: { [Op.and]: batchConditions },
        include: [
          {
            model: Patient,
            as: 'patient',
            required: false,
            attributes: ['id', 'fullName', 'mrn', 'dateOfBirth'],
          },
        ],
        order: [
          ['receivedAt', 'ASC'],
          ['id', 'ASC'],
        ],
        limit: batchSize,
      });

      if (rows.length === 0) {
        hasNextBatch = false;
        break;
      }

      for (const referral of rows) {
        const isOverdue = isUrgentReferralOverdue({
          state: referral.state,
          urgentDeadlineAt: referral.urgentDeadlineAt,
          bookedAt: referral.bookedAt,
        });

        const rowCells = [
          referral.referenceNumber,
          referral.externalReference,
          referral.state,
          referral.urgency,
          referral.specialty,
          referral.patient?.fullName ?? null,
          referral.patient?.mrn ?? null,
          referral.patient?.dateOfBirth ?? null,
          referral.referringPractice,
          referral.referringDoctor,
          referral.receivedAt.toISOString(),
          referral.urgentDeadlineAt ? referral.urgentDeadlineAt.toISOString() : null,
          isOverdue,
          referral.bookingStatus,
          referral.appointmentAt ? referral.appointmentAt.toISOString() : null,
          referral.appointmentReference,
          referral.bookedAt ? referral.bookedAt.toISOString() : null,
          referral.bookedLate,
          referral.seenAt ? referral.seenAt.toISOString() : null,
          referral.seenByDeadline,
          referral.updatedAt.toISOString(),
        ];

        csvLines.push(rowCells.map(sanitizeCsvCell).join(','));
        totalCount += 1;
      }

      const tail = rows[rows.length - 1];
      if (tail) {
        lastReceivedAt = tail.receivedAt;
        lastId = tail.id;
      }

      if (rows.length < batchSize || !tail) {
        hasNextBatch = false;
      }
    }

    const csvBuffer = Buffer.from(csvLines.join('\r\n'), 'utf8');
    const objectKey = storageService.buildExportCsvObjectKey
      ? storageService.buildExportCsvObjectKey(claimed.organisationId, claimed.id)
      : `organisations/${String(claimed.organisationId)}/exports/${String(claimed.id)}.csv`;

    if (storageService.uploadCsv) {
      await storageService.uploadCsv(objectKey, csvBuffer);
    } else {
      await storageService.uploadPdf(objectKey, csvBuffer);
    }

    const completedAt = new Date();
    const expiresAt = new Date(completedAt.getTime() + env.EXPORT_RETENTION_HOURS * 3600 * 1000);

    await claimed.update({
      status: 'COMPLETED',
      fileObjectKey: objectKey,
      recordCount: totalCount,
      completedAt,
      expiresAt,
      failureSummary: null,
    });

    return { processed: true, status: 'COMPLETED', recordCount: totalCount };
  } catch (error) {
    const summary = error instanceof Error ? error.message : 'CSV export generation failed';
    await claimed.update({
      status: 'FAILED',
      failureSummary: summary.slice(0, 500),
      completedAt: new Date(),
    });
    return { processed: true, status: 'FAILED' };
  }
}

export async function sweepPendingReportExports(): Promise<number> {
  const pendingJobs = await ReportExportJob.findAll({
    where: { status: 'PENDING' },
    order: [['createdAt', 'ASC']],
    limit: 10,
  });

  let processed = 0;
  for (const job of pendingJobs) {
    const res = await processReportExportJob(job.id);
    if (res.processed) {
      processed += 1;
    }
  }
  return processed;
}
