import { AppError } from '../../common/errors.js';
import type { UserRole } from '../../common/permissions.js';
import { Referral, TriageNote, User } from '../../database/models.js';
import { type AuditActorContext, recordAuditLog } from '../audit/audit.service.js';
import { assertClinicianReferralEligibility } from '../referrals/referral.service.js';

export interface TriageNoteDto {
  id: number;
  referralId: number;
  authorUserId: number;
  authorName: string;
  authorRole: UserRole;
  triageCycle: number;
  content: string;
  createdAt: string;
}

async function ensureNoteAccessAllowed(
  organisationId: number,
  referralId: number,
  actorUserId: number,
  actorRole: UserRole,
  action: 'READ' | 'WRITE',
  actorContext?: AuditActorContext,
): Promise<Referral> {
  if (actorRole !== 'ADMIN' && actorRole !== 'CLINICIAN') {
    throw new AppError('Triage notes are restricted to Clinicians and Admins', 403, 'FORBIDDEN');
  }

  const referral = await Referral.findOne({
    where: { id: referralId, organisationId },
  });
  if (!referral) {
    throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
  }

  await assertClinicianReferralEligibility(organisationId, referralId, actorUserId, actorRole);

  await recordAuditLog({
    organisationId,
    actor: actorContext ?? { actorType: 'USER', actorUserId },
    entityType: 'TRIAGE_NOTE',
    entityId: referral.id,
    action: action === 'READ' ? 'ACCESSED' : 'CREATED_NOTE',
    metadata: {
      referralId: referral.id,
      accessType: action,
      actorRole,
    },
  });

  return referral;
}

export async function listReferralTriageNotes(
  organisationId: number,
  actorUserId: number,
  actorRole: UserRole,
  referralId: number,
  actorContext?: AuditActorContext,
): Promise<TriageNoteDto[]> {
  await ensureNoteAccessAllowed(
    organisationId,
    referralId,
    actorUserId,
    actorRole,
    'READ',
    actorContext,
  );

  const notes = await TriageNote.findAll({
    where: { referralId, organisationId },
    include: [{ model: User, as: 'author', required: true }],
    order: [['createdAt', 'ASC']],
  });

  return notes.map((note) => ({
    id: note.id,
    referralId: note.referralId,
    authorUserId: note.authorUserId,
    authorName: note.author ? `${note.author.firstName} ${note.author.lastName}` : 'Unknown User',
    authorRole: note.author?.role ?? 'CLINICIAN',
    triageCycle: note.triageCycle,
    content: note.content,
    createdAt: note.createdAt.toISOString(),
  }));
}

export async function createReferralTriageNote(
  organisationId: number,
  actorUserId: number,
  actorRole: UserRole,
  referralId: number,
  content: string,
  actorContext?: AuditActorContext,
): Promise<TriageNoteDto> {
  const referral = await ensureNoteAccessAllowed(
    organisationId,
    referralId,
    actorUserId,
    actorRole,
    'WRITE',
    actorContext,
  );

  const note = await TriageNote.create({
    referralId: referral.id,
    organisationId,
    authorUserId: actorUserId,
    triageCycle: Math.max(1, referral.currentTriageCycle),
    content: content.trim(),
  });

  const author = await User.findByPk(actorUserId);

  return {
    id: note.id,
    referralId: note.referralId,
    authorUserId: note.authorUserId,
    authorName: author ? `${author.firstName} ${author.lastName}` : 'Unknown User',
    authorRole: author?.role ?? actorRole,
    triageCycle: note.triageCycle,
    content: note.content,
    createdAt: note.createdAt.toISOString(),
  };
}
