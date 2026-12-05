import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { closeDatabase } from '../src/database/index.js';
import {
  Organisation,
  Patient,
  Referral,
  ReferralExtraction,
  RefreshToken,
  User,
} from '../src/database/models.js';
import { processReferralExtraction } from '../src/jobs/pdfExtractionProcessor.js';
import type { ObjectStorageService } from '../src/services/storage.service.js';
import { hashPassword } from '../src/utils/password.js';

import { buildTextPdfBuffer } from './helpers/pdfSamples.js';

interface UploadBody {
  id: number;
  state: string;
  processingStatus: string;
  receivedAt: string;
  originalFilename: string;
  fileSize: number;
}

interface ReferralDetailBody {
  referral: {
    id: number;
    state: string;
    processingStatus: string;
    patientId: number | null;
    patient: { id: number; fullName: string } | null;
    patientMatchStatus: string | null;
    suggestedPatients: Array<{ id: number; fullName: string }>;
    extraction: {
      extractedFields: {
        patientName: { value: string | null; confidence: number };
        urgency: { value: string | null; confidence: number };
      };
      manualCorrections: {
        patientName?: string;
        urgency?: string;
      } | null;
    } | null;
  };
}

const storedObjects = new Map<string, Buffer>();
let failNextUpload = false;

