import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { AppError } from '../src/common/errors.js';
import { parseSafeDbInteger } from '../src/common/identifiers.js';
import { closeDatabase } from '../src/database/index.js';
import {
  ApiKey,
  Organisation,
  Patient,
  Referral,
  RefreshToken,
  TriageAssignment,
  TriageRule,
  User,
} from '../src/database/models.js';
import { runLargeSeed } from '../src/scripts/seedLarge.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp();

describe('Phase 8 Sequential BIGINT IDs, Validation, Tenant Isolation & Bulk Seeder', () => {
  let orgId = 0;
  let adminToken = '';

  const orgSlug = `phase8-seq-id-${String(Date.now())}`;
  const adminEmail = 'admin.phase8@yopmail.com';
  const clinicianEmail = 'clinician.phase8@yopmail.com';
  const password = 'Phase8Password!2026';

  beforeAll(async () => {
    const org = await Organisation.create({
      name: 'Phase 8 Verification Clinic',
      slug: orgSlug,
      timezone: 'Australia/Sydney',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgId = org.id;

    const passwordHash = await hashPassword(password);
    const [admin, clinician] = await Promise.all([
      User.create({
        organisationId: org.id,
        firstName: 'Phase8',
        lastName: 'Admin',
        email: adminEmail,
        passwordHash,
        role: 'ADMIN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: org.id,
        firstName: 'Phase8',
        lastName: 'Clinician',
        email: clinicianEmail,
        passwordHash,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
    ]);

    await Patient.create({
      organisationId: org.id,
      fullName: 'Phase8 Patient',
      normalizedFullName: 'phase8 patient',
      dateOfBirth: '1980-05-15',
      mrn: 'P8-1001',
      createdByUserId: admin.id,
      updatedByUserId: admin.id,
    });

    await TriageRule.create({
      organisationId: org.id,
      name: 'Phase8 Default Rule',
      description: 'Test rule for Phase 8 bulk seed',
      isEnabled: true,
      isArchived: false,
      sortOrder: 0,
      conditionCombinator: 'AND',
      outcomeType: 'REQUIRE_ACCEPTANCES',
      requiredAcceptanceCount: 1,
      approverGroup: 'ALL_CLINICIANS',
      namedUserIds: null,
      priority: 'NORMAL',
      autoRejectReason: null,
      createdByUserId: admin.id,
      updatedByUserId: admin.id,
    });

    expect(clinician.id).toBeGreaterThan(0);

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      organisationSlug: orgSlug,
      email: adminEmail,
      password,
    });
    expect(loginRes.status).toBe(200);
    adminToken = (loginRes.body as { accessToken: string }).accessToken;
  });

  afterAll(async () => {
    if (orgId) {
      await TriageAssignment.destroy({ where: { organisationId: orgId } });
      await Referral.destroy({ where: { organisationId: orgId } });
      await TriageRule.destroy({ where: { organisationId: orgId } });
      await ApiKey.destroy({ where: { organisationId: orgId } });
      await Patient.destroy({ where: { organisationId: orgId } });
      await RefreshToken.destroy({ where: { organisationId: orgId } });
      await User.destroy({ where: { organisationId: orgId } });
      await Organisation.destroy({ where: { id: orgId } });
    }
    await closeDatabase();
  });

  it('enforces safe integer bounds cleanly in parseSafeDbInteger', () => {
    expect(parseSafeDbInteger(1, 'id')).toBe(1);
    expect(parseSafeDbInteger('42', 'id')).toBe(42);
    expect(parseSafeDbInteger(String(Number.MAX_SAFE_INTEGER), 'id')).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => parseSafeDbInteger('9007199254740992', 'id')).toThrow(AppError);
    expect(() => parseSafeDbInteger('0', 'id')).toThrow(AppError);
    expect(() => parseSafeDbInteger('-5', 'id')).toThrow(AppError);
    expect(() => parseSafeDbInteger('not-an-id', 'id')).toThrow(AppError);
  });

  it('returns numeric sequential IDs from API responses and rejects malformed/overflow path params with 400', async () => {
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(meRes.status).toBe(200);
    const meUser = (meRes.body as { user: { id: unknown; organisationId: unknown } }).user;
    expect(typeof meUser.id).toBe('number');
    expect(Number.isSafeInteger(meUser.id)).toBe(true);
    expect(typeof meUser.organisationId).toBe('number');

    const badParams = [
      'abc',
      '0',
      '-1',
      '1.5',
      '99999999999999999999',
      '11111111-1111-4111-8111-111111111111',
    ];
    for (const badId of badParams) {
      const [refRes, patRes, keyRes] = await Promise.all([
        request(app).get(`/api/v1/referrals/${badId}`).set('Authorization', `Bearer ${adminToken}`),
        request(app).get(`/api/v1/patients/${badId}`).set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .get(`/api/admin/api-keys/${badId}`)
          .set('Authorization', `Bearer ${adminToken}`),
      ]);
      expect(refRes.status).toBe(400);
      expect(patRes.status).toBe(400);
      expect(keyRes.status).toBe(400);
    }
  });

  it('runs bulk large seeder cleanly with sequential BIGINT identity and FK linkage', async () => {
    const result = await runLargeSeed({
      organisationSlug: orgSlug,
      totalRecords: 21,
      batchSize: 100,
    });
    expect(result.organisationId).toBe(orgId);
    expect(result.insertedReferrals).toBe(21);
    expect(result.insertedAssignments).toBeGreaterThan(0);

    const sampleRefs = await Referral.findAll({
      where: { organisationId: orgId },
      order: [['id', 'ASC']],
      limit: 5,
    });
    expect(sampleRefs.length).toBe(5);
    const first = sampleRefs[0];
    const second = sampleRefs[1];
    expect(first && typeof first.id === 'number').toBe(true);
    expect(second && first && second.id).toBeGreaterThan(first?.id ?? 0);
  });
});
