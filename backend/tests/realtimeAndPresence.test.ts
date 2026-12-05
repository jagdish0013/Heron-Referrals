import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { io as createClientSocket, type Socket as ClientSocket } from 'socket.io-client';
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
  User,
} from '../src/database/models.js';
import type {
  PresenceViewer,
  RealtimePresencePayload,
  RealtimeReferralEventPayload,
  SocketJoinAck,
} from '../src/realtime/realtime.types.js';
import { createSocketServer, type RealtimeServerHandle } from '../src/realtime/socketServer.js';
import { hashPassword } from '../src/utils/password.js';

function connectClient(baseUrl: string, token: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const client = createClientSocket(baseUrl, {
      path: '/api/v1/socket.io',
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    client.once('connect', () => {
      resolve(client);
    });
    client.once('connect_error', (err) => {
      client.disconnect();
      reject(err);
    });
  });
}

describe('Phase 5 Real-Time Socket.IO Updates & Redis/Room Presence', () => {
  let orgAId = 0;
  let orgBId = 0;
  let baseUrl = '';
  let httpServer: HttpServer | null = null;
  let realtimeHandle: RealtimeServerHandle | null = null;

  let adminAToken = '';
  let coordAToken = '';
  let clinEligibleToken = '';
  let clinIneligibleToken = '';
  let orgBAdminToken = '';
  let referralId = 0;

  const app = createApp();

  beforeAll(async () => {
    const suffix = String(Date.now());
    const [orgA, orgB] = await Promise.all([
      Organisation.create({
        name: 'Realtime Clinic A',
        slug: `phase5-rt-a-${suffix}`,
        timezone: 'Australia/Sydney',
        urgentDeadlineHours: 48,
        isActive: true,
      }),
      Organisation.create({
        name: 'Realtime Clinic B',
        slug: `phase5-rt-b-${suffix}`,
        timezone: 'UTC',
        urgentDeadlineHours: 48,
        isActive: true,
      }),
    ]);
    orgAId = orgA.id;
    orgBId = orgB.id;

    const passwordHash = await hashPassword('RealtimePass!2026');
    const [adminA, coordA, clinEligible, , orgBAdmin] = await Promise.all([
      User.create({
        organisationId: orgA.id,
        firstName: 'Ada',
        lastName: 'Admin',
        email: 'admin.rt@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgA.id,
        firstName: 'Cara',
        lastName: 'Coord',
        email: 'coord.rt@yopmail.com',
        passwordHash,
        role: 'COORDINATOR',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgA.id,
        firstName: 'Dr',
        lastName: 'Eligible',
        email: 'clin-ok.rt@yopmail.com',
        passwordHash,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgA.id,
        firstName: 'Dr',
        lastName: 'Other',
        email: 'clin-no.rt@yopmail.com',
        passwordHash,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
        isActive: true,
      }),
      User.create({
        organisationId: orgB.id,
        firstName: 'Bob',
        lastName: 'OtherOrg',
        email: 'admin.rtb@yopmail.com',
        passwordHash,
        role: 'ADMIN',
        timezone: 'UTC',
        isActive: true,
      }),
    ]);

    const patient = await Patient.create({
      organisationId: orgA.id,
      fullName: 'Realtime Patient',
      normalizedFullName: 'realtime patient',
      dateOfBirth: '1970-06-06',
      mrn: 'RT-100',
      createdByUserId: adminA.id,
      updatedByUserId: adminA.id,
    });

    const referral = await Referral.create({
      organisationId: orgA.id,
      patientId: patient.id,
      pdfObjectKey: `org/${String(orgA.id)}/rt.pdf`,
      originalFilename: 'rt.pdf',
      fileSize: 1024,
      mimeType: 'application/pdf',
      receivedAt: new Date(),
      state: 'AWAITING_TRIAGE',
      processingStatus: 'COMPLETED',
      urgency: 'Urgent',
      specialty: 'Cardiology',
      referringPractice: 'Harbour Clinic',
      currentTriageCycle: 1,
      requiredAcceptanceCount: 1,
      currentAcceptanceCount: 0,
      submittedByUserId: coordA.id,
      submittedAt: new Date(),
      createdByUserId: coordA.id,
      updatedByUserId: coordA.id,
    });
    referralId = referral.id;

    await TriageAssignment.create({
      referralId: referral.id,
      organisationId: orgA.id,
      triageCycle: 1,
      userId: clinEligible.id,
      status: 'PENDING',
      assignedByUserId: coordA.id,
    });

    httpServer = createServer(app);
    realtimeHandle = await createSocketServer(httpServer, { enableRedis: false });
    await new Promise<void>((resolve) => {
      httpServer?.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${String(addr.port)}`;

    const logins = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'admin.rt@yopmail.com',
        password: 'RealtimePass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'coord.rt@yopmail.com',
        password: 'RealtimePass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'clin-ok.rt@yopmail.com',
        password: 'RealtimePass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'clin-no.rt@yopmail.com',
        password: 'RealtimePass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgB.slug,
        email: 'admin.rtb@yopmail.com',
        password: 'RealtimePass!2026',
      }),
    ]);

    adminAToken = (logins[0].body as { accessToken: string }).accessToken;
    coordAToken = (logins[1].body as { accessToken: string }).accessToken;
    clinEligibleToken = (logins[2].body as { accessToken: string }).accessToken;
    clinIneligibleToken = (logins[3].body as { accessToken: string }).accessToken;
    orgBAdminToken = (logins[4].body as { accessToken: string }).accessToken;
    expect(orgBAdmin.id).toBeTruthy();
  });

  afterAll(async () => {
    if (realtimeHandle) {
      await realtimeHandle.close();
    }
    if (httpServer) {
      await new Promise<void>((resolve) => {
        httpServer?.close(() => {
          resolve();
        });
      });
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
      await RefreshToken.destroy({ where: { organisationId: oid } });
      await User.destroy({ where: { organisationId: oid } });
      await Organisation.destroy({ where: { id: oid } });
    }
    await closeDatabase();
  });

  it('rejects unauthenticated sockets and blocks unauthorised referral room joins', async () => {
    await expect(connectClient(baseUrl, '')).rejects.toThrow();
    await expect(connectClient(baseUrl, 'invalid.jwt.token')).rejects.toThrow();

    const [ineligibleClin, orgBAdmin] = await Promise.all([
      connectClient(baseUrl, clinIneligibleToken),
      connectClient(baseUrl, orgBAdminToken),
    ]);

    try {
      const clinAck = await new Promise<SocketJoinAck>((resolve) => {
        ineligibleClin.emit('referral:join', referralId, resolve);
      });
      expect(clinAck.ok).toBe(false);

      const orgBAck = await new Promise<SocketJoinAck>((resolve) => {
        orgBAdmin.emit('referral:join', referralId, resolve);
      });
      expect(orgBAck.ok).toBe(false);

      const presenceCrossOrg = await request(app)
        .get(`/api/v1/referrals/${String(referralId)}/presence`)
        .set('Authorization', `Bearer ${orgBAdminToken}`);
      expect(presenceCrossOrg.status).toBe(404);
    } finally {
      ineligibleClin.disconnect();
      orgBAdmin.disconnect();
    }
  });

  it('tracks org-scoped presence cleanly across join, disconnect, and sanitized post-commit events', async () => {
    const [coordSocket, clinSocket, orgBSocket, ineligibleSocket] = await Promise.all([
      connectClient(baseUrl, coordAToken),
      connectClient(baseUrl, clinEligibleToken),
      connectClient(baseUrl, orgBAdminToken),
      connectClient(baseUrl, clinIneligibleToken),
    ]);

    const coordEvents: RealtimeReferralEventPayload[] = [];
    const clinEvents: RealtimeReferralEventPayload[] = [];
    const orgBEvents: RealtimeReferralEventPayload[] = [];
    const ineligibleEvents: RealtimeReferralEventPayload[] = [];
    const presenceUpdates: RealtimePresencePayload[] = [];

    coordSocket.on('referral:event', (payload: RealtimeReferralEventPayload) => {
      coordEvents.push(payload);
    });
    clinSocket.on('referral:event', (payload: RealtimeReferralEventPayload) => {
      clinEvents.push(payload);
    });
    orgBSocket.on('referral:event', (payload: RealtimeReferralEventPayload) => {
      orgBEvents.push(payload);
    });
    ineligibleSocket.on('referral:event', (payload: RealtimeReferralEventPayload) => {
      ineligibleEvents.push(payload);
    });
    coordSocket.on('presence:updated', (payload: RealtimePresencePayload) => {
      presenceUpdates.push(payload);
    });

    try {
      // Join room as coordinator and eligible clinician
      const joinCoord = await new Promise<SocketJoinAck>((resolve) => {
        coordSocket.emit('referral:join', referralId, resolve);
      });
      expect(joinCoord.ok).toBe(true);
      expect(joinCoord.viewers?.map((v) => v.role)).toEqual(['COORDINATOR']);

      const joinClin = await new Promise<SocketJoinAck>((resolve) => {
        clinSocket.emit('referral:join', referralId, resolve);
      });
      expect(joinClin.ok).toBe(true);
      expect(joinClin.viewers).toHaveLength(2);

      // REST presence check matches
      const restPresence = await request(app)
        .get(`/api/v1/referrals/${String(referralId)}/presence`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(restPresence.status).toBe(200);
      expect((restPresence.body as { viewers: PresenceViewer[] }).viewers).toHaveLength(2);

      // Create a private triage note — coordinator must NEVER receive triage note content
      const secretNote = 'SENSITIVE_REALTIME_NOTE_8842';
      const noteRes = await request(app)
        .post(`/api/v1/referrals/${String(referralId)}/triage-notes`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ content: secretNote });
      expect(noteRes.status).toBe(201);

      // Clinician accepts -> transitions to TRIAGED -> triggers post-commit realtime events
      const decisionRes = await request(app)
        .post(`/api/v1/referrals/${String(referralId)}/triage-decisions`)
        .set('Authorization', `Bearer ${clinEligibleToken}`)
        .send({ decision: 'ACCEPT' });
      expect(decisionRes.status).toBe(200);

      // Coordinator books appointment -> triggers referral.booked
      const bookRes = await request(app)
        .post(`/api/v1/referrals/${String(referralId)}/book`)
        .set('Authorization', `Bearer ${coordAToken}`)
        .send({ appointmentAt: new Date(Date.now() + 86400000).toISOString() });
      expect(bookRes.status).toBe(200);

      await new Promise((resolve) => setTimeout(resolve, 150));

      expect(coordEvents.some((e) => e.state === 'TRIAGED' && e.referralId === referralId)).toBe(
        true,
      );
      expect(
        coordEvents.some((e) => e.eventType === 'referral.booked' && e.referralId === referralId),
      ).toBe(true);
      expect(clinEvents.some((e) => e.eventType === 'referral.booked')).toBe(true);

      // Cross-tenant and ineligible clinician sockets NEVER receive Org A referral events
      expect(orgBEvents).toHaveLength(0);
      expect(ineligibleEvents).toHaveLength(0);

      // Triage notes NEVER appear in any socket payload
      expect(JSON.stringify(coordEvents)).not.toContain(secretNote);
      expect(JSON.stringify(clinEvents)).not.toContain(secretNote);

      // Disconnecting clinician cleans up presence and notifies coordinator
      const countBeforeDisconnect = presenceUpdates.length;
      clinSocket.disconnect();

      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(presenceUpdates.length).toBeGreaterThan(countBeforeDisconnect);

      const afterDisconnectPresence = await request(app)
        .get(`/api/v1/referrals/${String(referralId)}/presence`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect((afterDisconnectPresence.body as { viewers: PresenceViewer[] }).viewers).toHaveLength(
        1,
      );
      expect((afterDisconnectPresence.body as { viewers: PresenceViewer[] }).viewers[0]?.role).toBe(
        'COORDINATOR',
      );
    } finally {
      coordSocket.disconnect();
      clinSocket.disconnect();
      orgBSocket.disconnect();
      ineligibleSocket.disconnect();
    }
  });
});
