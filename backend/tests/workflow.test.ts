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
import { domainEventBus, type WorkflowDomainEvent } from '../src/events/domainEvents.js';
import { processReferralExtraction } from '../src/jobs/pdfExtractionProcessor.js';
import { checkAndPublishOverdueUrgentEvent } from '../src/modules/referrals/workflow.service.js';
import type { ObjectStorageService } from '../src/services/storage.service.js';
import { hashPassword } from '../src/utils/password.js';

import { buildTextPdfBuffer } from './helpers/pdfSamples.js';

const storedObjects = new Map<string, Buffer>();
const queuedJobs: Array<{ referralId: number; organisationId: number }> = [];

const testStorageService: ObjectStorageService = {
  buildReferralPdfObjectKey: (orgId) =>
    `organisations/${String(orgId)}/referrals/letter-${String(storedObjects.size)}.pdf`,
  uploadPdf: async (key, buffer) => {
    storedObjects.set(key, buffer);
    return Promise.resolve();
  },
  downloadPdf: async (key) => {
    const buffer = storedObjects.get(key);
    if (!buffer) {
      return Promise.reject(new Error('Stored PDF missing'));
    }
    return Promise.resolve(buffer);
  },
  deleteObject: async (key) => {
    storedObjects.delete(key);
    return Promise.resolve();
  },
};

const app = createApp({
  storageService: testStorageService,
  enqueueExtraction: async (payload) => {
    queuedJobs.push(payload);
    return Promise.resolve();
  },
});

async function createAndExtractReferral(
  token: string,
  patient: { fullName: string; dob: string; mrn: string },
  fields: { urgency: string; specialty: string; practice: string },
  options: { confirmSuggestedPatient?: boolean } = { confirmSuggestedPatient: true },
): Promise<number> {
  const pdfBuffer = buildTextPdfBuffer([
    'GP REFERRAL LETTER',
    `Patient Name: ${patient.fullName}`,
    `DOB: ${patient.dob}`,
    `MRN: ${patient.mrn}`,
    `Referring Practice: ${fields.practice}`,
    'Referring Doctor: Dr. Referral',
    'Date: 2026-06-01',
    `Urgency: ${fields.urgency}`,
    `Specialty: ${fields.specialty}`,
  ]);

  const uploadRes = await request(app)
    .post('/api/v1/referrals')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', pdfBuffer, { filename: 'wf-letter.pdf', contentType: 'application/pdf' });
  expect(uploadRes.status).toBe(201);
  const referralId = (uploadRes.body as { id: number }).id;

  const job = queuedJobs.find((item) => item.referralId === referralId);
  expect(job).toBeDefined();
  if (!job) {
    throw new Error('Expected queued extraction job');
  }
  await processReferralExtraction(job.referralId, job.organisationId, {
    storageService: testStorageService,
  });

  if (options.confirmSuggestedPatient !== false) {
    const detailRes = await request(app)
      .get(`/api/v1/referrals/${String(referralId)}`)
      .set('Authorization', `Bearer ${token}`);
    const suggestedId = (detailRes.body as { referral: { suggestedPatientIds: number[] } }).referral
      .suggestedPatientIds[0];
    if (suggestedId) {
      const confirmRes = await request(app)
        .post(`/api/v1/referrals/${String(referralId)}/confirm-patient`)
        .set('Authorization', `Bearer ${token}`)
        .send({ patientId: suggestedId });
      expect(confirmRes.status).toBe(200);
    }
  }

  return referralId;
}

