import nodemailer, { type Transporter } from 'nodemailer';
import { Op, Sequelize, type Transaction, UniqueConstraintError } from 'sequelize';

import { env } from '../../config/env.js';
import { sequelize } from '../../database/index.js';
import { EmailNotification, Organisation, Patient, Referral, User } from '../../database/models.js';
import { logger } from '../../utils/logger.js';
import { recordAuditLog } from '../audit/audit.service.js';

import type { EmailNotificationStatus } from './emailNotification.model.js';
import { enqueueEmailNotification } from './emailQueue.js';
import { renderNotificationEmail } from './emailTemplates.js';

export interface SendMailInput {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailTransport {
  sendMail(input: SendMailInput): Promise<void>;
}

class NodemailerSmtpTransport implements EmailTransport {
  private readonly transporter: Transporter;

  constructor() {
    this.transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: false,
      tls: {
        rejectUnauthorized: false,
      },
    });
  }

  public async sendMail(input: SendMailInput): Promise<void> {
    await this.transporter.sendMail({
      from: input.from,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });
  }
}

let activeTransport: EmailTransport | null = null;

export function setEmailTransport(transport: EmailTransport | null): void {
  activeTransport = transport;
}

function getEmailTransport(): EmailTransport {
  activeTransport ??= new NodemailerSmtpTransport();
  return activeTransport;
}

function buildReferralLink(referralId: number): string {
  const base = env.APP_PUBLIC_BASE_URL.replace(/\/+$/, '');
  return `${base}/referrals/${String(referralId)}`;
}

async function resolveReferralDisplayContext(
  referral: Referral,
  transaction?: Transaction,
): Promise<{
  organisationName: string;
  organisationTimezone: string;
  patientName: string;
}> {
  const [org, patient] = await Promise.all([
    Organisation.findByPk(referral.organisationId, {
      attributes: ['id', 'name', 'timezone'],
      transaction,
    }),
    referral.patientId
      ? Patient.findByPk(referral.patientId, {
          attributes: ['id', 'fullName'],
          transaction,
        })
      : Promise.resolve(null),
  ]);

  return {
    organisationName: org?.name ?? 'Heron Clinic',
    organisationTimezone: org?.timezone ?? 'UTC',
    patientName: patient?.fullName ?? 'Linked Patient',
  };
}

async function createDeduplicatedNotification(
  params: {
    organisationId: number;
    referralId: number;
    recipientUserId: number;
    recipientEmail: string;
    notificationType: EmailNotification['notificationType'];
    dedupeKey: string;
    subject: string;
    templateData: Record<string, unknown>;
  },
  transaction?: Transaction,
): Promise<number | null> {
  try {
    const [record, created] = await EmailNotification.findOrCreate({
      where: {
        organisationId: params.organisationId,
        dedupeKey: params.dedupeKey,
      },
      defaults: {
        organisationId: params.organisationId,
        referralId: params.referralId,
        recipientUserId: params.recipientUserId,
        recipientEmail: params.recipientEmail,
        notificationType: params.notificationType,
        dedupeKey: params.dedupeKey,
        subject: params.subject,
        templateData: params.templateData,
        status: 'PENDING',
        attemptCount: 0,
        maxAttempts: env.EMAIL_MAX_ATTEMPTS,
        nextRetryAt: null,
      },
      transaction,
    });
    return created ? record.id : null;
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      return null;
    }
    throw error;
  }
}

export async function recordTriageAssignmentEmails(
  params: {
    referral: Referral;
    triageCycle: number;
    assigneeUserIds: number[];
  },
  transaction: Transaction,
): Promise<number[]> {
  if (params.assigneeUserIds.length === 0) {
    return [];
  }

  const [users, context] = await Promise.all([
    User.findAll({
      where: {
        organisationId: params.referral.organisationId,
        id: { [Op.in]: params.assigneeUserIds },
        isActive: true,
      },
      attributes: ['id', 'email'],
      transaction,
    }),
    resolveReferralDisplayContext(params.referral, transaction),
  ]);

  const createdIds: number[] = [];
  for (const recipient of users) {
    const templateData = {
      referenceNumber: params.referral.referenceNumber,
      patientName: context.patientName,
      specialty: params.referral.specialty ?? 'General',
      urgency: params.referral.urgency ?? 'Routine',
      receivedAt: params.referral.receivedAt.toISOString(),
      referralUrl: buildReferralLink(params.referral.id),
      organisationName: context.organisationName,
      organisationTimezone: context.organisationTimezone,
    };
    const rendered = renderNotificationEmail('TRIAGE_ASSIGNMENT', templateData);
    const id = await createDeduplicatedNotification(
      {
        organisationId: params.referral.organisationId,
        referralId: params.referral.id,
        recipientUserId: recipient.id,
        recipientEmail: recipient.email,
        notificationType: 'TRIAGE_ASSIGNMENT',
        dedupeKey: `triage_assign:${String(params.referral.id)}:cycle:${String(params.triageCycle)}:user:${String(recipient.id)}`,
        subject: rendered.subject,
        templateData,
      },
      transaction,
    );
    if (id) {
      createdIds.push(id);
    }
  }

  return createdIds;
}

