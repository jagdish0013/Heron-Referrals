import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { closeDatabase } from '../src/database/index.js';
import { Organisation, Referral, ReferralExtraction, User } from '../src/database/models.js';
import { processReferralExtraction } from '../src/jobs/pdfExtractionProcessor.js';
import {
  extractReferralFields,
  extractTextFromPdfBuffer,
  PdfExtractionError,
} from '../src/modules/referrals/pdfExtractor.js';
import type { ObjectStorageService } from '../src/services/storage.service.js';
import { hashPassword } from '../src/utils/password.js';

import { buildEmptyPagePdfBuffer, buildTextPdfBuffer } from './helpers/pdfSamples.js';

describe('Local PDF text extraction & background processor', () => {
  it('extracts standard referral fields with bounded confidence scores', async () => {
    const buffer = buildTextPdfBuffer([
      'SPECIALIST REFERRAL LETTER',
      'Patient: Ada Testwell',
      'Date of birth: 1958-03-14',
      'MRN: HR-204811',
      'Referring doctor: Dr Hannah Cole',
      'Practice: Riverside Medical Practice',
      'Letter date: 2026-12-01',
      'Urgency: Urgent',
      'Specialty: Cardiology',
    ]);

    const text = await extractTextFromPdfBuffer(buffer);
    const fields = extractReferralFields(text);

    expect(fields.patientName.value).toBe('Ada Testwell');
    expect(fields.dateOfBirth.value).toBe('1958-03-14');
    expect(fields.mrn.value).toBe('HR-204811');
    expect(fields.referringDoctor.value).toBe('Dr Hannah Cole');
    expect(fields.referringPractice.value).toBe('Riverside Medical Practice');
    expect(fields.letterDate.value).toBe('2026-12-01');
    expect(fields.urgency.value).toBe('Urgent');
    expect(fields.specialty.value).toBe('Cardiology');

    const fieldEntries = Object.values(fields) as Array<{ confidence: number }>;
    for (const field of fieldEntries) {
      expect(field.confidence).toBeGreaterThanOrEqual(0);
      expect(field.confidence).toBeLessThan(1);
    }
  });

  it('recognises alternative labels, surname-first names, date formats, and sentence urgency', async () => {
    const buffer = buildTextPdfBuffer([
      'Name: TESTWELL, Ada',
      'DOB: 14/03/1958',
      'Hospital number: hr-90122',
      'From: Dr Samuel Reid, Harbour Family Health',
      'Date: 14 Mar 2026',
      'Clinical Notes: Experiencing chest pain and palpitations. Please see urgently.',
    ]);

    const text = await extractTextFromPdfBuffer(buffer);
    const fields = extractReferralFields(text);

    expect(fields.patientName.value).toBe('TESTWELL, Ada');
    expect(fields.dateOfBirth.value).toBe('1958-03-14');
    expect(fields.mrn.value).toBe('HR-90122');
    expect(fields.referringDoctor.value).toBe('Dr Samuel Reid');
    expect(fields.referringPractice.value).toBe('Harbour Family Health');
    expect(fields.letterDate.value).toBe('2026-03-14');
    expect(fields.urgency.value).toBe('Urgent');
    expect(fields.urgency.confidence).toBeLessThan(0.85);
    expect(fields.specialty.value).toBe('Cardiology');
    expect(fields.specialty.confidence).toBeLessThan(0.85);
  });

  it('handles missing MRN, missing specialty, and missing patient fields explicitly', async () => {
    const buffer = buildTextPdfBuffer([
      'From: Dr Emily Tran, Southport GP Clinic',
      'Priority: Routine',
    ]);

    const text = await extractTextFromPdfBuffer(buffer);
    const fields = extractReferralFields(text);

    expect(fields.patientName.status).toBe('MISSING');
    expect(fields.patientName.value).toBeNull();
    expect(fields.patientName.confidence).toBe(0);
    expect(fields.mrn.status).toBe('MISSING');
    expect(fields.specialty.status).toBe('MISSING');
    expect(fields.urgency.value).toBe('Routine');
  });

  it('flags conflicting or ambiguous values with lower confidence', async () => {
    const buffer = buildTextPdfBuffer([
      'Patient: Ada Testwell',
      'Name: Jane Doe',
      'DOB: 1958-03-14',
      'Date of birth: 1962-05-01',
      'Urgency: Urgent',
      'Priority: Routine',
    ]);

    const text = await extractTextFromPdfBuffer(buffer);
    const fields = extractReferralFields(text);

    expect(fields.patientName.status).toBe('AMBIGUOUS');
    expect(fields.patientName.confidence).toBeLessThan(0.6);
    expect(fields.dateOfBirth.status).toBe('AMBIGUOUS');
    expect(fields.urgency.status).toBe('AMBIGUOUS');
  });

  it('extracts all fields accurately for the three provided sample referral letter variations', async () => {
    const sample1 = buildTextPdfBuffer([
      'REFERRAL LETTER',
      'From: Dr Lena Marsh, Harbourside Practice',
      'Date: 2026-11-22',
      'Patient: Felix Ombersley',
      'Date of birth: 1971-09-05',
      'MRN: HR-620044',
      'Urgency: Routine',
      'Reason for referral:',
      'Painful, stiff right shoulder for four months, not improving with exercises.',
    ]);
    const fields1 = extractReferralFields(await extractTextFromPdfBuffer(sample1));
    expect(fields1.patientName.value).toBe('Felix Ombersley');
    expect(fields1.dateOfBirth.value).toBe('1971-09-05');
    expect(fields1.mrn.value).toBe('HR-620044');
    expect(fields1.referringPractice.value).toBe('Harbourside Practice');
    expect(fields1.referringDoctor.value).toBe('Dr Lena Marsh');
    expect(fields1.letterDate.value).toBe('2026-11-22');
    expect(fields1.urgency.value).toBe('Routine');
    expect(fields1.specialty.value).toBe('Orthopaedics');

    const sample2 = buildTextPdfBuffer([
      'Kingfisher Medical Group',
      'Dr Owen Tallis',
      '26 Nov 2026',
      'Re: DRAYCOTT, Imogen',
      'DOB: 22/01/1987',
      'Hospital no. HR-731590',
      'Priority: Soon',
      'I would be grateful if you could see this lady with a changing mole on her back.',
    ]);
    const fields2 = extractReferralFields(await extractTextFromPdfBuffer(sample2));
    expect(fields2.patientName.value).toBe('DRAYCOTT, Imogen');
    expect(fields2.dateOfBirth.value).toBe('1987-01-22');
    expect(fields2.mrn.value).toBe('HR-731590');
    expect(fields2.referringPractice.value).toBe('Kingfisher Medical Group');
    expect(fields2.referringDoctor.value).toBe('Dr Owen Tallis');
    expect(fields2.letterDate.value).toBe('2026-11-26');
    expect(fields2.urgency.value).toBe('Soon');
    expect(fields2.specialty.value).toBe('Dermatology');

    const sample3 = buildTextPdfBuffer([
      'REFERRAL LETTER',
      'From: Dr Lena Marsh, Harbourside Practice',
      'Date: 2026-11-29',
      'Patient: Bernard Quayle',
      'Date of birth: 14 Jul 1955',
      'MRN: HR-118932',
      'Urgency: Urgent',
      'Reason for referral:',
      'Sudden weakness of the left hand and slurred speech, now resolved.',
    ]);
    const fields3 = extractReferralFields(await extractTextFromPdfBuffer(sample3));
    expect(fields3.patientName.value).toBe('Bernard Quayle');
    expect(fields3.dateOfBirth.value).toBe('1955-07-14');
    expect(fields3.mrn.value).toBe('HR-118932');
    expect(fields3.referringPractice.value).toBe('Harbourside Practice');
    expect(fields3.referringDoctor.value).toBe('Dr Lena Marsh');
    expect(fields3.letterDate.value).toBe('2026-11-29');
    expect(fields3.urgency.value).toBe('Urgent');
    expect(fields3.specialty.value).toBe('Neurology');
  });

  it('rejects invalid PDFs and PDFs with no extractable text', async () => {
    await expect(extractTextFromPdfBuffer(Buffer.from('not a pdf'))).rejects.toThrow(
      PdfExtractionError,
    );
    await expect(extractTextFromPdfBuffer(buildEmptyPagePdfBuffer())).rejects.toThrow(
      /no extractable text/i,
    );
  });
});

