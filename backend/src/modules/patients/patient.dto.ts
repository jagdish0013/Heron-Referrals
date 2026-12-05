import type { Patient } from './patient.model.js';

export interface PatientDto {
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

export function toPatientDto(patient: Patient): PatientDto {
  return {
    id: patient.id,
    organisationId: patient.organisationId,
    fullName: patient.fullName,
    normalizedFullName: patient.normalizedFullName,
    dateOfBirth: patient.dateOfBirth,
    mrn: patient.mrn,
    createdByUserId: patient.createdByUserId,
    updatedByUserId: patient.updatedByUserId,
    createdAt: patient.createdAt.toISOString(),
    updatedAt: patient.updatedAt.toISOString(),
  };
}
