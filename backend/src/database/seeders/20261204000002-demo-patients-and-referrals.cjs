'use strict';

const SEED_PATIENTS = [
  {
    key: 'ada',
    organisationSlug: 'heron-clinic',
    full_name: 'Ada Testwell',
    normalized_full_name: 'ada testwell',
    date_of_birth: '1958-03-14',
    mrn: 'HR-204811',
  },
  {
    key: 'arthur',
    organisationSlug: 'heron-clinic',
    full_name: 'Arthur Pendelton',
    normalized_full_name: 'arthur pendelton',
    date_of_birth: '1972-11-05',
    mrn: 'HR-204950',
  },
  {
    key: 'clara',
    organisationSlug: 'heron-clinic',
    full_name: 'Clara Vance',
    normalized_full_name: 'clara vance',
    date_of_birth: '1984-07-22',
    mrn: null,
  },
  {
    key: 'noah',
    organisationSlug: 'bayside-medical',
    full_name: 'Noah Gallagher',
    normalized_full_name: 'noah gallagher',
    date_of_birth: '1965-09-19',
    mrn: 'HR-204811',
  },
];

const SEED_REFERRALS = [
  {
    organisationSlug: 'heron-clinic',
    patientKey: 'ada',
    suggestedPatientKeys: ['ada'],
    pdfSuffix: 'seed-ada.pdf',
    original_filename: 'ada-testwell-cardiology.pdf',
    file_size: 4096,
    mime_type: 'application/pdf',
    state: 'RECEIVED',
    processing_status: 'COMPLETED',
    processing_attempts: 1,
    patient_match_status: 'MATCH_FOUND',
    patient_match_reason: 'MRN',
    extracted_fields: {
      patientName: {
        value: 'Ada Testwell',
        confidence: 0.96,
        status: 'EXTRACTED',
        sourceLabel: 'Patient',
      },
      dateOfBirth: {
        value: '1958-03-14',
        confidence: 0.95,
        status: 'EXTRACTED',
        sourceLabel: 'DOB',
      },
      mrn: { value: 'HR-204811', confidence: 0.97, status: 'EXTRACTED', sourceLabel: 'MRN' },
      referringPractice: {
        value: 'Riverside Medical Practice',
        confidence: 0.9,
        status: 'EXTRACTED',
        sourceLabel: 'Practice',
      },
      referringDoctor: {
        value: 'Dr Hannah Cole',
        confidence: 0.9,
        status: 'EXTRACTED',
        sourceLabel: 'Referring doctor',
      },
      letterDate: {
        value: '2026-12-01',
        confidence: 0.94,
        status: 'EXTRACTED',
        sourceLabel: 'Date',
      },
      urgency: { value: 'Urgent', confidence: 0.92, status: 'EXTRACTED', sourceLabel: 'Urgency' },
      specialty: {
        value: 'Cardiology',
        confidence: 0.92,
        status: 'EXTRACTED',
        sourceLabel: 'Specialty',
      },
    },
  },
  {
    organisationSlug: 'heron-clinic',
    patientKey: null,
    suggestedPatientKeys: ['clara'],
    pdfSuffix: 'seed-clara.pdf',
    original_filename: 'clara-vance-neurology.pdf',
    file_size: 3840,
    mime_type: 'application/pdf',
    state: 'RECEIVED',
    processing_status: 'COMPLETED',
    processing_attempts: 1,
    patient_match_status: 'MATCH_FOUND',
    patient_match_reason: 'NAME_AND_DOB',
    extracted_fields: {
      patientName: {
        value: 'VANCE, Clara',
        confidence: 0.93,
        status: 'EXTRACTED',
        sourceLabel: 'Name',
      },
      dateOfBirth: {
        value: '1984-07-22',
        confidence: 0.95,
        status: 'EXTRACTED',
        sourceLabel: 'Date of birth',
      },
      mrn: { value: null, confidence: 0, status: 'MISSING' },
      referringPractice: {
        value: 'Harbour Family Health',
        confidence: 0.88,
        status: 'EXTRACTED',
        sourceLabel: 'Practice',
      },
      referringDoctor: {
        value: 'Dr Samuel Reid',
        confidence: 0.89,
        status: 'EXTRACTED',
        sourceLabel: 'From',
      },
      letterDate: {
        value: '2026-12-02',
        confidence: 0.93,
        status: 'EXTRACTED',
        sourceLabel: 'Letter date',
      },
      urgency: { value: 'Soon', confidence: 0.86, status: 'EXTRACTED', sourceLabel: 'Priority' },
      specialty: {
        value: 'Neurology',
        confidence: 0.74,
        status: 'EXTRACTED',
        sourceLabel: 'Keyword match',
      },
    },
  },
  {
    organisationSlug: 'heron-clinic',
    patientKey: null,
    suggestedPatientKeys: null,
    pdfSuffix: 'seed-pending.pdf',
    original_filename: 'pending-dermatology-letter.pdf',
    file_size: 2910,
    mime_type: 'application/pdf',
    state: 'RECEIVED',
    processing_status: 'PENDING',
    processing_attempts: 0,
    patient_match_status: null,
    patient_match_reason: null,
    extracted_fields: null,
  },
  {
    organisationSlug: 'bayside-medical',
    patientKey: 'noah',
    suggestedPatientKeys: ['noah'],
    pdfSuffix: 'seed-noah.pdf',
    original_filename: 'noah-gallagher-ortho.pdf',
    file_size: 4210,
    mime_type: 'application/pdf',
    state: 'RECEIVED',
    processing_status: 'COMPLETED',
    processing_attempts: 1,
    patient_match_status: 'MATCH_FOUND',
    patient_match_reason: 'MRN',
    extracted_fields: {
      patientName: {
        value: 'Noah Gallagher',
        confidence: 0.95,
        status: 'EXTRACTED',
        sourceLabel: 'Patient',
      },
      dateOfBirth: {
        value: '1965-09-19',
        confidence: 0.94,
        status: 'EXTRACTED',
        sourceLabel: 'DOB',
      },
      mrn: {
        value: 'HR-204811',
        confidence: 0.96,
        status: 'EXTRACTED',
        sourceLabel: 'Hospital number',
      },
      referringPractice: {
        value: 'Southport GP Clinic',
        confidence: 0.89,
        status: 'EXTRACTED',
        sourceLabel: 'Practice',
      },
      referringDoctor: {
        value: 'Dr Emily Tran',
        confidence: 0.9,
        status: 'EXTRACTED',
        sourceLabel: 'Referring doctor',
      },
      letterDate: {
        value: '2026-12-03',
        confidence: 0.94,
        status: 'EXTRACTED',
        sourceLabel: 'Date',
      },
      urgency: { value: 'Routine', confidence: 0.9, status: 'EXTRACTED', sourceLabel: 'Urgency' },
      specialty: {
        value: 'Orthopaedics',
        confidence: 0.91,
        status: 'EXTRACTED',
        sourceLabel: 'Specialty',
      },
    },
  },
];

