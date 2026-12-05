import type { UserRole } from './auth';

export type ReferralState =
  'RECEIVED' | 'AWAITING_TRIAGE' | 'ON_HOLD' | 'REJECTED' | 'TRIAGED' | 'BOOKED' | 'SEEN';

export type ProcessingStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
export type UrgencyLevel = 'Routine' | 'Soon' | 'Urgent';
export type ReferralSpecialty =
  'Cardiology' | 'Dermatology' | 'Orthopaedics' | 'Neurology' | 'Gastroenterology' | 'Other';

export type TriagePriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type BookingStatus = 'UNBOOKED' | 'BOOKED' | 'REBOOKED';

export type PatientMatchStatus =
  'MATCH_FOUND' | 'NO_MATCH_FOUND' | 'MULTIPLE_MATCHES' | 'MATCH_REQUIRES_CONFIRMATION';

export type PatientMatchReason =
  'MRN' | 'NAME_AND_DOB' | 'MANUAL_SELECTION' | 'CREATED_NEW' | 'NONE';

export type FieldExtractionStatus = 'EXTRACTED' | 'MISSING' | 'AMBIGUOUS';

export interface PatientRecord {
  id: number;
  organisationId: number;
  fullName: string;
  normalizedFullName: string;
  dateOfBirth: string;
  mrn: string | null;
  createdByUserId: number;
  updatedByUserId: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedPatientsResponse {
  data: PatientRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ListPatientsParams {
  page?: number;
  limit?: number;
  search?: string;
  hasMrn?: '' | 'true' | 'false';
}

export interface CreatePatientPayload {
  fullName: string;
  dateOfBirth: string;
  mrn?: string | null;
}

export interface UpdatePatientPayload {
  fullName?: string;
  dateOfBirth?: string;
  mrn?: string | null;
}

export interface ExtractedField<T = string> {
  value: T | null;
  confidence: number;
  status: FieldExtractionStatus;
  sourceLabel?: string;
}

export interface ExtractedReferralFields {
  patientName: ExtractedField;
  dateOfBirth: ExtractedField;
  mrn: ExtractedField;
  referringPractice: ExtractedField;
  referringDoctor: ExtractedField;
  letterDate: ExtractedField;
  urgency: ExtractedField<UrgencyLevel>;
  specialty: ExtractedField<ReferralSpecialty>;
}

export interface ManualCorrections {
  patientName?: string;
  dateOfBirth?: string;
  mrn?: string | null;
  referringPractice?: string;
  referringDoctor?: string;
  letterDate?: string;
  urgency?: UrgencyLevel;
  specialty?: ReferralSpecialty;
}

export interface ReferralExtraction {
  rawTextLength: number;
  extractedFields: ExtractedReferralFields;
  manualCorrections: ManualCorrections | null;
  correctedByUserId: number | null;
  correctedAt: string | null;
}

export type ReferralSortField =
  'receivedAt' | 'updatedAt' | 'urgentDeadlineAt' | 'patientName' | 'urgency' | 'state';

export interface AssignedClinician {
  id: number;
  fullName: string;
  role: UserRole;
  status: string;
}

export interface AssigneeFilterOption {
  id: number;
  firstName: string;
  lastName: string;
  role: UserRole;
}

export interface ReferralListItem {
  id: number;
  organisationId: number;
  referenceNumber: string;
  version: number;
  patientId: number | null;
  patient: PatientRecord | null;
  originalFilename: string;
  fileSize: number;
  mimeType: string;
  receivedAt: string;
  state: ReferralState;
  processingStatus: ProcessingStatus;
  processingError: string | null;
  patientMatchStatus: PatientMatchStatus | null;
  extractedPatientName: string | null;
  mrn: string | null;
  referringPractice: string | null;
  referringDoctor: string | null;
  urgency: string | null;
  specialty: string | null;
  assignedClinicians: AssignedClinician[];
  triagePriority: TriagePriority | null;
  requiredAcceptanceCount: number;
  currentAcceptanceCount: number;
  submittedAt: string | null;
  urgentDeadlineHours: number | null;
  urgentDeadlineAt: string | null;
  urgentDeadlineTimezone: string | null;
  isOverdue: boolean;
  bookingStatus: BookingStatus | null;
  appointmentAt: string | null;
  bookedLate: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedReferralsResponse {
  data: ReferralListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ListReferralsParams {
  page?: number;
  limit?: number;
  search?: string;
  state?: ReferralState | '';
  processingStatus?: ProcessingStatus | '';
  assignedClinicianId?: number;
  specialty?: ReferralSpecialty | '';
  urgency?: UrgencyLevel | '';
  receivedFrom?: string;
  receivedTo?: string;
  overdueOnly?: boolean;
  patientName?: string;
  mrn?: string;
  referringPractice?: string;
  sortBy?: ReferralSortField;
  sortOrder?: 'asc' | 'desc';
}

export interface ReferralDetail {
  id: number;
  organisationId: number;
  referenceNumber: string;
  version: number;
  patientId: number | null;
  patient: PatientRecord | null;
  originalFilename: string;
  fileSize: number;
  mimeType: string;
  receivedAt: string;
  state: ReferralState;
  processingStatus: ProcessingStatus;
  processingError: string | null;
  processingAttempts: number;
  processedAt: string | null;
  patientMatchStatus: PatientMatchStatus | null;
  patientMatchReason: PatientMatchReason | null;
  suggestedPatientIds: number[];
  suggestedPatients: PatientRecord[];
  extraction: ReferralExtraction | null;
  referringPractice: string | null;
  referringDoctor: string | null;
  letterDate: string | null;
  urgency: string | null;
  specialty: string | null;
  assignedClinicians: AssignedClinician[];
  submittedByUserId: number | null;
  submittedAt: string | null;
  currentTriageCycle: number;
  appliedTriageRuleId: number | null;
  triagePriority: TriagePriority | null;
  requiredAcceptanceCount: number;
  currentAcceptanceCount: number;
  onHoldReason: string | null;
  rejectionReason: string | null;
  urgentDeadlineHours: number | null;
  urgentDeadlineAt: string | null;
  urgentDeadlineTimezone: string | null;
  isOverdue: boolean;
  bookingStatus: BookingStatus | null;
  appointmentAt: string | null;
  appointmentReference: string | null;
  bookedByUserId: number | null;
  bookedAt: string | null;
  bookedLate: boolean | null;
  seenByUserId: number | null;
  seenAt: string | null;
  seenByDeadline: boolean | null;
  createdByUserId: number;
  updatedByUserId: number;
  createdAt: string;
  updatedAt: string;
}

export interface UploadReferralResponse {
  id: number;
  referenceNumber?: string;
  version?: number;
  state: ReferralState;
  processingStatus: ProcessingStatus;
  receivedAt: string;
  originalFilename: string;
  fileSize: number;
}

export type RuleConditionField = 'URGENCY' | 'SPECIALTY' | 'REFERRING_PRACTICE' | 'PATIENT_AGE';
export type RuleOperator = 'EQUALS' | 'NOT_EQUALS' | 'GREATER_THAN' | 'LESS_THAN' | 'IS_ONE_OF';
export type RuleCombinator = 'AND' | 'OR';
export type RuleOutcomeType = 'REQUIRE_ACCEPTANCES' | 'AUTO_REJECT';
export type ApproverGroup = 'ALL_CLINICIANS' | 'ALL_ADMINS' | 'NAMED_USERS';
export type RuleConditionValue = string | number | string[];

export interface TriageRuleCondition {
  id?: number;
  field: RuleConditionField;
  operator: RuleOperator;
  value: RuleConditionValue;
  sortOrder?: number;
}

export interface TriageRule {
  id: number;
  organisationId: number;
  name: string;
  description: string | null;
  isEnabled: boolean;
  sortOrder: number;
  conditionCombinator: RuleCombinator;
  conditions: TriageRuleCondition[];
  outcomeType: RuleOutcomeType;
  requiredAcceptanceCount: number | null;
  approverGroup: ApproverGroup | null;
  namedUserIds: number[] | null;
  priority: TriagePriority;
  autoRejectReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaveTriageRulePayload {
  name: string;
  description?: string | null;
  isEnabled: boolean;
  conditionCombinator: RuleCombinator;
  conditions: Array<{
    field: RuleConditionField;
    operator: RuleOperator;
    value: RuleConditionValue;
  }>;
  outcomeType: RuleOutcomeType;
  requiredAcceptanceCount?: number | null;
  approverGroup?: ApproverGroup | null;
  namedUserIds?: number[] | null;
  priority: TriagePriority;
  autoRejectReason?: string | null;
}

export type TriageDecisionType = 'ACCEPT' | 'REJECT' | 'ON_HOLD';

export interface TriageAssignment {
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

export interface TriageDecisionRecord {
  id: number;
  triageCycle: number;
  userId: number;
  userName: string;
  decision: TriageDecisionType;
  reason: string | null;
  createdAt: string;
}

export interface TriageDetails {
  referralId: number;
  state: ReferralState;
  currentTriageCycle: number;
  triagePriority: TriagePriority | null;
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
    ruleSnapshot: {
      ruleId: number | null;
      name: string;
      conditionCombinator: RuleCombinator;
      conditions: Array<{
        field: RuleConditionField;
        operator: RuleOperator;
        value: RuleConditionValue;
      }>;
      outcomeType: RuleOutcomeType;
      requiredAcceptanceCount: number | null;
      approverGroup: ApproverGroup | null;
      namedUserIds: number[] | null;
      priority: TriagePriority;
      autoRejectReason: string | null;
    };
    submittedAt: string;
  } | null;
  assignments: TriageAssignment[];
  decisions: TriageDecisionRecord[];
  canCurrentUserTriage: boolean;
}

export interface TriageNote {
  id: number;
  referralId: number;
  authorUserId: number;
  authorName: string;
  authorRole: UserRole;
  triageCycle: number;
  content: string;
  createdAt: string;
}

export interface ReferralBookingRecord {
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

export interface WorkflowHistoryEntry {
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

export interface TriageQueueItem extends ReferralListItem {
  myAssignmentStatus: string | null;
}

export interface PaginatedTriageQueueResponse {
  data: TriageQueueItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