export async function recordRejectionOrHoldEmail(
  params: {
    referral: Referral;
    triageCycle: number;
    outcomeState: 'REJECTED' | 'ON_HOLD';
    reason: string;
  },
  transaction: Transaction,
): Promise<number[]> {
  const recipientUserId = params.referral.submittedByUserId;
  if (!recipientUserId) {
    return [];
  }

  const [recipient, context] = await Promise.all([
    User.findOne({
      where: {
        id: recipientUserId,
        organisationId: params.referral.organisationId,
        isActive: true,
      },
      attributes: ['id', 'email'],
      transaction,
    }),
    resolveReferralDisplayContext(params.referral, transaction),
  ]);

  if (!recipient) {
    return [];
  }

  const notificationType =
    params.outcomeState === 'REJECTED' ? 'REFERRAL_REJECTED' : 'REFERRAL_ON_HOLD';

  const templateData = {
    referenceNumber: params.referral.referenceNumber,
    patientName: context.patientName,
    reason: params.reason,
    state: params.outcomeState,
    referralUrl: buildReferralLink(params.referral.id),
    organisationName: context.organisationName,
    organisationTimezone: context.organisationTimezone,
  };
  const rendered = renderNotificationEmail(notificationType, templateData);

  const id = await createDeduplicatedNotification(
    {
      organisationId: params.referral.organisationId,
      referralId: params.referral.id,
      recipientUserId: recipient.id,
      recipientEmail: recipient.email,
      notificationType,
      dedupeKey: `outcome:${String(params.referral.id)}:cycle:${String(params.triageCycle)}:state:${params.outcomeState}`,
      subject: rendered.subject,
      templateData,
    },
    transaction,
  );

  return id ? [id] : [];
}

export async function dispatchQueuedEmailNotifications(notificationIds: number[]): Promise<void> {
  for (const notificationId of notificationIds) {
    try {
      await enqueueEmailNotification({ notificationId });
    } catch {
      // Notification remains PENDING in email_notifications for periodic sweep pickup.
    }
  }
}

export async function sweepOverdueUrgentDeadlineEmailAlerts(
  referenceTime = new Date(),
): Promise<number[]> {
  const organisations = await Organisation.findAll({
    where: { isActive: true },
    attributes: ['id', 'name', 'timezone'],
  });

  if (organisations.length === 0) {
    return [];
  }

  const createdNotificationIds: number[] = [];

  for (const org of organisations) {
    const admins = await User.findAll({
      where: {
        organisationId: org.id,
        role: 'ADMIN',
        isActive: true,
      },
      attributes: ['id', 'email'],
    });

    if (admins.length === 0) {
      continue;
    }

    const overdueReferrals = await Referral.findAll({
      where: {
        organisationId: org.id,
        bookedAt: null,
        urgentDeadlineAt: { [Op.lte]: referenceTime },
        state: { [Op.in]: ['RECEIVED', 'AWAITING_TRIAGE', 'ON_HOLD', 'TRIAGED'] },
        [Op.and]: [
          Sequelize.literal(
            `NOT EXISTS (
              SELECT 1 FROM email_notifications en
              WHERE en.organisation_id = "Referral"."organisation_id"
                AND en.referral_id = "Referral"."id"
                AND en.notification_type = 'URGENT_DEADLINE_PASSED'
                AND en.dedupe_key LIKE (
                  'urgent_deadline:' || "Referral"."id"::text || ':dl:' ||
                  to_char("Referral"."urgent_deadline_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ||
                  ':user:%'
                )
            )`,
          ),
        ],
      },
      include: [
        {
          model: Patient,
          as: 'patient',
          required: false,
          attributes: ['id', 'fullName'],
        },
      ],
      order: [['urgentDeadlineAt', 'DESC']],
      limit: 100,
    });

    for (const referral of overdueReferrals) {
      if (!referral.urgentDeadlineAt || referral.bookedAt) {
        continue;
      }

      const patientName = referral.patient?.fullName ?? 'Linked Patient';

      let createdForReferral = false;
      for (const admin of admins) {
        const templateData = {
          referenceNumber: referral.referenceNumber,
          patientName,
          specialty: referral.specialty ?? 'General',
          state: referral.state,
          urgentDeadlineAt: referral.urgentDeadlineAt.toISOString(),
          referralUrl: buildReferralLink(referral.id),
          organisationName: org.name,
          organisationTimezone: org.timezone,
        };
        const rendered = renderNotificationEmail('URGENT_DEADLINE_PASSED', templateData);
        const id = await createDeduplicatedNotification({
          organisationId: referral.organisationId,
          referralId: referral.id,
          recipientUserId: admin.id,
          recipientEmail: admin.email,
          notificationType: 'URGENT_DEADLINE_PASSED',
          dedupeKey: `urgent_deadline:${String(referral.id)}:dl:${referral.urgentDeadlineAt.toISOString()}:user:${String(admin.id)}`,
          subject: rendered.subject,
          templateData,
        });

        if (id) {
          createdNotificationIds.push(id);
          createdForReferral = true;
        }
      }

      if (createdForReferral) {
        await recordAuditLog({
          organisationId: referral.organisationId,
          actor: { actorType: 'SYSTEM' },
          entityType: 'REFERRAL',
          entityId: referral.id,
          action: 'URGENT_DEADLINE_ALERT_QUEUED',
          metadata: {
            urgentDeadlineAt: referral.urgentDeadlineAt.toISOString(),
            adminCount: admins.length,
          },
        });
      }
    }
  }

  await dispatchQueuedEmailNotifications(createdNotificationIds);
  return createdNotificationIds;
}

