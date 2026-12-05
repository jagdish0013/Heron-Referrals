import crypto from 'node:crypto';

import { QueryTypes, Sequelize } from 'sequelize';

import { parseSafeDbInteger } from '../common/identifiers.js';
import { buildSequelizeOptions } from '../config/database.js';

const TOTAL_TARGET_RECORDS = 200_000;
const DEFAULT_BATCH_SIZE = 2_500;

const SPECIALTIES = [
  'Cardiology',
  'Dermatology',
  'Orthopaedics',
  'Neurology',
  'Gastroenterology',
  'Other',
] as const;

const URGENCIES = ['Routine', 'Soon', 'Urgent'] as const;

const STATES = [
  'RECEIVED',
  'AWAITING_TRIAGE',
  'ON_HOLD',
  'REJECTED',
  'TRIAGED',
  'BOOKED',
  'SEEN',
] as const;

const PRACTICES = [
  'Harbour Heart Clinic',
  'Riverside Medical Practice',
  'Northside General Practice',
  'City Health Hub',
  'Sydney Specialist Centre',
] as const;

const DOCTORS = [
  'Dr Hannah Cole',
  'Dr Evelyn Hart',
  'Dr Samuel Reid',
  'Dr Nia Cho',
  'Dr Owen Mercer',
] as const;

export interface SeedLargeOptions {
  totalRecords?: number;
  batchSize?: number;
  organisationSlug?: string;
}

export interface SeedLargeResult {
  organisationId: number;
  organisationSlug: string;
  insertedReferrals: number;
  insertedAssignments: number;
  elapsedMs: number;
}

function parseCliArgs(argv: string[]): SeedLargeOptions {
  const options: SeedLargeOptions = {};
  for (const arg of argv) {
    if (arg.startsWith('--count=')) {
      const value = Number(arg.slice('--count='.length));
      if (Number.isInteger(value) && value > 0) {
        options.totalRecords = value;
      }
    } else if (arg.startsWith('--batch=')) {
      const value = Number(arg.slice('--batch='.length));
      if (Number.isInteger(value) && value >= 100 && value <= 10_000) {
        options.batchSize = value;
      }
    }
  }
  return options;
}

