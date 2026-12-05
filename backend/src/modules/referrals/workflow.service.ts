import { Op, type WhereOptions } from 'sequelize';

import { AppError } from '../../common/errors.js';
import type { UserRole } from '../../common/permissions.js';
import { sequelize } from '../../database/index.js';
import {
  ApiKey,
  Organisation,
  Patient,
  Referral,
  ReferralBooking,
  ReferralExtraction,
  ReferralWorkflowHistory,
  TriageAssignment,
  TriageDecision,
  TriageEvaluation,
  TriageRule,
  TriageRuleCondition,
  User,
} from '../../database/models.js';
import { domainEventBus } from '../../events/domainEvents.js';
import type { RealtimeReferralEventPayload } from '../../realtime/realtime.types.js';
import { emitRealtimeReferralEvent } from '../../realtime/realtimeEmitter.js';
import {
  calculateBusinessDeadline,
  isUrgentReferralOverdue,
} from '../../services/deadline.service.js';
import { calculatePatientAgeOnDate } from '../../utils/ageCalculation.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  dispatchQueuedEmailNotifications,
  recordRejectionOrHoldEmail,
  recordTriageAssignmentEmails,
} from '../notifications/email.service.js';
import { evaluateTriageRules } from '../rules/triageRuleEngine.js';
import type { TriageDecisionType } from '../triage/triageDecision.model.js';
import type { TriageRuleSnapshot } from '../triage/triageEvaluation.model.js';
import {
  dispatchQueuedWebhookDeliveries,
  recordWebhookEventOutbox,
} from '../webhooks/webhook.service.js';

import {
  toReferralListItemDto,
  type AssignedClinicianDto,
  type ReferralDetailDto,
  type ReferralListItemDto,
} from './referral.dto.js';
import type {
  BookAppointmentInput,
  ListReferralsQuery,
  MarkSeenInput,
  ReassignTriageInput,
  TriageDecisionInput,
} from './referral.schema.js';
import {
  applyVersionedReferralUpdate,
  assertClinicianReferralEligibility,
  getOrganisationReferralDetail,
  loadAssignedCliniciansMap,
} from './referral.service.js';
import type { ReferralState } from './referral.types.js';

export interface TriageAssignmentDto {
  id: number;
  userId: number;
  userName: string;
  userEmail: string;
  userRole: UserRole;
  status: string;
  assignedByUserId: number | null;
  reassignedAt: string | null;
  createdAt: string;
}

export interface TriageDecisionDto {
  id: number;
  triageCycle: number;
  userId: number;
  userName: string;
  decision: TriageDecisionType;
  reason: string | null;
  createdAt: string;
}

export interface TriageDetailsResponse {
  referralId: number;
  state: ReferralState;
  currentTriageCycle: number;
  triagePriority: string | null;
  requiredAcceptanceCount: number;
  currentAcceptanceCount: number;
  submittedByUserId: number | null;
  submittedAt: string | null;
  onHoldReason: string | null;
  rejectionReason: string | null;
  evaluation: {
    id: number;
    triageCycle: number;
    evaluatedAgeYears: number | null;
    organisationTimezone: string;
    isDefaultRule: boolean;
    ruleSnapshot: TriageRuleSnapshot;
    submittedAt: string;
  } | null;
  assignments: TriageAssignmentDto[];
  decisions: TriageDecisionDto[];
  canCurrentUserTriage: boolean;
}

export interface ReferralBookingDto {
  id: number;
  referralId: number;
  appointmentAt: string;
  appointmentReference: string | null;
  bookedByUserId: number;
  bookedByName: string;
  bookedAt: string;
  isRebooking: boolean;
  isLate: boolean;
  previousBookingId: number | null;
  previousAppointmentAt: string | null;
  previousAppointmentReference: string | null;
}

export interface WorkflowHistoryDto {
  id: number;
  previousState: ReferralState | null;
  newState: ReferralState;
  actionType: string;
  actorUserId: number | null;
  actorName: string;
  actorRole: UserRole;
  comment: string | null;
  triageCycle: number | null;
  triageRuleId: number | null;
  bookingId: number | null;
  createdAt: string;
}

export interface TriageQueueItemDto extends ReferralListItemDto {
  myAssignmentStatus: string | null;
  assignedClinicians: AssignedClinicianDto[];
}

async function resolveEligibleUsersForRule(
  organisationId: number,
  submitterUserId: number,
  snapshot: TriageRuleSnapshot,
): Promise<User[]> {
  if (snapshot.outcomeType !== 'REQUIRE_ACCEPTANCES') {
    return [];
  }

  let candidates: User[] = [];
  if (snapshot.approverGroup === 'NAMED_USERS') {
    const ids = snapshot.namedUserIds ?? [];
    if (ids.length > 0) {
      candidates = await User.findAll({
        where: {
          organisationId,
          id: { [Op.in]: ids },
          isActive: true,
          role: { [Op.in]: ['ADMIN', 'CLINICIAN'] },
        },
      });
    }
  } else if (snapshot.approverGroup === 'ALL_ADMINS') {
    candidates = await User.findAll({
      where: { organisationId, role: 'ADMIN', isActive: true },
    });
  } else {
    candidates = await User.findAll({
      where: { organisationId, role: 'CLINICIAN', isActive: true },
    });
  }

  return candidates.filter((candidate) => candidate.id !== submitterUserId);
}