export interface ProcessEmailResult {
  processed: boolean;
  status: EmailNotificationStatus | 'SKIPPED';
  nextRetryDelayMs?: number;
}

export async function processEmailNotification(
  notificationId: number,
  options: { transport?: EmailTransport; baseBackoffMs?: number } = {},
): Promise<ProcessEmailResult> {
  const claimed = await sequelize.transaction(async (transaction) => {
    const notification = await EmailNotification.findByPk(notificationId, {
      transaction,
      lock: { level: transaction.LOCK.UPDATE, of: EmailNotification },
      skipLocked: true,
    });

    if (!notification || notification.status === 'SENT') {
      return null;
    }

    if (notification.attemptCount >= notification.maxAttempts) {
      await notification.update({ status: 'FAILED', nextRetryAt: null }, { transaction });
      return null;
    }

    return notification;
  });

  if (!claimed) {
    return { processed: false, status: 'SKIPPED' };
  }

  if (claimed.notificationType === 'URGENT_DEADLINE_PASSED' && claimed.referralId) {
    const currentReferral = await Referral.findByPk(claimed.referralId);
    if (!currentReferral || currentReferral.bookedAt !== null) {
      await claimed.update({
        status: 'SENT',
        sentAt: new Date(),
        nextRetryAt: null,
        errorSummary: 'Suppressed: referral already booked prior to dispatch',
      });
      return { processed: true, status: 'SENT' };
    }
  }

  const now = new Date();
  const nextAttemptCount = claimed.attemptCount + 1;
  const rendered = renderNotificationEmail(claimed.notificationType, claimed.templateData);
  const transport = options.transport ?? getEmailTransport();

  try {
    await transport.sendMail({
      from: env.EMAIL_FROM,
      to: claimed.recipientEmail,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });

    await claimed.update({
      status: 'SENT',
      attemptCount: nextAttemptCount,
      lastAttemptAt: now,
      sentAt: now,
      nextRetryAt: null,
      errorSummary: null,
    });

    return { processed: true, status: 'SENT' };
  } catch (error) {
    const baseBackoff = options.baseBackoffMs ?? env.EMAIL_BASE_BACKOFF_MS;
    const reachedMax = nextAttemptCount >= claimed.maxAttempts;
    const delayMs = baseBackoff * 2 ** Math.max(0, nextAttemptCount - 1);
    const errorMessage = error instanceof Error ? error.message : 'SMTP delivery failed';

    await claimed.update({
      status: 'FAILED',
      attemptCount: nextAttemptCount,
      lastAttemptAt: now,
      nextRetryAt: reachedMax ? null : new Date(now.getTime() + delayMs),
      errorSummary: errorMessage.slice(0, 500),
    });

    logger.warn(
      { notificationId: claimed.id, attempt: nextAttemptCount, reachedMax, err: error },
      'Email notification delivery attempt failed',
    );

    if (!reachedMax) {
      try {
        await enqueueEmailNotification({ notificationId: claimed.id }, delayMs);
      } catch {
        // Periodic sweep handles retry if Redis enqueue fails.
      }
    }

    return {
      processed: true,
      status: 'FAILED',
      nextRetryDelayMs: reachedMax ? undefined : delayMs,
    };
  }
}

export async function sweepDueEmailNotifications(): Promise<number> {
  const now = new Date();
  const due = await EmailNotification.findAll({
    where: {
      status: { [Op.in]: ['PENDING', 'FAILED'] },
      attemptCount: { [Op.lt]: sequelize.col('max_attempts') },
      [Op.or]: [{ nextRetryAt: null }, { nextRetryAt: { [Op.lte]: now } }],
    },
    order: [['createdAt', 'ASC']],
    limit: 50,
  });

  let processedCount = 0;
  for (const entry of due) {
    const result = await processEmailNotification(entry.id);
    if (result.processed) {
      processedCount += 1;
    }
  }
  return processedCount;
}