export async function runLargeSeed(options: SeedLargeOptions = {}): Promise<SeedLargeResult> {
  const totalRecords = options.totalRecords ?? TOTAL_TARGET_RECORDS;
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const targetSlug = options.organisationSlug ?? 'heron-clinic';

  const sequelize = new Sequelize(buildSequelizeOptions());
  const startedAtMs = Date.now();

  try {
    const orgRows = await sequelize.query<{
      id: string | number;
      timezone: string;
      urgent_deadline_hours: number;
    }>('SELECT id, timezone, urgent_deadline_hours FROM organisations WHERE slug = $1 LIMIT 1', {
      bind: [targetSlug],
      type: QueryTypes.SELECT,
    });
    const orgRow = orgRows[0];
    if (!orgRow) {
      throw new Error(
        `Target organisation "${targetSlug}" not found. Run "npm run db:seed" before "npm run seed:large".`,
      );
    }
    const org = {
      id: parseSafeDbInteger(orgRow.id, 'organisation.id'),
      timezone: orgRow.timezone,
      urgent_deadline_hours: orgRow.urgent_deadline_hours,
    };

    const [patientsRows, usersRows, rulesRows] = await Promise.all([
      sequelize.query<{ id: string | number }>(
        'SELECT id FROM patients WHERE organisation_id = $1',
        {
          bind: [org.id],
          type: QueryTypes.SELECT,
        },
      ),
      sequelize.query<{ id: string | number; role: string }>(
        'SELECT id, role FROM users WHERE organisation_id = $1 AND is_active = true',
        { bind: [org.id], type: QueryTypes.SELECT },
      ),
      sequelize.query<{ id: string | number }>(
        'SELECT id FROM triage_rules WHERE organisation_id = $1 AND is_archived = false',
        { bind: [org.id], type: QueryTypes.SELECT },
      ),
    ]);

    const patientIds = patientsRows.map((r) => parseSafeDbInteger(r.id, 'patient.id'));
    const clinicianIds = usersRows
      .filter((u) => u.role === 'CLINICIAN')
      .map((u) => parseSafeDbInteger(u.id, 'user.id'));
    const coordinatorIds = usersRows
      .filter((u) => u.role === 'COORDINATOR' || u.role === 'ADMIN')
      .map((u) => parseSafeDbInteger(u.id, 'user.id'));
    const ruleIds = rulesRows.map((r) => parseSafeDbInteger(r.id, 'triageRule.id'));
    const defaultCoordId = coordinatorIds[0];

    if (!defaultCoordId) {
      throw new Error(`No active coordinator/admin users found in "${targetSlug}".`);
    }

    const runToken = crypto.randomBytes(3).toString('hex').toUpperCase();
    const nowMs = Date.now();
    const hourMs = 3_600_000;
    const dayMs = 24 * hourMs;
    let insertedReferrals = 0;
    let insertedAssignments = 0;

    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `DELETE FROM referrals WHERE organisation_id = $1 AND pdf_object_key LIKE 'large-seed/%'`,
        { bind: [org.id], transaction },
      );

      for (let offset = 0; offset < totalRecords; offset += batchSize) {
        const count = Math.min(batchSize, totalRecords - offset);

        const orgIds: number[] = new Array<number>(count);
        const refNumbers: string[] = new Array<string>(count);
        const patIds: Array<number | null> = new Array<number | null>(count);
        const objectKeys: string[] = new Array<string>(count);
        const filenames: string[] = new Array<string>(count);
        const receivedAts: string[] = new Array<string>(count);
        const urgencies: string[] = new Array<string>(count);
        const specialties: string[] = new Array<string>(count);
        const practices: string[] = new Array<string>(count);
        const doctors: string[] = new Array<string>(count);
        const states: string[] = new Array<string>(count);
        const matchStatuses: Array<string | null> = new Array<string | null>(count);
        const submittedBys: Array<number | null> = new Array<number | null>(count);
        const submittedAts: Array<string | null> = new Array<string | null>(count);
        const triageCycles: number[] = new Array<number>(count);
        const appliedRuleIds: Array<number | null> = new Array<number | null>(count);
        const triagePriorities: Array<string | null> = new Array<string | null>(count);
        const reqAcceptances: number[] = new Array<number>(count);
        const curAcceptances: number[] = new Array<number>(count);
        const deadlineHours: Array<number | null> = new Array<number | null>(count);
        const deadlineAts: Array<string | null> = new Array<string | null>(count);
        const deadlineTzs: Array<string | null> = new Array<string | null>(count);
        const bookingStatuses: Array<string | null> = new Array<string | null>(count);
        const appointmentAts: Array<string | null> = new Array<string | null>(count);
        const bookedAts: Array<string | null> = new Array<string | null>(count);
        const bookedLates: Array<boolean | null> = new Array<boolean | null>(count);
        const seenAts: Array<string | null> = new Array<string | null>(count);
        const seenByDeadlines: Array<boolean | null> = new Array<boolean | null>(count);
        const createdBys: number[] = new Array<number>(count);
        const updatedAts: string[] = new Array<string>(count);

        for (let i = 0; i < count; i += 1) {
          const seq = offset + i + 1;
          const state = STATES[seq % STATES.length] ?? 'RECEIVED';
          const urgency = URGENCIES[seq % URGENCIES.length] ?? 'Routine';
          const specialty = SPECIALTIES[seq % SPECIALTIES.length] ?? 'Cardiology';
          const practice = PRACTICES[seq % PRACTICES.length] ?? 'Harbour Heart Clinic';
          const doctor = DOCTORS[seq % DOCTORS.length] ?? 'Dr Hannah Cole';
          const coordId = coordinatorIds[seq % coordinatorIds.length] ?? defaultCoordId;
          const patientId =
            state === 'RECEIVED' && seq % 5 === 0
              ? null
              : patientIds.length > 0
                ? (patientIds[seq % patientIds.length] ?? null)
                : null;

          const daysAgo = (seq % 180) + 1;
          const receivedAt = new Date(nowMs - daysAgo * dayMs - (seq % 20) * hourMs);
          const isUrgent = urgency === 'Urgent';
          const deadlineAt = isUrgent ? new Date(receivedAt.getTime() + 48 * hourMs) : null;

          const isSubmitted = state !== 'RECEIVED';
          const submittedAt = isSubmitted ? new Date(receivedAt.getTime() + 2 * hourMs) : null;
          const isBooked = state === 'BOOKED' || state === 'SEEN';
          const bookedAt = isBooked
            ? new Date(receivedAt.getTime() + ((seq % 7) + 1) * 12 * hourMs)
            : null;
          const appointmentAt = bookedAt ? new Date(bookedAt.getTime() + 48 * hourMs) : null;
          const bookedLate =
            bookedAt && deadlineAt
              ? bookedAt.getTime() > deadlineAt.getTime()
              : isBooked
                ? false
                : null;
          const isSeen = state === 'SEEN';
          const seenAt =
            isSeen && appointmentAt ? new Date(appointmentAt.getTime() + hourMs) : null;
          const seenByDeadline =
            seenAt && deadlineAt ? seenAt.getTime() <= deadlineAt.getTime() : null;

          orgIds[i] = org.id;
          refNumbers[i] = `REF-L${runToken}-${String(seq).padStart(6, '0')}`;
          patIds[i] = patientId;
          objectKeys[i] = `large-seed/${String(org.id)}/${runToken}-${String(seq)}.pdf`;
          filenames[i] = `referral-${String(seq)}.pdf`;
          receivedAts[i] = receivedAt.toISOString();
          urgencies[i] = urgency;
          specialties[i] = specialty;
          practices[i] = practice;
          doctors[i] = doctor;
          states[i] = state;
          matchStatuses[i] = patientId ? 'MATCH_FOUND' : 'NO_MATCH_FOUND';
          submittedBys[i] = isSubmitted ? coordId : null;
          submittedAts[i] = submittedAt ? submittedAt.toISOString() : null;
          triageCycles[i] = isSubmitted ? 1 : 0;
          appliedRuleIds[i] =
            isSubmitted && ruleIds.length > 0 ? (ruleIds[seq % ruleIds.length] ?? null) : null;
          triagePriorities[i] = isSubmitted ? (isUrgent ? 'URGENT' : 'NORMAL') : null;
          reqAcceptances[i] = isSubmitted ? 1 : 0;
          curAcceptances[i] = state === 'TRIAGED' || isBooked ? 1 : 0;
          deadlineHours[i] = isUrgent ? org.urgent_deadline_hours : null;
          deadlineAts[i] = deadlineAt ? deadlineAt.toISOString() : null;
          deadlineTzs[i] = isUrgent ? org.timezone : null;
          bookingStatuses[i] = isBooked ? 'BOOKED' : null;
          appointmentAts[i] = appointmentAt ? appointmentAt.toISOString() : null;
          bookedAts[i] = bookedAt ? bookedAt.toISOString() : null;
          bookedLates[i] = bookedLate;
          seenAts[i] = seenAt ? seenAt.toISOString() : null;
          seenByDeadlines[i] = seenByDeadline;
          createdBys[i] = coordId;
          updatedAts[i] = (seenAt ?? bookedAt ?? submittedAt ?? receivedAt).toISOString();
        }

        const insertedRows = await sequelize.query<{
          id: string | number;
          state: string;
          submitted_at: string | Date | null;
          received_at: string | Date;
        }>(
          `
          INSERT INTO referrals (
            organisation_id, reference_number, version, patient_id,
            pdf_object_key, original_filename, file_size, mime_type, received_at,
            urgency, specialty, referring_practice, referring_doctor,
            state, processing_status, processing_attempts, processed_at, patient_match_status,
            submitted_by_user_id, submitted_at, current_triage_cycle, applied_triage_rule_id,
            triage_priority, required_acceptance_count, current_acceptance_count,
            urgent_deadline_hours, urgent_deadline_at, urgent_deadline_timezone,
            booking_status, appointment_at, booked_at, booked_late, seen_at, seen_by_deadline,
            created_by_user_id, updated_by_user_id, created_at, updated_at
          )
          SELECT
            t.organisation_id, t.reference_number, 1, t.patient_id,
            t.pdf_object_key, t.original_filename, 4096, 'application/pdf', t.received_at,
            t.urgency, t.specialty, t.referring_practice, t.referring_doctor,
            t.state, 'COMPLETED', 1, t.received_at, t.patient_match_status,
            t.submitted_by_user_id, t.submitted_at, t.current_triage_cycle, t.applied_triage_rule_id,
            t.triage_priority, t.required_acceptance_count, t.current_acceptance_count,
            t.urgent_deadline_hours, t.urgent_deadline_at, t.urgent_deadline_timezone,
            t.booking_status, t.appointment_at, t.booked_at, t.booked_late, t.seen_at, t.seen_by_deadline,
            t.created_by_user_id, t.created_by_user_id, t.received_at, t.updated_at
          FROM UNNEST(
            $1::bigint[], $2::varchar[], $3::bigint[],
            $4::varchar[], $5::varchar[], $6::timestamptz[],
            $7::varchar[], $8::varchar[], $9::varchar[], $10::varchar[],
            $11::varchar[], $12::varchar[],
            $13::bigint[], $14::timestamptz[], $15::int[], $16::bigint[],
            $17::varchar[], $18::int[], $19::int[],
            $20::int[], $21::timestamptz[], $22::varchar[],
            $23::varchar[], $24::timestamptz[], $25::timestamptz[], $26::boolean[],
            $27::timestamptz[], $28::boolean[],
            $29::bigint[], $30::timestamptz[]
          ) AS t(
            organisation_id, reference_number, patient_id,
            pdf_object_key, original_filename, received_at,
            urgency, specialty, referring_practice, referring_doctor,
            state, patient_match_status,
            submitted_by_user_id, submitted_at, current_triage_cycle, applied_triage_rule_id,
            triage_priority, required_acceptance_count, current_acceptance_count,
            urgent_deadline_hours, urgent_deadline_at, urgent_deadline_timezone,
            booking_status, appointment_at, booked_at, booked_late,
            seen_at, seen_by_deadline,
            created_by_user_id, updated_at
          )
          RETURNING id, state, submitted_at, received_at
          `,
          {
            bind: [
              orgIds,
              refNumbers,
              patIds,
              objectKeys,
              filenames,
              receivedAts,
              urgencies,
              specialties,
              practices,
              doctors,
              states,
              matchStatuses,
              submittedBys,
              submittedAts,
              triageCycles,
              appliedRuleIds,
              triagePriorities,
              reqAcceptances,
              curAcceptances,
              deadlineHours,
              deadlineAts,
              deadlineTzs,
              bookingStatuses,
              appointmentAts,
              bookedAts,
              bookedLates,
              seenAts,
              seenByDeadlines,
              createdBys,
              updatedAts,
            ],
            type: QueryTypes.SELECT,
            transaction,
          },
        );
        insertedReferrals += insertedRows.length;

        if (clinicianIds.length > 0) {
          const assignOrgIds: number[] = [];
          const assignReferralIds: number[] = [];
          const assignUserIds: number[] = [];
          const assignStatuses: string[] = [];
          const assignCreatedAts: string[] = [];

          for (let i = 0; i < insertedRows.length; i += 1) {
            const inserted = insertedRows[i];
            if (!inserted || inserted.state !== 'AWAITING_TRIAGE') {
              continue;
            }
            const assigneeId =
              clinicianIds[(offset + i + 1) % clinicianIds.length] ?? clinicianIds[0];
            if (!assigneeId) {
              continue;
            }
            assignOrgIds.push(org.id);
            assignReferralIds.push(parseSafeDbInteger(inserted.id, 'referral.id'));
            assignUserIds.push(assigneeId);
            assignStatuses.push('PENDING');
            const createdIso = inserted.submitted_at
              ? new Date(inserted.submitted_at).toISOString()
              : new Date(inserted.received_at).toISOString();
            assignCreatedAts.push(createdIso);
          }

          if (assignReferralIds.length > 0) {
            await sequelize.query(
              `
              INSERT INTO triage_assignments (
                referral_id, organisation_id, triage_cycle, user_id, status, created_at, updated_at
              )
              SELECT a.referral_id, a.organisation_id, 1, a.user_id, a.status, a.created_at, a.created_at
              FROM UNNEST($1::bigint[], $2::bigint[], $3::bigint[], $4::varchar[], $5::timestamptz[])
                AS a(referral_id, organisation_id, user_id, status, created_at)
              `,
              {
                bind: [
                  assignReferralIds,
                  assignOrgIds,
                  assignUserIds,
                  assignStatuses,
                  assignCreatedAts,
                ],
                transaction,
              },
            );
            insertedAssignments += assignReferralIds.length;
          }
        }
      }
    });

    const elapsedMs = Date.now() - startedAtMs;
    return {
      organisationId: org.id,
      organisationSlug: targetSlug,
      insertedReferrals,
      insertedAssignments,
      elapsedMs,
    };
  } finally {
    await sequelize.close();
  }
}

const isEntryPoint =
  typeof process.argv[1] === 'string' &&
  (process.argv[1].endsWith('seedLarge.js') || process.argv[1].endsWith('seedLarge.ts'));

if (isEntryPoint) {
  const options = parseCliArgs(process.argv.slice(2));
  void runLargeSeed(options)
    .then((result) => {
      process.stdout.write(
        `Seeded ${String(result.insertedReferrals)} referrals and ${String(result.insertedAssignments)} triage assignments into "${result.organisationSlug}" (${String(result.organisationId)}) in ${(result.elapsedMs / 1000).toFixed(2)}s\n`,
      );
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`Large seed failed: ${message}\n`);
      process.exitCode = 1;
    });
}
