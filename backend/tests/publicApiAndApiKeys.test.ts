import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { closeDatabase, sequelize } from '../src/database/index.js';
import {
  ApiKey,
  Organisation,
  Patient,
  Referral,
  ReferralBooking,
  ReferralExtraction,
  ReferralWorkflowHistory,
  RefreshToken,
  User,
} from '../src/database/models.js';
import {
  InMemoryApiKeyRateLimitStore,
  setApiKeyRateLimitStore,
} from '../src/modules/apiKeys/rateLimiter.js';
import type { ObjectStorageService } from '../src/services/storage.service.js';
import { hashPassword } from '../src/utils/password.js';

import { buildTextPdfBuffer } from './helpers/pdfSamples.js';

const storedObjects = new Map<string, Buffer>();
const queuedJobs: Array<{ referralId: number; organisationId: number }> = [];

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
      return Promise.reject(new Error('Missing object'));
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
  enqueueExtraction: (payload) => {
    queuedJobs.push(payload);
    return Promise.resolve();
  },
});

async function cleanupOrgData(organisationId: number): Promise<void> {
  await sequelize.query('DELETE FROM audit_logs WHERE organisation_id = :organisationId', {
    replacements: { organisationId },
  });
  await ReferralWorkflowHistory.destroy({ where: { organisationId } });
  await ReferralBooking.destroy({ where: { organisationId } });
  await ReferralExtraction.destroy({ where: { organisationId } });
  await Referral.destroy({ where: { organisationId } });
  await ApiKey.destroy({ where: { organisationId } });
  await Patient.destroy({ where: { organisationId } });
  await RefreshToken.destroy({ where: { organisationId } });
  await User.destroy({ where: { organisationId } });
  await Organisation.destroy({ where: { id: organisationId } });
}

