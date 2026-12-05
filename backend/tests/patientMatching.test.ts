import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { closeDatabase } from '../src/database/index.js';
import { Organisation, Patient, User } from '../src/database/models.js';
import { evaluatePatientMatch } from '../src/modules/patients/patientMatching.js';
import { normalizePatientName } from '../src/modules/patients/patientNormalization.js';
import type { ExtractedReferralFields } from '../src/modules/referrals/referral.types.js';
import { hashPassword } from '../src/utils/password.js';

function makeExtracted(overrides: Partial<ExtractedReferralFields> = {}): ExtractedReferralFields {
  const missing = { value: null, confidence: 0, status: 'MISSING' as const };
  return {
    patientName: missing,
    dateOfBirth: missing,
    mrn: missing,
    referringPractice: missing,
    referringDoctor: missing,
    letterDate: missing,
    urgency: missing,
    specialty: missing,
    ...overrides,
  };
}

describe('Patient name normalization and deterministic matching', () => {
  let orgAId = 0;
  let orgBId = 0;
  let adaId = 0;
  let dup1Id = 0;
  let dup2Id = 0;

  const orgASlug = 'test-matching-org-a';
  const orgBSlug = 'test-matching-org-b';

  beforeAll(async () => {
    for (const slug of [orgASlug, orgBSlug]) {
      const existing = await Organisation.findOne({ where: { slug } });
      if (existing) {
        await Patient.destroy({ where: { organisationId: existing.id } });
        await User.destroy({ where: { organisationId: existing.id } });
        await existing.destroy();
      }
    }

    const orgA = await Organisation.create({
      name: 'Matching Org A',
      slug: orgASlug,
      timezone: 'UTC',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgAId = orgA.id;

    const orgB = await Organisation.create({
      name: 'Matching Org B',
      slug: orgBSlug,
      timezone: 'UTC',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgBId = orgB.id;

    const userA = await User.create({
      organisationId: orgA.id,
      firstName: 'Match',
      lastName: 'User',
      email: 'match.a@yopmail.com',
      passwordHash: await hashPassword('Password!123'),
      role: 'COORDINATOR',
      timezone: 'UTC',
      isActive: true,
    });

    const userB = await User.create({
      organisationId: orgB.id,
      firstName: 'Match',
      lastName: 'UserB',
      email: 'match.b@yopmail.com',
      passwordHash: await hashPassword('Password!123'),
      role: 'COORDINATOR',
      timezone: 'UTC',
      isActive: true,
    });

    const ada = await Patient.create({
      organisationId: orgA.id,
      fullName: 'Ada Testwell',
      normalizedFullName: normalizePatientName('Ada Testwell'),
      dateOfBirth: '1958-03-14',
      mrn: 'HR-204811',
      createdByUserId: userA.id,
      updatedByUserId: userA.id,
    });
    adaId = ada.id;

    const dup1 = await Patient.create({
      organisationId: orgA.id,
      fullName: 'John Smith',
      normalizedFullName: normalizePatientName('John Smith'),
      dateOfBirth: '1970-01-01',
      mrn: null,
      createdByUserId: userA.id,
      updatedByUserId: userA.id,
    });
    dup1Id = dup1.id;

    const dup2 = await Patient.create({
      organisationId: orgA.id,
      fullName: 'SMITH, John',
      normalizedFullName: normalizePatientName('SMITH, John'),
      dateOfBirth: '1970-01-01',
      mrn: null,
      createdByUserId: userA.id,
      updatedByUserId: userA.id,
    });
    dup2Id = dup2.id;

    await Patient.create({
      organisationId: orgB.id,
      fullName: 'Org B Patient',
      normalizedFullName: normalizePatientName('Org B Patient'),
      dateOfBirth: '1990-02-02',
      mrn: 'ORGB-999',
      createdByUserId: userB.id,
      updatedByUserId: userB.id,
    });
  });

  afterAll(async () => {
    for (const id of [orgAId, orgBId]) {
      if (id) {
        await Patient.destroy({ where: { organisationId: id } });
        await User.destroy({ where: { organisationId: id } });
        await Organisation.destroy({ where: { id } });
      }
    }
    await closeDatabase();
  });

  it('normalizes casing, extra spaces, surname-first commas, and punctuation', () => {
    expect(normalizePatientName('Ada Testwell')).toBe('ada testwell');
    expect(normalizePatientName('  ADA   TESTWELL ')).toBe('ada testwell');
    expect(normalizePatientName('TESTWELL, Ada')).toBe('ada testwell');
    expect(normalizePatientName("O'Connor, Liam.")).toBe('liam oconnor');
  });

  it('matches by MRN first within organisation and never across organisations', async () => {
    const match = await evaluatePatientMatch(
      orgAId,
      makeExtracted({
        mrn: { value: 'hr-204811', confidence: 0.96, status: 'EXTRACTED' },
        patientName: { value: 'Different Name', confidence: 0.9, status: 'EXTRACTED' },
      }),
    );

    expect(match.status).toBe('MATCH_FOUND');
    expect(match.reason).toBe('MRN');
    expect(match.suggestedPatientIds).toEqual([adaId]);

    const crossOrgMrn = await evaluatePatientMatch(
      orgAId,
      makeExtracted({
        mrn: { value: 'ORGB-999', confidence: 0.96, status: 'EXTRACTED' },
      }),
    );
    expect(crossOrgMrn.status).toBe('NO_MATCH_FOUND');
    expect(crossOrgMrn.suggestedPatientIds).toEqual([]);
  });

  it('matches by normalized name and DOB when MRN is absent', async () => {
    const match = await evaluatePatientMatch(
      orgAId,
      makeExtracted({
        patientName: { value: 'TESTWELL,  Ada', confidence: 0.93, status: 'EXTRACTED' },
        dateOfBirth: { value: '1958-03-14', confidence: 0.95, status: 'EXTRACTED' },
      }),
    );

    expect(match.status).toBe('MATCH_FOUND');
    expect(match.reason).toBe('NAME_AND_DOB');
    expect(match.suggestedPatientIds).toEqual([adaId]);
  });

  it('returns MATCH_REQUIRES_CONFIRMATION for low-confidence or ambiguous matches', async () => {
    const match = await evaluatePatientMatch(
      orgAId,
      makeExtracted({
        patientName: { value: 'TESTWELL, Ada', confidence: 0.5, status: 'AMBIGUOUS' },
        dateOfBirth: { value: '1958-03-14', confidence: 0.95, status: 'EXTRACTED' },
      }),
    );

    expect(match.status).toBe('MATCH_REQUIRES_CONFIRMATION');
    expect(match.suggestedPatientIds).toEqual([adaId]);
  });

  it('returns MULTIPLE_MATCHES when multiple patients share normalized name and DOB', async () => {
    const match = await evaluatePatientMatch(
      orgAId,
      makeExtracted({
        patientName: { value: 'John Smith', confidence: 0.95, status: 'EXTRACTED' },
        dateOfBirth: { value: '1970-01-01', confidence: 0.95, status: 'EXTRACTED' },
      }),
    );

    expect(match.status).toBe('MULTIPLE_MATCHES');
    expect(match.reason).toBe('NAME_AND_DOB');
    expect(match.suggestedPatientIds).toEqual([dup1Id, dup2Id]);
  });
});