export async function submitReferralForTriage(
  organisationId: number,
  actorUserId: number,
  referralId: number,
  expectedVersion?: number,
): Promise<ReferralDetailDto> {
  const eventsToEmit: Array<Parameters<typeof domainEventBus.publish>[0]> = [];
  const realtimeEvents: RealtimeReferralEventPayload[] = [];
  const webhookDeliveryIds: number[] = [];
  const emailNotificationIds: number[] = [];

  await sequelize.transaction(async (transaction) => {
    const referral = await Referral.findOne({
      where: { id: referralId, organisationId },
      include: [
        { model: Patient, as: 'patient', required: false },
        { model: ReferralExtraction, as: 'extraction', required: false },
      ],
      transaction,
    });

    if (!referral) {
      throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
    }

    if (referral.state !== 'RECEIVED' && referral.state !== 'ON_HOLD') {
      throw new AppError(
        `Referral cannot be submitted for triage from ${referral.state} state`,
        409,
        'INVALID_STATE_TRANSITION',
      );
    }

    if (!referral.patientId || !referral.patient) {
      throw new AppError(
        'A confirmed patient must be linked before submitting for triage',
        400,
        'PATIENT_REQUIRED',
      );
    }

    const extracted = referral.extraction?.extractedFields;
    const corrections = referral.extraction?.manualCorrections;
    const effectivePatientName = corrections?.patientName ?? extracted?.patientName.value ?? null;
    const effectiveDob = corrections?.dateOfBirth ?? extracted?.dateOfBirth.value ?? null;
    const effectiveUrgency = corrections?.urgency ?? extracted?.urgency.value ?? null;
    const effectiveSpecialty = corrections?.specialty ?? extracted?.specialty.value ?? null;
    const effectivePractice =
      corrections?.referringPractice ?? extracted?.referringPractice.value ?? null;

    if (!effectivePatientName || !effectiveDob || !effectiveUrgency || !effectiveSpecialty) {
      throw new AppError(
        'Patient name, date of birth, urgency, and specialty must be reviewed before submitting for triage',
        400,
        'REVIEWED_DATA_INCOMPLETE',
      );
    }

    const organisation = await Organisation.findByPk(organisationId, { transaction });
    if (!organisation) {
      throw new AppError('Organisation not found', 404, 'ORGANISATION_NOT_FOUND');
    }

    const previousState = referral.state;
    const isResubmission = previousState === 'ON_HOLD';
    const nextCycle = referral.currentTriageCycle + 1;
    const submittedAt = new Date();

    if (isResubmission) {
      await TriageAssignment.update(
        { status: 'SUPERSEDED' },
        {
          where: {
            referralId: referral.id,
            organisationId,
            status: { [Op.in]: ['PENDING', 'ON_HOLD'] },
          },
          transaction,
        },
      );
    }

    const patientAgeYears = calculatePatientAgeOnDate(
      referral.patient.dateOfBirth,
      submittedAt,
      organisation.timezone,
    );

    const rules = await TriageRule.findAll({
      where: { organisationId, isEnabled: true, isArchived: false },
      include: [{ model: TriageRuleCondition, as: 'conditions', required: false }],
      order: [
        ['sortOrder', 'ASC'],
        ['createdAt', 'ASC'],
      ],
      transaction,
    });

    const evaluationResult = evaluateTriageRules(rules, {
      urgency: effectiveUrgency,
      specialty: effectiveSpecialty,
      referringPractice: effectivePractice,
      patientAgeYears,
    });

    const snapshot = evaluationResult.snapshot;

    await TriageEvaluation.create(
      {
        referralId: referral.id,
        organisationId,
        triageCycle: nextCycle,
        submittedByUserId: actorUserId,
        submittedAt,
        evaluatedAgeYears: patientAgeYears,
        organisationTimezone: organisation.timezone,
        appliedRuleId: snapshot.ruleId,
        isDefaultRule: evaluationResult.isDefaultRule,
        ruleSnapshot: snapshot,
        evaluatedReferralSnapshot: {
          urgency: effectiveUrgency,
          specialty: effectiveSpecialty,
          referringPractice: effectivePractice,
          patientDateOfBirth: referral.patient.dateOfBirth,
          patientAgeYears,
        },
      },
      { transaction },
    );

    const deadlineFields =
      effectiveUrgency === 'Urgent'
        ? {
            urgentDeadlineHours: organisation.urgentDeadlineHours,
            urgentDeadlineAt: calculateBusinessDeadline(
              referral.receivedAt,
              organisation.urgentDeadlineHours,
              organisation.timezone,
            ),
            urgentDeadlineTimezone: organisation.timezone,
          }
        : {
            urgentDeadlineHours: null,
            urgentDeadlineAt: null,
            urgentDeadlineTimezone: null,
          };

    if (snapshot.outcomeType === 'AUTO_REJECT') {
      const rejectReason = snapshot.autoRejectReason ?? 'Automatically rejected by triage rule';
      const nextVersion = await applyVersionedReferralUpdate(
        referral,
        {
          state: 'REJECTED',
          submittedByUserId: actorUserId,
          submittedAt,
          currentTriageCycle: nextCycle,
          appliedTriageRuleId: snapshot.ruleId,
          triagePriority: snapshot.priority,
          requiredAcceptanceCount: 0,
          currentAcceptanceCount: 0,
          onHoldReason: null,
          rejectionReason: rejectReason,
          updatedByUserId: actorUserId,
          ...deadlineFields,
        },
        expectedVersion,
        transaction,
      );

      await ReferralWorkflowHistory.create(
        {
          referralId: referral.id,
          organisationId,
          previousState,
          newState: 'REJECTED',
          actionType: 'AUTO_REJECTED',
          actorUserId,
          comment: rejectReason,
          triageCycle: nextCycle,
          triageRuleId: snapshot.ruleId,
        },
        { transaction },
      );

      await recordAuditLog(
        {
          organisationId,
          actor: { actorType: 'USER', actorUserId },
          entityType: 'REFERRAL',
          entityId: referral.id,
          action: 'AUTO_REJECTED',
          beforeData: { state: previousState },
          afterData: { state: 'REJECTED', rejectionReason: rejectReason, version: nextVersion },
          metadata: { triageCycle: nextCycle, triageRuleId: snapshot.ruleId },
        },
        transaction,
      );

      webhookDeliveryIds.push(
        ...(await recordWebhookEventOutbox(
          {
            organisationId,
            referralId: referral.id,
            referenceNumber: referral.referenceNumber,
            eventType: 'referral.status_changed',
            dedupeKey: `status:${String(referral.id)}:v:${String(nextVersion)}`,
            data: {
              previousStatus: previousState,
              status: 'REJECTED',
              reason: rejectReason,
              version: nextVersion,
            },
          },
          transaction,
        )),
      );

      emailNotificationIds.push(
        ...(await recordRejectionOrHoldEmail(
          {
            referral,
            triageCycle: nextCycle,
            outcomeState: 'REJECTED',
            reason: rejectReason,
          },
          transaction,
        )),
      );

      eventsToEmit.push({
        type: 'referral.submitted',
        organisationId,
        referralId: referral.id,
        actorUserId,
        triageCycle: nextCycle,
        occurredAt: submittedAt.toISOString(),
      });
      eventsToEmit.push({
        type: 'referral.rejected',
        organisationId,
        referralId: referral.id,
        actorUserId,
        triageCycle: nextCycle,
        reason: rejectReason,
        occurredAt: submittedAt.toISOString(),
      });
      realtimeEvents.push({
        eventType: 'referral.rejected',
        organisationId,
        referralId: referral.id,
        referenceNumber: referral.referenceNumber,
        state: 'REJECTED',
        previousState,
        version: nextVersion,
        actorUserId,
        occurredAt: submittedAt.toISOString(),
      });
      return;
    }

    const requiredCount = snapshot.requiredAcceptanceCount ?? 1;
    const eligibleUsers = await resolveEligibleUsersForRule(organisationId, actorUserId, snapshot);

    if (eligibleUsers.length < requiredCount) {
      throw new AppError(
        `Insufficient eligible approvers excluding the submitter (${String(eligibleUsers.length)} available, ${String(requiredCount)} required)`,
        409,
        'INSUFFICIENT_ELIGIBLE_APPROVERS',
      );
    }

    const nextVersion = await applyVersionedReferralUpdate(
      referral,
      {
        state: 'AWAITING_TRIAGE',
        submittedByUserId: actorUserId,
        submittedAt,
        currentTriageCycle: nextCycle,
        appliedTriageRuleId: snapshot.ruleId,
        triagePriority: snapshot.priority,
        requiredAcceptanceCount: requiredCount,
        currentAcceptanceCount: 0,
        onHoldReason: null,
        rejectionReason: null,
        updatedByUserId: actorUserId,
        ...deadlineFields,
      },
      expectedVersion,
      transaction,
    );

    await TriageAssignment.bulkCreate(
      eligibleUsers.map((user) => ({
        referralId: referral.id,
        organisationId,
        triageCycle: nextCycle,
        userId: user.id,
        status: 'PENDING',
        assignedByUserId: actorUserId,
      })),
      { transaction },
    );

    await ReferralWorkflowHistory.create(
      {
        referralId: referral.id,
        organisationId,
        previousState,
        newState: 'AWAITING_TRIAGE',
        actionType: isResubmission ? 'RESUBMITTED' : 'SUBMITTED_FOR_TRIAGE',
        actorUserId,
        triageCycle: nextCycle,
        triageRuleId: snapshot.ruleId,
      },
      { transaction },
    );

    const assigneeIds = eligibleUsers.map((u) => u.id);

    await recordAuditLog(
      {
        organisationId,
        actor: { actorType: 'USER', actorUserId },
        entityType: 'REFERRAL',
        entityId: referral.id,
        action: isResubmission ? 'RESUBMITTED' : 'SUBMITTED_FOR_TRIAGE',
        beforeData: { state: previousState },
        afterData: {
          state: 'AWAITING_TRIAGE',
          triagePriority: snapshot.priority,
          triageCycle: nextCycle,
          assigneeUserIds: assigneeIds,
          version: nextVersion,
        },
      },
      transaction,
    );

    webhookDeliveryIds.push(
      ...(await recordWebhookEventOutbox(
        {
          organisationId,
          referralId: referral.id,
          referenceNumber: referral.referenceNumber,
          eventType: 'referral.status_changed',
          dedupeKey: `status:${String(referral.id)}:v:${String(nextVersion)}`,
          data: {
            previousStatus: previousState,
            status: 'AWAITING_TRIAGE',
            triagePriority: snapshot.priority,
            version: nextVersion,
          },
        },
        transaction,
      )),
    );

    emailNotificationIds.push(
      ...(await recordTriageAssignmentEmails(
        {
          referral,
          triageCycle: nextCycle,
          assigneeUserIds: assigneeIds,
        },
        transaction,
      )),
    );

    eventsToEmit.push({
      type: 'referral.submitted',
      organisationId,
      referralId: referral.id,
      actorUserId,
      triageCycle: nextCycle,
      occurredAt: submittedAt.toISOString(),
    });
    eventsToEmit.push({
      type: 'referral.assigned',
      organisationId,
      referralId: referral.id,
      actorUserId,
      triageCycle: nextCycle,
      assigneeUserIds: assigneeIds,
      occurredAt: submittedAt.toISOString(),
    });
    realtimeEvents.push({
      eventType: 'referral.assigned',
      organisationId,
      referralId: referral.id,
      referenceNumber: referral.referenceNumber,
      state: 'AWAITING_TRIAGE',
      previousState,
      version: nextVersion,
      actorUserId,
      assigneeUserIds: assigneeIds,
      occurredAt: submittedAt.toISOString(),
    });
  });

  for (const event of eventsToEmit) {
    await domainEventBus.publish(event);
  }
  await dispatchQueuedWebhookDeliveries(webhookDeliveryIds);
  await dispatchQueuedEmailNotifications(emailNotificationIds);
  for (const rtEvent of realtimeEvents) {
    await emitRealtimeReferralEvent(rtEvent);
  }

  return getOrganisationReferralDetail(organisationId, referralId);
}

