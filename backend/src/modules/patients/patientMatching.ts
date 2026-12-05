import { Op } from 'sequelize';

import type {
  ExtractedReferralFields,
  PatientMatchReason,
  PatientMatchStatus,
} from '../referrals/referral.types.js';

import { Patient } from './patient.model.js';
import { normalizeMrn, normalizePatientName } from './patientNormalization.js';

export interface PatientMatchEvaluation {
  status: PatientMatchStatus;
  reason: PatientMatchReason;
  suggestedPatientIds: number[];
}

export async function evaluatePatientMatch(
  organisationId: number,
  extracted: ExtractedReferralFields,
): Promise<PatientMatchEvaluation> {
  const extractedMrn = extracted.mrn.value?.trim();

  if (extractedMrn && extractedMrn.length > 0) {
    const normalizedMrn = normalizeMrn(extractedMrn);
    const mrnMatches = await Patient.findAll({
      where: {
        organisationId,
        mrn: {
          [Op.iLike]: normalizedMrn,
        },
      },
      order: [['createdAt', 'ASC']],
    });

    if (mrnMatches.length === 1 && mrnMatches[0]) {
      const requiresConfirmation =
        extracted.mrn.status === 'AMBIGUOUS' || extracted.mrn.confidence < 0.85;
      return {
        status: requiresConfirmation ? 'MATCH_REQUIRES_CONFIRMATION' : 'MATCH_FOUND',
        reason: 'MRN',
        suggestedPatientIds: [mrnMatches[0].id],
      };
    }

    if (mrnMatches.length > 1) {
      return {
        status: 'MULTIPLE_MATCHES',
        reason: 'MRN',
        suggestedPatientIds: mrnMatches.map((patient) => patient.id),
      };
    }

    return {
      status: 'NO_MATCH_FOUND',
      reason: 'NONE',
      suggestedPatientIds: [],
    };
  }

  const extractedName = extracted.patientName.value?.trim();
  const extractedDob = extracted.dateOfBirth.value?.trim();

  if (extractedName && extractedDob) {
    const normalizedName = normalizePatientName(extractedName);
    if (normalizedName.length > 0) {
      const nameDobMatches = await Patient.findAll({
        where: {
          organisationId,
          normalizedFullName: normalizedName,
          dateOfBirth: extractedDob,
        },
        order: [['createdAt', 'ASC']],
      });

      if (nameDobMatches.length === 1 && nameDobMatches[0]) {
        const lowOrAmbiguous =
          extracted.patientName.status === 'AMBIGUOUS' ||
          extracted.dateOfBirth.status === 'AMBIGUOUS' ||
          extracted.patientName.confidence < 0.85 ||
          extracted.dateOfBirth.confidence < 0.85;

        return {
          status: lowOrAmbiguous ? 'MATCH_REQUIRES_CONFIRMATION' : 'MATCH_FOUND',
          reason: 'NAME_AND_DOB',
          suggestedPatientIds: [nameDobMatches[0].id],
        };
      }

      if (nameDobMatches.length > 1) {
        return {
          status: 'MULTIPLE_MATCHES',
          reason: 'NAME_AND_DOB',
          suggestedPatientIds: nameDobMatches.map((patient) => patient.id),
        };
      }
    }
  }

  return {
    status: 'NO_MATCH_FOUND',
    reason: 'NONE',
    suggestedPatientIds: [],
  };
}
