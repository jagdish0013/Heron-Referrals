import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { closeDatabase } from '../src/database/index.js';
import {
  Organisation,
  Patient,
  Referral,
  ReferralBooking,
  ReferralExtraction,
  ReferralWorkflowHistory,
  RefreshToken,
  TriageAssignment,
  TriageDecision,
  TriageEvaluation,
  TriageNote,
  TriageRule,
  TriageRuleCondition,
  User,
} from '../src/database/models.js';
import type { ObjectStorageService } from '../src/services/storage.service.js';
import { hashPassword } from '../src/utils/password.js';

import { buildTextPdfBuffer } from './helpers/pdfSamples.js';

const pdfObjects = new Map<string, Buffer>();
const storageService: ObjectStorageService = {
  buildReferralPdfObjectKey: (orgId) =>
    `organisations/${String(orgId)}/referrals/letter-${String(pdfObjects.size)}.pdf`,
  uploadPdf: async (key, buffer) => {
    pdfObjects.set(key, buffer);
    return Promise.resolve();
  },
  downloadPdf: async (key) =>
    Promise.resolve(pdfObjects.get(key) ?? buildTextPdfBuffer(['Seeded'])),
  deleteObject: async (key) => {
    pdfObjects.delete(key);
    return Promise.resolve();
  },
};

const app = createApp({ storageService });

