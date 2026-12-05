import { ApiKey } from '../modules/apiKeys/apiKey.model.js';
import { AuditLog } from '../modules/audit/auditLog.model.js';
import { RefreshToken } from '../modules/auth/refreshToken.model.js';
import { ReferralBooking } from '../modules/bookings/referralBooking.model.js';
import { EmailNotification } from '../modules/notifications/emailNotification.model.js';
import { Organisation } from '../modules/organisations/organisation.model.js';
import { Patient } from '../modules/patients/patient.model.js';
import { Referral } from '../modules/referrals/referral.model.js';
import { ReferralExtraction } from '../modules/referrals/referralExtraction.model.js';
import { ReferralWorkflowHistory } from '../modules/referrals/referralWorkflowHistory.model.js';
import { ReportExportJob } from '../modules/reports/reportExportJob.model.js';
import { TriageRule } from '../modules/rules/triageRule.model.js';
import { TriageRuleCondition } from '../modules/rules/triageRuleCondition.model.js';
import { TriageAssignment } from '../modules/triage/triageAssignment.model.js';
import { TriageDecision } from '../modules/triage/triageDecision.model.js';
import { TriageEvaluation } from '../modules/triage/triageEvaluation.model.js';
import { TriageNote } from '../modules/triage/triageNote.model.js';
import { User } from '../modules/users/user.model.js';
import { WebhookDelivery } from '../modules/webhooks/webhookDelivery.model.js';
import { WebhookEvent } from '../modules/webhooks/webhookEvent.model.js';
import { WebhookSubscription } from '../modules/webhooks/webhookSubscription.model.js';

Organisation.hasMany(User, { foreignKey: 'organisationId', as: 'users' });
User.belongsTo(Organisation, { foreignKey: 'organisationId', as: 'organisation' });

User.hasMany(RefreshToken, { foreignKey: 'userId', as: 'refreshTokens' });
RefreshToken.belongsTo(User, { foreignKey: 'userId', as: 'user' });
RefreshToken.belongsTo(Organisation, { foreignKey: 'organisationId', as: 'organisation' });

Organisation.hasMany(Patient, { foreignKey: 'organisationId', as: 'patients' });
Patient.belongsTo(Organisation, { foreignKey: 'organisationId', as: 'organisation' });

Organisation.hasMany(Referral, { foreignKey: 'organisationId', as: 'referrals' });
Referral.belongsTo(Organisation, { foreignKey: 'organisationId', as: 'organisation' });

Patient.hasMany(Referral, { foreignKey: 'patientId', as: 'referrals' });
Referral.belongsTo(Patient, { foreignKey: 'patientId', as: 'patient' });

Referral.hasOne(ReferralExtraction, { foreignKey: 'referralId', as: 'extraction' });
ReferralExtraction.belongsTo(Referral, { foreignKey: 'referralId', as: 'referral' });

TriageRule.hasMany(TriageRuleCondition, { foreignKey: 'triageRuleId', as: 'conditions' });
TriageRuleCondition.belongsTo(TriageRule, { foreignKey: 'triageRuleId', as: 'rule' });

Referral.hasMany(TriageEvaluation, { foreignKey: 'referralId', as: 'triageEvaluations' });
TriageEvaluation.belongsTo(Referral, { foreignKey: 'referralId', as: 'referral' });

Referral.hasMany(TriageAssignment, { foreignKey: 'referralId', as: 'triageAssignments' });
TriageAssignment.belongsTo(Referral, { foreignKey: 'referralId', as: 'referral' });
TriageAssignment.belongsTo(User, { foreignKey: 'userId', as: 'user' });

Referral.hasMany(TriageDecision, { foreignKey: 'referralId', as: 'triageDecisions' });
TriageDecision.belongsTo(Referral, { foreignKey: 'referralId', as: 'referral' });
TriageDecision.belongsTo(User, { foreignKey: 'userId', as: 'user' });

TriageNote.belongsTo(User, { foreignKey: 'authorUserId', as: 'author' });

Referral.hasMany(ReferralBooking, { foreignKey: 'referralId', as: 'bookings' });
ReferralBooking.belongsTo(Referral, { foreignKey: 'referralId', as: 'referral' });
ReferralBooking.belongsTo(User, { foreignKey: 'bookedByUserId', as: 'bookedByUser' });

Referral.hasMany(ReferralWorkflowHistory, { foreignKey: 'referralId', as: 'workflowHistory' });
ReferralWorkflowHistory.belongsTo(Referral, { foreignKey: 'referralId', as: 'referral' });
ReferralWorkflowHistory.belongsTo(User, { foreignKey: 'actorUserId', as: 'actor' });
ReferralWorkflowHistory.belongsTo(ApiKey, { foreignKey: 'actorApiKeyId', as: 'actorApiKey' });

Organisation.hasMany(ApiKey, { foreignKey: 'organisationId', as: 'apiKeys' });
ApiKey.belongsTo(Organisation, { foreignKey: 'organisationId', as: 'organisation' });
ApiKey.belongsTo(User, { foreignKey: 'createdByUserId', as: 'createdBy' });
ApiKey.belongsTo(User, { foreignKey: 'revokedByUserId', as: 'revokedBy' });

Organisation.hasMany(WebhookSubscription, { foreignKey: 'organisationId', as: 'webhooks' });
WebhookSubscription.belongsTo(Organisation, { foreignKey: 'organisationId', as: 'organisation' });
WebhookSubscription.belongsTo(User, { foreignKey: 'createdByUserId', as: 'createdBy' });

WebhookEvent.belongsTo(Organisation, { foreignKey: 'organisationId', as: 'organisation' });
WebhookEvent.belongsTo(Referral, { foreignKey: 'referralId', as: 'referral' });

WebhookDelivery.belongsTo(WebhookEvent, { foreignKey: 'webhookEventId', as: 'event' });
WebhookDelivery.belongsTo(WebhookSubscription, {
  foreignKey: 'webhookSubscriptionId',
  as: 'subscription',
});
WebhookEvent.hasMany(WebhookDelivery, { foreignKey: 'webhookEventId', as: 'deliveries' });
WebhookSubscription.hasMany(WebhookDelivery, {
  foreignKey: 'webhookSubscriptionId',
  as: 'deliveries',
});

AuditLog.belongsTo(Organisation, { foreignKey: 'organisationId', as: 'organisation' });
AuditLog.belongsTo(User, { foreignKey: 'actorUserId', as: 'actorUser' });
AuditLog.belongsTo(ApiKey, { foreignKey: 'actorApiKeyId', as: 'actorApiKey' });

EmailNotification.belongsTo(Organisation, { foreignKey: 'organisationId', as: 'organisation' });
EmailNotification.belongsTo(Referral, { foreignKey: 'referralId', as: 'referral' });
EmailNotification.belongsTo(User, { foreignKey: 'recipientUserId', as: 'recipientUser' });

ReportExportJob.belongsTo(Organisation, { foreignKey: 'organisationId', as: 'organisation' });
ReportExportJob.belongsTo(User, { foreignKey: 'requestedByUserId', as: 'requestedBy' });

export {
  ApiKey,
  AuditLog,
  EmailNotification,
  Organisation,
  Patient,
  Referral,
  ReferralBooking,
  ReferralExtraction,
  ReferralWorkflowHistory,
  RefreshToken,
  ReportExportJob,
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
};
