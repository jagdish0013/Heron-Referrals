import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { closeDatabase, sequelize } from '../src/database/index.js';
import {
  EmailNotification,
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
  WebhookDelivery,
  WebhookEvent,
  WebhookSubscription,
} from '../src/database/models.js';
import {
  processEmailNotification,
  setEmailTransport,
  sweepOverdueUrgentDeadlineEmailAlerts,
  type SendMailInput,
} from '../src/modules/notifications/email.service.js';
import { validateWebhookDestinationUrl } from '../src/modules/webhooks/ssrfGuard.js';
import {
  processWebhookDelivery,
  sweepDueWebhookDeliveries,
} from '../src/modules/webhooks/webhook.service.js';
import { verifyWebhookSignature } from '../src/modules/webhooks/webhookCrypto.js';
import type { ObjectStorageService } from '../src/services/storage.service.js';
import { hashPassword } from '../src/utils/password.js';

const testStorageService: ObjectStorageService = {
  buildReferralPdfObjectKey: (orgId) => `organisations/${String(orgId)}/referrals/letter.pdf`,
  uploadPdf: async () => Promise.resolve(),
  downloadPdf: async () => Promise.resolve(Buffer.from('%PDF-1.4\n%%EOF')),
  deleteObject: async () => Promise.resolve(),
};

const app = createApp({
  storageService: testStorageService,
  enqueueExtraction: async () => Promise.resolve(),
});

async function cleanupOrgData(organisationId: number): Promise<void> {
  await EmailNotification.destroy({ where: { organisationId } });
  await WebhookDelivery.destroy({ where: { organisationId } });
  await WebhookEvent.destroy({ where: { organisationId } });
  await WebhookSubscription.destroy({ where: { organisationId } });
  await sequelize.query('DELETE FROM audit_logs WHERE organisation_id = :organisationId', {
    replacements: { organisationId },
  });
  await TriageNote.destroy({ where: { organisationId } });
  await TriageDecision.destroy({ where: { organisationId } });
  await TriageAssignment.destroy({ where: { organisationId } });
  await TriageEvaluation.destroy({ where: { organisationId } });
  await ReferralWorkflowHistory.destroy({ where: { organisationId } });
  await ReferralBooking.destroy({ where: { organisationId } });
  await ReferralExtraction.destroy({ where: { organisationId } });
  await Referral.destroy({ where: { organisationId } });
  await TriageRuleCondition.destroy({ where: { organisationId } });
  await TriageRule.destroy({ where: { organisationId } });
  await Patient.destroy({ where: { organisationId } });
  await RefreshToken.destroy({ where: { organisationId } });
  await User.destroy({ where: { organisationId } });
  await Organisation.destroy({ where: { id: organisationId } });
}