module.exports = {
  async up(queryInterface) {
    const now = new Date();
    const orgIdBySlug = new Map();
    const actorByOrgId = new Map();
    const patientIdByKey = new Map();

    const [orgs] = await queryInterface.sequelize.query(
      "SELECT id, slug FROM organisations WHERE slug IN ('heron-clinic', 'bayside-medical')",
    );

    for (const org of orgs) {
      const orgId = Number(org.id);
      orgIdBySlug.set(org.slug, orgId);
      const [users] = await queryInterface.sequelize.query(
        'SELECT id FROM users WHERE organisation_id = :orgId ORDER BY created_at ASC LIMIT 1',
        { replacements: { orgId } },
      );
      if (users.length > 0) {
        actorByOrgId.set(orgId, Number(users[0].id));
      }
    }

    for (const patient of SEED_PATIENTS) {
      const organisationId = orgIdBySlug.get(patient.organisationSlug);
      const actorId = actorByOrgId.get(organisationId);
      if (!organisationId || !actorId) {
        continue;
      }

      const [existing] = await queryInterface.sequelize.query(
        'SELECT id FROM patients WHERE organisation_id = :organisationId AND normalized_full_name = :normalizedName AND date_of_birth = :dob LIMIT 1',
        {
          replacements: {
            organisationId,
            normalizedName: patient.normalized_full_name,
            dob: patient.date_of_birth,
          },
        },
      );

      if (existing.length > 0) {
        patientIdByKey.set(patient.key, Number(existing[0].id));
      } else {
        await queryInterface.bulkInsert('patients', [
          {
            organisation_id: organisationId,
            full_name: patient.full_name,
            normalized_full_name: patient.normalized_full_name,
            date_of_birth: patient.date_of_birth,
            mrn: patient.mrn,
            created_by_user_id: actorId,
            updated_by_user_id: actorId,
            created_at: now,
            updated_at: now,
          },
        ]);
        const [created] = await queryInterface.sequelize.query(
          'SELECT id FROM patients WHERE organisation_id = :organisationId AND normalized_full_name = :normalizedName AND date_of_birth = :dob LIMIT 1',
          {
            replacements: {
              organisationId,
              normalizedName: patient.normalized_full_name,
              dob: patient.date_of_birth,
            },
          },
        );
        if (created.length > 0) {
          patientIdByKey.set(patient.key, Number(created[0].id));
        }
      }
    }

    for (const referral of SEED_REFERRALS) {
      const organisationId = orgIdBySlug.get(referral.organisationSlug);
      const actorId = actorByOrgId.get(organisationId);
      if (!organisationId || !actorId) {
        continue;
      }

      const [existing] = await queryInterface.sequelize.query(
        'SELECT id FROM referrals WHERE organisation_id = :organisationId AND original_filename = :filename LIMIT 1',
        { replacements: { organisationId, filename: referral.original_filename } },
      );

      if (existing.length === 0) {
        const linkedPatientId = referral.patientKey
          ? (patientIdByKey.get(referral.patientKey) ?? null)
          : null;
        const suggestedIds = referral.suggestedPatientKeys
          ? referral.suggestedPatientKeys
              .map((key) => patientIdByKey.get(key))
              .filter((id) => typeof id === 'number')
          : null;

        await queryInterface.bulkInsert('referrals', [
          {
            organisation_id: organisationId,
            patient_id: linkedPatientId,
            pdf_object_key: `organisations/${String(organisationId)}/referrals/${referral.pdfSuffix}`,
            original_filename: referral.original_filename,
            file_size: referral.file_size,
            mime_type: referral.mime_type,
            received_at: now,
            state: referral.state,
            processing_status: referral.processing_status,
            processing_attempts: referral.processing_attempts,
            processed_at: referral.processing_status === 'COMPLETED' ? now : null,
            patient_match_status: referral.patient_match_status,
            patient_match_reason: referral.patient_match_reason,
            suggested_patient_ids: suggestedIds ? JSON.stringify(suggestedIds) : null,
            created_by_user_id: actorId,
            updated_by_user_id: actorId,
            created_at: now,
            updated_at: now,
          },
        ]);

        const [createdReferral] = await queryInterface.sequelize.query(
          'SELECT id FROM referrals WHERE organisation_id = :organisationId AND original_filename = :filename LIMIT 1',
          { replacements: { organisationId, filename: referral.original_filename } },
        );

        if (createdReferral.length > 0 && referral.extracted_fields) {
          await queryInterface.bulkInsert('referral_extractions', [
            {
              referral_id: Number(createdReferral[0].id),
              organisation_id: organisationId,
              raw_text_length: 420,
              extracted_fields: JSON.stringify(referral.extracted_fields),
              manual_corrections: null,
              created_at: now,
              updated_at: now,
            },
          ]);
        }
      }
    }
  },

  async down(queryInterface) {
    const filenames = SEED_REFERRALS.map((r) => r.original_filename);
    const [referrals] = await queryInterface.sequelize.query(
      'SELECT id FROM referrals WHERE original_filename IN (:filenames)',
      { replacements: { filenames } },
    );
    const referralIds = referrals.map((r) => Number(r.id));
    if (referralIds.length > 0) {
      await queryInterface.bulkDelete('referral_extractions', { referral_id: referralIds });
      await queryInterface.bulkDelete('referrals', { id: referralIds });
    }
    await queryInterface.bulkDelete('patients', {
      normalized_full_name: SEED_PATIENTS.map((p) => p.normalized_full_name),
    });
  },
};
