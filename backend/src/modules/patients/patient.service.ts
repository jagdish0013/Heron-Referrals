import { Op, UniqueConstraintError, type Transaction, type WhereOptions } from 'sequelize';

import { AppError } from '../../common/errors.js';
import { sequelize } from '../../database/index.js';
import { Patient } from '../../database/models.js';
import { type AuditActorContext, recordAuditLog } from '../audit/audit.service.js';

import { toPatientDto, type PatientDto } from './patient.dto.js';
import type {
  CreatePatientInput,
  ListPatientsQuery,
  UpdatePatientInput,
} from './patient.schema.js';
import { normalizeMrn, normalizePatientName } from './patientNormalization.js';

export interface PaginatedPatientsResult {
  data: PatientDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export async function listOrganisationPatients(
  organisationId: number,
  query: ListPatientsQuery,
): Promise<PaginatedPatientsResult> {
  const where: WhereOptions<Patient> = {
    organisationId,
  };

  if (query.hasMrn === true) {
    where.mrn = { [Op.ne]: null };
  } else if (query.hasMrn === false) {
    where.mrn = null;
  }

  if (query.search && query.search.length > 0) {
    const trimmed = query.search.trim();
    const pattern = `%${trimmed}%`;
    const normalizedSearch = normalizePatientName(trimmed);
    const orFilters: WhereOptions<Patient>[] = [
      { fullName: { [Op.iLike]: pattern } },
      { mrn: { [Op.iLike]: pattern } },
    ];
    if (normalizedSearch.length > 0) {
      orFilters.push({ normalizedFullName: { [Op.iLike]: `%${normalizedSearch}%` } });
    }
    Object.assign(where, { [Op.or]: orFilters });
  }

  const offset = (query.page - 1) * query.limit;
  const { rows, count } = await Patient.findAndCountAll({
    where,
    order: [
      ['updatedAt', 'DESC'],
      ['fullName', 'ASC'],
    ],
    limit: query.limit,
    offset,
  });

  const totalPages = Math.max(1, Math.ceil(count / query.limit));

  return {
    data: rows.map(toPatientDto),
    pagination: {
      page: query.page,
      limit: query.limit,
      total: count,
      totalPages,
    },
  };
}

export async function getOrganisationPatientById(
  organisationId: number,
  patientId: number,
): Promise<PatientDto> {
  const patient = await Patient.findOne({
    where: {
      id: patientId,
      organisationId,
    },
  });

  if (!patient) {
    throw new AppError('Patient not found', 404, 'PATIENT_NOT_FOUND');
  }

  return toPatientDto(patient);
}

export async function createPatientRecord(
  organisationId: number,
  actorUserId: number,
  input: CreatePatientInput,
  transaction?: Transaction,
): Promise<Patient> {
  const displayFullName = input.fullName.trim().replace(/\s+/g, ' ');
  const normalizedFullName = normalizePatientName(displayFullName);
  if (!normalizedFullName) {
    throw new AppError('Patient full name must contain valid characters', 400, 'VALIDATION_ERROR');
  }

  const normalizedMrn = input.mrn ? normalizeMrn(input.mrn) : null;

  if (normalizedMrn) {
    const existingByMrn = await Patient.findOne({
      where: {
        organisationId,
        mrn: { [Op.iLike]: normalizedMrn },
      },
      transaction,
    });

    if (existingByMrn) {
      throw new AppError(
        'A patient with this MRN already exists in this organisation',
        409,
        'MRN_ALREADY_EXISTS',
      );
    }
  } else {
    const existingByNameDob = await Patient.findOne({
      where: {
        organisationId,
        normalizedFullName,
        dateOfBirth: input.dateOfBirth,
      },
      transaction,
    });

    if (existingByNameDob) {
      throw new AppError(
        'A patient with the same name and date of birth already exists in this organisation',
        409,
        'PATIENT_ALREADY_EXISTS',
      );
    }
  }

  try {
    const runCreate = async (tx: Transaction): Promise<Patient> => {
      const patient = await Patient.create(
        {
          organisationId,
          fullName: displayFullName,
          normalizedFullName,
          dateOfBirth: input.dateOfBirth,
          mrn: normalizedMrn,
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
        { transaction: tx },
      );

      await recordAuditLog(
        {
          organisationId,
          actor: { actorType: 'USER', actorUserId },
          entityType: 'PATIENT',
          entityId: patient.id,
          action: 'CREATED',
          afterData: {
            fullName: patient.fullName,
            dateOfBirth: patient.dateOfBirth,
            mrn: patient.mrn,
          },
        },
        tx,
      );

      return patient;
    };

    if (transaction) {
      return await runCreate(transaction);
    }
    return await sequelize.transaction(runCreate);
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      throw new AppError(
        'A patient with this MRN already exists in this organisation',
        409,
        'MRN_ALREADY_EXISTS',
      );
    }
    throw error;
  }
}

export async function createOrganisationPatient(
  organisationId: number,
  actorUserId: number,
  input: CreatePatientInput,
): Promise<PatientDto> {
  const created = await createPatientRecord(organisationId, actorUserId, input);
  return toPatientDto(created);
}

export async function updateOrganisationPatient(
  organisationId: number,
  actorUserId: number,
  patientId: number,
  input: UpdatePatientInput,
  actorContext?: AuditActorContext,
): Promise<PatientDto> {
  const updated = await sequelize.transaction(async (transaction) => {
    const patient = await Patient.findOne({
      where: {
        id: patientId,
        organisationId,
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!patient) {
      throw new AppError('Patient not found', 404, 'PATIENT_NOT_FOUND');
    }

    const beforeData = {
      fullName: patient.fullName,
      dateOfBirth: patient.dateOfBirth,
      mrn: patient.mrn,
    };

    if (input.fullName !== undefined) {
      const displayFullName = input.fullName.trim().replace(/\s+/g, ' ');
      const normalizedFullName = normalizePatientName(displayFullName);
      if (!normalizedFullName) {
        throw new AppError(
          'Patient full name must contain valid characters',
          400,
          'VALIDATION_ERROR',
        );
      }
      patient.fullName = displayFullName;
      patient.normalizedFullName = normalizedFullName;
    }

    if (input.dateOfBirth !== undefined) {
      patient.dateOfBirth = input.dateOfBirth;
    }

    if (input.mrn !== undefined) {
      const normalizedMrn = input.mrn ? normalizeMrn(input.mrn) : null;
      if (normalizedMrn) {
        const duplicateMrn = await Patient.findOne({
          where: {
            organisationId,
            mrn: { [Op.iLike]: normalizedMrn },
            id: { [Op.ne]: patientId },
          },
          transaction,
        });
        if (duplicateMrn) {
          throw new AppError(
            'A patient with this MRN already exists in this organisation',
            409,
            'MRN_ALREADY_EXISTS',
          );
        }
      }
      patient.mrn = normalizedMrn;
    }

    patient.updatedByUserId = actorUserId;

    try {
      await patient.save({ transaction });
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw new AppError(
          'A patient with this MRN already exists in this organisation',
          409,
          'MRN_ALREADY_EXISTS',
        );
      }
      throw error;
    }

    await recordAuditLog(
      {
        organisationId,
        actor: actorContext ?? { actorType: 'USER', actorUserId },
        entityType: 'PATIENT',
        entityId: patient.id,
        action: 'UPDATED',
        beforeData,
        afterData: {
          fullName: patient.fullName,
          dateOfBirth: patient.dateOfBirth,
          mrn: patient.mrn,
        },
      },
      transaction,
    );

    return patient;
  });

  return toPatientDto(updated);
}