export async function getReferralTriageDetails(
  organisationId: number,
  actorUserId: number,
  actorRole: UserRole,
  referralId: number,
): Promise<TriageDetailsResponse> {
  const referral = await Referral.findOne({
    where: { id: referralId, organisationId },
  });

  if (!referral) {
    throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
  }

  await assertClinicianReferralEligibility(organisationId, referralId, actorUserId, actorRole);

  const [evaluation, assignments, decisions] = await Promise.all([
    referral.currentTriageCycle > 0
      ? TriageEvaluation.findOne({
          where: {
            referralId: referral.id,
            organisationId,
            triageCycle: referral.currentTriageCycle,
          },
        })
      : Promise.resolve(null),
    referral.currentTriageCycle > 0
      ? TriageAssignment.findAll({
          where: {
            referralId: referral.id,
            organisationId,
            triageCycle: referral.currentTriageCycle,
          },
          include: [{ model: User, as: 'user', required: true }],
          order: [['createdAt', 'ASC']],
        })
      : Promise.resolve([]),
    TriageDecision.findAll({
      where: { referralId: referral.id, organisationId },
      include: [{ model: User, as: 'user', required: true }],
      order: [['createdAt', 'ASC']],
    }),
  ]);

  const canCurrentUserTriage =
    (actorRole === 'ADMIN' || actorRole === 'CLINICIAN') &&
    referral.state === 'AWAITING_TRIAGE' &&
    referral.submittedByUserId !== actorUserId &&
    assignments.some((a) => a.userId === actorUserId && a.status === 'PENDING');

  return {
    referralId: referral.id,
    state: referral.state,
    currentTriageCycle: referral.currentTriageCycle,
    triagePriority: referral.triagePriority,
    requiredAcceptanceCount: referral.requiredAcceptanceCount,
    currentAcceptanceCount: referral.currentAcceptanceCount,
    submittedByUserId: referral.submittedByUserId,
    submittedAt: referral.submittedAt ? referral.submittedAt.toISOString() : null,
    onHoldReason: referral.onHoldReason,
    rejectionReason: referral.rejectionReason,
    evaluation: evaluation
      ? {
          id: evaluation.id,
          triageCycle: evaluation.triageCycle,
          evaluatedAgeYears: evaluation.evaluatedAgeYears,
          organisationTimezone: evaluation.organisationTimezone,
          isDefaultRule: evaluation.isDefaultRule,
          ruleSnapshot: evaluation.ruleSnapshot,
          submittedAt: evaluation.submittedAt.toISOString(),
        }
      : null,
    assignments: assignments.map((a) => ({
      id: a.id,
      userId: a.userId,
      userName: a.user ? `${a.user.firstName} ${a.user.lastName}` : 'Unknown User',
      userEmail: a.user?.email ?? '',
      userRole: a.user?.role ?? 'CLINICIAN',
      status: a.status,
      assignedByUserId: a.assignedByUserId,
      reassignedAt: a.reassignedAt ? a.reassignedAt.toISOString() : null,
      createdAt: a.createdAt.toISOString(),
    })),
    decisions: decisions.map((d) => ({
      id: d.id,
      triageCycle: d.triageCycle,
      userId: d.userId,
      userName: d.user ? `${d.user.firstName} ${d.user.lastName}` : 'Unknown User',
      decision: d.decision,
      reason: d.reason,
      createdAt: d.createdAt.toISOString(),
    })),
    canCurrentUserTriage,
  };
}

