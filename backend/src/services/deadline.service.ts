import { DateTime } from 'luxon';
import { Op, type Transaction } from 'sequelize';

import { Referral, ReferralExtraction } from '../database/models.js';
import type { ReferralState } from '../modules/referrals/referral.types.js';

const BUSINESS_START_HOUR = 8;
const BUSINESS_END_HOUR = 18;
const MS_PER_HOUR = 60 * 60 * 1000;

function snapToBusinessOpening(cursor: DateTime<true>): DateTime<true> {
  let current: DateTime<true> = cursor;

  for (let guard = 0; guard < 10; guard += 1) {
    if (current.weekday === 6 || current.weekday === 7) {
      current = current.plus({ days: 1 }).set({
        hour: BUSINESS_START_HOUR,
        minute: 0,
        second: 0,
        millisecond: 0,
      });
      continue;
    }

    const dayOpen = current.set({
      hour: BUSINESS_START_HOUR,
      minute: 0,
      second: 0,
      millisecond: 0,
    });
    const dayClose = current.set({
      hour: BUSINESS_END_HOUR,
      minute: 0,
      second: 0,
      millisecond: 0,
    });

    if (current < dayOpen) {
      return dayOpen;
    }

    if (current >= dayClose) {
      current = current.plus({ days: 1 }).set({
        hour: BUSINESS_START_HOUR,
        minute: 0,
        second: 0,
        millisecond: 0,
      });
      continue;
    }

    return current;
  }

  return current;
}

export function calculateBusinessDeadline(
  receivedAt: Date,
  businessHours: number,
  organisationTimezone: string,
): Date {
  if (businessHours <= 0) {
    throw new Error('Business hours must be positive');
  }

  let cursor = DateTime.fromJSDate(receivedAt, { zone: organisationTimezone });
  if (!cursor.isValid) {
    throw new Error(`Invalid organisation timezone: ${organisationTimezone}`);
  }

  let remainingMs = businessHours * MS_PER_HOUR;

  while (remainingMs > 0) {
    cursor = snapToBusinessOpening(cursor);
    const dayClose = cursor.set({
      hour: BUSINESS_END_HOUR,
      minute: 0,
      second: 0,
      millisecond: 0,
    });
    const availableMs = dayClose.toMillis() - cursor.toMillis();

    if (remainingMs <= availableMs) {
      return cursor.plus({ milliseconds: remainingMs }).toJSDate();
    }

    remainingMs -= availableMs;
    cursor = cursor.plus({ days: 1 }).set({
      hour: BUSINESS_START_HOUR,
      minute: 0,
      second: 0,
      millisecond: 0,
    });
  }

  return cursor.toJSDate();
}

export function calculateBusinessHoursElapsed(
  from: Date,
  to: Date,
  organisationTimezone: string,
): number {
  if (to <= from) {
    return 0;
  }

  const end = DateTime.fromJSDate(to, { zone: organisationTimezone });
  let cursor = DateTime.fromJSDate(from, { zone: organisationTimezone });
  if (!cursor.isValid || !end.isValid) {
    throw new Error(`Invalid organisation timezone: ${organisationTimezone}`);
  }

  let totalMs = 0;

  while (cursor < end) {
    cursor = snapToBusinessOpening(cursor);
    if (cursor >= end) {
      break;
    }

    const dayClose = cursor.set({
      hour: BUSINESS_END_HOUR,
      minute: 0,
      second: 0,
      millisecond: 0,
    });
    const segmentEnd = end < dayClose ? end : dayClose;
    if (segmentEnd > cursor) {
      totalMs += segmentEnd.toMillis() - cursor.toMillis();
    }

    cursor = cursor.plus({ days: 1 }).set({
      hour: BUSINESS_START_HOUR,
      minute: 0,
      second: 0,
      millisecond: 0,
    });
  }

  return Math.round((totalMs / MS_PER_HOUR) * 100) / 100;
}

export function hasDeadlinePassed(deadlineAt: Date | null, now: Date = new Date()): boolean {
  if (!deadlineAt) {
    return false;
  }
  return now.getTime() > deadlineAt.getTime();
}

const UNBOOKED_STATES: ReadonlySet<ReferralState> = new Set([
  'RECEIVED',
  'AWAITING_TRIAGE',
  'ON_HOLD',
  'TRIAGED',
]);

export function isUrgentReferralOverdue(
  params: {
    state: ReferralState;
    urgentDeadlineAt: Date | null;
    bookedAt: Date | null;
  },
  now: Date = new Date(),
): boolean {
  if (!params.urgentDeadlineAt || params.bookedAt !== null) {
    return false;
  }
  if (!UNBOOKED_STATES.has(params.state)) {
    return false;
  }
  return hasDeadlinePassed(params.urgentDeadlineAt, now);
}

export async function recalculateOpenUrgentDeadlines(
  organisationId: number,
  urgentDeadlineHours: number,
  organisationTimezone: string,
  transaction?: Transaction,
): Promise<number> {
  const openReferrals = await Referral.findAll({
    where: {
      organisationId,
      state: { [Op.in]: ['RECEIVED', 'AWAITING_TRIAGE', 'ON_HOLD', 'TRIAGED'] },
      bookedAt: null,
    },
    include: [{ model: ReferralExtraction, as: 'extraction', required: false }],
    transaction,
  });

  let updatedCount = 0;
  for (const referral of openReferrals) {
    const effectiveUrgency =
      referral.extraction?.manualCorrections?.urgency ??
      referral.extraction?.extractedFields.urgency.value ??
      null;

    if (effectiveUrgency === 'Urgent') {
      const deadlineAt = calculateBusinessDeadline(
        referral.receivedAt,
        urgentDeadlineHours,
        organisationTimezone,
      );
      await referral.update(
        {
          urgentDeadlineHours,
          urgentDeadlineAt: deadlineAt,
          urgentDeadlineTimezone: organisationTimezone,
          version: referral.version + 1,
        },
        { transaction },
      );
      updatedCount += 1;
    }
  }

  return updatedCount;
}