describe('Phase 4 Referral Workflow, Triage, Isolation, Booking & Seen Lifecycle', () => {
  let orgAId = 0;
  let orgBId = 0;
  let adminToken = '';
  let coordToken = '';
  let clin1Token = '';
  let clin2Token = '';
  let clin3Token = '';
  let orgBAdminToken = '';

  let adminUserId = 0;
  let clin1Id = 0;
  let clin2Id = 0;
  let clin3Id = 0;

  const emittedEvents: WorkflowDomainEvent[] = [];
  let unsubscribeEvents: (() => void) | null = null;

  beforeAll(async () => {
    unsubscribeEvents = domainEventBus.subscribe((evt) => {
      emittedEvents.push(evt);
    });

    const suffix = String(Date.now());
    const orgA = await Organisation.create({
      name: 'Workflow Clinic A',
      slug: `phase4-wf-a-${suffix}`,
      timezone: 'Australia/Sydney',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    const orgB = await Organisation.create({
      name: 'Workflow Clinic B',
      slug: `phase4-wf-b-${suffix}`,
      timezone: 'UTC',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgAId = orgA.id;
    orgBId = orgB.id;

    const passwordHash = await hashPassword('WorkflowPass!2026');
    const [admin, , clin1, clin2, clin3] = await Promise.all([
      User.create({
        organisationId: orgA.id,
        firstName: 'Ada',
        lastName: 'Admin',
        email: 'admin.wf@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgA.id,
        firstName: 'Cara',
        lastName: 'Coord',
        email: 'coord.wf@yopmail.com',
        passwordHash,
        role: 'COORDINATOR',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgA.id,
        firstName: 'Dr',
        lastName: 'One',
        email: 'clin1.wf@yopmail.com',
        passwordHash,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgA.id,
        firstName: 'Dr',
        lastName: 'Two',
        email: 'clin2.wf@yopmail.com',
        passwordHash,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgA.id,
        firstName: 'Dr',
        lastName: 'Three',
        email: 'clin3.wf@yopmail.com',
        passwordHash,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgB.id,
        firstName: 'Other',
        lastName: 'Admin',
        email: 'admin.wfb@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'UTC',
        isActive: true,
      }),
    ]);

    adminUserId = admin.id;
    clin1Id = clin1.id;
    clin2Id = clin2.id;
    clin3Id = clin3.id;

    const logins = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'admin.wf@yopmail.com',
        password: 'WorkflowPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'coord.wf@yopmail.com',
        password: 'WorkflowPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'clin1.wf@yopmail.com',
        password: 'WorkflowPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'clin2.wf@yopmail.com',
        password: 'WorkflowPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'clin3.wf@yopmail.com',
        password: 'WorkflowPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgB.slug,
        email: 'admin.wfb@yopmail.com',
        password: 'WorkflowPass!2026',
      }),
    ]);

    adminToken = (logins[0].body as { accessToken: string }).accessToken;
    coordToken = (logins[1].body as { accessToken: string }).accessToken;
    clin1Token = (logins[2].body as { accessToken: string }).accessToken;
    clin2Token = (logins[3].body as { accessToken: string }).accessToken;
    clin3Token = (logins[4].body as { accessToken: string }).accessToken;
    orgBAdminToken = (logins[5].body as { accessToken: string }).accessToken;

    // Seed Org A patients & rules
    await Patient.create({
      organisationId: orgA.id,
      fullName: 'Eleanor Vance',
      normalizedFullName: 'eleanor vance',
      dateOfBirth: '1952-03-10',
      mrn: 'WF-MRN-100',
      createdByUserId: admin.id,
      updatedByUserId: admin.id,
    });

    await Patient.create({
      organisationId: orgA.id,
      fullName: 'Arthur Pendelton',
      normalizedFullName: 'arthur pendelton',
      dateOfBirth: '1988-08-20',
      mrn: 'WF-MRN-200',
      createdByUserId: admin.id,
      updatedByUserId: admin.id,
    });

    // Rule 1: Orthopaedics Auto-Reject
    await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Auto Reject Orthopaedics',
        conditionCombinator: 'AND',
        conditions: [{ field: 'SPECIALTY', operator: 'EQUALS', value: 'Orthopaedics' }],
        outcomeType: 'AUTO_REJECT',
        autoRejectReason: 'Orthopaedic service temporarily closed',
        priority: 'NORMAL',
      });

    // Rule 2: Named 2-Clinician Cardiology Senior Rule (clin1 + clin2 assigned; clin3 is ineligible)
    await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Dual Named Senior Cardiology',
        conditionCombinator: 'AND',
        conditions: [
          { field: 'SPECIALTY', operator: 'EQUALS', value: 'Cardiology' },
          { field: 'PATIENT_AGE', operator: 'GREATER_THAN', value: 65 },
        ],
        outcomeType: 'REQUIRE_ACCEPTANCES',
        requiredAcceptanceCount: 2,
        approverGroup: 'NAMED_USERS',
        namedUserIds: [clin1Id, clin2Id],
        priority: 'URGENT',
      });
  });

  afterAll(async () => {
    if (unsubscribeEvents) {
      unsubscribeEvents();
    }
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

  it('executes complete lifecycle: upload -> link -> submit -> multi-accept + reassign -> isolate notes -> book/rebook -> seen + domain events', async () => {
    const referralId = await createAndExtractReferral(
      coordToken,
      { fullName: 'Eleanor Vance', dob: '1952-03-10', mrn: 'WF-MRN-100' },
      { urgency: 'Urgent', specialty: 'Cardiology', practice: 'Harbour GP' },
      { confirmSuggestedPatient: false },
    );

    // Cannot submit before linking patient
    const unlinkedSubmit = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/submit-for-triage`)
      .set('Authorization', `Bearer ${coordToken}`);
    expect(unlinkedSubmit.status).toBe(400);

    // Confirm suggested patient match -> links patient
    const detailBeforeLink = await request(app)
      .get(`/api/v1/referrals/${String(referralId)}`)
      .set('Authorization', `Bearer ${coordToken}`);
    const refBefore = (
      detailBeforeLink.body as {
        referral: { patientId: number | null; suggestedPatientIds: number[] };
      }
    ).referral;
    expect(refBefore.patientId).toBeNull();
    const suggestedPatientId = refBefore.suggestedPatientIds[0];
    if (!suggestedPatientId) {
      throw new Error('Expected suggested patient ID');
    }
    const confirmLink = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/confirm-patient`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ patientId: suggestedPatientId });
    expect(confirmLink.status).toBe(200);
    expect(
      (confirmLink.body as { referral: { patientId: number | null } }).referral.patientId,
    ).toBe(suggestedPatientId);

    // Admin cannot book before TRIAGED
    const earlyBook = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/book`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ appointmentAt: '2026-07-01T10:00:00Z' });
    expect(earlyBook.status).toBe(409);

    // Coordinator submits for triage -> Rule 2 matches (Cardiology + age > 65) -> AWAITING_TRIAGE
    const submitRes = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/submit-for-triage`)
      .set('Authorization', `Bearer ${coordToken}`);
    expect(submitRes.status).toBe(200);
    expect((submitRes.body as { referral: { state: string } }).referral.state).toBe(
      'AWAITING_TRIAGE',
    );

    // Domain events emitted for submission & assignment
    expect(
      emittedEvents.some((e) => e.type === 'referral.submitted' && e.referralId === referralId),
    ).toBe(true);
    expect(
      emittedEvents.some((e) => e.type === 'referral.assigned' && e.referralId === referralId),
    ).toBe(true);

    // Ineligible clinician (clin3) cannot see in queue, view detail, decide, or access notes
    const clin3Queue = await request(app)
      .get('/api/v1/triage/referrals')
      .set('Authorization', `Bearer ${clin3Token}`);
    expect(clin3Queue.status).toBe(200);
    expect(
      (clin3Queue.body as { data: Array<{ id: number }> }).data.some((r) => r.id === referralId),
    ).toBe(false);

    const clin3Detail = await request(app)
      .get(`/api/v1/referrals/${String(referralId)}`)
      .set('Authorization', `Bearer ${clin3Token}`);
    expect(clin3Detail.status).toBe(403);

    const clin3NoteAttempt = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/triage-notes`)
      .set('Authorization', `Bearer ${clin3Token}`)
      .send({ content: 'Unauthorized note' });
    expect(clin3NoteAttempt.status).toBe(403);

    // Clinician 1 sees referral in triage queue
    const clin1Queue = await request(app)
      .get('/api/v1/triage/referrals')
      .set('Authorization', `Bearer ${clin1Token}`);
    expect(
      (clin1Queue.body as { data: Array<{ id: number }> }).data.some((r) => r.id === referralId),
    ).toBe(true);

    // Triage notes isolation: COORDINATOR strictly forbidden (403); CLINICIAN & ADMIN allowed
    const coordGetNotes = await request(app)
      .get(`/api/v1/referrals/${String(referralId)}/triage-notes`)
      .set('Authorization', `Bearer ${coordToken}`);
    expect(coordGetNotes.status).toBe(403);

    const coordPostNote = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/triage-notes`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ content: 'Coord blocked note' });
    expect(coordPostNote.status).toBe(403);

    const secretNoteText = 'CONFIDENTIAL_CLINICAL_TRIAGE_MEMO_9981';
    const clin1PostNote = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/triage-notes`)
      .set('Authorization', `Bearer ${clin1Token}`)
      .send({ content: secretNoteText });
    expect(clin1PostNote.status).toBe(201);

    const adminGetNotes = await request(app)
      .get(`/api/v1/referrals/${String(referralId)}/triage-notes`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminGetNotes.status).toBe(200);
    expect((adminGetNotes.body as { data: Array<{ content: string }> }).data[0]?.content).toBe(
      secretNoteText,
    );

    // Ensure general payloads NEVER leak triage note text
    const [coordRefDetail, coordTriageDetail, coordHistory, clin1QueueDump] = await Promise.all([
      request(app)
        .get(`/api/v1/referrals/${String(referralId)}`)
        .set('Authorization', `Bearer ${coordToken}`),
      request(app)
        .get(`/api/v1/referrals/${String(referralId)}/triage`)
        .set('Authorization', `Bearer ${coordToken}`),
      request(app)
        .get(`/api/v1/referrals/${String(referralId)}/history`)
        .set('Authorization', `Bearer ${coordToken}`),
      request(app).get('/api/v1/triage/referrals').set('Authorization', `Bearer ${clin1Token}`),
    ]);
    expect(JSON.stringify(coordRefDetail.body)).not.toContain(secretNoteText);
    expect(JSON.stringify(coordTriageDetail.body)).not.toContain(secretNoteText);
    expect(JSON.stringify(coordHistory.body)).not.toContain(secretNoteText);
    expect(JSON.stringify(clin1QueueDump.body)).not.toContain(secretNoteText);

    // Clinician 1 accepts (1 / 2) -> stays AWAITING_TRIAGE
    const accept1 = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/triage-decisions`)
      .set('Authorization', `Bearer ${clin1Token}`)
      .send({ decision: 'ACCEPT' });
    expect(accept1.status).toBe(200);
    expect((accept1.body as { state: string; currentAcceptanceCount: number }).state).toBe(
      'AWAITING_TRIAGE',
    );
    expect((accept1.body as { currentAcceptanceCount: number }).currentAcceptanceCount).toBe(1);

    // Duplicate acceptance by Clinician 1 rejected
    const dupAccept = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/triage-decisions`)
      .set('Authorization', `Bearer ${clin1Token}`)
      .send({ decision: 'ACCEPT' });
    expect(dupAccept.status).toBe(409);

    // Admin reassigns Clinician 2 -> Clinician 3; preserves Clinician 1's prior acceptance!
    const reassignRes = await request(app)
      .patch(`/api/v1/referrals/${String(referralId)}/triage-assignments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fromUserId: clin2Id, toUserId: clin3Id });
    expect(reassignRes.status).toBe(200);
    expect((reassignRes.body as { currentAcceptanceCount: number }).currentAcceptanceCount).toBe(1);

    // Former assignee Clinician 2 can no longer decide after reassignment
    const clin2AfterReassign = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/triage-decisions`)
      .set('Authorization', `Bearer ${clin2Token}`)
      .send({ decision: 'ACCEPT' });
    expect(clin2AfterReassign.status).toBe(403);

    // Clinician 3 now eligible and accepts (2 / 2) -> transitions to TRIAGED
    const accept2 = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/triage-decisions`)
      .set('Authorization', `Bearer ${clin3Token}`)
      .send({ decision: 'ACCEPT' });
    expect(accept2.status).toBe(200);
    expect((accept2.body as { state: string; currentAcceptanceCount: number }).state).toBe(
      'TRIAGED',
    );

    // Clinician cannot book appointment
    const clinBookAttempt = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/book`)
      .set('Authorization', `Bearer ${clin1Token}`)
      .send({ appointmentAt: '2026-07-02T09:00:00Z' });
    expect(clinBookAttempt.status).toBe(403);

    // Coordinator books appointment -> BOOKED
    const book1 = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/book`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ appointmentAt: '2026-07-02T09:00:00Z', appointmentReference: 'APT-100' });
    expect(book1.status).toBe(200);
    expect((book1.body as { referral: { state: string } }).referral.state).toBe('BOOKED');

    // Coordinator rebooks appointment -> stays BOOKED and preserves history
    const rebook = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/book`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ appointmentAt: '2026-07-03T11:30:00Z', appointmentReference: 'APT-200' });
    expect(rebook.status).toBe(200);
    expect((rebook.body as { referral: { state: string } }).referral.state).toBe('BOOKED');

    const bookingsRes = await request(app)
      .get(`/api/v1/referrals/${String(referralId)}/bookings`)
      .set('Authorization', `Bearer ${coordToken}`);
    expect(bookingsRes.status).toBe(200);
    const bookings = (
      bookingsRes.body as {
        data: Array<{ isRebooking: boolean; appointmentReference: string | null }>;
      }
    ).data;
    expect(bookings).toHaveLength(2);
    expect(bookings[0]?.appointmentReference).toBe('APT-200');
    expect(bookings[0]?.isRebooking).toBe(true);
    expect(bookings[1]?.appointmentReference).toBe('APT-100');
    expect(bookings[1]?.isRebooking).toBe(false);

    // Coordinator cannot mark SEEN (403); CLINICIAN cannot mark SEEN without appointmentReference (400)
    const coordSeen = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/seen`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ appointmentReference: 'APT-200' });
    expect(coordSeen.status).toBe(403);

    const missingRefSeen = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/seen`)
      .set('Authorization', `Bearer ${clin1Token}`)
      .send({ appointmentReference: '   ' });
    expect(missingRefSeen.status).toBe(400);

    // Clinician marks SEEN -> final state
    const seenRes = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/seen`)
      .set('Authorization', `Bearer ${clin1Token}`)
      .send({ appointmentReference: 'APT-200-COMPLETE' });
    expect(seenRes.status).toBe(200);
    expect((seenRes.body as { referral: { state: string } }).referral.state).toBe('SEEN');

    // SEEN is final: cannot rebook or resubmit
    const rebookAfterSeen = await request(app)
      .post(`/api/v1/referrals/${String(referralId)}/book`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ appointmentAt: '2026-07-05T10:00:00Z' });
    expect(rebookAfterSeen.status).toBe(409);

    // Cross-org tenant isolation
    const orgBRead = await request(app)
      .get(`/api/v1/referrals/${String(referralId)}`)
      .set('Authorization', `Bearer ${orgBAdminToken}`);
    expect(orgBRead.status).toBe(404);

    // Workflow history contains full immutable audit trail
    const historyRes = await request(app)
      .get(`/api/v1/referrals/${String(referralId)}/history`)
      .set('Authorization', `Bearer ${coordToken}`);
    expect(historyRes.status).toBe(200);
    const actions = (historyRes.body as { data: Array<{ actionType: string }> }).data.map(
      (h) => h.actionType,
    );
    expect(actions).toContain('SUBMITTED_FOR_TRIAGE');
    expect(actions).toContain('TRIAGE_REASSIGNED');
    expect(actions).toContain('TRIAGE_ACCEPTED');
    expect(actions).toContain('BOOKED');
    expect(actions).toContain('REBOOKED');
    expect(actions).toContain('MARKED_SEEN');
  });

  it('enforces ON_HOLD resubmission, submitter self-triage block, AUTO_REJECT finality, and late urgent booking tracking', async () => {
    // 1. AUTO_REJECT rule for Orthopaedics
    const orthoId = await createAndExtractReferral(
      adminToken,
      { fullName: 'Arthur Pendelton', dob: '1988-08-20', mrn: 'WF-MRN-200' },
      { urgency: 'Routine', specialty: 'Orthopaedics', practice: 'Harbour GP' },
    );

    const autoRejectSubmit = await request(app)
      .post(`/api/v1/referrals/${String(orthoId)}/submit-for-triage`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(autoRejectSubmit.status).toBe(200);
    expect((autoRejectSubmit.body as { referral: { state: string } }).referral.state).toBe(
      'REJECTED',
    );
    expect(
      emittedEvents.some((e) => e.type === 'referral.rejected' && e.referralId === orthoId),
    ).toBe(true);

    // REJECTED is final
    const resubmitRejected = await request(app)
      .post(`/api/v1/referrals/${String(orthoId)}/submit-for-triage`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(resubmitRejected.status).toBe(409);

    // 2. Admin submits Neurology referral -> matches Default Policy (ALL_CLINICIANS, 1 acceptance)
    //    Admin cannot triage own submission (403); Clinician 1 puts ON_HOLD -> Coordinator edits & resubmits -> Late booking allowed
    const neuroId = await createAndExtractReferral(
      adminToken,
      { fullName: 'Arthur Pendelton', dob: '1988-08-20', mrn: 'WF-MRN-200' },
      { urgency: 'Urgent', specialty: 'Neurology', practice: 'Harbour GP' },
    );

    const submitNeuro = await request(app)
      .post(`/api/v1/referrals/${String(neuroId)}/submit-for-triage`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(submitNeuro.status).toBe(200);
    expect((submitNeuro.body as { referral: { state: string } }).referral.state).toBe(
      'AWAITING_TRIAGE',
    );

    // Submitter (admin) cannot triage their own submission
    const selfTriageAttempt = await request(app)
      .post(`/api/v1/referrals/${String(neuroId)}/triage-decisions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'ACCEPT' });
    expect(selfTriageAttempt.status).toBe(403);

    // Admin cannot reassign to submitter either
    const reassignToSubmitter = await request(app)
      .patch(`/api/v1/referrals/${String(neuroId)}/triage-assignments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ toUserId: adminUserId });
    expect(reassignToSubmitter.status).toBe(400);

    // ON_HOLD requires mandatory reason
    const holdNoReason = await request(app)
      .post(`/api/v1/referrals/${String(neuroId)}/triage-decisions`)
      .set('Authorization', `Bearer ${clin1Token}`)
      .send({ decision: 'ON_HOLD', reason: '' });
    expect(holdNoReason.status).toBe(400);

    const holdOk = await request(app)
      .post(`/api/v1/referrals/${String(neuroId)}/triage-decisions`)
      .set('Authorization', `Bearer ${clin1Token}`)
      .send({ decision: 'ON_HOLD', reason: 'Need updated MRI report from GP' });
    expect(holdOk.status).toBe(200);
    expect((holdOk.body as { state: string }).state).toBe('ON_HOLD');
    expect(
      emittedEvents.some((e) => e.type === 'referral.on_hold' && e.referralId === neuroId),
    ).toBe(true);

    // Backdate urgentDeadlineAt to simulate overdue deadline & test event + late booking
    const pastDeadline = new Date(Date.now() - 4 * 60 * 60 * 1000);
    await Referral.update({ urgentDeadlineAt: pastDeadline }, { where: { id: neuroId } });
    const overdueRef = await Referral.findByPk(neuroId);
    if (!overdueRef) {
      throw new Error('Expected overdue referral');
    }
    await checkAndPublishOverdueUrgentEvent(orgAId, overdueRef);
    expect(
      emittedEvents.some(
        (e) => e.type === 'referral.urgent_deadline_passed' && e.referralId === neuroId,
      ),
    ).toBe(true);

    // Coordinator updates intake & resubmits from ON_HOLD -> AWAITING_TRIAGE
    const fixPractice = await request(app)
      .patch(`/api/v1/referrals/${String(neuroId)}/extracted-data`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ referringPractice: 'Harbour Specialist GP' });
    expect(fixPractice.status).toBe(200);

    const resubmitNeuro = await request(app)
      .post(`/api/v1/referrals/${String(neuroId)}/submit-for-triage`)
      .set('Authorization', `Bearer ${coordToken}`);
    expect(resubmitNeuro.status).toBe(200);
    expect((resubmitNeuro.body as { referral: { state: string } }).referral.state).toBe(
      'AWAITING_TRIAGE',
    );

    // Coordinator no longer submitted this cycle (coord submitted), so Admin CAN now accept OR Clinician 1 accepts -> TRIAGED
    const acceptNeuro = await request(app)
      .post(`/api/v1/referrals/${String(neuroId)}/triage-decisions`)
      .set('Authorization', `Bearer ${clin1Token}`)
      .send({ decision: 'ACCEPT' });
    expect(acceptNeuro.status).toBe(200);
    expect((acceptNeuro.body as { state: string }).state).toBe('TRIAGED');

    // Force overdue deadline check before booking -> isOverdue: true
    await Referral.update({ urgentDeadlineAt: pastDeadline }, { where: { id: neuroId } });
    const overdueDetail = await request(app)
      .get(`/api/v1/referrals/${String(neuroId)}`)
      .set('Authorization', `Bearer ${coordToken}`);
    expect((overdueDetail.body as { referral: { isOverdue: boolean } }).referral.isOverdue).toBe(
      true,
    );

    // Late booking is NOT blocked, and sets bookedLate = true
    const futureAppointment = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const lateBookRes = await request(app)
      .post(`/api/v1/referrals/${String(neuroId)}/book`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ appointmentAt: futureAppointment, appointmentReference: 'LATE-BOOK-1' });
    expect(lateBookRes.status).toBe(200);
    const bookedRef = (
      lateBookRes.body as { referral: { state: string; bookedLate: boolean; isOverdue: boolean } }
    ).referral;
    expect(bookedRef.state).toBe('BOOKED');
    expect(bookedRef.bookedLate).toBe(true);
    expect(bookedRef.isOverdue).toBe(false);
  });
});