export async function listTriageQueueForUser(
  organisationId: number,
  actorUserId: number,
  actorRole: UserRole,
  query: ListReferralsQuery,
): Promise<{
  data: TriageQueueItemDto[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const assignments = await TriageAssignment.findAll({
    where: {
      organisationId,
      ...(actorRole === 'CLINICIAN' ? { userId: actorUserId } : {}),
    },
    order: [['createdAt', 'DESC']],
  });

  const assignmentByReferralId = new Map<number, string>();
  for (const assignment of assignments) {
    if (assignment.userId === actorUserId && !assignmentByReferralId.has(assignment.referralId)) {
      assignmentByReferralId.set(assignment.referralId, assignment.status);
    }
  }

  const allowedStates: ReferralState[] = query.state
    ? [query.state]
    : ['AWAITING_TRIAGE', 'TRIAGED', 'BOOKED', 'ON_HOLD', 'REJECTED', 'SEEN'];

  const where: WhereOptions<Referral> = {
    organisationId,
    state: { [Op.in]: allowedStates },
  };

  if (actorRole === 'CLINICIAN') {
    const eligibleReferralIds = Array.from(new Set(assignments.map((a) => a.referralId)));
    if (eligibleReferralIds.length === 0) {
      return {
        data: [],
        pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
      };
    }
    where.id = { [Op.in]: eligibleReferralIds };
  }

  const offset = (query.page - 1) * query.limit;
  const { rows, count } = await Referral.findAndCountAll({
    where,
    include: [
      { model: Patient, as: 'patient', required: false },
      { model: ReferralExtraction, as: 'extraction', required: false },
    ],
    distinct: true,
    order: [['submittedAt', query.sortOrder.toUpperCase() as 'ASC' | 'DESC']],
    limit: query.limit,
    offset,
  });

  const assigneesMap = await loadAssignedCliniciansMap(organisationId, rows);

  return {
    data: rows.map((row) => {
      const assigned = assigneesMap.get(row.id) ?? [];
      return {
        ...toReferralListItemDto(row, assigned),
        myAssignmentStatus: assignmentByReferralId.get(row.id) ?? null,
        assignedClinicians: assigned,
      };
    }),
    pagination: {
      page: query.page,
      limit: query.limit,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / query.limit)),
    },
  };
}

