import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { closeDatabase, sequelize } from '../src/database/index.js';
import {
  ApiKey,
  AuditLog,
  Organisation,
  Patient,
  Referral,
  ReferralWorkflowHistory,
  RefreshToken,
  ReportExportJob,
  TriageAssignment,
  TriageNote,
  TriageRule,
  TriageRuleCondition,
  User,
} from '../src/database/models.js';
import { processReportExportJob, sanitizeCsvCell } from '../src/modules/reports/reports.service.js';
import type { ObjectStorageService } from '../src/services/storage.service.js';
import { hashPassword } from '../src/utils/password.js';

const storedObjects = new Map<string, Buffer>();

const testStorageService: ObjectStorageService = {
  buildReferralPdfObjectKey: (orgId) =>
    `organisations/${String(orgId)}/referrals/letter-${String(storedObjects.size)}.pdf`,
  uploadPdf: (key, buffer) => {
    storedObjects.set(key, buffer);
    return Promise.resolve();
  },
  downloadPdf: (key) => {
    const buf = storedObjects.get(key);
    if (!buf) {
      return Promise.reject(new Error('Object not found'));
    }
    return Promise.resolve(buf);
  },
  deleteObject: (key) => {
    storedObjects.delete(key);
    return Promise.resolve();
  },
};

const app = createApp({
  storageService: testStorageService,
  enqueueExtraction: async () => Promise.resolve(),
});

async function cleanupOrgData(organisationId: number): Promise<void> {
  await ReportExportJob.destroy({ where: { organisationId } });
  await sequelize.query('DELETE FROM audit_logs WHERE organisation_id = :organisationId', {
    replacements: { organisationId },
  });
  await TriageNote.destroy({ where: { organisationId } });
  await TriageAssignment.destroy({ where: { organisationId } });
  await ReferralWorkflowHistory.destroy({ where: { organisationId } });
  await Referral.destroy({ where: { organisationId } });
  await ApiKey.destroy({ where: { organisationId } });
  await TriageRuleCondition.destroy({ where: { organisationId } });
  await TriageRule.destroy({ where: { organisationId } });
  await Patient.destroy({ where: { organisationId } });
  await RefreshToken.destroy({ where: { organisationId } });
  await User.destroy({ where: { organisationId } });
  await Organisation.destroy({ where: { id: organisationId } });
}

