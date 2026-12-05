'use strict';

const crypto = require('node:crypto');

module.exports = {
  async up(queryInterface) {
    const now = new Date();
    const hourMs = 3600 * 1000;

    const [orgs] = await queryInterface.sequelize.query(
      "SELECT id, slug FROM organisations WHERE slug IN ('heron-clinic', 'bayside-medical')",
    );
    const orgIdBySlug = new Map(orgs.map((o) => [o.slug, Number(o.id)]));
    const orgAId = orgIdBySlug.get('heron-clinic');
    const orgBId = orgIdBySlug.get('bayside-medical');
    if (!orgAId || !orgBId) {
      return;
    }

    const [orgAUsers] = await queryInterface.sequelize.query(
      'SELECT id, email, role FROM users WHERE organisation_id = :orgId',
      { replacements: { orgId: orgAId } },
    );
    const orgAUserByEmail = new Map(orgAUsers.map((u) => [u.email, Number(u.id)]));
    const adminAId = orgAUserByEmail.get('admin.heron.a@yopmail.com');
    const clinicianA1Id = orgAUserByEmail.get('clinician.heron.a@yopmail.com');
    const clinicianA2Id = orgAUserByEmail.get('clinician2.heron.a@yopmail.com');
    const coordAId = orgAUserByEmail.get('coordinator.heron.a@yopmail.com');

    const [orgBUsers] = await queryInterface.sequelize.query(
      'SELECT id, email FROM users WHERE organisation_id = :orgId',
      { replacements: { orgId: orgBId } },
    );
    const orgBUserByEmail = new Map(orgBUsers.map((u) => [u.email, Number(u.id)]));
    const adminBId = orgBUserByEmail.get('admin.heron.b@yopmail.com');
    const coordBId = orgBUserByEmail.get('coordinator.heron.b@yopmail.com');

    if (!adminAId || !clinicianA1Id || !coordAId || !adminBId || !coordBId) {
      return;
    }

    // Add second patient to Org B so both organisations have multiple patients
    const [existingPatB2] = await queryInterface.sequelize.query(
      "SELECT id FROM patients WHERE organisation_id = :orgId AND normalized_full_name = 'olivia bennett' LIMIT 1",
      { replacements: { orgId: orgBId } },
    );
    if (existingPatB2.length === 0) {
      await queryInterface.bulkInsert('patients', [
        {
          organisation_id: orgBId,
          full_name: 'Olivia Bennett',
          normalized_full_name: 'olivia bennett',
          date_of_birth: '1978-04-12',
          mrn: 'BS-881204',
          created_by_user_id: adminBId,
          updated_by_user_id: adminBId,
          created_at: now,
          updated_at: now,
        },
      ]);
    }

    // Add a Bayside triage rule
    const [existingRuleB] = await queryInterface.sequelize.query(
      "SELECT id FROM triage_rules WHERE organisation_id = :orgId AND name = 'Bayside General Specialist Review' LIMIT 1",
      { replacements: { orgId: orgBId } },
    );
    if (existingRuleB.length === 0) {
      await queryInterface.bulkInsert('triage_rules', [
        {
          organisation_id: orgBId,
          name: 'Bayside General Specialist Review',
          description: 'Route urgent referrals in Bayside Medical to all active clinicians.',
          is_enabled: true,
          is_archived: false,
          sort_order: 0,
          condition_combinator: 'AND',
          outcome_type: 'REQUIRE_ACCEPTANCES',
          required_acceptance_count: 1,
          approver_group: 'ALL_CLINICIANS',
          named_user_ids: null,
          priority: 'HIGH',
          auto_reject_reason: null,
          created_by_user_id: adminBId,
          updated_by_user_id: adminBId,
          created_at: now,
          updated_at: now,
        },
      ]);
      const [createdRuleB] = await queryInterface.sequelize.query(
        "SELECT id FROM triage_rules WHERE organisation_id = :orgId AND name = 'Bayside General Specialist Review' LIMIT 1",
        { replacements: { orgId: orgBId } },
      );
      if (createdRuleB.length > 0) {
        await queryInterface.bulkInsert('triage_rule_conditions', [
          {
            triage_rule_id: Number(createdRuleB[0].id),
            organisation_id: orgBId,
            field: 'URGENCY',
            operator: 'EQUALS',
            value: JSON.stringify('Urgent'),
            sort_order: 0,
            created_at: now,
            updated_at: now,
          },
        ]);
      }
    }

    // Ensure denormalized dashboard columns are populated for earlier seeded referrals
    await queryInterface.sequelize.query(`
      UPDATE referrals r
      SET
        urgency = COALESCE(r.urgency, LEFT(COALESCE(re.manual_corrections->>'urgency', re.extracted_fields->'urgency'->>'value'), 24)),
        specialty = COALESCE(r.specialty, LEFT(COALESCE(re.manual_corrections->>'specialty', re.extracted_fields->'specialty'->>'value'), 40)),
        referring_practice = COALESCE(r.referring_practice, LEFT(COALESCE(re.manual_corrections->>'referringPractice', re.extracted_fields->'referringPractice'->>'value'), 200)),
        referring_doctor = COALESCE(r.referring_doctor, LEFT(COALESCE(re.manual_corrections->>'referringDoctor', re.extracted_fields->'referringDoctor'->>'value'), 200))
      FROM referral_extractions re
      WHERE re.referral_id = r.id;
    `);

    const [orgAPatients] = await queryInterface.sequelize.query(
      'SELECT id, normalized_full_name FROM patients WHERE organisation_id = :orgId',
      { replacements: { orgId: orgAId } },
    );
    const patientAByName = new Map(orgAPatients.map((p) => [p.normalized_full_name, Number(p.id)]));
    const patientA1Id = patientAByName.get('ada testwell') ?? null;
    const patientA2Id = patientAByName.get('arthur pendelton') ?? null;
    const patientA3Id = patientAByName.get('clara vance') ?? null;

    const [orgARules] = await queryInterface.sequelize.query(
      "SELECT id FROM triage_rules WHERE organisation_id = :orgId AND name = 'Urgent Cardiology Fast-Track' LIMIT 1",
      { replacements: { orgId: orgAId } },
    );
    const ruleA1Id = orgARules.length > 0 ? Number(orgARules[0].id) : null;

    const workflowReferrals = [
      {
        organisation_id: orgAId,
        patient_id: patientA1Id,
        reference_number: 'REF-DEMO-AWAIT',
        pdf_object_key: `organisations/${String(orgAId)}/referrals/seed-awaiting.pdf`,
        original_filename: 'ada-urgent-awaiting-triage.pdf',
        urgency: 'Urgent',
        specialty: 'Cardiology',
        referring_practice: 'Harbour Heart Clinic',
        referring_doctor: 'Dr Evelyn Hart',
        received_at: new Date(now.getTime() - 96 * hourMs),
        state: 'AWAITING_TRIAGE',
        submitted_by_user_id: coordAId,
        submitted_at: new Date(now.getTime() - 90 * hourMs),
        current_triage_cycle: 1,
        applied_triage_rule_id: ruleA1Id,
        triage_priority: 'URGENT',
        required_acceptance_count: 1,
        current_acceptance_count: 0,
        urgent_deadline_hours: 48,
        urgent_deadline_at: new Date(now.getTime() - 12 * hourMs),
        urgent_deadline_timezone: 'Australia/Sydney',
        created_by_user_id: coordAId,
        updated_by_user_id: coordAId,
      },
      {
        organisation_id: orgAId,
        patient_id: patientA2Id,
        reference_number: 'REF-DEMO-HOLD',
        pdf_object_key: `organisations/${String(orgAId)}/referrals/seed-hold.pdf`,
        original_filename: 'arthur-orthopaedics-hold.pdf',
        urgency: 'Soon',
        specialty: 'Orthopaedics',
        referring_practice: 'Northside General Practice',
        referring_doctor: 'Dr Owen Mercer',
        received_at: new Date(now.getTime() - 72 * hourMs),
        state: 'ON_HOLD',
        submitted_by_user_id: coordAId,
        submitted_at: new Date(now.getTime() - 68 * hourMs),
        current_triage_cycle: 1,
        triage_priority: 'NORMAL',
        required_acceptance_count: 1,
        current_acceptance_count: 0,
        on_hold_reason: 'Please attach recent lumbar MRI report before rescheduling triage.',
        created_by_user_id: coordAId,
        updated_by_user_id: clinicianA1Id,
      },
      {
        organisation_id: orgAId,
        patient_id: patientA3Id,
        reference_number: 'REF-DEMO-REJ',
        pdf_object_key: `organisations/${String(orgAId)}/referrals/seed-rejected.pdf`,
        original_filename: 'clara-dermatology-rejected.pdf',
        urgency: 'Routine',
        specialty: 'Dermatology',
        referring_practice: 'City Skin Clinic',
        referring_doctor: 'Dr Nia Cho',
        received_at: new Date(now.getTime() - 120 * hourMs),
        state: 'REJECTED',
        submitted_by_user_id: coordAId,
        submitted_at: new Date(now.getTime() - 115 * hourMs),
        current_triage_cycle: 1,
        triage_priority: 'LOW',
        required_acceptance_count: 1,
        current_acceptance_count: 0,
        rejection_reason:
          'Service not offered at this clinic campus; redirect to metropolitan hub.',
        created_by_user_id: coordAId,
        updated_by_user_id: clinicianA1Id,
      },
      {
        organisation_id: orgAId,
        patient_id: patientA2Id,
        reference_number: 'REF-DEMO-TRIAGE',
        pdf_object_key: `organisations/${String(orgAId)}/referrals/seed-triaged.pdf`,
        original_filename: 'arthur-gastro-triaged.pdf',
        urgency: 'Urgent',
        specialty: 'Gastroenterology',
        referring_practice: 'Riverside Medical Practice',
        referring_doctor: 'Dr Hannah Cole',
        received_at: new Date(now.getTime() - 36 * hourMs),
        state: 'TRIAGED',
        submitted_by_user_id: coordAId,
        submitted_at: new Date(now.getTime() - 32 * hourMs),
        current_triage_cycle: 1,
        triage_priority: 'URGENT',
        required_acceptance_count: 1,
        current_acceptance_count: 1,
        urgent_deadline_hours: 48,
        urgent_deadline_at: new Date(now.getTime() + 24 * hourMs),
        urgent_deadline_timezone: 'Australia/Sydney',
        created_by_user_id: coordAId,
        updated_by_user_id: clinicianA1Id,
      },
      {
        organisation_id: orgAId,
        patient_id: patientA1Id,
        reference_number: 'REF-DEMO-BOOKED',
        pdf_object_key: `organisations/${String(orgAId)}/referrals/seed-booked.pdf`,
        original_filename: 'ada-cardiology-booked.pdf',
        urgency: 'Urgent',
        specialty: 'Cardiology',
        referring_practice: 'Harbour Heart Clinic',
        referring_doctor: 'Dr Evelyn Hart',
        received_at: new Date(now.getTime() - 48 * hourMs),
        state: 'BOOKED',
        submitted_by_user_id: coordAId,
        submitted_at: new Date(now.getTime() - 44 * hourMs),
        current_triage_cycle: 1,
        applied_triage_rule_id: ruleA1Id,
        triage_priority: 'URGENT',
        required_acceptance_count: 1,
        current_acceptance_count: 1,
        urgent_deadline_hours: 48,
        urgent_deadline_at: new Date(now.getTime() + 12 * hourMs),
        urgent_deadline_timezone: 'Australia/Sydney',
        booking_status: 'BOOKED',
        appointment_at: new Date(now.getTime() + 72 * hourMs),
        appointment_reference: 'APT-DEMO-1001',
        booked_by_user_id: coordAId,
        booked_at: new Date(now.getTime() - 10 * hourMs),
        booked_late: false,
        created_by_user_id: coordAId,
        updated_by_user_id: coordAId,
      },
      {
        organisation_id: orgAId,
        patient_id: patientA3Id,
        reference_number: 'REF-DEMO-SEEN',
        pdf_object_key: `organisations/${String(orgAId)}/referrals/seed-seen.pdf`,
        original_filename: 'clara-neurology-seen.pdf',
        urgency: 'Urgent',
        specialty: 'Neurology',
        referring_practice: 'Harbour Family Health',
        referring_doctor: 'Dr Samuel Reid',
        received_at: new Date(now.getTime() - 140 * hourMs),
        state: 'SEEN',
        submitted_by_user_id: coordAId,
        submitted_at: new Date(now.getTime() - 135 * hourMs),
        current_triage_cycle: 1,
        triage_priority: 'HIGH',
        required_acceptance_count: 1,
        current_acceptance_count: 1,
        urgent_deadline_hours: 48,
        urgent_deadline_at: new Date(now.getTime() - 72 * hourMs),
        urgent_deadline_timezone: 'Australia/Sydney',
        booking_status: 'BOOKED',
        appointment_at: new Date(now.getTime() - 80 * hourMs),
        appointment_reference: 'APT-DEMO-0900',
        booked_by_user_id: coordAId,
        booked_at: new Date(now.getTime() - 110 * hourMs),
        booked_late: false,
        seen_by_user_id: clinicianA1Id,
        seen_at: new Date(now.getTime() - 78 * hourMs),
        seen_by_deadline: true,
        created_by_user_id: coordAId,
        updated_by_user_id: clinicianA1Id,
      },
    ];

    for (const ref of workflowReferrals) {
      const [existing] = await queryInterface.sequelize.query(
        'SELECT id FROM referrals WHERE organisation_id = :orgId AND reference_number = :refNum LIMIT 1',
        { replacements: { orgId: ref.organisation_id, refNum: ref.reference_number } },
      );
      if (existing.length > 0) {
        continue;
      }

      await queryInterface.bulkInsert('referrals', [
        {
          organisation_id: ref.organisation_id,
          patient_id: ref.patient_id,
          reference_number: ref.reference_number,
          version: 2,
          pdf_object_key: ref.pdf_object_key,
          original_filename: ref.original_filename,
          file_size: 4096,
          mime_type: 'application/pdf',
          received_at: ref.received_at,
          urgency: ref.urgency,
          specialty: ref.specialty,
          referring_practice: ref.referring_practice,
          referring_doctor: ref.referring_doctor,
          state: ref.state,
          processing_status: 'COMPLETED',
          processing_attempts: 1,
          processed_at: ref.received_at,
          patient_match_status: 'MATCH_FOUND',
          patient_match_reason: 'MRN',
          submitted_by_user_id: ref.submitted_by_user_id,
          submitted_at: ref.submitted_at,
          current_triage_cycle: ref.current_triage_cycle,
          applied_triage_rule_id: ref.applied_triage_rule_id ?? null,
          triage_priority: ref.triage_priority,
          required_acceptance_count: ref.required_acceptance_count,
          current_acceptance_count: ref.current_acceptance_count,
          on_hold_reason: ref.on_hold_reason ?? null,
          rejection_reason: ref.rejection_reason ?? null,
          urgent_deadline_hours: ref.urgent_deadline_hours ?? null,
          urgent_deadline_at: ref.urgent_deadline_at ?? null,
          urgent_deadline_timezone: ref.urgent_deadline_timezone ?? null,
          booking_status: ref.booking_status ?? null,
          appointment_at: ref.appointment_at ?? null,
          appointment_reference: ref.appointment_reference ?? null,
          booked_by_user_id: ref.booked_by_user_id ?? null,
          booked_at: ref.booked_at ?? null,
          booked_late: ref.booked_late ?? null,
          seen_by_user_id: ref.seen_by_user_id ?? null,
          seen_at: ref.seen_at ?? null,
          seen_by_deadline: ref.seen_by_deadline ?? null,
          created_by_user_id: ref.created_by_user_id,
          updated_by_user_id: ref.updated_by_user_id,
          created_at: ref.received_at,
          updated_at: now,
        },
      ]);

      const [createdRows] = await queryInterface.sequelize.query(
        'SELECT id FROM referrals WHERE organisation_id = :orgId AND reference_number = :refNum LIMIT 1',
        { replacements: { orgId: ref.organisation_id, refNum: ref.reference_number } },
      );
      if (createdRows.length === 0) {
        continue;
      }
      const referralId = Number(createdRows[0].id);

      await queryInterface.bulkInsert('triage_evaluations', [
        {
          referral_id: referralId,
          organisation_id: ref.organisation_id,
          triage_cycle: 1,
          submitted_by_user_id: coordAId,
          submitted_at: ref.submitted_at,
          evaluated_age_years: 45,
          organisation_timezone: 'Australia/Sydney',
          applied_rule_id: ref.applied_triage_rule_id ?? null,
          is_default_rule: !ref.applied_triage_rule_id,
          rule_snapshot: JSON.stringify({
            ruleId: ref.applied_triage_rule_id ?? null,
            name: ref.applied_triage_rule_id
              ? 'Urgent Cardiology Fast-Track'
              : 'Default Triage Policy',
            conditionCombinator: 'AND',
            conditions: [],
            outcomeType: 'REQUIRE_ACCEPTANCES',
            requiredAcceptanceCount: ref.required_acceptance_count,
            approverGroup: 'ALL_CLINICIANS',
            namedUserIds: null,
            priority: ref.triage_priority,
            autoRejectReason: null,
          }),
          evaluated_referral_snapshot: JSON.stringify({
            urgency: ref.urgency,
            specialty: ref.specialty,
            referringPractice: ref.referring_practice,
            patientDateOfBirth: '1980-01-01',
            patientAgeYears: 45,
          }),
          created_at: ref.submitted_at,
          updated_at: now,
        },
      ]);

      const assignmentStatus =
        ref.state === 'AWAITING_TRIAGE'
          ? 'PENDING'
          : ref.state === 'ON_HOLD'
            ? 'ON_HOLD'
            : ref.state === 'REJECTED'
              ? 'REJECTED'
              : 'ACCEPTED';

      await queryInterface.bulkInsert('triage_assignments', [
        {
          referral_id: referralId,
          organisation_id: ref.organisation_id,
          triage_cycle: 1,
          user_id: clinicianA1Id,
          status: assignmentStatus,
          assigned_by_user_id: coordAId,
          created_at: ref.submitted_at,
          updated_at: now,
        },
      ]);

      if (ref.state === 'AWAITING_TRIAGE' && clinicianA2Id) {
        await queryInterface.bulkInsert('triage_assignments', [
          {
            referral_id: referralId,
            organisation_id: ref.organisation_id,
            triage_cycle: 1,
            user_id: clinicianA2Id,
            status: 'PENDING',
            assigned_by_user_id: coordAId,
            created_at: ref.submitted_at,
            updated_at: now,
          },
        ]);
      }

      if (ref.state !== 'AWAITING_TRIAGE') {
        const decisionValue =
          ref.state === 'ON_HOLD' ? 'ON_HOLD' : ref.state === 'REJECTED' ? 'REJECT' : 'ACCEPT';
        await queryInterface.bulkInsert('triage_decisions', [
          {
            referral_id: referralId,
            organisation_id: ref.organisation_id,
            triage_cycle: 1,
            user_id: clinicianA1Id,
            decision: decisionValue,
            reason: ref.on_hold_reason ?? ref.rejection_reason ?? null,
            created_at: ref.submitted_at,
            updated_at: now,
          },
        ]);
      }

      if (ref.booked_at && ref.appointment_at) {
        await queryInterface.bulkInsert('referral_bookings', [
          {
            referral_id: referralId,
            organisation_id: ref.organisation_id,
            appointment_at: ref.appointment_at,
            appointment_reference: ref.appointment_reference,
            booked_by_user_id: ref.booked_by_user_id,
            booked_at: ref.booked_at,
            is_rebooking: false,
            is_late: Boolean(ref.booked_late),
            created_at: ref.booked_at,
            updated_at: ref.booked_at,
          },
        ]);
      }

      await queryInterface.bulkInsert('referral_workflow_history', [
        {
          referral_id: referralId,
          organisation_id: ref.organisation_id,
          previous_state: 'RECEIVED',
          new_state: ref.state === 'AWAITING_TRIAGE' ? 'AWAITING_TRIAGE' : ref.state,
          action_type:
            ref.state === 'AWAITING_TRIAGE'
              ? 'SUBMITTED_FOR_TRIAGE'
              : ref.state === 'ON_HOLD'
                ? 'TRIAGE_ON_HOLD'
                : ref.state === 'REJECTED'
                  ? 'TRIAGE_REJECTED'
                  : ref.state === 'TRIAGED'
                    ? 'TRIAGE_COMPLETED'
                    : ref.state === 'BOOKED'
                      ? 'BOOKED'
                      : 'MARKED_SEEN',
          actor_user_id: ref.updated_by_user_id,
          comment: ref.on_hold_reason ?? ref.rejection_reason ?? null,
          triage_cycle: 1,
          created_at: now,
        },
      ]);
    }
  },

  async down(queryInterface) {
    const refNums = [
      'REF-DEMO-AWAIT',
      'REF-DEMO-HOLD',
      'REF-DEMO-REJ',
      'REF-DEMO-TRIAGE',
      'REF-DEMO-BOOKED',
      'REF-DEMO-SEEN',
    ];
    const [referrals] = await queryInterface.sequelize.query(
      'SELECT id FROM referrals WHERE reference_number IN (:refNums)',
      { replacements: { refNums } },
    );
    const ids = referrals.map((r) => Number(r.id));
    if (ids.length > 0) {
      await queryInterface.bulkDelete('referral_workflow_history', { referral_id: ids });
      await queryInterface.bulkDelete('referral_bookings', { referral_id: ids });
      await queryInterface.bulkDelete('triage_decisions', { referral_id: ids });
      await queryInterface.bulkDelete('triage_assignments', { referral_id: ids });
      await queryInterface.bulkDelete('triage_evaluations', { referral_id: ids });
      await queryInterface.bulkDelete('referrals', { id: ids });
    }
    const [rulesB] = await queryInterface.sequelize.query(
      "SELECT id FROM triage_rules WHERE name = 'Bayside General Specialist Review'",
    );
    const ruleBIds = rulesB.map((r) => Number(r.id));
    if (ruleBIds.length > 0) {
      await queryInterface.bulkDelete('triage_rule_conditions', { triage_rule_id: ruleBIds });
      await queryInterface.bulkDelete('triage_rules', { id: ruleBIds });
    }
    await queryInterface.bulkDelete('patients', {
      normalized_full_name: 'olivia bennett',
    });
  },
};