export async function recordTriageDecision(
  organisationId: number,
  actorUserId: number,
  actorRole: UserRole,
  referralId: number,
  input: TriageDecisionInput,
): Promise<TriageDetailsResponse> {
  const eventsToEmit: Array<Parameters<typeof domainEventBus.publish>[0]> = [];
  const realtimeEvents: RealtimeReferralEventPayload[] = [];
  const webhookDeliveryIds: number[] = [];
  const emailNotificationIds: number[] = [];

  await sequelize.transaction(async (transaction) => {
    const referral = await Referral.findOne({
      where: { id: referralId, organisationId },
      transaction,
    });

    if (!referral) {
      throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
    }

    if (actorRole !== 'ADMIN' && actorRole !== 'CLINICIAN') {
      throw new AppError('Only Clinicians and Admins can triage referrals', 403, 'FORBIDDEN');
    }

    if (referral.state !== 'AWAITING_TRIAGE') {
      throw new AppError(
        `Cannot record triage decision when referral is in ${referral.state} state`,
        409,
        'INVALID_STATE_TRANSITION',
      );
    }

    if (referral.submittedByUserId === actorUserId) {
      throw new AppError(
        'You cannot triage a referral that you submitted for triage',
        403,
        'SUBMITTER_CANNOT_TRIAGE',
      );
    }

    const cycle = referral.currentTriageCycle;
    const assignment = await TriageAssignment.findOne({
      where: {
        referralId: referral.id,
        organisationId,
        triageCycle: cycle,
        userId: actorUserId,
      },
      order: [['createdAt', 'DESC']],
      transaction,
    });

    if (!assignment) {
      throw new AppError(
        'You are not eligible to triage this referral under the applied rule',
        403,
        'NOT_ELIGIBLE_TO_TRIAGE',
      );
    }

    if (assignment.status === 'ACCEPTED') {
      throw new AppError(
        'You have already accepted this referral in the current triage cycle',
        409,
        'DUPLICATE_TRIAGE_DECISION',
      );
    }

    if (assignment.status !== 'PENDING') {
      throw new AppError(
        'Your triage assignment is no longer active',
        403,
        'NOT_ELIGIBLE_TO_TRIAGE',
      );
    }

    await TriageDecision.create(
      {
        referralId: referral.id,
        organisationId,
        triageCycle: cycle,
        userId: actorUserId,
        decision: input.decision,
        reason: input.reason?.trim() ?? null,
      },
      { transaction },
    );

    const now = new Date();

    if (input.decision === 'ACCEPT') {
      await assignment.update({ status: 'ACCEPTED' }, { transaction });

      const nextCount = referral.currentAcceptanceCount + 1;
      const triageComplete = nextCount >= referral.requiredAcceptanceCount;
      const nextState: ReferralState = triageComplete ? 'TRIAGED' : 'AWAITING_TRIAGE';

      const nextVersion = await applyVersionedReferralUpdate(
        referral,
        {
          currentAcceptanceCount: nextCount,
          state: nextState,
          updatedByUserId: actorUserId,
        },
        input.expectedVersion,
        transaction,
      );

      await ReferralWorkflowHistory.create(
        {
          referralId: referral.id,
          organisationId,
          previousState: 'AWAITING_TRIAGE',
          newState: nextState,
          actionType: 'TRIAGE_ACCEPTED',
          actorUserId,
          comment: input.reason?.trim() ?? null,
          triageCycle: cycle,
          triageRuleId: referral.appliedTriageRuleId,
        },
        { transaction },
      );

      if (triageComplete) {
        await TriageAssignment.update(
          { status: 'SUPERSEDED' },
          {
            where: {
              referralId: referral.id,
              organisationId,
              triageCycle: cycle,
              status: 'PENDING',
            },
            transaction,
          },
        );

        await ReferralWorkflowHistory.create(
          {
            referralId: referral.id,
            organisationId,
            previousState: 'AWAITING_TRIAGE',
            newState: 'TRIAGED',
            actionType: 'TRIAGE_COMPLETED',
            actorUserId,
            triageCycle: cycle,
            triageRuleId: referral.appliedTriageRuleId,
          },
          { transaction },
        );

        webhookDeliveryIds.push(
          ...(await recordWebhookEventOutbox(
            {
              organisationId,
              referralId: referral.id,
              referenceNumber: referral.referenceNumber,
              eventType: 'referral.triaged',
              dedupeKey: `triaged:${String(referral.id)}:cycle:${String(cycle)}`,
              data: {
                status: 'TRIAGED',
                triageCycle: cycle,
                triagePriority: referral.triagePriority,
                version: nextVersion,
              },
            },
            transaction,
          )),
          ...(await recordWebhookEventOutbox(
            {
              organisationId,
              referralId: referral.id,
              referenceNumber: referral.referenceNumber,
              eventType: 'referral.status_changed',
              dedupeKey: `status:${String(referral.id)}:v:${String(nextVersion)}`,
              data: {
                previousStatus: 'AWAITING_TRIAGE',
                status: 'TRIAGED',
                version: nextVersion,
              },
            },
            transaction,
          )),
        );
      }

      await recordAuditLog(
        {
          organisationId,
          actor: { actorType: 'USER', actorUserId },
          entityType: 'REFERRAL',
          entityId: referral.id,
          action: triageComplete ? 'TRIAGE_COMPLETED' : 'TRIAGE_ACCEPTED',
          beforeData: { state: 'AWAITING_TRIAGE', currentAcceptanceCount: nextCount - 1 },
          afterData: {
            state: nextState,
            currentAcceptanceCount: nextCount,
            version: nextVersion,
          },
          metadata: { triageCycle: cycle, decision: 'ACCEPT' },
        },
        transaction,
      );

      realtimeEvents.push({
        eventType: triageComplete ? 'referral.status_changed' : 'referral.triage_decision',
        organisationId,
        referralId: referral.id,
        referenceNumber: referral.referenceNumber,
        state: nextState,
        previousState: 'AWAITING_TRIAGE',
        version: nextVersion,
        actorUserId,
        occurredAt: now.toISOString(),
      });

      return;
    }

    const isReject = input.decision === 'REJECT';
    const outcomeComment = input.reason?.trim() ?? '';
    const outcomeState = isReject ? 'REJECTED' : 'ON_HOLD';
    const actionType = isReject ? 'TRIAGE_REJECTED' : 'TRIAGE_ON_HOLD';
    const domainEventType = isReject ? 'referral.rejected' : 'referral.on_hold';
    const reasonFieldUpdates = isReject
      ? { rejectionReason: outcomeComment }
      : { onHoldReason: outcomeComment };

    await assignment.update({ status: outcomeState }, { transaction });
    await TriageAssignment.update(
      { status: 'SUPERSEDED' },
      {
        where: {
          referralId: referral.id,
          organisationId,
          triageCycle: cycle,
          status: 'PENDING',
        },
        transaction,
      },
    );

    const nextVersion = await applyVersionedReferralUpdate(
      referral,
      {
        state: outcomeState,
        ...reasonFieldUpdates,
        updatedByUserId: actorUserId,
      },
      input.expectedVersion,
      transaction,
    );

    await ReferralWorkflowHistory.create(
      {
        referralId: referral.id,
        organisationId,
        previousState: 'AWAITING_TRIAGE',
        newState: outcomeState,
        actionType,
        actorUserId,
        comment: outcomeComment,
        triageCycle: cycle,
        triageRuleId: referral.appliedTriageRuleId,
      },
      { transaction },
    );

    await recordAuditLog(
      {
        organisationId,
        actor: { actorType: 'USER', actorUserId },
        entityType: 'REFERRAL',
        entityId: referral.id,
        action: actionType,
        beforeData: { state: 'AWAITING_TRIAGE' },
        afterData: { state: outcomeState, ...reasonFieldUpdates, version: nextVersion },
        metadata: { triageCycle: cycle },
      },
      transaction,
    );

    webhookDeliveryIds.push(
      ...(await recordWebhookEventOutbox(
        {
          organisationId,
          referralId: referral.id,
          referenceNumber: referral.referenceNumber,
          eventType: 'referral.status_changed',
          dedupeKey: `status:${String(referral.id)}:v:${String(nextVersion)}`,
          data: {
            previousStatus: 'AWAITING_TRIAGE',
            status: outcomeState,
            reason: outcomeComment,
            version: nextVersion,
          },
        },
        transaction,
      )),
    );

    emailNotificationIds.push(
      ...(await recordRejectionOrHoldEmail(
        {
          referral,
          triageCycle: cycle,
          outcomeState,
          reason: outcomeComment,
        },
        transaction,
      )),
    );

    eventsToEmit.push({
      type: domainEventType,
      organisationId,
      referralId: referral.id,
      actorUserId,
      triageCycle: cycle,
      reason: outcomeComment,
      occurredAt: now.toISOString(),
    });
    realtimeEvents.push({
      eventType: domainEventType,
      organisationId,
      referralId: referral.id,
      referenceNumber: referral.referenceNumber,
      state: outcomeState,
      previousState: 'AWAITING_TRIAGE',
      version: nextVersion,
      actorUserId,
      occurredAt: now.toISOString(),
    });
  });

  for (const event of eventsToEmit) {
    await domainEventBus.publish(event);
  }
  await dispatchQueuedWebhookDeliveries(webhookDeliveryIds);
  await dispatchQueuedEmailNotifications(emailNotificationIds);
  for (const rtEvent of realtimeEvents) {
    await emitRealtimeReferralEvent(rtEvent);
  }

  return getReferralTriageDetails(organisationId, actorUserId, actorRole, referralId);
}