describe('Phase 6 Audit Logging, SQL Timezone Reports & Batched Async CSV Exports', () => {
  let orgAId = 0;
  let orgBId = 0;
  let clinicianAId = 0;
  let coordAId = 0;
  let adminBId = 0;
  let adminAToken = '';
  let clinicianAToken = '';
  let coordAToken = '';
  let adminBToken = '';

  const orgASlug = 'test-phase6-rep-a';
  const orgBSlug = 'test-phase6-rep-b';
  const password = 'ReportsPassword!123';

  beforeAll(async () => {
    for (const slug of [orgASlug, orgBSlug]) {
      const existing = await Organisation.findOne({ where: { slug } });
      if (existing) {
        await cleanupOrgData(existing.id);
      }
    }

    const [orgA, orgB] = await Promise.all([
      Organisation.create({
        name: 'Sydney Specialist Clinic',
        slug: orgASlug,
        timezone: 'Australia/Sydney',
        urgentDeadlineHours: 48,
        isActive: true,
      }),
      Organisation.create({
        name: 'Other Reporting Org',
        slug: orgBSlug,
        timezone: 'UTC',
        urgentDeadlineHours: 48,
        isActive: true,
      }),
    ]);
    orgAId = orgA.id;
    orgBId = orgB.id;

    const passwordHash = await hashPassword(password);
    const [adminA, clinicianA, coordA, adminB] = await Promise.all([
      User.create({
        organisationId: orgAId,
        firstName: 'Alice',
        lastName: 'Admin',
        email: 'admin.rep6@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgAId,
        firstName: 'Sam',
        lastName: 'Specialist',
        email: 'clinician.rep6@yopmail.com',
        passwordHash,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgAId,
        firstName: 'Cara',
        lastName: 'Coord',
        email: 'coord.rep6@yopmail.com',
        passwordHash,
        role: 'COORDINATOR',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgBId,
        firstName: 'Bob',
        lastName: 'AdminB',
        email: 'admin.b.rep6@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'UTC',
        isActive: true,
      }),
    ]);
    clinicianAId = clinicianA.id;
    coordAId = coordA.id;
    adminBId = adminB.id;

    const login = async (slug: string, email: string): Promise<string> => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ organisationSlug: slug, email, password });
      return (res.body as { accessToken: string }).accessToken;
    };

    adminAToken = await login(orgASlug, adminA.email);
    clinicianAToken = await login(orgASlug, clinicianA.email);
    coordAToken = await login(orgASlug, coordA.email);
    adminBToken = await login(orgBSlug, adminB.email);
  });

  afterAll(async () => {
    for (const id of [orgAId, orgBId]) {
      if (id) {
        await cleanupOrgData(id);
      }
    }
    await closeDatabase();
  });

  it('audits patients, triage rules, triage-note reads (without leaking content), denies illegal mutations, and isolates denied note reads', async () => {
    // 1. Patient creation + update audited
    const patRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${coordAToken}`)
      .send({ fullName: '=HYPERLINK("http://evil")', dateOfBirth: '1980-01-15', mrn: 'REP-PAT-1' });
    expect(patRes.status).toBe(201);
    const patientId = (patRes.body as { patient: { id: number } }).patient.id;

    await request(app)
      .patch(`/api/v1/patients/${String(patientId)}`)
      .set('Authorization', `Bearer ${coordAToken}`)
      .send({ mrn: 'REP-PAT-1A' })
      .expect(200);

    // 2. Triage rule creation + toggle audited
    const ruleRes = await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        name: 'Audit Rule Test',
        conditionCombinator: 'AND',
        conditions: [{ field: 'URGENCY', operator: 'EQUALS', value: 'Urgent' }],
        outcomeType: 'REQUIRE_ACCEPTANCES',
        requiredAcceptanceCount: 1,
        approverGroup: 'ALL_CLINICIANS',
        priority: 'URGENT',
      });
    expect(ruleRes.status).toBe(201);
    const ruleId = (ruleRes.body as { rule: { id: number } }).rule.id;

    await request(app)
      .patch(`/api/v1/triage-rules/${String(ruleId)}/status`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ isEnabled: false })
      .expect(200);

    // 3. Referral & Triage Note audit (read + denied read + content exclusion)
    const ref = await Referral.create({
      organisationId: orgAId,
      patientId,
      pdfObjectKey: `organisations/${String(orgAId)}/referrals/audit-1/letter.pdf`,
      originalFilename: 'audit.pdf',
      fileSize: 512,
      mimeType: 'application/pdf',
      receivedAt: new Date('2026-11-30T14:00:00Z'), // 2026-12-01 01:00 in Australia/Sydney!
      urgency: 'Urgent',
      specialty: 'Cardiology',
      state: 'AWAITING_TRIAGE',
      currentTriageCycle: 1,
      createdByUserId: coordAId,
      updatedByUserId: coordAId,
    });
    await TriageAssignment.create({
      referralId: ref.id,
      organisationId: orgAId,
      triageCycle: 1,
      userId: clinicianAId,
      status: 'PENDING',
    });

    const sensitiveNoteText = 'SECRET_NOTE_CONTENT_DO_NOT_AUDIT';
    await request(app)
      .post(`/api/v1/referrals/${String(ref.id)}/triage-notes`)
      .set('Authorization', `Bearer ${clinicianAToken}`)
      .send({ content: sensitiveNoteText })
      .expect(201);

    // Coordinator denied access must NOT create a successful TRIAGE_NOTE audit entry
    await request(app)
      .get(`/api/v1/referrals/${String(ref.id)}/triage-notes`)
      .set('Authorization', `Bearer ${coordAToken}`)
      .expect(403);

    const auditBeforeAdminRead = await AuditLog.count({
      where: {
        organisationId: orgAId,
        entityType: 'TRIAGE_NOTE',
        entityId: ref.id,
        action: 'ACCESSED',
      },
    });
    expect(auditBeforeAdminRead).toBe(0);

    // Clinician read creates TRIAGE_NOTE ACCESSED entry without note content
    await request(app)
      .get(`/api/v1/referrals/${String(ref.id)}/triage-notes`)
      .set('Authorization', `Bearer ${clinicianAToken}`)
      .expect(200);

    const noteAccessAudit = await AuditLog.findOne({
      where: {
        organisationId: orgAId,
        entityType: 'TRIAGE_NOTE',
        entityId: ref.id,
        action: 'ACCESSED',
      },
    });
    expect(noteAccessAudit).not.toBeNull();
    expect(noteAccessAudit?.actorUserId).toBe(clinicianAId);
    expect(JSON.stringify(noteAccessAudit?.toJSON())).not.toContain(sensitiveNoteText);

    // AuditLog model is immutable at ORM level
    await expect(noteAccessAudit?.update({ action: 'TAMPERED' })).rejects.toThrow();
    await expect(noteAccessAudit?.destroy()).rejects.toThrow();

    // Admin audit log cursor pagination & filtering
    const auditApiRes = await request(app)
      .get('/api/admin/audit-logs?entityType=PATIENT&limit=1')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(auditApiRes.status).toBe(200);
    const auditPage1 = auditApiRes.body as {
      data: Array<{ id: number }>;
      pagination: { hasMore: boolean; nextCursor: string | null };
    };
    expect(auditPage1.data).toHaveLength(1);
    expect(auditPage1.pagination.hasMore).toBe(true);

    // Coordinator cannot query audit logs
    await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${coordAToken}`)
      .expect(403);
  });

  it('computes timezone-aware monthly reports accurately and streams batched CSV exports with formula-injection protection', async () => {
    const patient = await Patient.findOne({ where: { organisationId: orgAId } });

    // Create two more referrals in Org A and one in Org B:
    // Sydney (+11 in Dec): 2026-11-30T14:00:00Z (created above) -> local 2026-12-01!
    // Reference 2: 2026-11-10T05:00:00Z (Nov), Urgent, booked after 2 days (48h) -> bookedLate: false, seenByDeadline: true
    await Referral.create({
      organisationId: orgAId,
      patientId: patient?.id ?? null,
      pdfObjectKey: `organisations/${String(orgAId)}/referrals/rep-2/letter.pdf`,
      originalFilename: 'rep2.pdf',
      fileSize: 500,
      mimeType: 'application/pdf',
      receivedAt: new Date('2026-11-10T00:00:00Z'),
      urgency: 'Urgent',
      specialty: 'Cardiology',
      triagePriority: 'URGENT',
      state: 'SEEN',
      urgentDeadlineAt: new Date('2026-11-12T00:00:00Z'),
      bookedAt: new Date('2026-11-11T12:00:00Z'), // 1.50 days
      bookedLate: false,
      seenAt: new Date('2026-11-11T18:00:00Z'),
      seenByDeadline: true,
      createdByUserId: coordAId,
      updatedByUserId: coordAId,
    });

    await Referral.create({
      organisationId: orgAId,
      patientId: patient?.id ?? null,
      pdfObjectKey: `organisations/${String(orgAId)}/referrals/rep-3/letter.pdf`,
      originalFilename: 'rep3.pdf',
      fileSize: 500,
      mimeType: 'application/pdf',
      receivedAt: new Date('2026-11-15T00:00:00Z'),
      urgency: 'Urgent',
      specialty: 'Neurology',
      triagePriority: 'URGENT',
      state: 'BOOKED',
      urgentDeadlineAt: new Date('2026-11-17T00:00:00Z'),
      bookedAt: new Date('2026-11-18T12:00:00Z'), // 3.50 days (late)
      bookedLate: true,
      createdByUserId: coordAId,
      updatedByUserId: coordAId,
    });

    // Unbooked referral must NOT alter average-booking-time
    await Referral.create({
      organisationId: orgAId,
      patientId: patient?.id ?? null,
      pdfObjectKey: `organisations/${String(orgAId)}/referrals/rep-4/letter.pdf`,
      originalFilename: 'rep4.pdf',
      fileSize: 500,
      mimeType: 'application/pdf',
      receivedAt: new Date('2026-11-20T00:00:00Z'),
      urgency: 'Routine',
      specialty: 'Neurology',
      referringPractice: '+SUM(A1:A5)',
      state: 'RECEIVED',
      bookedAt: null,
      createdByUserId: coordAId,
      updatedByUserId: coordAId,
    });

    // Org B referral must never appear in Org A reports
    await Referral.create({
      organisationId: orgBId,
      pdfObjectKey: `organisations/${String(orgBId)}/referrals/rep-b/letter.pdf`,
      originalFilename: 'repb.pdf',
      fileSize: 500,
      mimeType: 'application/pdf',
      receivedAt: new Date('2026-11-15T00:00:00Z'),
      urgency: 'Urgent',
      specialty: 'Orthopaedics',
      state: 'BOOKED',
      bookedAt: new Date('2026-11-25T00:00:00Z'),
      createdByUserId: adminBId,
      updatedByUserId: adminBId,
    });

    // 1. Urgent monthly report (Sydney timezone puts 2026-11-30T14:00Z into 2026-12)
    const urgentReportRes = await request(app)
      .get('/api/admin/reports/urgent-referrals?from=2026-11-01&to=2026-12-31')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(urgentReportRes.status).toBe(200);
    const urgentReport = urgentReportRes.body as {
      organisationTimezone: string;
      summary: { totalUrgentReferrals: number; seenByDeadlineCount: number };
      months: Array<{ month: string; totalUrgentReferrals: number }>;
      metricLimitation: string;
    };
    expect(urgentReport.organisationTimezone).toBe('Australia/Sydney');
    expect(urgentReport.summary.totalUrgentReferrals).toBe(3);
    expect(urgentReport.summary.seenByDeadlineCount).toBe(1);
    expect(urgentReport.months.find((m) => m.month === '2026-12')?.totalUrgentReferrals).toBe(1);
    expect(urgentReport.months.find((m) => m.month === '2026-11')?.totalUrgentReferrals).toBe(2);
    expect(urgentReport.metricLimitation).toContain('urgentDeadlineAt');

    // 2. Specialty & month report (excludes Org B Orthopaedics)
    const specReportRes = await request(app)
      .get('/api/admin/reports/referrals-by-specialty')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(specReportRes.status).toBe(200);
    const specReport = specReportRes.body as {
      totalReferrals: number;
      rows: Array<{ specialty: string }>;
    };
    expect(specReport.totalReferrals).toBe(4);
    expect(specReport.rows.some((r) => r.specialty === 'Orthopaedics')).toBe(false);

    // 3. Average booking time report
    const avgReportRes = await request(app)
      .get('/api/admin/reports/average-booking-time')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(avgReportRes.status).toBe(200);
    const avgReport = avgReportRes.body as {
      totalBookedReferrals: number;
      overallAverageDaysToBooked: number;
      rows: Array<{ specialty: string; bookedCount: number; averageDaysToBooked: number }>;
    };
    expect(avgReport.totalBookedReferrals).toBe(2);
    expect(avgReport.overallAverageDaysToBooked).toBe(2.5);

    // 4. Async CSV export in multiple small batches + formula injection protection + RBAC
    expect(sanitizeCsvCell('=1+1')).toBe("'=1+1");
    expect(sanitizeCsvCell('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(sanitizeCsvCell('-cmd')).toBe("'-cmd");
    expect(sanitizeCsvCell('@evil')).toBe("'@evil");

    const exportCreateRes = await request(app)
      .post('/api/admin/reports/exports')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ from: '2026-11-01', to: '2026-12-31' });
    expect(exportCreateRes.status).toBe(202);
    const exportJobId = (exportCreateRes.body as { exportJob: { id: number; status: string } })
      .exportJob.id;

    // Run batched export with batchSize: 2 across 4 rows (forces multiple cursor batches)
    const processed = await processReportExportJob(exportJobId, {
      storageService: testStorageService,
      batchSize: 2,
    });
    expect(processed.status).toBe('COMPLETED');
    expect(processed.recordCount).toBe(4);

    // Org B Admin denied downloading Org A export
    await request(app)
      .get(`/api/admin/reports/exports/${String(exportJobId)}/download`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .expect(404);

    // Coordinator denied downloading export
    await request(app)
      .get(`/api/admin/reports/exports/${String(exportJobId)}/download`)
      .set('Authorization', `Bearer ${coordAToken}`)
      .expect(403);

    // Admin A downloads valid escaped UTF-8 CSV without triage notes
    const csvDownload = await request(app)
      .get(`/api/admin/reports/exports/${String(exportJobId)}/download`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(csvDownload.status).toBe(200);
    expect(csvDownload.headers['content-type']).toContain('text/csv');
    expect(csvDownload.text).toContain("'+SUM(A1:A5)");
    expect(csvDownload.text).toContain('"\'=HYPERLINK(""http://evil"")"');
    expect(csvDownload.text).not.toContain('SECRET_NOTE_CONTENT_DO_NOT_AUDIT');
  });

  it('counts overdue unseen referrals and late attendances as missed deadlines', async () => {
    const reportPath = '/api/admin/reports/urgent-referrals';
    const getReport = async () => {
      const res = await request(app)
        .get(reportPath)
        .set('Authorization', `Bearer ${adminBToken}`)
        .expect(200);
      return (
        res.body as { summary: { notSeenByDeadlineCount: number; awaitingSeenCount: number } }
      ).summary;
    };
    const before = await getReport();
    const now = Date.now();
    const hour = 60 * 60 * 1000;
    const earlierDeadline = new Date(now - 2 * hour);
    const referral = {
      organisationId: orgBId,
      originalFilename: 'deadline-report.pdf',
      fileSize: 500,
      mimeType: 'application/pdf',
      receivedAt: new Date(now - 3 * hour),
      urgency: 'Urgent',
    };

    await Referral.bulkCreate([
      { ...referral, pdfObjectKey: 'report-unseen-overdue.pdf', urgentDeadlineAt: earlierDeadline },
      {
        ...referral,
        pdfObjectKey: 'report-unseen-before-deadline.pdf',
        urgentDeadlineAt: new Date(now + hour),
      },
      {
        ...referral,
        pdfObjectKey: 'report-seen-late.pdf',
        urgentDeadlineAt: earlierDeadline,
        state: 'SEEN',
        seenAt: new Date(now - hour),
        seenByDeadline: false,
      },
    ]);

    expect(await getReport()).toMatchObject({
      notSeenByDeadlineCount: before.notSeenByDeadlineCount + 2,
      awaitingSeenCount: before.awaitingSeenCount + 2,
    });
  });
});