describe('Background PDF extraction processor with database persistence', () => {
  let orgId = 0;
  let userId = 0;
  const orgSlug = 'test-extraction-worker-org';
  const objects = new Map<string, Buffer>();

  const mockStorage: ObjectStorageService = {
    buildReferralPdfObjectKey: (oId) => `organisations/${String(oId)}/referrals/file.pdf`,
    uploadPdf: async (key, buf) => {
      objects.set(key, buf);
      return Promise.resolve();
    },
    downloadPdf: async (key) => {
      const found = objects.get(key);
      if (!found) {
        return Promise.reject(new Error('Not found'));
      }
      return Promise.resolve(found);
    },
    deleteObject: async (key) => {
      objects.delete(key);
      return Promise.resolve();
    },
  };

  beforeAll(async () => {
    const existing = await Organisation.findOne({ where: { slug: orgSlug } });
    if (existing) {
      await ReferralExtraction.destroy({ where: { organisationId: existing.id } });
      await Referral.destroy({ where: { organisationId: existing.id } });
      await User.destroy({ where: { organisationId: existing.id } });
      await existing.destroy();
    }

    const org = await Organisation.create({
      name: 'Extraction Test Clinic',
      slug: orgSlug,
      timezone: 'UTC',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgId = org.id;

    const user = await User.create({
      organisationId: org.id,
      firstName: 'Coord',
      lastName: 'Worker',
      email: 'worker.coord@yopmail.com',
      passwordHash: await hashPassword('Password!123'),
      role: 'COORDINATOR',
      timezone: 'UTC',
      isActive: true,
    });
    userId = user.id;
  });

  afterAll(async () => {
    if (orgId) {
      await ReferralExtraction.destroy({ where: { organisationId: orgId } });
      await Referral.destroy({ where: { organisationId: orgId } });
      await User.destroy({ where: { organisationId: orgId } });
      await Organisation.destroy({ where: { id: orgId } });
    }
    await closeDatabase();
  });

  it('processes valid PDF, skips completed retries, and preserves manual corrections on reprocess', async () => {
    const key = 'test/valid-referral.pdf';
    objects.set(
      key,
      buildTextPdfBuffer([
        'Patient: Clara Vance',
        'DOB: 22/07/1984',
        'Urgency: Soon',
        'Specialty: Neurology',
      ]),
    );

    const referral = await Referral.create({
      organisationId: orgId,
      patientId: null,
      pdfObjectKey: key,
      originalFilename: 'clara.pdf',
      fileSize: 1024,
      mimeType: 'application/pdf',
      receivedAt: new Date(),
      state: 'RECEIVED',
      processingStatus: 'PENDING',
      createdByUserId: userId,
      updatedByUserId: userId,
    });

    await processReferralExtraction(referral.id, orgId, { storageService: mockStorage });

    const completed = await Referral.findByPk(referral.id, {
      include: [{ model: ReferralExtraction, as: 'extraction' }],
    });
    expect(completed?.processingStatus).toBe('COMPLETED');
    expect(completed?.state).toBe('RECEIVED');
    expect(completed?.processingAttempts).toBe(1);
    expect(completed?.extraction?.extractedFields.patientName.value).toBe('Clara Vance');

    await completed?.extraction?.update({
      manualCorrections: { patientName: 'Clara Vance-Corrected' },
      correctedByUserId: userId,
      correctedAt: new Date(),
    });

    await processReferralExtraction(referral.id, orgId, { storageService: mockStorage });
    const afterIdempotentSkip = await Referral.findByPk(referral.id);
    expect(afterIdempotentSkip?.processingAttempts).toBe(1);

    await processReferralExtraction(referral.id, orgId, {
      storageService: mockStorage,
      forceReprocess: true,
    });
    const afterForce = await Referral.findByPk(referral.id, {
      include: [{ model: ReferralExtraction, as: 'extraction' }],
    });
    expect(afterForce?.extraction?.manualCorrections?.patientName).toBe('Clara Vance-Corrected');
  });

  it('records FAILED status and sanitized error for empty-text PDFs', async () => {
    const key = 'test/empty-referral.pdf';
    objects.set(key, buildEmptyPagePdfBuffer());

    const referral = await Referral.create({
      organisationId: orgId,
      patientId: null,
      pdfObjectKey: key,
      originalFilename: 'scan.pdf',
      fileSize: 512,
      mimeType: 'application/pdf',
      receivedAt: new Date(),
      state: 'RECEIVED',
      processingStatus: 'PENDING',
      createdByUserId: userId,
      updatedByUserId: userId,
    });

    await expect(
      processReferralExtraction(referral.id, orgId, { storageService: mockStorage }),
    ).rejects.toThrow();

    const failed = await Referral.findByPk(referral.id);
    expect(failed?.processingStatus).toBe('FAILED');
    expect(failed?.processingError).toMatch(/no extractable text/i);
    expect(failed?.state).toBe('RECEIVED');
  });
});