export async function reassignTriage(
  organisationId: number,
  adminUserId: number,
  referralId: number,
  input: ReassignTriageInput,
): Promise<TriageDetailsResponse> {
  const now = new Date();
  let nextVersion = 1;
  let referenceNumber = '';
  const emailNotificationIds: number[] = [];

  await sequelize.transaction(async (transaction) => {
    const referral = await Referral.findOne({
      where: { id: referralId, organisationId },
      transaction,
    });

    if (!referral) {
      throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
    }

    if (referral.state !== 'AWAITING_TRIAGE') {
      throw new AppError(
        'Triage can only be reassigned when referral is AWAITING_TRIAGE',
        409,
        'INVALID_STATE_TRANSITION',
      );
    }

    const targetUser = await User.findOne({
      where: { id: input.toUserId, organisationId },
      transaction,
    });

    if (!targetUser) {
      throw new AppError('Target user not found in this organisation', 404, 'USER_NOT_FOUND');
    }

    if (!targetUser.isActive) {
      throw new AppError('Cannot assign triage to an inactive user', 400, 'INACTIVE_ASSIGNEE');
    }

    if (targetUser.id === referral.submittedByUserId) {
      throw new AppError(
        'Cannot assign the referral submitter to triage their own referral',
        400,
        'SUBMITTER_CANNOT_BE_ASSIGNED',
      );
    }

    const evaluation = await TriageEvaluation.findOne({
      where: {
        referralId: referral.id,
        organisationId,
        triageCycle: referral.currentTriageCycle,
      },
      transaction,
    });

    const approverGroup = evaluation?.ruleSnapshot.approverGroup ?? 'ALL_CLINICIANS';
    if (approverGroup === 'ALL_CLINICIANS' && targetUser.role !== 'CLINICIAN') {
      throw new AppError(
        'Target assignee must be a Clinician under the applied triage rule',
        400,
        'INCOMPATIBLE_ASSIGNEE_ROLE',
      );
    }
    if (approverGroup === 'ALL_ADMINS' && targetUser.role !== 'ADMIN') {
      throw new AppError(
        'Target assignee must be an Admin under the applied triage rule',
        400,
        'INCOMPATIBLE_ASSIGNEE_ROLE',
      );
    }
    if (
      approverGroup === 'NAMED_USERS' &&
      targetUser.role !== 'CLINICIAN' &&
      targetUser.role !== 'ADMIN'
    ) {
      throw new AppError(
        'Target assignee must be a Clinician or Admin',
        400,
        'INCOMPATIBLE_ASSIGNEE_ROLE',
      );
    }

    const existingActive = await TriageAssignment.findOne({
      where: {
        referralId: referral.id,
        organisationId,
        triageCycle: referral.currentTriageCycle,
        userId: targetUser.id,
        status: { [Op.in]: ['PENDING', 'ACCEPTED', 'REJECTED', 'ON_HOLD'] },
      },
      transaction,
    });

    if (existingActive) {
      throw new AppError(
        'Target user already has an active or completed assignment for this triage cycle',
        409,
        'DUPLICATE_ASSIGNMENT',
      );
    }

    if (input.fromUserId) {
      const sourceAssignment = await TriageAssignment.findOne({
        where: {
          referralId: referral.id,
          organisationId,
          triageCycle: referral.currentTriageCycle,
          userId: input.fromUserId,
          status: 'PENDING',
        },
        transaction,
      });

      if (!sourceAssignment) {
        throw new AppError(
          'Source pending assignment not found for reassignment',
          404,
          'ASSIGNMENT_NOT_FOUND',
        );
      }

      await sourceAssignment.update(
        {
          status: 'REASSIGNED_OUT',
          assignedByUserId: adminUserId,
          reassignedAt: now,
        },
        { transaction },
      );
    }

    await TriageAssignment.create(
      {
        referralId: referral.id,
        organisationId,
        triageCycle: referral.currentTriageCycle,
        userId: targetUser.id,
        status: 'PENDING',
        assignedByUserId: adminUserId,
        reassignedAt: now,
      },
      { transaction },
    );

    nextVersion = await applyVersionedReferralUpdate(
      referral,
      {
        updatedByUserId: adminUserId,
      },
      input.expectedVersion,
      transaction,
    );
    referenceNumber = referral.referenceNumber;

    await ReferralWorkflowHistory.create(
      {
        referralId: referral.id,
        organisationId,
        previousState: 'AWAITING_TRIAGE',
        newState: 'AWAITING_TRIAGE',
        actionType: 'TRIAGE_REASSIGNED',
        actorUserId: adminUserId,
        comment: `Assigned triage to ${targetUser.firstName} ${targetUser.lastName}`,
        triageCycle: referral.currentTriageCycle,
        triageRuleId: referral.appliedTriageRuleId,
      },
      { transaction },
    );

    await recordAuditLog(
      {
        organisationId,
        actor: { actorType: 'USER', actorUserId: adminUserId },
        entityType: 'REFERRAL',
        entityId: referral.id,
        action: 'TRIAGE_REASSIGNED',
        beforeData: { fromUserId: input.fromUserId ?? null },
        afterData: { toUserId: targetUser.id, version: nextVersion },
        metadata: { triageCycle: referral.currentTriageCycle },
      },
      transaction,
    );

    emailNotificationIds.push(
      ...(await recordTriageAssignmentEmails(
        {
          referral,
          triageCycle: referral.currentTriageCycle,
          assigneeUserIds: [targetUser.id],
        },
        transaction,
      )),
    );
  });

  await dispatchQueuedEmailNotifications(emailNotificationIds);

  await domainEventBus.publish({
    type: 'referral.assigned',
    organisationId,
    referralId,
    actorUserId: adminUserId,
    assigneeUserIds: [input.toUserId],
    occurredAt: now.toISOString(),
  });
  await emitRealtimeReferralEvent({
    eventType: 'referral.reassigned',
    organisationId,
    referralId,
    referenceNumber,
    state: 'AWAITING_TRIAGE',
    previousState: 'AWAITING_TRIAGE',
    version: nextVersion,
    actorUserId: adminUserId,
    assigneeUserIds: [input.toUserId, ...(input.fromUserId ? [input.fromUserId] : [])],
    occurredAt: now.toISOString(),
  });

  return getReferralTriageDetails(organisationId, adminUserId, 'ADMIN', referralId);
}

