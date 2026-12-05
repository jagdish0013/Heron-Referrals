export const REFERRAL_STATES = [
  'RECEIVED',
  'AWAITING_TRIAGE',
  'ON_HOLD',
  'REJECTED',
  'TRIAGED',
  'BOOKED',
  'SEEN',
] as const;
export type ReferralState = (typeof REFERRAL_STATES)[number];

export const PROCESSING_STATUSES = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'] as const;
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

export const URGENCY_LEVELS = ['Routine', 'Soon', 'Urgent'] as const;
export type UrgencyLevel = (typeof URGENCY_LEVELS)[number];

export const SPECIALTIES = [
  'Cardiology',
  'Dermatology',
  'Orthopaedics',
  'Neurology',
  'Gastroenterology',
  'Other',
] as const;
export type ReferralSpecialty = (typeof SPECIALTIES)[number];

export const PATIENT_MATCH_STATUSES = [
  'MATCH_FOUND',
  'NO_MATCH_FOUND',
  'MULTIPLE_MATCHES',
  'MATCH_REQUIRES_CONFIRMATION',
] as const;
export type PatientMatchStatus = (typeof PATIENT_MATCH_STATUSES)[number];

export const PATIENT_MATCH_REASONS = [
  'MRN',
  'NAME_AND_DOB',
  'MANUAL_SELECTION',
  'CREATED_NEW',
  'NONE',
] as const;
export type PatientMatchReason = (typeof PATIENT_MATCH_REASONS)[number];

export const TRIAGE_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type TriagePriority = (typeof TRIAGE_PRIORITIES)[number];

export const BOOKING_STATUSES = ['UNBOOKED', 'BOOKED', 'REBOOKED'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const WORKFLOW_ACTION_TYPES = [
  'UPLOADED',
  'SUBMITTED_FOR_TRIAGE',
  'AUTO_REJECTED',
  'TRIAGE_ACCEPTED',
  'TRIAGE_REJECTED',
  'TRIAGE_ON_HOLD',
  'RESUBMITTED',
  'TRIAGE_COMPLETED',
  'TRIAGE_REASSIGNED',
  'BOOKED',
  'REBOOKED',
  'MARKED_SEEN',
] as const;
export type WorkflowActionType = (typeof WORKFLOW_ACTION_TYPES)[number];

export type FieldExtractionStatus = 'EXTRACTED' | 'MISSING' | 'AMBIGUOUS';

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