interface ReferralListResponse {
  data: Array<{
    id: number;
    referenceNumber: string;
    version: number;
    state: string;
    urgency: string | null;
    specialty: string | null;
    referringPractice: string | null;
    isOverdue: boolean;
    assignedClinicians: Array<{ id: number; fullName: string }>;
    patient: { id: number; fullName: string; mrn: string | null } | null;
  }>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

describe('Phase 5 Referral Dashboard Search, Filters, Sorting, RBAC & Optimistic Concurrency', () => {
  let orgAId = 0;
  let orgBId = 0;
  let adminAToken = '';
  let coordAToken = '';
  let clin1AToken = '';
  let clin2AToken = '';
  let adminBToken = '';

  let clin1AId = 0;
  let clin2AId = 0;

  let ref1Id = 0;
  let ref2Id = 0;
  let ref3Id = 0;
  let orgBRefId = 0;

  beforeAll(async () => {
    const suffix = String(Date.now());
    const orgA = await Organisation.create({
      name: 'Dashboard Clinic A',
      slug: `phase5-dash-a-${suffix}`,
      timezone: 'Australia/Sydney',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    const orgB = await Organisation.create({
      name: 'Dashboard Clinic B',
      slug: `phase5-dash-b-${suffix}`,
      timezone: 'UTC',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgAId = orgA.id;
    orgBId = orgB.id;

    const passwordHash = await hashPassword('DashPass!2026');
    const [adminA, coordA, clin1A, clin2A, adminB] = await Promise.all([
      User.create({
        organisationId: orgA.id,
        firstName: 'Alice',
        lastName: 'Admin',
        email: 'admin.dash@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgA.id,
        firstName: 'Cory',
        lastName: 'Coordinator',
        email: 'coord.dash@yopmail.com',
        passwordHash,
        role: 'COORDINATOR',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgA.id,
        firstName: 'Dr',
        lastName: 'Alpha',
        email: 'clin1.dash@yopmail.com',
        passwordHash,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgA.id,
        firstName: 'Dr',
        lastName: 'Beta',
        email: 'clin2.dash@yopmail.com',
        passwordHash,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgB.id,
        firstName: 'Bob',
        lastName: 'OrgB',
        email: 'admin.dashb@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'UTC',
        isActive: true,
      }),
    ]);

    clin1AId = clin1A.id;
    clin2AId = clin2A.id;

    const [p1, p2, p3, pB] = await Promise.all([
      Patient.create({
        organisationId: orgA.id,
        fullName: 'Alice Zebra',
        normalizedFullName: 'alice zebra',
        dateOfBirth: '1970-01-10',
        mrn: 'MRN-DASH-001',
        createdByUserId: adminA.id,
        updatedByUserId: adminA.id,
      }),
      Patient.create({
        organisationId: orgA.id,
        fullName: 'Brian Alpha',
        normalizedFullName: 'brian alpha',
        dateOfBirth: '1980-05-12',
        mrn: 'MRN-DASH-002',
        createdByUserId: adminA.id,
        updatedByUserId: adminA.id,
      }),
      Patient.create({
        organisationId: orgA.id,
        fullName: 'Catherine Middle',
        normalizedFullName: 'catherine middle',
        dateOfBirth: '1990-09-20',
        mrn: 'MRN-DASH-003',
        createdByUserId: adminA.id,
        updatedByUserId: adminA.id,
      }),
      Patient.create({
        organisationId: orgB.id,
        fullName: 'Foreign Patient',
        normalizedFullName: 'foreign patient',
        dateOfBirth: '1975-03-01',
        mrn: 'MRN-B-999',
        createdByUserId: adminB.id,
        updatedByUserId: adminB.id,
      }),
    ]);

    const t1 = new Date('2026-11-01T09:00:00Z');
    const t2 = new Date('2026-11-10T09:00:00Z');
    const t3 = new Date('2026-11-20T09:00:00Z');
    const pastDeadline = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const futureDeadline = new Date(Date.now() + 72 * 60 * 60 * 1000);

    const r1 = await Referral.create({
      organisationId: orgA.id,
      patientId: p1.id,
      pdfObjectKey: `org/${String(orgA.id)}/r1.pdf`,
      originalFilename: 'r1.pdf',
      fileSize: 1024,
      mimeType: 'application/pdf',
      receivedAt: t1,
      state: 'AWAITING_TRIAGE',
      processingStatus: 'COMPLETED',
      urgency: 'Urgent',
      specialty: 'Cardiology',
      referringPractice: 'Harbour Heart Clinic',
      referringDoctor: 'Dr Hart',
      currentTriageCycle: 1,
      requiredAcceptanceCount: 1,
      currentAcceptanceCount: 0,
      submittedByUserId: coordA.id,
      submittedAt: t1,
      urgentDeadlineHours: 48,
      urgentDeadlineAt: pastDeadline,
      urgentDeadlineTimezone: 'Australia/Sydney',
      createdByUserId: coordA.id,
      updatedByUserId: coordA.id,
    });
    ref1Id = r1.id;

    const r2 = await Referral.create({
      organisationId: orgA.id,
      patientId: p2.id,
      pdfObjectKey: `org/${String(orgA.id)}/r2.pdf`,
      originalFilename: 'r2.pdf',
      fileSize: 1024,
      mimeType: 'application/pdf',
      receivedAt: t2,
      state: 'TRIAGED',
      processingStatus: 'COMPLETED',
      urgency: 'Soon',
      specialty: 'Neurology',
      referringPractice: 'City Neuro Partners',
      referringDoctor: 'Dr Brain',
      currentTriageCycle: 1,
      requiredAcceptanceCount: 1,
      currentAcceptanceCount: 1,
      submittedByUserId: coordA.id,
      submittedAt: t2,
      urgentDeadlineAt: futureDeadline,
      createdByUserId: coordA.id,
      updatedByUserId: coordA.id,
    });
    ref2Id = r2.id;

    const r3 = await Referral.create({
      organisationId: orgA.id,
      patientId: p3.id,
      pdfObjectKey: `org/${String(orgA.id)}/r3.pdf`,
      originalFilename: 'r3.pdf',
      fileSize: 1024,
      mimeType: 'application/pdf',
      receivedAt: t3,
      state: 'RECEIVED',
      processingStatus: 'COMPLETED',
      urgency: 'Routine',
      specialty: 'Dermatology',
      referringPractice: 'Coastal Skin Care',
      referringDoctor: 'Dr Derm',
      currentTriageCycle: 0,
      createdByUserId: coordA.id,
      updatedByUserId: coordA.id,
    });
    ref3Id = r3.id;

    const rB = await Referral.create({
      organisationId: orgB.id,
      patientId: pB.id,
      pdfObjectKey: `org/${String(orgB.id)}/rb.pdf`,
      originalFilename: 'rb.pdf',
      fileSize: 1024,
      mimeType: 'application/pdf',
      receivedAt: t3,
      state: 'RECEIVED',
      processingStatus: 'COMPLETED',
      urgency: 'Urgent',
      specialty: 'Cardiology',
      referringPractice: 'Org B Practice',
      referringDoctor: 'Dr B',
      createdByUserId: adminB.id,
      updatedByUserId: adminB.id,
    });
    orgBRefId = rB.id;

    await Promise.all([
      ReferralExtraction.create({
        referralId: r1.id,
        organisationId: orgA.id,
        rawTextLength: 200,
        extractedFields: {
          patientName: { value: 'Alice Zebra', confidence: 0.95, status: 'EXTRACTED' },
          dateOfBirth: { value: '1970-01-10', confidence: 0.95, status: 'EXTRACTED' },
          mrn: { value: 'MRN-DASH-001', confidence: 0.95, status: 'EXTRACTED' },
          referringPractice: {
            value: 'Harbour Heart Clinic',
            confidence: 0.9,
            status: 'EXTRACTED',
          },
          referringDoctor: { value: 'Dr Hart', confidence: 0.9, status: 'EXTRACTED' },
          letterDate: { value: '2026-10-30', confidence: 0.9, status: 'EXTRACTED' },
          urgency: { value: 'Urgent', confidence: 0.95, status: 'EXTRACTED' },
          specialty: { value: 'Cardiology', confidence: 0.95, status: 'EXTRACTED' },
        },
        manualCorrections: null,
      }),
      ReferralExtraction.create({
        referralId: r3.id,
        organisationId: orgA.id,
        rawTextLength: 200,
        extractedFields: {
          patientName: { value: 'Catherine Middle', confidence: 0.95, status: 'EXTRACTED' },
          dateOfBirth: { value: '1990-09-20', confidence: 0.95, status: 'EXTRACTED' },
          mrn: { value: 'MRN-DASH-003', confidence: 0.95, status: 'EXTRACTED' },
          referringPractice: { value: 'Coastal Skin Care', confidence: 0.9, status: 'EXTRACTED' },
          referringDoctor: { value: 'Dr Derm', confidence: 0.9, status: 'EXTRACTED' },
          letterDate: { value: '2026-11-18', confidence: 0.9, status: 'EXTRACTED' },
          urgency: { value: 'Routine', confidence: 0.95, status: 'EXTRACTED' },
          specialty: { value: 'Dermatology', confidence: 0.95, status: 'EXTRACTED' },
        },
        manualCorrections: null,
      }),
      TriageAssignment.create({
        referralId: r1.id,
        organisationId: orgA.id,
        triageCycle: 1,
        userId: clin1A.id,
        status: 'PENDING',
        assignedByUserId: coordA.id,
      }),
      TriageAssignment.create({
        referralId: r2.id,
        organisationId: orgA.id,
        triageCycle: 1,
        userId: clin2A.id,
        status: 'ACCEPTED',
        assignedByUserId: coordA.id,
      }),
      TriageNote.create({
        referralId: r1.id,
        organisationId: orgA.id,
        authorUserId: clin1A.id,
        triageCycle: 1,
        content: 'SECRET_TRIAGE_NOTE_DO_NOT_LEAK',
      }),
    ]);

    const logins = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'admin.dash@yopmail.com',
        password: 'DashPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'coord.dash@yopmail.com',
        password: 'DashPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'clin1.dash@yopmail.com',
        password: 'DashPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'clin2.dash@yopmail.com',
        password: 'DashPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgB.slug,
        email: 'admin.dashb@yopmail.com',
        password: 'DashPass!2026',
      }),
    ]);

    adminAToken = (logins[0].body as { accessToken: string }).accessToken;
    coordAToken = (logins[1].body as { accessToken: string }).accessToken;
    clin1AToken = (logins[2].body as { accessToken: string }).accessToken;
    clin2AToken = (logins[3].body as { accessToken: string }).accessToken;
    adminBToken = (logins[4].body as { accessToken: string }).accessToken;
  });

  afterAll(async () => {
    for (const oid of [orgAId, orgBId].filter(Boolean)) {
      await TriageNote.destroy({ where: { organisationId: oid } });
      await TriageDecision.destroy({ where: { organisationId: oid } });
      await TriageAssignment.destroy({ where: { organisationId: oid } });
      await TriageEvaluation.destroy({ where: { organisationId: oid } });
      await ReferralBooking.destroy({ where: { organisationId: oid } });
      await ReferralWorkflowHistory.destroy({ where: { organisationId: oid } });
      await ReferralExtraction.destroy({ where: { organisationId: oid } });
      await Referral.destroy({ where: { organisationId: oid } });
      await Patient.destroy({ where: { organisationId: oid } });
      const rules = await TriageRule.findAll({ where: { organisationId: oid } });
      for (const r of rules) {
        await TriageRuleCondition.destroy({ where: { triageRuleId: r.id } });
      }
      await TriageRule.destroy({ where: { organisationId: oid } });
      await RefreshToken.destroy({ where: { organisationId: oid } });
      await User.destroy({ where: { organisationId: oid } });
      await Organisation.destroy({ where: { id: oid } });
    }
    await closeDatabase();
  });

  it('enforces multi-tenancy, role scoping, and triage notes isolation on dashboard & PDF APIs', async () => {
    // Org A Admin sees all 3 Org A referrals and zero Org B referrals
    const adminList = await request(app)
      .get('/api/v1/referrals')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(adminList.status).toBe(200);
    const adminIds = (adminList.body as ReferralListResponse).data.map((r) => r.id);
    expect(adminIds).toHaveLength(3);
    expect(adminIds).not.toContain(orgBRefId);

    // Org B cannot access Org A referral or PDF
    const crossDetail = await request(app)
      .get(`/api/v1/referrals/${String(ref1Id)}`)
      .set('Authorization', `Bearer ${adminBToken}`);
    expect(crossDetail.status).toBe(404);

    const crossPdf = await request(app)
      .get(`/api/v1/referrals/${String(ref1Id)}/letter`)
      .set('Authorization', `Bearer ${adminBToken}`);
    expect(crossPdf.status).toBe(404);

    // Clinician 1 sees ONLY r1 on dashboard & cannot read r2/r3 PDF
    const clin1List = await request(app)
      .get('/api/v1/referrals')
      .set('Authorization', `Bearer ${clin1AToken}`);
    expect(clin1List.status).toBe(200);
    expect((clin1List.body as ReferralListResponse).data.map((r) => r.id)).toEqual([ref1Id]);

    const clin1PdfAllowed = await request(app)
      .get(`/api/v1/referrals/${String(ref1Id)}/letter`)
      .set('Authorization', `Bearer ${clin1AToken}`);
    expect(clin1PdfAllowed.status).toBe(200);

    const clin1PdfBlocked = await request(app)
      .get(`/api/v1/referrals/${String(ref2Id)}/letter`)
      .set('Authorization', `Bearer ${clin1AToken}`);
    expect(clin1PdfBlocked.status).toBe(403);

    const clin2List = await request(app)
      .get('/api/v1/referrals')
      .set('Authorization', `Bearer ${clin2AToken}`);
    expect(clin2List.status).toBe(200);
    expect((clin2List.body as ReferralListResponse).data.map((r) => r.id)).toEqual([ref2Id]);

    // Coordinator cannot access triage notes via dedicated API or list/detail payloads
    const coordNotes = await request(app)
      .get(`/api/v1/referrals/${String(ref1Id)}/triage-notes`)
      .set('Authorization', `Bearer ${coordAToken}`);
    expect(coordNotes.status).toBe(403);

    const coordList = await request(app)
      .get('/api/v1/referrals')
      .set('Authorization', `Bearer ${coordAToken}`);
    expect(coordList.status).toBe(200);
    expect(JSON.stringify(coordList.body)).not.toContain('SECRET_TRIAGE_NOTE_DO_NOT_LEAK');

    const coordDetail = await request(app)
      .get(`/api/v1/referrals/${String(ref1Id)}`)
      .set('Authorization', `Bearer ${coordAToken}`);
    expect(coordDetail.status).toBe(200);
    expect(JSON.stringify(coordDetail.body)).not.toContain('SECRET_TRIAGE_NOTE_DO_NOT_LEAK');
  });

  it('supports server-side filters, safe sorting, invalid sort rejection, and pagination', async () => {
    // Filter by state + specialty + urgency
    const cardRes = await request(app)
      .get('/api/v1/referrals?state=AWAITING_TRIAGE&specialty=Cardiology&urgency=Urgent')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(cardRes.status).toBe(200);
    expect((cardRes.body as ReferralListResponse).data.map((r) => r.id)).toEqual([ref1Id]);

    // Filter by assignedClinicianId
    const clin2Filter = await request(app)
      .get(`/api/v1/referrals?assignedClinicianId=${String(clin2AId)}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(clin2Filter.status).toBe(200);
    expect((clin2Filter.body as ReferralListResponse).data.map((r) => r.id)).toEqual([ref2Id]);

    // Filter by overdueOnly=true
    const overdueRes = await request(app)
      .get('/api/v1/referrals?overdueOnly=true')
      .set('Authorization', `Bearer ${coordAToken}`);
    expect(overdueRes.status).toBe(200);
    expect((overdueRes.body as ReferralListResponse).data.map((r) => r.id)).toEqual([ref1Id]);
    expect((overdueRes.body as ReferralListResponse).data[0]?.isOverdue).toBe(true);

    // Filter by date range, patientName, MRN, referringPractice
    const rangeRes = await request(app)
      .get('/api/v1/referrals?receivedFrom=2026-11-05&receivedTo=2026-11-15')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(rangeRes.status).toBe(200);
    expect((rangeRes.body as ReferralListResponse).data.map((r) => r.id)).toEqual([ref2Id]);

    const mrnRes = await request(app)
      .get('/api/v1/referrals?mrn=DASH-003&referringPractice=Coastal')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(mrnRes.status).toBe(200);
    expect((mrnRes.body as ReferralListResponse).data.map((r) => r.id)).toEqual([ref3Id]);

    const nameRes = await request(app)
      .get('/api/v1/referrals?patientName=Brian')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect((nameRes.body as ReferralListResponse).data.map((r) => r.id)).toEqual([ref2Id]);

    // Sorting by patientName asc -> Alice Zebra, Brian Alpha, Catherine Middle
    const sortAsc = await request(app)
      .get('/api/v1/referrals?sortBy=patientName&sortOrder=asc')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(sortAsc.status).toBe(200);
    expect((sortAsc.body as ReferralListResponse).data.map((r) => r.id)).toEqual([
      ref1Id,
      ref2Id,
      ref3Id,
    ]);

    // Pagination page=2, limit=2
    const page2 = await request(app)
      .get('/api/v1/referrals?sortBy=receivedAt&sortOrder=asc&page=2&limit=2')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(page2.status).toBe(200);
    const page2Body = page2.body as ReferralListResponse;
    expect(page2Body.data.map((r) => r.id)).toEqual([ref3Id]);
    expect(page2Body.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });

    // Reject unsafe / invalid sort fields
    const badSort = await request(app)
      .get('/api/v1/referrals?sortBy=dropTableUsers')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(badSort.status).toBe(400);
  });

  it('rejects stale versions with HTTP 409 REFERRAL_VERSION_CONFLICT and prevents concurrent lost updates', async () => {
    const initial = await request(app)
      .get(`/api/v1/referrals/${String(ref3Id)}`)
      .set('Authorization', `Bearer ${coordAToken}`);
    const v1 = (initial.body as { referral: { version: number } }).referral.version;

    // 1. Two concurrent PATCH /api/v1/referrals/:id calls using the exact same expectedVersion
    const [resA, resB] = await Promise.all([
      request(app)
        .patch(`/api/v1/referrals/${String(ref3Id)}`)
        .set('Authorization', `Bearer ${coordAToken}`)
        .send({ referringPractice: 'Update Alpha Clinic', expectedVersion: v1 }),
      request(app)
        .patch(`/api/v1/referrals/${String(ref3Id)}`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ referringPractice: 'Update Beta Clinic', expectedVersion: v1 }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const conflictRes = resA.status === 409 ? resA : resB;
    const conflictBody = conflictRes.body as {
      success: boolean;
      code: string;
      message: string;
      currentVersion: number;
    };
    expect(conflictBody.success).toBe(false);
    expect(conflictBody.code).toBe('REFERRAL_VERSION_CONFLICT');
    expect(conflictBody.currentVersion).toBe(v1 + 1);

    // 2. Stale expectedVersion on booking fails with 409; current version succeeds
    const r2Detail = await request(app)
      .get(`/api/v1/referrals/${String(ref2Id)}`)
      .set('Authorization', `Bearer ${coordAToken}`);
    const r2Version = (r2Detail.body as { referral: { version: number } }).referral.version;

    const staleBook = await request(app)
      .post(`/api/v1/referrals/${String(ref2Id)}/book`)
      .set('Authorization', `Bearer ${coordAToken}`)
      .send({
        appointmentAt: '2026-12-20T10:00:00Z',
        expectedVersion: r2Version + 99,
      });
    expect(staleBook.status).toBe(409);
    expect((staleBook.body as { code: string }).code).toBe('REFERRAL_VERSION_CONFLICT');

    // 3. Stale expectedVersion on reassignment & triage decision fails with 409
    const r1Detail = await request(app)
      .get(`/api/v1/referrals/${String(ref1Id)}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    const r1Version = (r1Detail.body as { referral: { version: number } }).referral.version;

    const staleReassign = await request(app)
      .patch(`/api/v1/referrals/${String(ref1Id)}/triage-assignments`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ toUserId: clin2AId, expectedVersion: r1Version + 5 });
    expect(staleReassign.status).toBe(409);

    const staleDecision = await request(app)
      .post(`/api/v1/referrals/${String(ref1Id)}/triage-decisions`)
      .set('Authorization', `Bearer ${clin1AToken}`)
      .send({ decision: 'ACCEPT', expectedVersion: r1Version + 5 });
    expect(staleDecision.status).toBe(409);

    // Fresh reassignment succeeds and advances version
    const freshReassign = await request(app)
      .patch(`/api/v1/referrals/${String(ref1Id)}/triage-assignments`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ toUserId: clin2AId, expectedVersion: r1Version });
    expect(freshReassign.status).toBe(200);

    // Using old r1Version now fails with 409 REFERRAL_VERSION_CONFLICT
    const oldAfterReassign = await request(app)
      .post(`/api/v1/referrals/${String(ref1Id)}/triage-decisions`)
      .set('Authorization', `Bearer ${clin1AToken}`)
      .send({ decision: 'ACCEPT', expectedVersion: r1Version });
    expect(oldAfterReassign.status).toBe(409);
    expect((oldAfterReassign.body as { currentVersion: number }).currentVersion).toBe(
      r1Version + 1,
    );

    // Also verify clin1AId unused warning avoided by asserting assignee filter works
    const clin1Filter = await request(app)
      .get(`/api/v1/referrals?assignedClinicianId=${String(clin1AId)}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect((clin1Filter.body as ReferralListResponse).data.map((r) => r.id)).toEqual([ref1Id]);
  });
});