describe('Phase 6 API Keys, Public API, Cursor Pagination, Rate Limiting & OpenAPI', () => {
  let orgAId = 0;
  let orgBId = 0;
  let adminAUserId = 0;
  let adminBUserId = 0;
  let adminAToken = '';
  let coordAToken = '';
  let adminBToken = '';

  const orgASlug = 'test-phase6-pub-a';
  const orgBSlug = 'test-phase6-pub-b';
  const password = 'Phase6Password!123';

  beforeAll(async () => {
    for (const slug of [orgASlug, orgBSlug]) {
      const existing = await Organisation.findOne({ where: { slug } });
      if (existing) {
        await cleanupOrgData(existing.id);
      }
    }

    const [orgA, orgB] = await Promise.all([
      Organisation.create({
        name: 'Public API Org A',
        slug: orgASlug,
        timezone: 'Australia/Sydney',
        urgentDeadlineHours: 48,
        isActive: true,
      }),
      Organisation.create({
        name: 'Public API Org B',
        slug: orgBSlug,
        timezone: 'UTC',
        urgentDeadlineHours: 48,
        isActive: true,
      }),
    ]);
    orgAId = orgA.id;
    orgBId = orgB.id;

    const passwordHash = await hashPassword(password);
    const [adminA, coordA, adminB] = await Promise.all([
      User.create({
        organisationId: orgAId,
        firstName: 'Ada',
        lastName: 'Admin',
        email: 'admin.a.pub6@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgAId,
        firstName: 'Cory',
        lastName: 'Coord',
        email: 'coord.a.pub6@yopmail.com',
        passwordHash,
        role: 'COORDINATOR',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgBId,
        firstName: 'Ben',
        lastName: 'AdminB',
        email: 'admin.b.pub6@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'UTC',
        isActive: true,
      }),
    ]);
    adminAUserId = adminA.id;
    adminBUserId = adminB.id;

    const login = async (slug: string, email: string): Promise<string> => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ organisationSlug: slug, email, password });
      return (res.body as { accessToken: string }).accessToken;
    };

    adminAToken = await login(orgASlug, adminA.email);
    coordAToken = await login(orgASlug, coordA.email);
    adminBToken = await login(orgBSlug, adminB.email);
  });

  beforeEach(() => {
    setApiKeyRateLimitStore(new InMemoryApiKeyRateLimitStore());
  });

  afterAll(async () => {
    setApiKeyRateLimitStore(null);
    for (const id of [orgAId, orgBId]) {
      if (id) {
        await cleanupOrgData(id);
      }
    }
    await closeDatabase();
  });

  it('manages API keys securely, hashes secrets, enforces permissions, and rejects revoked/expired/invalid keys', async () => {
    // Non-admin denied
    const coordDenied = await request(app)
      .post('/api/admin/api-keys')
      .set('Authorization', `Bearer ${coordAToken}`)
      .send({ name: 'Unauth Key', permission: 'READ_ONLY' });
    expect(coordDenied.status).toBe(403);

    // Create READ_ONLY key
    const roRes = await request(app)
      .post('/api/admin/api-keys')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ name: 'Partner Read Key', permission: 'READ_ONLY' });
    expect(roRes.status).toBe(201);
    const roBody = roRes.body as {
      apiKey: { id: number; keyPrefix: string; permission: string };
      plaintextKey: string;
    };
    expect(roBody.plaintextKey.startsWith('hrn_ro_')).toBe(true);
    expect(roBody.apiKey.permission).toBe('READ_ONLY');

    // Database never stores plaintext secret
    const dbKey = await ApiKey.findByPk(roBody.apiKey.id);
    expect(dbKey).not.toBeNull();
    expect(dbKey?.keyHash).not.toBe(roBody.plaintextKey);
    expect(dbKey?.keyHash).toHaveLength(64);

    // Subsequent list/get never expose plaintext key or hash
    const listRes = await request(app)
      .get('/api/admin/api-keys')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(listRes.status).toBe(200);
    const listJson = JSON.stringify(listRes.body);
    expect(listJson).not.toContain(roBody.plaintextKey);
    expect(listJson).not.toContain(dbKey?.keyHash ?? '');

    // Cross-org admin cannot read or revoke Org A's key
    const crossGet = await request(app)
      .get(`/api/admin/api-keys/${String(roBody.apiKey.id)}`)
      .set('Authorization', `Bearer ${adminBToken}`);
    expect(crossGet.status).toBe(404);

    // READ_ONLY key denied write endpoints
    const roUploadDenied = await request(app)
      .post('/api/v1/referrals')
      .set('X-API-Key', roBody.plaintextKey)
      .attach('file', buildTextPdfBuffer(['Patient: Test']), 'test.pdf');
    expect(roUploadDenied.status).toBe(403);

    // READ_ONLY key denied Admin endpoints
    const roAdminDenied = await request(app)
      .get('/api/admin/api-keys')
      .set('Authorization', `Bearer ${roBody.plaintextKey}`);
    expect(roAdminDenied.status).toBe(401);

    // Revoke key and confirm rejection
    const revokeRes = await request(app)
      .post(`/api/admin/api-keys/${String(roBody.apiKey.id)}/revoke`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(revokeRes.status).toBe(200);
    expect(
      (revokeRes.body as { apiKey: { revokedAt: string | null } }).apiKey.revokedAt,
    ).not.toBeNull();

    const revokedUse = await request(app)
      .get('/api/v1/referrals')
      .set('X-API-Key', roBody.plaintextKey);
    expect(revokedUse.status).toBe(401);

    // Invalid key rejected
    const invalidUse = await request(app)
      .get('/api/v1/referrals')
      .set('X-API-Key', 'hrn_ro_12345678_invalidsecretinvalidsecret12345');
    expect(invalidUse.status).toBe(401);

    // Expired key rejected
    const expiredDb = await ApiKey.create({
      organisationId: orgAId,
      name: 'Expired Key',
      keyPrefix: 'hrn_ro_deadbeef',
      keyHash: 'a'.repeat(64),
      permission: 'READ_ONLY',
      createdByUserId: adminAUserId,
      expiresAt: new Date(Date.now() - 60_000),
    });
    expect(expiredDb.id).toBeTruthy();

    // Real expired flow using a valid hash via helper: create future key then expire in DB
    const expCreate = await request(app)
      .post('/api/admin/api-keys')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        name: 'Short Lived Key',
        permission: 'READ_ONLY',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      });
    const expBody = expCreate.body as { apiKey: { id: number }; plaintextKey: string };
    await ApiKey.update(
      { expiresAt: new Date(Date.now() - 10_000) },
      { where: { id: expBody.apiKey.id } },
    );

    const expiredAttempt = await request(app)
      .get('/api/v1/referrals')
      .set('X-API-Key', expBody.plaintextKey);
    expect(expiredAttempt.status).toBe(401);
  });

  it('supports Public API CRUD, PDF validation, idempotency, cursor pagination, seen checks, rate limits, and OpenAPI', async () => {
    const rwRes = await request(app)
      .post('/api/admin/api-keys')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ name: 'Partner Write Key', permission: 'READ_WRITE' });
    const rwKey = (rwRes.body as { apiKey: { id: number }; plaintextKey: string }).plaintextKey;
    const rwKeyId = (rwRes.body as { apiKey: { id: number } }).apiKey.id;

    const orgBKeyRes = await request(app)
      .post('/api/admin/api-keys')
      .set('Authorization', `Bearer ${adminBToken}`)
      .send({ name: 'Org B Key', permission: 'READ_ONLY' });
    const orgBKey = (orgBKeyRes.body as { plaintextKey: string }).plaintextKey;

    // 1. Upload validations (415 non-PDF, 422 malformed PDF, 413 >10MB)
    const nonPdfRes = await request(app)
      .post('/api/v1/referrals')
      .set('X-API-Key', rwKey)
      .attach('file', Buffer.from('hello world'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    expect(nonPdfRes.status).toBe(415);

    const malformedPdfRes = await request(app)
      .post('/api/v1/referrals')
      .set('X-API-Key', rwKey)
      .attach('file', Buffer.from('%PDF-1.4 truncated'), {
        filename: 'broken.pdf',
        contentType: 'application/pdf',
      });
    expect(malformedPdfRes.status).toBe(422);

    const oversizedRes = await request(app)
      .post('/api/v1/referrals')
      .set('X-API-Key', rwKey)
      .attach('file', Buffer.alloc(10 * 1024 * 1024 + 512, 'x'), {
        filename: 'large.pdf',
        contentType: 'application/pdf',
      });
    expect(oversizedRes.status).toBe(413);

    // 2. Valid PDF creation with externalReference idempotency
    const validPdf = buildTextPdfBuffer([
      'Patient: PARTNER, Alice',
      'DOB: 01/02/1980',
      'Specialty: Cardiology',
      'Urgency: Routine',
    ]);

    const createRes = await request(app)
      .post('/api/v1/referrals')
      .set('Authorization', `Bearer ${rwKey}`)
      .field('externalReference', 'PAS-EXT-9001')
      .attach('file', validPdf, { filename: 'alice.pdf', contentType: 'application/pdf' });
    expect(createRes.status).toBe(201);
    const created = createRes.body as { id: number; externalReference: string; status: string };
    expect(created.externalReference).toBe('PAS-EXT-9001');
    expect(created.status).toBe('RECEIVED');

    // Replay same externalReference returns 200 without duplicate
    const replayRes = await request(app)
      .post('/api/v1/referrals')
      .set('X-API-Key', rwKey)
      .field('externalReference', 'PAS-EXT-9001')
      .attach('file', validPdf, { filename: 'alice.pdf', contentType: 'application/pdf' });
    expect(replayRes.status).toBe(200);
    expect((replayRes.body as { id: number }).id).toBe(created.id);

    // Seed two additional referrals across timestamps for cursor pagination & changedSince
    const ref2 = await Referral.create({
      organisationId: orgAId,
      pdfObjectKey: `organisations/${String(orgAId)}/referrals/ext-2/letter.pdf`,
      originalFilename: 'r2.pdf',
      fileSize: 500,
      mimeType: 'application/pdf',
      receivedAt: new Date('2026-12-01T10:00:00Z'),
      state: 'BOOKED',
      bookingStatus: 'BOOKED',
      appointmentAt: new Date('2026-12-10T10:00:00Z'),
      appointmentReference: 'APT-PARTNER-2',
      bookedByUserId: adminAUserId,
      bookedAt: new Date('2026-12-01T12:00:00Z'),
      createdByUserId: adminAUserId,
      updatedByUserId: adminAUserId,
    });
    const ref3 = await Referral.create({
      organisationId: orgAId,
      pdfObjectKey: `organisations/${String(orgAId)}/referrals/ext-3/letter.pdf`,
      originalFilename: 'r3.pdf',
      fileSize: 500,
      mimeType: 'application/pdf',
      receivedAt: new Date('2026-12-02T10:00:00Z'),
      state: 'BOOKED',
      bookingStatus: 'BOOKED',
      appointmentAt: new Date('2026-12-11T10:00:00Z'),
      appointmentReference: 'APT-PARTNER-3',
      bookedByUserId: adminAUserId,
      bookedAt: new Date('2026-12-02T12:00:00Z'),
      createdByUserId: adminAUserId,
      updatedByUserId: adminAUserId,
    });
    await Referral.create({
      organisationId: orgBId,
      pdfObjectKey: `organisations/${String(orgBId)}/referrals/ext-b/letter.pdf`,
      originalFilename: 'rb.pdf',
      fileSize: 500,
      mimeType: 'application/pdf',
      receivedAt: new Date('2026-12-02T10:00:00Z'),
      state: 'BOOKED',
      createdByUserId: adminBUserId,
      updatedByUserId: adminBUserId,
    });

    // Cursor pagination (limit=2 -> page 1 + nextCursor -> page 2, zero duplicates, strictly Org A)
    const p1Res = await request(app).get('/api/v1/referrals?limit=2').set('X-API-Key', rwKey);
    expect(p1Res.status).toBe(200);
    const p1 = p1Res.body as {
      data: Array<{ id: number; pdfObjectKey?: string; triageNotes?: unknown }>;
      pagination: { hasMore: boolean; nextCursor: string | null };
    };
    expect(p1.data).toHaveLength(2);
    expect(p1.pagination.hasMore).toBe(true);
    expect(p1.pagination.nextCursor).toBeTruthy();
    expect(p1.data[0]?.pdfObjectKey).toBeUndefined();
    expect(p1.data[0]?.triageNotes).toBeUndefined();

    const p2Res = await request(app)
      .get(`/api/v1/referrals?limit=2&cursor=${encodeURIComponent(p1.pagination.nextCursor ?? '')}`)
      .set('X-API-Key', rwKey);
    expect(p2Res.status).toBe(200);
    const p2 = p2Res.body as {
      data: Array<{ id: number }>;
      pagination: { hasMore: boolean };
    };
    expect(p2.data).toHaveLength(1);
    expect(p2.pagination.hasMore).toBe(false);

    const combinedIds = [...p1.data, ...p2.data].map((item) => item.id);
    expect(new Set(combinedIds).size).toBe(3);

    // Invalid cursor rejected
    const badCursorRes = await request(app)
      .get('/api/v1/referrals?cursor=not-a-valid-cursor')
      .set('X-API-Key', rwKey);
    expect(badCursorRes.status).toBe(400);

    // Org B key cannot fetch Org A referral or use Org A cursor to read Org A data
    const crossDetail = await request(app)
      .get(`/api/v1/referrals/${String(ref2.id)}`)
      .set('X-API-Key', orgBKey);
    expect(crossDetail.status).toBe(404);

    // Status & changedSince filtering
    const bookedFiltered = await request(app)
      .get('/api/v1/referrals?status=BOOKED&limit=10')
      .set('X-API-Key', rwKey);
    expect(bookedFiltered.status).toBe(200);
    expect((bookedFiltered.body as { data: unknown[] }).data).toHaveLength(2);

    const changedFiltered = await request(app)
      .get(
        `/api/v1/referrals?changedSince=${encodeURIComponent(new Date(Date.now() - 60_000).toISOString())}`,
      )
      .set('X-API-Key', rwKey);
    expect(changedFiltered.status).toBe(200);
    expect((changedFiltered.body as { data: unknown[] }).data).toHaveLength(3);

    // Mark Seen via Public API
    const notBookedSeen = await request(app)
      .post(`/api/v1/referrals/${String(created.id)}/seen`)
      .set('X-API-Key', rwKey)
      .send({ appointmentReference: 'APT-INVALID' });
    expect(notBookedSeen.status).toBe(409);

    const wrongRefSeen = await request(app)
      .post(`/api/v1/referrals/${String(ref3.id)}/seen`)
      .set('X-API-Key', rwKey)
      .send({ appointmentReference: 'WRONG-APT-REF' });
    expect(wrongRefSeen.status).toBe(422);

    const okSeen = await request(app)
      .post(`/api/v1/referrals/${String(ref3.id)}/seen`)
      .set('X-API-Key', rwKey)
      .send({ appointmentReference: 'APT-PARTNER-3', expectedVersion: 1 });
    expect(okSeen.status).toBe(200);
    expect((okSeen.body as { referral: { status: string; version: number } }).referral.status).toBe(
      'SEEN',
    );

    const historyWithKey = await ReferralWorkflowHistory.findOne({
      where: { referralId: ref3.id, actionType: 'MARKED_SEEN' },
    });
    expect(historyWithKey?.actorApiKeyId).toBe(rwKeyId);

    // Rate limiting returning 429
    const exhaustedStore = new InMemoryApiKeyRateLimitStore();
    setApiKeyRateLimitStore({
      consume: async (id) => exhaustedStore.consume(id, 1, 60_000),
    });
    const firstAllowed = await request(app)
      .get(`/api/v1/referrals/${String(ref2.id)}`)
      .set('X-API-Key', rwKey);
    expect(firstAllowed.status).toBe(200);
    expect(firstAllowed.headers['x-ratelimit-limit']).toBe('1');

    const secondLimited = await request(app)
      .get(`/api/v1/referrals/${String(ref2.id)}`)
      .set('X-API-Key', rwKey);
    expect(secondLimited.status).toBe(429);
    expect(secondLimited.headers['retry-after']).toBeDefined();

    // OpenAPI local viewer & JSON/YAML endpoints
    const docsHtml = await request(app).get('/api/docs');
    expect(docsHtml.status).toBe(200);
    expect(docsHtml.text).toContain('Heron Referrals API');

    const openApiJson = await request(app).get('/api/v1/openapi.json');
    expect(openApiJson.status).toBe(200);
    expect((openApiJson.body as { info: { version: string } }).info.version).toBe('0.6.0');
  });
});