export async function bookReferralAppointment(
  organisationId: number,
  actorUserId: number,
  referralId: number,
  input: BookAppointmentInput,
): Promise<ReferralDetailDto> {
  const webhookDeliveryIds: number[] = [];

  const rtEvent = await sequelize.transaction(
    async (transaction): Promise<RealtimeReferralEventPayload> => {
      const referral = await Referral.findOne({
        where: { id: referralId, organisationId },
        transaction,
      });

      if (!referral) {
        throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
      }

      if (referral.state !== 'TRIAGED' && referral.state !== 'BOOKED') {
        throw new AppError(
          `Cannot book appointment when referral is in ${referral.state} state`,
          409,
          'INVALID_STATE_TRANSITION',
        );
      }

      const previousState = referral.state;
      const isRebooking = previousState === 'BOOKED';
      const appointmentDate = new Date(input.appointmentAt);
      const bookedAt = new Date();
      const isLate =
        referral.urgentDeadlineAt !== null &&
        (bookedAt.getTime() > referral.urgentDeadlineAt.getTime() ||
          appointmentDate.getTime() > referral.urgentDeadlineAt.getTime());

      const previousBooking = isRebooking
        ? await ReferralBooking.findOne({
            where: { referralId: referral.id, organisationId },
            order: [['bookedAt', 'DESC']],
            transaction,
          })
        : null;

      const booking = await ReferralBooking.create(
        {
          referralId: referral.id,
          organisationId,
          appointmentAt: appointmentDate,
          appointmentReference: input.appointmentReference ?? null,
          bookedByUserId: actorUserId,
          bookedAt,
          isRebooking,
          isLate,
          previousBookingId: previousBooking?.id ?? null,
          previousAppointmentAt: previousBooking?.appointmentAt ?? null,
          previousAppointmentReference: previousBooking?.appointmentReference ?? null,
        },
        { transaction },
      );

      const nextVersion = await applyVersionedReferralUpdate(
        referral,
        {
          state: 'BOOKED',
          bookingStatus: isRebooking ? 'REBOOKED' : 'BOOKED',
          appointmentAt: appointmentDate,
          appointmentReference: input.appointmentReference ?? null,
          bookedByUserId: actorUserId,
          bookedAt,
          bookedLate: isLate,
          updatedByUserId: actorUserId,
        },
        input.expectedVersion,
        transaction,
      );

      await ReferralWorkflowHistory.create(
        {
          referralId: referral.id,
          organisationId,
          previousState,
          newState: 'BOOKED',
          actionType: isRebooking ? 'REBOOKED' : 'BOOKED',
          actorUserId,
          comment: isLate ? 'Booked past urgent deadline' : null,
          bookingId: booking.id,
        },
        { transaction },
      );

      await recordAuditLog(
        {
          organisationId,
          actor: { actorType: 'USER', actorUserId },
          entityType: 'REFERRAL',
          entityId: referral.id,
          action: isRebooking ? 'REBOOKED' : 'BOOKED',
          beforeData: {
            state: previousState,
            appointmentAt: previousBooking?.appointmentAt.toISOString() ?? null,
          },
          afterData: {
            state: 'BOOKED',
            appointmentAt: appointmentDate.toISOString(),
            appointmentReference: input.appointmentReference ?? null,
            bookedLate: isLate,
            version: nextVersion,
          },
        },
        transaction,
      );

      webhookDeliveryIds.push(
        ...(await recordWebhookEventOutbox(
          {
            organisationId,
            referralId: referral.id,
            referenceNumber: referral.referenceNumber,
            eventType: 'referral.booked',
            dedupeKey: `booked:${String(referral.id)}:booking:${String(booking.id)}`,
            data: {
              status: 'BOOKED',
              isRebooking,
              appointmentAt: appointmentDate.toISOString(),
              appointmentReference: input.appointmentReference ?? null,
              bookedLate: isLate,
              version: nextVersion,
            },
          },
          transaction,
        )),
      );

      if (previousState !== 'BOOKED') {
        webhookDeliveryIds.push(
          ...(await recordWebhookEventOutbox(
            {
              organisationId,
              referralId: referral.id,
              referenceNumber: referral.referenceNumber,
              eventType: 'referral.status_changed',
              dedupeKey: `status:${String(referral.id)}:v:${String(nextVersion)}`,
              data: {
                previousStatus: previousState,
                status: 'BOOKED',
                version: nextVersion,
              },
            },
            transaction,
          )),
        );
      }

      return {
        eventType: isRebooking ? 'referral.rebooked' : 'referral.booked',
        organisationId,
        referralId: referral.id,
        referenceNumber: referral.referenceNumber,
        state: 'BOOKED',
        previousState,
        version: nextVersion,
        actorUserId,
        occurredAt: bookedAt.toISOString(),
      };
    },
  );

  await dispatchQueuedWebhookDeliveries(webhookDeliveryIds);
  await emitRealtimeReferralEvent(rtEvent);

  return getOrganisationReferralDetail(organisationId, referralId);
}