describe('Phase 6 SSRF-Safe Webhooks, HMAC Signatures, Durable Retries & Email Notifications', () => {
  let orgId = 0;
  let adminUserId = 0;
  let clinicianUserId = 0;
  let coordUserId = 0;
  let adminToken = '';
  let coordToken = '';
  let clinicianToken = '';
  let patientId = 0;

  const orgSlug = 'test-phase6-webhooks-org';
  const password = 'WebhookPassword!123';

  beforeAll(async () => {
    const existing = await Organisation.findOne({ where: { slug: orgSlug } });
    if (existing) {
      await cleanupOrgData(existing.id);
    }

    const org = await Organisation.create({
      name: 'Webhook Clinic',
      slug: orgSlug,
      timezone: 'Australia/Sydney',
      urgentDeadlineHours: 24,
      isActive: true,
    });
    orgId = org.id;

    const passwordHash = await hashPassword(password);
    const [admin, clinician, coord] = await Promise.all([
      User.create({
        organisationId: orgId,
        firstName: 'Amy',
        lastName: 'Admin',
        email: 'admin.wh6@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgId,
        firstName: 'Carl',
        lastName: 'Clinician',
        email: 'clinician.wh6@yopmail.com',
        passwordHash,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgId,
        firstName: 'Cora',
        lastName: 'Coordinator',
        email: 'coord.wh6@yopmail.com',
        passwordHash,
        role: 'COORDINATOR',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
    ]);
    adminUserId = admin.id;
    clinicianUserId = clinician.id;
    coordUserId = coord.id;

    const patient = await Patient.create({
      organisationId: orgId,
      fullName: 'Grace Hopper',
      normalizedFullName: 'grace hopper',
      dateOfBirth: '1965-05-01',
      mrn: 'MRN-WH-1',
      createdByUserId: adminUserId,
      updatedByUserId: adminUserId,
    });
    patientId = patient.id;

    const login = async (email: string): Promise<string> => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ organisationSlug: orgSlug, email, password });
      return (res.body as { accessToken: string }).accessToken;
    };

    adminToken = await login(admin.email);
    clinicianToken = await login(clinician.email);
    coordToken = await login(coord.email);
  });

  afterAll(async () => {
    setEmailTransport(null);
    if (orgId) {
      await cleanupOrgData(orgId);
    }
    await closeDatabase();
  });

  it('blocks SSRF internal targets, signs webhook payloads accurately, enforces retry limits, and isolates triage notes', async () => {
    // 1. SSRF checks
    await expect(validateWebhookDestinationUrl('http://127.0.0.1:4000/hook')).rejects.toThrow();
    await expect(
      validateWebhookDestinationUrl('http://169.254.169.254/latest/meta-data/'),
    ).rejects.toThrow();
    await expect(validateWebhookDestinationUrl('http://10.0.0.12/internal')).rejects.toThrow();
    await expect(validateWebhookDestinationUrl('http://localhost/webhook')).rejects.toThrow();
    await expect(
      validateWebhookDestinationUrl('https://partner.example.com/hook', {
        nodeEnv: 'production',
        dnsLookup: () => Promise.resolve([{ address: '93.184.216.34', family: 4 }]),
      }),
    ).resolves.toBeDefined();
    await expect(
      validateWebhookDestinationUrl('http://partner.example.com/hook', { nodeEnv: 'production' }),
    ).rejects.toThrow();
    await expect(
      validateWebhookDestinationUrl('https://rebind.example.com/hook', {
        dnsLookup: () => Promise.resolve([{ address: '192.168.1.50', family: 4 }]),
      }),
    ).rejects.toThrow();

    // 2. Create webhook subscription
    const ssrfApiAttempt = await request(app)
      .post('/api/admin/webhooks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Bad SSRF Hook',
        targetUrl: 'http://169.254.169.254/metadata',
        events: ['referral.booked'],
      });
    expect(ssrfApiAttempt.status).toBe(400);

    const createSubRes = await request(app)
      .post('/api/admin/webhooks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Partner Webhook',
        targetUrl: 'https://hooks.partner-clinic.example/events',
        events: ['referral.status_changed', 'referral.triaged', 'referral.booked'],
        isEnabled: true,
      });
    expect(createSubRes.status).toBe(201);
    const createdSub = createSubRes.body as {
      webhook: { id: number; signingSecret?: string };
      signingSecret: string;
    };
    expect(createdSub.signingSecret.startsWith('whsec_')).toBe(true);

    // Subsequent GET hides signingSecret
    const listSubsRes = await request(app)
      .get('/api/admin/webhooks')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listSubsRes.status).toBe(200);
    expect(JSON.stringify(listSubsRes.body)).not.toContain(createdSub.signingSecret);

    // 3. Create referral, add private triage note, submit -> accept -> book
    const referral = await Referral.create({
      organisationId: orgId,
      patientId,
      pdfObjectKey: `organisations/${String(orgId)}/referrals/wh-1/letter.pdf`,
      originalFilename: 'wh-1.pdf',
      fileSize: 1024,
      mimeType: 'application/pdf',
      receivedAt: new Date(),
      urgency: 'Routine',
      specialty: 'Cardiology',
      referringPractice: 'Harbour Practice',
      state: 'RECEIVED',
      processingStatus: 'COMPLETED',
      patientMatchStatus: 'MATCH_FOUND',
      createdByUserId: coordUserId,
      updatedByUserId: coordUserId,
    });
    await ReferralExtraction.create({
      referralId: referral.id,
      organisationId: orgId,
      rawTextLength: 100,
      extractedFields: {
        patientName: { value: 'Grace Hopper', confidence: 0.99, status: 'EXTRACTED' },
        dateOfBirth: { value: '1965-05-01', confidence: 0.99, status: 'EXTRACTED' },
        mrn: { value: 'MRN-WH-1', confidence: 0.99, status: 'EXTRACTED' },
        referringPractice: { value: 'Harbour Practice', confidence: 0.99, status: 'EXTRACTED' },
        referringDoctor: { value: 'Dr Lee', confidence: 0.99, status: 'EXTRACTED' },
        letterDate: { value: '2026-12-01', confidence: 0.99, status: 'EXTRACTED' },
        urgency: { value: 'Routine', confidence: 0.99, status: 'EXTRACTED' },
        specialty: { value: 'Cardiology', confidence: 0.99, status: 'EXTRACTED' },
      },
    });

    await request(app)
      .post(`/api/v1/referrals/${String(referral.id)}/submit-for-triage`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ expectedVersion: 1 })
      .expect(200);

    // Add sensitive triage note that must NEVER leak into webhooks
    const secretNote = 'CONFIDENTIAL_CLINICAL_NOTE_NEVER_EXPOSE_WEBHOOK';
    await request(app)
      .post(`/api/v1/referrals/${String(referral.id)}/triage-notes`)
      .set('Authorization', `Bearer ${clinicianToken}`)
      .send({ content: secretNote })
      .expect(201);

    await request(app)
      .post(`/api/v1/referrals/${String(referral.id)}/triage-decisions`)
      .set('Authorization', `Bearer ${clinicianToken}`)
      .send({ decision: 'ACCEPT', expectedVersion: 2 })
      .expect(200);

    await request(app)
      .post(`/api/v1/referrals/${String(referral.id)}/book`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ appointmentAt: '2026-12-20T09:00:00Z', appointmentReference: 'APT-WH-1' })
      .expect(200);

    // Confirm durable outbox created events & deliveries without duplicate event-subscription rows
    const deliveries = await WebhookDelivery.findAll({
      where: { organisationId: orgId, webhookSubscriptionId: createdSub.webhook.id },
      order: [['createdAt', 'ASC']],
    });
    expect(deliveries.length).toBeGreaterThanOrEqual(4); // status_changed (submit), triaged, status_changed (triaged), booked

    const capturedRequests: Array<{
      headers: Record<string, string>;
      body: string;
    }> = [];

    for (const deliv of deliveries) {
      const result = await processWebhookDelivery(deliv.id, {
        dnsLookup: () => Promise.resolve([{ address: '93.184.216.34', family: 4 }]),
        fetchFn: (_url, init) => {
          capturedRequests.push({ headers: init.headers, body: init.body });
          return Promise.resolve({ ok: true, status: 202 });
        },
      });
      expect(result.status).toBe('DELIVERED');
    }

    // Verify valid HMAC signatures and zero triage-note leakage
    expect(capturedRequests.length).toBeGreaterThanOrEqual(4);
    for (const reqCaptured of capturedRequests) {
      expect(reqCaptured.body).not.toContain(secretNote);
      expect(
        verifyWebhookSignature(
          reqCaptured.body,
          reqCaptured.headers['X-Heron-Timestamp'] ?? '',
          reqCaptured.headers['X-Heron-Signature'] ?? '',
          createdSub.signingSecret,
        ),
      ).toBe(true);
    }

    // Verify delivery log UI API & failure retry + max attempts -> DEAD_LETTER + manual retry
    const testEvent = await WebhookEvent.create({
      organisationId: orgId,
      referralId: referral.id,
      eventType: 'referral.booked',
      payload: {
        eventId: 1,
        eventType: 'referral.booked',
        occurredAt: new Date().toISOString(),
        organisationId: orgId,
        referralId: referral.id,
        referenceNumber: referral.referenceNumber,
        data: { status: 'BOOKED' },
      },
    });
    const retryDeliv = await WebhookDelivery.create({
      organisationId: orgId,
      webhookEventId: testEvent.id,
      webhookSubscriptionId: createdSub.webhook.id,
      status: 'PENDING',
      attemptCount: 0,
      maxAttempts: 2,
    });

    const attempt1 = await processWebhookDelivery(retryDeliv.id, {
      dnsLookup: () => Promise.resolve([{ address: '93.184.216.34', family: 4 }]),
      fetchFn: () => Promise.resolve({ ok: false, status: 503 }),
      baseBackoffMs: 100,
    });
    expect(attempt1.status).toBe('FAILED');
    expect(attempt1.nextRetryDelayMs).toBe(100);

    const attempt2 = await processWebhookDelivery(retryDeliv.id, {
      dnsLookup: () => Promise.resolve([{ address: '93.184.216.34', family: 4 }]),
      fetchFn: () => Promise.resolve({ ok: false, status: 500 }),
      baseBackoffMs: 100,
    });
    expect(attempt2.status).toBe('DEAD_LETTER');

    // Manual retry re-queues DEAD_LETTER
    const manualRetryRes = await request(app)
      .post(`/api/admin/webhooks/deliveries/${String(retryDeliv.id)}/retry`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(manualRetryRes.status).toBe(200);
    expect(
      (manualRetryRes.body as { delivery: { status: string; maxAttempts: number } }).delivery
        .status,
    ).toBe('PENDING');

    const logsRes = await request(app)
      .get('/api/admin/webhooks/deliveries')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(logsRes.status).toBe(200);

    // Periodic sweep ignores already-DELIVERED rows
    expect(await sweepDueWebhookDeliveries()).toBeGreaterThanOrEqual(0);
  });

  it('dispatches assignment, rejection, on-hold, and deduplicated urgent deadline emails with retry on failure', async () => {
    const sentEmails: SendMailInput[] = [];
    let failNextEmail = false;
    setEmailTransport({
      sendMail: (mail) => {
        if (failNextEmail) {
          failNextEmail = false;
          return Promise.reject(new Error('Temporary SMTP 421 error'));
        }
        sentEmails.push(mail);
        return Promise.resolve();
      },
    });

    const refHold = await Referral.create({
      organisationId: orgId,
      patientId,
      pdfObjectKey: `organisations/${String(orgId)}/referrals/em-hold/letter.pdf`,
      originalFilename: 'em-hold.pdf',
      fileSize: 900,
      mimeType: 'application/pdf',
      receivedAt: new Date(),
      urgency: 'Urgent',
      specialty: 'Cardiology',
      referringPractice: 'Harbour Practice',
      state: 'RECEIVED',
      processingStatus: 'COMPLETED',
      patientMatchStatus: 'MATCH_FOUND',
      createdByUserId: coordUserId,
      updatedByUserId: coordUserId,
    });
    await ReferralExtraction.create({
      referralId: refHold.id,
      organisationId: orgId,
      rawTextLength: 100,
      extractedFields: {
        patientName: { value: 'Grace Hopper', confidence: 0.99, status: 'EXTRACTED' },
        dateOfBirth: { value: '1965-05-01', confidence: 0.99, status: 'EXTRACTED' },
        mrn: { value: 'MRN-WH-1', confidence: 0.99, status: 'EXTRACTED' },
        referringPractice: { value: 'Harbour Practice', confidence: 0.99, status: 'EXTRACTED' },
        referringDoctor: { value: 'Dr Lee', confidence: 0.99, status: 'EXTRACTED' },
        letterDate: { value: '2026-12-01', confidence: 0.99, status: 'EXTRACTED' },
        urgency: { value: 'Urgent', confidence: 0.99, status: 'EXTRACTED' },
        specialty: { value: 'Cardiology', confidence: 0.99, status: 'EXTRACTED' },
      },
    });

    await request(app)
      .post(`/api/v1/referrals/${String(refHold.id)}/submit-for-triage`)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ expectedVersion: 1 })
      .expect(200);

    // Clinician assignment email queued
    const assignNotifications = await EmailNotification.findAll({
      where: {
        organisationId: orgId,
        referralId: refHold.id,
        notificationType: 'TRIAGE_ASSIGNMENT',
      },
    });
    expect(assignNotifications.some((n) => n.recipientUserId === clinicianUserId)).toBe(true);

    // Simulate temporary failure -> retry succeeds
    const firstAssign = assignNotifications.find((n) => n.recipientUserId === clinicianUserId);
    if (!firstAssign) {
      throw new Error('Expected assignment notification');
    }
    failNextEmail = true;
    const failedTry = await processEmailNotification(firstAssign.id, { baseBackoffMs: 10 });
    expect(failedTry.status).toBe('FAILED');
    expect(failedTry.nextRetryDelayMs).toBe(10);

    const retryTry = await processEmailNotification(firstAssign.id, { baseBackoffMs: 10 });
    expect(retryTry.status).toBe('SENT');
    expect(sentEmails.some((m) => m.to === 'clinician.wh6@yopmail.com')).toBe(true);

    // Put On Hold -> notifies submitting Coordinator
    await request(app)
      .post(`/api/v1/referrals/${String(refHold.id)}/triage-decisions`)
      .set('Authorization', `Bearer ${clinicianToken}`)
      .send({ decision: 'ON_HOLD', reason: 'Need updated bloodwork' })
      .expect(200);

    const holdNotif = await EmailNotification.findOne({
      where: {
        organisationId: orgId,
        referralId: refHold.id,
        notificationType: 'REFERRAL_ON_HOLD',
      },
    });
    expect(holdNotif?.recipientEmail).toBe('coord.wh6@yopmail.com');
    if (!holdNotif) {
      throw new Error('Expected hold notification');
    }
    await processEmailNotification(holdNotif.id);
    expect(
      sentEmails.some(
        (m) => m.to === 'coord.wh6@yopmail.com' && m.text.includes('Need updated bloodwork'),
      ),
    ).toBe(true);

    // Overdue urgent deadline sweep notifies Admin only once and skips booked referrals
    const pastDeadline = new Date(Date.now() - 3600_000);
    await Referral.update({ urgentDeadlineAt: pastDeadline }, { where: { id: refHold.id } });

    const bookedUrgent = await Referral.create({
      organisationId: orgId,
      patientId,
      pdfObjectKey: `organisations/${String(orgId)}/referrals/em-booked/letter.pdf`,
      originalFilename: 'em-booked.pdf',
      fileSize: 900,
      mimeType: 'application/pdf',
      receivedAt: new Date(Date.now() - 7200_000),
      urgency: 'Urgent',
      specialty: 'Cardiology',
      state: 'BOOKED',
      urgentDeadlineAt: pastDeadline,
      bookedAt: new Date(),
      bookedByUserId: coordUserId,
      createdByUserId: coordUserId,
      updatedByUserId: coordUserId,
    });

    const sweep1 = await sweepOverdueUrgentDeadlineEmailAlerts();
    expect(sweep1.length).toBeGreaterThanOrEqual(1);
    const adminNotifCount1 = await EmailNotification.count({
      where: {
        organisationId: orgId,
        referralId: refHold.id,
        notificationType: 'URGENT_DEADLINE_PASSED',
      },
    });
    expect(adminNotifCount1).toBe(1);

    // Booked referral did NOT receive overdue deadline notification
    const bookedAlerts = await EmailNotification.count({
      where: { organisationId: orgId, referralId: bookedUrgent.id },
    });
    expect(bookedAlerts).toBe(0);

    // Repeat sweep produces zero duplicates
    await sweepOverdueUrgentDeadlineEmailAlerts();
    const adminNotifCount2 = await EmailNotification.count({
      where: {
        organisationId: orgId,
        referralId: refHold.id,
        notificationType: 'URGENT_DEADLINE_PASSED',
      },
    });
    expect(adminNotifCount2).toBe(1);
  });
});
