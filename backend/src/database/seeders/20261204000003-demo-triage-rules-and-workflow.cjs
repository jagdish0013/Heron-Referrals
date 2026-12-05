'use strict';

const bcrypt = require('bcryptjs');

const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS || 10);

module.exports = {
  async up(queryInterface) {
    const now = new Date();
    const [orgs] = await queryInterface.sequelize.query(
      "SELECT id FROM organisations WHERE slug = 'heron-clinic' LIMIT 1",
    );
    if (orgs.length === 0) {
      return;
    }
    const orgId = Number(orgs[0].id);

    const [admins] = await queryInterface.sequelize.query(
      "SELECT id FROM users WHERE organisation_id = :orgId AND role = 'ADMIN' ORDER BY created_at ASC LIMIT 1",
      { replacements: { orgId } },
    );
    if (admins.length === 0) {
      return;
    }
    const adminId = Number(admins[0].id);

    const clinician2Email = 'clinician2.heron.a@yopmail.com';
    const legacyClinician2Email = 'clinician2@heronclinic.example';
    const [existingClinician2] = await queryInterface.sequelize.query(
      'SELECT id FROM users WHERE organisation_id = :orgId AND email = :email LIMIT 1',
      { replacements: { orgId, email: clinician2Email } },
    );
    if (existingClinician2.length === 0) {
      const [legacyClinician2] = await queryInterface.sequelize.query(
        'SELECT id FROM users WHERE organisation_id = :orgId AND email = :legacyEmail LIMIT 1',
        { replacements: { orgId, legacyEmail: legacyClinician2Email } },
      );
      if (legacyClinician2.length > 0) {
        await queryInterface.sequelize.query(
          'UPDATE users SET email = :email, updated_at = :now WHERE id = :id',
          {
            replacements: {
              email: clinician2Email,
              now,
              id: Number(legacyClinician2[0].id),
            },
          },
        );
      } else {
        const passwordHash = await bcrypt.hash('HeronDemo!2026', BCRYPT_ROUNDS);
        await queryInterface.bulkInsert('users', [
          {
            organisation_id: orgId,
            first_name: 'Elena',
            last_name: 'Rostova',
            email: clinician2Email,
            password_hash: passwordHash,
            role: 'CLINICIAN',
            timezone: 'Australia/Sydney',
            is_active: true,
            created_at: now,
            updated_at: now,
          },
        ]);
      }
    }

    const demoRules = [
      {
        name: 'Urgent Cardiology Fast-Track',
        description: 'Prioritize urgent cardiology referrals for single clinician sign-off.',
        sort_order: 0,
        condition_combinator: 'AND',
        outcome_type: 'REQUIRE_ACCEPTANCES',
        required_acceptance_count: 1,
        approver_group: 'ALL_CLINICIANS',
        priority: 'URGENT',
        conditions: [
          {
            field: 'URGENCY',
            operator: 'EQUALS',
            value: JSON.stringify('Urgent'),
            sort_order: 0,
          },
          {
            field: 'SPECIALTY',
            operator: 'EQUALS',
            value: JSON.stringify('Cardiology'),
            sort_order: 1,
          },
        ],
      },
      {
        name: 'Senior Patient Dual Clinician Review',
        description: 'Patients over 65 require two clinician acceptances.',
        sort_order: 1,
        condition_combinator: 'AND',
        outcome_type: 'REQUIRE_ACCEPTANCES',
        required_acceptance_count: 2,
        approver_group: 'ALL_CLINICIANS',
        priority: 'HIGH',
        conditions: [
          {
            field: 'PATIENT_AGE',
            operator: 'GREATER_THAN',
            value: JSON.stringify(65),
            sort_order: 0,
          },
        ],
      },
    ];

    for (const rule of demoRules) {
      const [existingRule] = await queryInterface.sequelize.query(
        'SELECT id FROM triage_rules WHERE organisation_id = :orgId AND name = :name LIMIT 1',
        { replacements: { orgId, name: rule.name } },
      );
      if (existingRule.length === 0) {
        await queryInterface.bulkInsert('triage_rules', [
          {
            organisation_id: orgId,
            name: rule.name,
            description: rule.description,
            is_enabled: true,
            is_archived: false,
            sort_order: rule.sort_order,
            condition_combinator: rule.condition_combinator,
            outcome_type: rule.outcome_type,
            required_acceptance_count: rule.required_acceptance_count,
            approver_group: rule.approver_group,
            named_user_ids: null,
            priority: rule.priority,
            auto_reject_reason: null,
            created_by_user_id: adminId,
            updated_by_user_id: adminId,
            created_at: now,
            updated_at: now,
          },
        ]);

        const [createdRule] = await queryInterface.sequelize.query(
          'SELECT id FROM triage_rules WHERE organisation_id = :orgId AND name = :name LIMIT 1',
          { replacements: { orgId, name: rule.name } },
        );
        if (createdRule.length > 0) {
          const ruleId = Number(createdRule[0].id);
          await queryInterface.bulkInsert(
            'triage_rule_conditions',
            rule.conditions.map((cond) => ({
              ...cond,
              triage_rule_id: ruleId,
              organisation_id: orgId,
              created_at: now,
              updated_at: now,
            })),
          );
        }
      }
    }
  },

  async down(queryInterface) {
    const ruleNames = ['Urgent Cardiology Fast-Track', 'Senior Patient Dual Clinician Review'];
    const [rules] = await queryInterface.sequelize.query(
      'SELECT id FROM triage_rules WHERE name IN (:ruleNames)',
      { replacements: { ruleNames } },
    );
    const ruleIds = rules.map((r) => Number(r.id));
    if (ruleIds.length > 0) {
      await queryInterface.bulkDelete('triage_rule_conditions', { triage_rule_id: ruleIds });
      await queryInterface.bulkDelete('triage_rules', { id: ruleIds });
    }
    await queryInterface.bulkDelete('users', {
      email: ['clinician2.heron.a@yopmail.com', 'clinician2@heronclinic.example'],
    });
  },
};