export async function markReferralSeen(
  organisationId: number,
  actorUserId: number,
  referralId: number,
  input: MarkSeenInput,
): Promise<ReferralDetailDto> {
  const webhookDeliveryIds: number[] = [];

  const rtEvent = await sequelize.transaction(
    async (transaction): Promise<RealtimeReferralEventPayload> => {
      const referral = await Referral.findOne({
        where: { id: referralId, organisationId },
        transaction,
      });

      if (!referral) {
        throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
      }

      if (referral.state !== 'BOOKED') {
        throw new AppError(
          `Referral must be BOOKED before marking as SEEN (current state: ${referral.state})`,
          409,
          'INVALID_STATE_TRANSITION',
        );
      }

      const seenAt = new Date();
      const seenByDeadline = referral.urgentDeadlineAt
        ? seenAt.getTime() <= referral.urgentDeadlineAt.getTime()
        : null;

      const nextVersion = await applyVersionedReferralUpdate(
        referral,
        {
          state: 'SEEN',
          seenByUserId: actorUserId,
          seenAt,
          appointmentReference: input.appointmentReference,
          seenByDeadline,
          updatedByUserId: actorUserId,
        },
        input.expectedVersion,
        transaction,
      );

      await ReferralWorkflowHistory.create(
        {
          referralId: referral.id,
          organisationId,
          previousState: 'BOOKED',
          newState: 'SEEN',
          actionType: 'MARKED_SEEN',
          actorUserId,
          comment: `Appointment reference: ${input.appointmentReference}`,
        },
        { transaction },
      );

      await recordAuditLog(
        {
          organisationId,
          actor: { actorType: 'USER', actorUserId },
          entityType: 'REFERRAL',
          entityId: referral.id,
          action: 'MARKED_SEEN',
          beforeData: { state: 'BOOKED', seenAt: null },
          afterData: {
            state: 'SEEN',
            seenAt: seenAt.toISOString(),
            appointmentReference: input.appointmentReference,
            seenByDeadline,
            version: nextVersion,
          },
        },
        transaction,
      );

      webhookDeliveryIds.push(
        ...(await recordWebhookEventOutbox(
          {
            organisationId,
            referralId: referral.id,
            referenceNumber: referral.referenceNumber,
            eventType: 'referral.status_changed',
            dedupeKey: `status:${String(referral.id)}:v:${String(nextVersion)}`,
            data: {
              previousStatus: 'BOOKED',
              status: 'SEEN',
              seenAt: seenAt.toISOString(),
              appointmentReference: input.appointmentReference,
              version: nextVersion,
            },
          },
          transaction,
        )),
      );

      return {
        eventType: 'referral.seen',
        organisationId,
        referralId: referral.id,
        referenceNumber: referral.referenceNumber,
        state: 'SEEN',
        previousState: 'BOOKED',
        version: nextVersion,
        actorUserId,
        occurredAt: seenAt.toISOString(),
      };
    },
  );

  await dispatchQueuedWebhookDeliveries(webhookDeliveryIds);
  await emitRealtimeReferralEvent(rtEvent);

  return getOrganisationReferralDetail(organisationId, referralId);
}

export async function listReferralBookings(
  organisationId: number,
  actorUserId: number,
  actorRole: UserRole,
  referralId: number,
): Promise<ReferralBookingDto[]> {
  const referral = await Referral.findOne({
    where: { id: referralId, organisationId },
  });
  if (!referral) {
    throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
  }

  await assertClinicianReferralEligibility(organisationId, referralId, actorUserId, actorRole);

  const bookings = await ReferralBooking.findAll({
    where: { referralId, organisationId },
    include: [{ model: User, as: 'bookedByUser', required: true }],
    order: [['bookedAt', 'DESC']],
  });

  return bookings.map((booking) => ({
    id: booking.id,
    referralId: booking.referralId,
    appointmentAt: booking.appointmentAt.toISOString(),
    appointmentReference: booking.appointmentReference,
    bookedByUserId: booking.bookedByUserId,
    bookedByName: booking.bookedByUser
      ? `${booking.bookedByUser.firstName} ${booking.bookedByUser.lastName}`
      : 'Unknown User',
    bookedAt: booking.bookedAt.toISOString(),
    isRebooking: booking.isRebooking,
    isLate: booking.isLate,
    previousBookingId: booking.previousBookingId,
    previousAppointmentAt: booking.previousAppointmentAt
      ? booking.previousAppointmentAt.toISOString()
      : null,
    previousAppointmentReference: booking.previousAppointmentReference,
  }));
}

export async function listReferralWorkflowHistory(
  organisationId: number,
  actorUserId: number,
  actorRole: UserRole,
  referralId: number,
): Promise<WorkflowHistoryDto[]> {
  const referral = await Referral.findOne({
    where: { id: referralId, organisationId },
  });
  if (!referral) {
    throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
  }

  await assertClinicianReferralEligibility(organisationId, referralId, actorUserId, actorRole);

  const entries = await ReferralWorkflowHistory.findAll({
    where: { referralId, organisationId },
    include: [
      { model: User, as: 'actor', required: false },
      {
        model: ApiKey,
        as: 'actorApiKey',
        required: false,
        attributes: ['id', 'name', 'keyPrefix'],
      },
    ],
    order: [['createdAt', 'ASC']],
  });

  return entries.map((entry) => ({
    id: entry.id,
    previousState: entry.previousState,
    newState: entry.newState,
    actionType: entry.actionType,
    actorUserId: entry.actorUserId ?? entry.actorApiKeyId ?? null,
    actorName: entry.actor
      ? `${entry.actor.firstName} ${entry.actor.lastName}`
      : entry.actorApiKey
        ? `API Key (${entry.actorApiKey.keyPrefix})`
        : 'System',
    actorRole: entry.actor?.role ?? 'ADMIN',
    comment: entry.comment,
    triageCycle: entry.triageCycle,
    triageRuleId: entry.triageRuleId,
    bookingId: entry.bookingId,
    createdAt: entry.createdAt.toISOString(),
  }));
}

export async function checkAndPublishOverdueUrgentEvent(
  organisationId: number,
  referral: Referral,
): Promise<void> {
  if (
    isUrgentReferralOverdue({
      state: referral.state,
      urgentDeadlineAt: referral.urgentDeadlineAt,
      bookedAt: referral.bookedAt,
    })
  ) {
    await domainEventBus.publish({
      type: 'referral.urgent_deadline_passed',
      organisationId,
      referralId: referral.id,
      occurredAt: new Date().toISOString(),
    });
  }
}
