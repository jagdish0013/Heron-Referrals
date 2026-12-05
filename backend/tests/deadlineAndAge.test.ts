import { DateTime } from 'luxon';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { closeDatabase } from '../src/database/index.js';
import {
  Organisation,
  Patient,
  Referral,
  ReferralExtraction,
  ReferralWorkflowHistory,
  RefreshToken,
  User,
} from '../src/database/models.js';
import {
  calculateBusinessDeadline,
  calculateBusinessHoursElapsed,
  isUrgentReferralOverdue,
} from '../src/services/deadline.service.js';
import { calculatePatientAgeOnDate } from '../src/utils/ageCalculation.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp();

describe('Patient Age & Urgent Business-Hour Deadline Calculations', () => {
  let orgId = 0;
  let adminToken = '';
  let urgentOpenReferralId = 0;
  let urgentBookedReferralId = 0;
  let routineReferralId = 0;

  beforeAll(async () => {
    const slug = `phase4-deadline-${String(Date.now())}`;
    const org = await Organisation.create({
      name: 'Deadline Test Clinic',
      slug,
      timezone: 'Australia/Sydney',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgId = org.id;

    const passwordHash = await hashPassword('DeadlineTest!2026');
    const admin = await User.create({
      organisationId: org.id,
      firstName: 'Ada',
      lastName: 'Min',
      email: 'admin.deadline@yopmail.com',
      passwordHash,
      role: 'ADMIN',
      timezone: 'Australia/Sydney',
      isActive: true,
    });

    const patient = await Patient.create({
      organisationId: org.id,
      fullName: 'Grace Hopper',
      normalizedFullName: 'grace hopper',
      dateOfBirth: '1950-12-09',
      mrn: 'MRN-DL-1',
      createdByUserId: admin.id,
      updatedByUserId: admin.id,
    });

    const receivedAt = DateTime.fromISO('2026-06-08T09:00:00', {
      zone: 'Australia/Sydney',
    }).toJSDate();
    const initialDeadline = calculateBusinessDeadline(receivedAt, 48, 'Australia/Sydney');

    const openUrgent = await Referral.create({
      organisationId: org.id,
      patientId: patient.id,
      createdByUserId: admin.id,
      updatedByUserId: admin.id,
      state: 'AWAITING_TRIAGE',
      processingStatus: 'COMPLETED',
      originalFilename: 'urgent-open.pdf',
      pdfObjectKey: `org/${String(org.id)}/open.pdf`,
      mimeType: 'application/pdf',
      fileSize: 1024,
      receivedAt,
      urgentDeadlineHours: 48,
      urgentDeadlineAt: initialDeadline,
      urgentDeadlineTimezone: 'Australia/Sydney',
    });
    urgentOpenReferralId = openUrgent.id;

    await ReferralExtraction.create({
      referralId: openUrgent.id,
      organisationId: org.id,
      extractedFields: {
        patientName: { value: 'Grace Hopper', confidence: 0.95, status: 'EXTRACTED' },
        dateOfBirth: { value: '1950-12-09', confidence: 0.95, status: 'EXTRACTED' },
        mrn: { value: 'MRN-DL-1', confidence: 0.95, status: 'EXTRACTED' },
        referringPractice: { value: 'Harbour Clinic', confidence: 0.9, status: 'EXTRACTED' },
        referringDoctor: { value: 'Dr Lee', confidence: 0.9, status: 'EXTRACTED' },
        letterDate: { value: '2026-06-08', confidence: 0.9, status: 'EXTRACTED' },
        urgency: { value: 'Urgent', confidence: 0.95, status: 'EXTRACTED' },
        specialty: { value: 'Cardiology', confidence: 0.95, status: 'EXTRACTED' },
      },
      manualCorrections: null,
    });

    const bookedUrgent = await Referral.create({
      organisationId: org.id,
      patientId: patient.id,
      createdByUserId: admin.id,
      updatedByUserId: admin.id,
      state: 'BOOKED',
      processingStatus: 'COMPLETED',
      originalFilename: 'urgent-booked.pdf',
      pdfObjectKey: `org/${String(org.id)}/booked.pdf`,
      mimeType: 'application/pdf',
      fileSize: 1024,
      receivedAt,
      urgentDeadlineHours: 48,
      urgentDeadlineAt: initialDeadline,
      urgentDeadlineTimezone: 'Australia/Sydney',
      bookedAt: receivedAt,
      bookedLate: false,
    });
    urgentBookedReferralId = bookedUrgent.id;

    await ReferralExtraction.create({
      referralId: bookedUrgent.id,
      organisationId: org.id,
      extractedFields: {
        patientName: { value: 'Grace Hopper', confidence: 0.95, status: 'EXTRACTED' },
        dateOfBirth: { value: '1950-12-09', confidence: 0.95, status: 'EXTRACTED' },
        mrn: { value: 'MRN-DL-1', confidence: 0.95, status: 'EXTRACTED' },
        referringPractice: { value: 'Harbour Clinic', confidence: 0.9, status: 'EXTRACTED' },
        referringDoctor: { value: 'Dr Lee', confidence: 0.9, status: 'EXTRACTED' },
        letterDate: { value: '2026-06-08', confidence: 0.9, status: 'EXTRACTED' },
        urgency: { value: 'Urgent', confidence: 0.95, status: 'EXTRACTED' },
        specialty: { value: 'Cardiology', confidence: 0.95, status: 'EXTRACTED' },
      },
      manualCorrections: null,
    });

    const routineRef = await Referral.create({
      organisationId: org.id,
      patientId: patient.id,
      createdByUserId: admin.id,
      updatedByUserId: admin.id,
      state: 'RECEIVED',
      processingStatus: 'COMPLETED',
      originalFilename: 'routine.pdf',
      pdfObjectKey: `org/${String(org.id)}/routine.pdf`,
      mimeType: 'application/pdf',
      fileSize: 1024,
      receivedAt,
      urgentDeadlineHours: null,
      urgentDeadlineAt: null,
      urgentDeadlineTimezone: null,
    });
    routineReferralId = routineRef.id;

    await ReferralExtraction.create({
      referralId: routineRef.id,
      organisationId: org.id,
      extractedFields: {
        patientName: { value: 'Grace Hopper', confidence: 0.95, status: 'EXTRACTED' },
        dateOfBirth: { value: '1950-12-09', confidence: 0.95, status: 'EXTRACTED' },
        mrn: { value: 'MRN-DL-1', confidence: 0.95, status: 'EXTRACTED' },
        referringPractice: { value: 'Harbour Clinic', confidence: 0.9, status: 'EXTRACTED' },
        referringDoctor: { value: 'Dr Lee', confidence: 0.9, status: 'EXTRACTED' },
        letterDate: { value: '2026-06-08', confidence: 0.9, status: 'EXTRACTED' },
        urgency: { value: 'Routine', confidence: 0.95, status: 'EXTRACTED' },
        specialty: { value: 'Cardiology', confidence: 0.95, status: 'EXTRACTED' },
      },
      manualCorrections: null,
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      organisationSlug: slug,
      email: 'admin.deadline@yopmail.com',
      password: 'DeadlineTest!2026',
    });
    adminToken = (loginRes.body as { accessToken: string }).accessToken;
  });

  afterAll(async () => {
    if (orgId) {
      await ReferralWorkflowHistory.destroy({ where: { organisationId: orgId } });
      await ReferralExtraction.destroy({ where: { organisationId: orgId } });
      await Referral.destroy({ where: { organisationId: orgId } });
      await Patient.destroy({ where: { organisationId: orgId } });
      await RefreshToken.destroy({ where: { organisationId: orgId } });
      await User.destroy({ where: { organisationId: orgId } });
      await Organisation.destroy({ where: { id: orgId } });
    }
    await closeDatabase();
  });

  it('calculates whole-year patient age accurately across birthdays and organisation timezones', () => {
    const beforeBirthdayUtc = new Date('2026-03-14T22:00:00Z');
    // In Sydney (UTC+11 in March), 2026-03-14T22:00Z is already 2026-03-15 09:00 AM (birthday!)
    expect(calculatePatientAgeOnDate('1960-03-15', beforeBirthdayUtc, 'UTC')).toBe(65);
    expect(calculatePatientAgeOnDate('1960-03-15', beforeBirthdayUtc, 'Australia/Sydney')).toBe(66);

    const exactDay = new Date('2026-06-10T04:00:00Z');
    expect(calculatePatientAgeOnDate('1956-06-10', exactDay, 'UTC')).toBe(70);
    expect(calculatePatientAgeOnDate('1956-06-11', exactDay, 'UTC')).toBe(69);
  });

  it('calculates business-hour urgent deadlines skipping nights and weekends', () => {
    // Mon 2026-06-08 09:00 Sydney (+10) -> 9h Mon + 10h Tue + 10h Wed + 10h Thu + 9h Fri = Fri 17:00
    const monMorning = DateTime.fromISO('2026-06-08T09:00:00', {
      zone: 'Australia/Sydney',
    }).toJSDate();
    const deadline = calculateBusinessDeadline(monMorning, 48, 'Australia/Sydney');
    const zoned = DateTime.fromJSDate(deadline, { zone: 'Australia/Sydney' });
    expect(zoned.toFormat('yyyy-MM-dd HH:mm')).toBe('2026-06-12 17:00');
    expect(calculateBusinessHoursElapsed(monMorning, deadline, 'Australia/Sydney')).toBe(48);

    // Saturday submission snaps to Monday 08:00; +10h = Monday 18:00, +12h = Tuesday 10:00
    const saturday = DateTime.fromISO('2026-06-13T11:30:00', {
      zone: 'Australia/Sydney',
    }).toJSDate();
    const satDeadline = calculateBusinessDeadline(saturday, 12, 'Australia/Sydney');
    expect(
      DateTime.fromJSDate(satDeadline, { zone: 'Australia/Sydney' }).toFormat('yyyy-MM-dd HH:mm'),
    ).toBe('2026-06-16 10:00');

    // Before 08:00 and after 18:00 snapping
    const fridayLate = DateTime.fromISO('2026-06-12T19:15:00', {
      zone: 'Australia/Sydney',
    }).toJSDate();
    const lateDeadline = calculateBusinessDeadline(fridayLate, 4, 'Australia/Sydney');
    expect(
      DateTime.fromJSDate(lateDeadline, { zone: 'Australia/Sydney' }).toFormat('yyyy-MM-dd HH:mm'),
    ).toBe('2026-06-15 12:00');
  });

  it('handles DST transitions accurately when counting business hours', () => {
    // Australia/Sydney clocks spring forward on Sunday 2026-10-04 at 02:00 (+10 -> +11).
    // Friday 2026-10-02 10:00 AEST (+10) -> 8h Fri + 10h Mon (+11) = 18h -> Mon 2026-10-05 18:00 AEDT
    const preDst = DateTime.fromISO('2026-10-02T10:00:00', {
      zone: 'Australia/Sydney',
    }).toJSDate();
    const postDstDeadline = calculateBusinessDeadline(preDst, 20, 'Australia/Sydney');
    const postDstZoned = DateTime.fromJSDate(postDstDeadline, { zone: 'Australia/Sydney' });
    expect(postDstZoned.toFormat('yyyy-MM-dd HH:mm')).toBe('2026-10-06 10:00');
    expect(calculateBusinessHoursElapsed(preDst, postDstDeadline, 'Australia/Sydney')).toBe(20);
  });

  it('flags overdue open urgent referrals without flagging booked or closed ones', () => {
    const deadline = new Date('2026-06-10T00:00:00Z');
    const after = new Date('2026-06-10T00:01:00Z');

    expect(
      isUrgentReferralOverdue(
        { state: 'AWAITING_TRIAGE', urgentDeadlineAt: deadline, bookedAt: null },
        after,
      ),
    ).toBe(true);
    expect(
      isUrgentReferralOverdue(
        { state: 'BOOKED', urgentDeadlineAt: deadline, bookedAt: new Date('2026-06-09T12:00:00Z') },
        after,
      ),
    ).toBe(false);
    expect(
      isUrgentReferralOverdue(
        { state: 'REJECTED', urgentDeadlineAt: deadline, bookedAt: null },
        after,
      ),
    ).toBe(false);
  });

  it('recalculates open unbooked urgent deadlines when organisation settings change', async () => {
    const bookedBefore = await Referral.findByPk(urgentBookedReferralId);
    const bookedDeadlineBefore = bookedBefore?.urgentDeadlineAt?.toISOString();

    const patchRes = await request(app)
      .patch('/api/v1/organisation')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        timezone: 'UTC',
        urgentDeadlineHours: 24,
      });

    expect(patchRes.status).toBe(200);
    const updatedOrg = (
      patchRes.body as { organisation: { timezone: string; urgentDeadlineHours: number } }
    ).organisation;
    expect(updatedOrg.timezone).toBe('UTC');
    expect(updatedOrg.urgentDeadlineHours).toBe(24);

    const updatedOpen = await Referral.findByPk(urgentOpenReferralId);
    const updatedBooked = await Referral.findByPk(urgentBookedReferralId);
    const untouchedRoutine = await Referral.findByPk(routineReferralId);

    expect(updatedOpen).not.toBeNull();
    if (!updatedOpen) {
      throw new Error('Expected open urgent referral');
    }
    expect(updatedOpen.urgentDeadlineHours).toBe(24);
    expect(updatedOpen.urgentDeadlineTimezone).toBe('UTC');
    const expectedOpenDeadline = calculateBusinessDeadline(
      updatedOpen.receivedAt,
      24,
      'UTC',
    ).toISOString();
    expect(updatedOpen.urgentDeadlineAt?.toISOString()).toBe(expectedOpenDeadline);

    // Booked urgent & routine referrals stay untouched
    expect(updatedBooked?.urgentDeadlineAt?.toISOString()).toBe(bookedDeadlineBefore);
    expect(updatedBooked?.urgentDeadlineTimezone).toBe('Australia/Sydney');
    expect(untouchedRoutine?.urgentDeadlineAt).toBeNull();
  });
});
