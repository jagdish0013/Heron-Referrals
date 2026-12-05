import type { UserRole } from '../../common/permissions.js';
import { isUrgentReferralOverdue } from '../../services/deadline.service.js';
import { toPatientDto, type PatientDto } from '../patients/patient.dto.js';

import type { Referral } from './referral.model.js';
import type {
  BookingStatus,
  ExtractedReferralFields,
  ManualCorrections,
  PatientMatchReason,
  PatientMatchStatus,
  ProcessingStatus,
  ReferralState,
  TriagePriority,
} from './referral.types.js';
import type { ReferralExtraction } from './referralExtraction.model.js';

export interface AssignedClinicianDto {
  id: number;
  fullName: string;
  role: UserRole;
  status: string;
}

export interface ReferralExtractionDto {
  rawTextLength: number;
  extractedFields: ExtractedReferralFields;
  manualCorrections: ManualCorrections | null;
  correctedByUserId: number | null;
  correctedAt: string | null;
}

export interface ReferralListItemDto {
  id: number;
  organisationId: number;
  referenceNumber: string;
  version: number;
  patientId: number | null;
  patient: PatientDto | null;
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
  assignedClinicians: AssignedClinicianDto[];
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

export interface ReferralDetailDto {
  id: number;
  organisationId: number;
  referenceNumber: string;
  version: number;
  patientId: number | null;
  patient: PatientDto | null;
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
  suggestedPatients: PatientDto[];
  extraction: ReferralExtractionDto | null;
  referringPractice: string | null;
  referringDoctor: string | null;
  letterDate: string | null;
  urgency: string | null;
  specialty: string | null;
  assignedClinicians: AssignedClinicianDto[];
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
  createdByUserId: number | null;
  updatedByUserId: number | null;
  externalReference: string | null;
  createdAt: string;
  updatedAt: string;
}

function toExtractionDto(
  extraction: ReferralExtraction | null | undefined,
): ReferralExtractionDto | null {
  if (!extraction) {
    return null;
  }
  return {
    rawTextLength: extraction.rawTextLength,
    extractedFields: extraction.extractedFields,
    manualCorrections: extraction.manualCorrections,
    correctedByUserId: extraction.correctedByUserId,
    correctedAt: extraction.correctedAt ? extraction.correctedAt.toISOString() : null,
  };
}

export function toReferralListItemDto(
  referral: Referral,
  assignedClinicians: AssignedClinicianDto[] = [],
): ReferralListItemDto {
  const extraction = referral.extraction;
  const corrections = extraction?.manualCorrections;
  const fields = extraction?.extractedFields;

  return {
    id: referral.id,
    organisationId: referral.organisationId,
    referenceNumber: referral.referenceNumber,
    version: referral.version,
    patientId: referral.patientId,
    patient: referral.patient ? toPatientDto(referral.patient) : null,
    originalFilename: referral.originalFilename,
    fileSize: referral.fileSize,
    mimeType: referral.mimeType,
    receivedAt: referral.receivedAt.toISOString(),
    state: referral.state,
    processingStatus: referral.processingStatus,
    processingError: referral.processingError,
    patientMatchStatus: referral.patientMatchStatus,
    extractedPatientName: corrections?.patientName ?? fields?.patientName.value ?? null,
    mrn: referral.patient?.mrn ?? corrections?.mrn ?? fields?.mrn.value ?? null,
    referringPractice:
      referral.referringPractice ??
      corrections?.referringPractice ??
      fields?.referringPractice.value ??
      null,
    referringDoctor:
      referral.referringDoctor ??
      corrections?.referringDoctor ??
      fields?.referringDoctor.value ??
      null,
    urgency: referral.urgency ?? corrections?.urgency ?? fields?.urgency.value ?? null,
    specialty: referral.specialty ?? corrections?.specialty ?? fields?.specialty.value ?? null,
    assignedClinicians,
    triagePriority: referral.triagePriority,
    requiredAcceptanceCount: referral.requiredAcceptanceCount,
    currentAcceptanceCount: referral.currentAcceptanceCount,
    submittedAt: referral.submittedAt ? referral.submittedAt.toISOString() : null,
    urgentDeadlineHours: referral.urgentDeadlineHours,
    urgentDeadlineAt: referral.urgentDeadlineAt ? referral.urgentDeadlineAt.toISOString() : null,
    urgentDeadlineTimezone: referral.urgentDeadlineTimezone,
    isOverdue: isUrgentReferralOverdue({
      state: referral.state,
      urgentDeadlineAt: referral.urgentDeadlineAt,
      bookedAt: referral.bookedAt,
    }),
    bookingStatus: referral.bookingStatus,
    appointmentAt: referral.appointmentAt ? referral.appointmentAt.toISOString() : null,
    bookedLate: referral.bookedLate,
    createdAt: referral.createdAt.toISOString(),
    updatedAt: referral.updatedAt.toISOString(),
  };
}

export function toReferralDetailDto(
  referral: Referral,
  suggestedPatients: PatientDto[] = [],
  assignedClinicians: AssignedClinicianDto[] = [],
): ReferralDetailDto {
  const extraction = referral.extraction;
  const corrections = extraction?.manualCorrections;
  const fields = extraction?.extractedFields;

  return {
    id: referral.id,
    organisationId: referral.organisationId,
    referenceNumber: referral.referenceNumber,
    version: referral.version,
    patientId: referral.patientId,
    patient: referral.patient ? toPatientDto(referral.patient) : null,
    originalFilename: referral.originalFilename,
    fileSize: referral.fileSize,
    mimeType: referral.mimeType,
    receivedAt: referral.receivedAt.toISOString(),
    state: referral.state,
    processingStatus: referral.processingStatus,
    processingError: referral.processingError,
    processingAttempts: referral.processingAttempts,
    processedAt: referral.processedAt ? referral.processedAt.toISOString() : null,
    patientMatchStatus: referral.patientMatchStatus,
    patientMatchReason: referral.patientMatchReason,
    suggestedPatientIds: referral.suggestedPatientIds ?? [],
    suggestedPatients,
    extraction: toExtractionDto(referral.extraction),
    referringPractice:
      referral.referringPractice ??
      corrections?.referringPractice ??
      fields?.referringPractice.value ??
      null,
    referringDoctor:
      referral.referringDoctor ??
      corrections?.referringDoctor ??
      fields?.referringDoctor.value ??
      null,
    letterDate: corrections?.letterDate ?? fields?.letterDate.value ?? null,
    urgency: referral.urgency ?? corrections?.urgency ?? fields?.urgency.value ?? null,
    specialty: referral.specialty ?? corrections?.specialty ?? fields?.specialty.value ?? null,
    assignedClinicians,
    submittedByUserId: referral.submittedByUserId,
    submittedAt: referral.submittedAt ? referral.submittedAt.toISOString() : null,
    currentTriageCycle: referral.currentTriageCycle,
    appliedTriageRuleId: referral.appliedTriageRuleId,
    triagePriority: referral.triagePriority,
    requiredAcceptanceCount: referral.requiredAcceptanceCount,
    currentAcceptanceCount: referral.currentAcceptanceCount,
    onHoldReason: referral.onHoldReason,
    rejectionReason: referral.rejectionReason,
    urgentDeadlineHours: referral.urgentDeadlineHours,
    urgentDeadlineAt: referral.urgentDeadlineAt ? referral.urgentDeadlineAt.toISOString() : null,
    urgentDeadlineTimezone: referral.urgentDeadlineTimezone,
    isOverdue: isUrgentReferralOverdue({
      state: referral.state,
      urgentDeadlineAt: referral.urgentDeadlineAt,
      bookedAt: referral.bookedAt,
    }),
    bookingStatus: referral.bookingStatus,
    appointmentAt: referral.appointmentAt ? referral.appointmentAt.toISOString() : null,
    appointmentReference: referral.appointmentReference,
    bookedByUserId: referral.bookedByUserId,
    bookedAt: referral.bookedAt ? referral.bookedAt.toISOString() : null,
    bookedLate: referral.bookedLate,
    seenByUserId: referral.seenByUserId,
    seenAt: referral.seenAt ? referral.seenAt.toISOString() : null,
    seenByDeadline: referral.seenByDeadline,
    createdByUserId: referral.createdByUserId,
    updatedByUserId: referral.updatedByUserId,
    externalReference: referral.externalReference,
    createdAt: referral.createdAt.toISOString(),
    updatedAt: referral.updatedAt.toISOString(),
  };
}