const testStorageService: ObjectStorageService = {
  buildReferralPdfObjectKey: (orgId) =>
    `organisations/${String(orgId)}/referrals/letter-${String(storedObjects.size)}.pdf`,
  uploadPdf: async (key, buffer) => {
    if (failNextUpload) {
      failNextUpload = false;
      return Promise.reject(new Error('Simulated storage outage'));
    }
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

const queuedJobs: Array<{ referralId: number; organisationId: number }> = [];

const app = createApp({
  storageService: testStorageService,
  enqueueExtraction: async (payload) => {
    queuedJobs.push(payload);
    return Promise.resolve();
  },
});

describe('Referrals Intake, PDF Upload, Extraction Review & Matching APIs', () => {
  let orgAId = 0;
  let orgBId = 0;
  let orgACoordToken = '';
  let orgAClinicianToken = '';
  let orgBCoordToken = '';
  let existingPatientAId = 0;
  let existingPatientBId = 0;

  const orgASlug = 'test-referrals-org-a';
  const orgBSlug = 'test-referrals-org-b';
  const password = 'ReferralsPassword!123';

  beforeAll(async () => {
    for (const slug of [orgASlug, orgBSlug]) {
      const existing = await Organisation.findOne({ where: { slug } });
      if (existing) {
        await ReferralExtraction.destroy({ where: { organisationId: existing.id } });
        await Referral.destroy({ where: { organisationId: existing.id } });
        await Patient.destroy({ where: { organisationId: existing.id } });
        await RefreshToken.destroy({ where: { organisationId: existing.id } });
        await User.destroy({ where: { organisationId: existing.id } });
        await existing.destroy();
      }
    }

    const orgA = await Organisation.create({
      name: 'Referrals Org A',
      slug: orgASlug,
      timezone: 'Australia/Sydney',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgAId = orgA.id;

    const orgB = await Organisation.create({
      name: 'Referrals Org B',
      slug: orgBSlug,
      timezone: 'Australia/Melbourne',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgBId = orgB.id;

    const passwordHash = await hashPassword(password);
    const coordA = await User.create({
      organisationId: orgA.id,
      firstName: 'Coord',
      lastName: 'A',
      email: 'coord.a.ref@yopmail.com',
      passwordHash,
      role: 'COORDINATOR',
      timezone: 'UTC',
      isActive: true,
    });
    await User.create({
      organisationId: orgA.id,
      firstName: 'Clinician',
      lastName: 'A',
      email: 'clinician.a.ref@yopmail.com',
      passwordHash,
      role: 'CLINICIAN',
      timezone: 'UTC',
      isActive: true,
    });
    const coordB = await User.create({
      organisationId: orgB.id,
      firstName: 'Coord',
      lastName: 'B',
      email: 'coord.b.ref@yopmail.com',
      passwordHash,
      role: 'COORDINATOR',
      timezone: 'UTC',
      isActive: true,
    });

    const patientA = await Patient.create({
      organisationId: orgA.id,
      fullName: 'Ada Testwell',
      normalizedFullName: 'ada testwell',
      dateOfBirth: '1958-03-14',
      mrn: 'HR-204811',
      createdByUserId: coordA.id,
      updatedByUserId: coordA.id,
    });
    existingPatientAId = patientA.id;

    const patientB = await Patient.create({
      organisationId: orgB.id,
      fullName: 'OrgB Patient',
      normalizedFullName: 'orgb patient',
      dateOfBirth: '1975-05-05',
      mrn: 'HR-999999',
      createdByUserId: coordB.id,
      updatedByUserId: coordB.id,
    });
    existingPatientBId = patientB.id;

    const login = async (organisationSlug: string, email: string): Promise<string> => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ organisationSlug, email, password });
      return (res.body as { accessToken: string }).accessToken;
    };

    orgACoordToken = await login(orgASlug, 'coord.a.ref@yopmail.com');
    orgAClinicianToken = await login(orgASlug, 'clinician.a.ref@yopmail.com');
    orgBCoordToken = await login(orgBSlug, 'coord.b.ref@yopmail.com');
  });

  afterAll(async () => {
    for (const id of [orgAId, orgBId]) {
      if (id) {
        await ReferralExtraction.destroy({ where: { organisationId: id } });
        await Referral.destroy({ where: { organisationId: id } });
        await Patient.destroy({ where: { organisationId: id } });
        await RefreshToken.destroy({ where: { organisationId: id } });
        await User.destroy({ where: { organisationId: id } });
        await Organisation.destroy({ where: { id } });
      }
    }
    await closeDatabase();
  });

  it('rejects non-PDF, invalid PDF, oversized PDF, and Clinician uploads', async () => {
    const clinicianAttempt = await request(app)
      .post('/api/v1/referrals')
      .set('Authorization', `Bearer ${orgAClinicianToken}`)
      .attach('file', buildTextPdfBuffer(['Patient: Test']), 'letter.pdf');
    expect(clinicianAttempt.status).toBe(403);

    const nonPdf = await request(app)
      .post('/api/v1/referrals')
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .attach('file', Buffer.from('plain text masquerading as pdf'), 'fake.pdf');
    expect(nonPdf.status).toBe(400);

    const truncatedPdf = await request(app)
      .post('/api/v1/referrals')
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .attach('file', Buffer.from('%PDF-1.4 truncated'), 'broken.pdf');
    expect(truncatedPdf.status).toBe(400);

    const oversizedBuffer = Buffer.alloc(10 * 1024 * 1024 + 128, 'a');
    const oversized = await request(app)
      .post('/api/v1/referrals')
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .attach('file', oversizedBuffer, 'huge.pdf');
    expect(oversized.status).toBe(400);
  });

  it('handles storage outage safely without creating an orphan referral', async () => {
    failNextUpload = true;
    const countBefore = await Referral.count({ where: { organisationId: orgAId } });

    const res = await request(app)
      .post('/api/v1/referrals')
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .attach('file', buildTextPdfBuffer(['Patient: Failure Test']), 'storage-fail.pdf');

    expect(res.status).toBe(500);
    const countAfter = await Referral.count({ where: { organisationId: orgAId } });
    expect(countAfter).toBe(countBefore);
  });

  it('uploads PDF, supports idempotency, extracts fields, allows manual correction, confirms patient, and enforces tenant isolation', async () => {
    const pdfBuffer = buildTextPdfBuffer([
      'Patient: TESTWELL, Ada',
      'DOB: 14/03/1958',
      'MRN: HR-204811',
      'From: Dr Hannah Cole, Riverside Medical Practice',
      'Date: 2026-12-01',
      'Urgency: Urgent',
      'Specialty: Cardiology',
    ]);

    const uploadRes = await request(app)
      .post('/api/v1/referrals')
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .set('Idempotency-Key', 'upload-key-1')
      .attach('file', pdfBuffer, 'ada-referral.pdf');

    expect(uploadRes.status).toBe(201);
    const uploaded = uploadRes.body as UploadBody;
    expect(uploaded.state).toBe('RECEIVED');
    expect(uploaded.processingStatus).toBe('PENDING');
    expect(queuedJobs.some((job) => job.referralId === uploaded.id)).toBe(true);

    const replayRes = await request(app)
      .post('/api/v1/referrals')
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .set('Idempotency-Key', 'upload-key-1')
      .attach('file', pdfBuffer, 'ada-referral.pdf');
    expect(replayRes.status).toBe(200);
    expect((replayRes.body as UploadBody).id).toBe(uploaded.id);

    await processReferralExtraction(uploaded.id, orgAId, { storageService: testStorageService });

    const statusRes = await request(app)
      .get(`/api/v1/referrals/${String(uploaded.id)}/processing-status`)
      .set('Authorization', `Bearer ${orgACoordToken}`);
    expect(statusRes.status).toBe(200);
    expect((statusRes.body as { processingStatus: string }).processingStatus).toBe('COMPLETED');

    const letterRes = await request(app)
      .get(`/api/v1/referrals/${String(uploaded.id)}/letter`)
      .set('Authorization', `Bearer ${orgACoordToken}`);
    expect(letterRes.status).toBe(200);
    expect(letterRes.headers['content-type']).toContain('application/pdf');

    const correctionRes = await request(app)
      .patch(`/api/v1/referrals/${String(uploaded.id)}/extracted-data`)
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .send({ patientName: 'Ada Testwell', urgency: 'Soon' });
    expect(correctionRes.status).toBe(200);
    const correctedDetail = correctionRes.body as ReferralDetailBody;
    expect(correctedDetail.referral.extraction?.extractedFields.urgency.value).toBe('Urgent');
    expect(correctedDetail.referral.extraction?.manualCorrections?.urgency).toBe('Soon');

    const matchRes = await request(app)
      .get(`/api/v1/referrals/${String(uploaded.id)}/patient-match`)
      .set('Authorization', `Bearer ${orgACoordToken}`);
    expect(matchRes.status).toBe(200);
    expect((matchRes.body as { matchStatus: string }).matchStatus).toBe('MATCH_FOUND');

    const confirmRes = await request(app)
      .post(`/api/v1/referrals/${String(uploaded.id)}/confirm-patient`)
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .send({ patientId: existingPatientAId });
    expect(confirmRes.status).toBe(200);
    expect((confirmRes.body as ReferralDetailBody).referral.patientId).toBe(existingPatientAId);

    const crossTenantDetail = await request(app)
      .get(`/api/v1/referrals/${String(uploaded.id)}`)
      .set('Authorization', `Bearer ${orgBCoordToken}`);
    expect(crossTenantDetail.status).toBe(404);

    const crossTenantLetter = await request(app)
      .get(`/api/v1/referrals/${String(uploaded.id)}/letter`)
      .set('Authorization', `Bearer ${orgBCoordToken}`);
    expect(crossTenantLetter.status).toBe(404);

    const crossPatientLink = await request(app)
      .post(`/api/v1/referrals/${String(uploaded.id)}/select-patient`)
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .send({ patientId: existingPatientBId });
    expect(crossPatientLink.status).toBe(404);
  });

  it('accepts a valid PDF close to 10 MB and supports create-patient during matching', async () => {
    const nearLimitPdf = buildTextPdfBuffer(
      ['Patient: Fresh Person', 'DOB: 1991-04-12', 'Urgency: Routine'],
      9 * 1024 * 1024,
    );

    const uploadRes = await request(app)
      .post('/api/v1/referrals')
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .attach('file', nearLimitPdf, 'large-valid.pdf');

    expect(uploadRes.status).toBe(201);
    const createdId = (uploadRes.body as UploadBody).id;

    const createAndLink = await request(app)
      .post(`/api/v1/referrals/${String(createdId)}/create-patient`)
      .set('Authorization', `Bearer ${orgACoordToken}`)
      .send({
        fullName: 'Fresh Person',
        dateOfBirth: '1991-04-12',
        mrn: 'HR-NEW-91',
      });
    expect(createAndLink.status).toBe(201);
    expect((createAndLink.body as ReferralDetailBody).referral.patient?.fullName).toBe(
      'Fresh Person',
    );
  });
});
