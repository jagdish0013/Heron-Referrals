'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        'referrals',
        'version',
        {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 1,
        },
        { transaction },
      );

      await queryInterface.addColumn(
        'referrals',
        'reference_number',
        {
          type: Sequelize.STRING(32),
          allowNull: true,
        },
        { transaction },
      );

      await queryInterface.addColumn(
        'referrals',
        'urgency',
        {
          type: Sequelize.STRING(24),
          allowNull: true,
        },
        { transaction },
      );

      await queryInterface.addColumn(
        'referrals',
        'specialty',
        {
          type: Sequelize.STRING(40),
          allowNull: true,
        },
        { transaction },
      );

      await queryInterface.addColumn(
        'referrals',
        'referring_practice',
        {
          type: Sequelize.STRING(200),
          allowNull: true,
        },
        { transaction },
      );

      await queryInterface.addColumn(
        'referrals',
        'referring_doctor',
        {
          type: Sequelize.STRING(200),
          allowNull: true,
        },
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        UPDATE referrals
        SET reference_number = 'REF-' || UPPER(
          SUBSTRING(REPLACE(id::text, '-', ''), 1, 4) ||
          RIGHT(REPLACE(id::text, '-', ''), 8)
        )
        WHERE reference_number IS NULL;
        `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        UPDATE referrals r
        SET
          urgency = LEFT(COALESCE(re.manual_corrections->>'urgency', re.extracted_fields->'urgency'->>'value'), 24),
          specialty = LEFT(COALESCE(re.manual_corrections->>'specialty', re.extracted_fields->'specialty'->>'value'), 40),
          referring_practice = LEFT(COALESCE(re.manual_corrections->>'referringPractice', re.extracted_fields->'referringPractice'->>'value'), 200),
          referring_doctor = LEFT(COALESCE(re.manual_corrections->>'referringDoctor', re.extracted_fields->'referringDoctor'->>'value'), 200)
        FROM referral_extractions re
        WHERE re.referral_id = r.id;
        `,
        { transaction },
      );

      await queryInterface.changeColumn(
        'referrals',
        'reference_number',
        {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: Sequelize.literal(
            "'REF-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', ''), 1, 12))",
          ),
        },
        { transaction },
      );

      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX referrals_org_reference_unique ON referrals (organisation_id, reference_number);',
        { transaction },
      );

      await queryInterface.addIndex('referrals', ['organisation_id', 'updated_at'], {
        name: 'referrals_org_updated_at_idx',
        transaction,
      });

      await queryInterface.addIndex('referrals', ['organisation_id', 'urgency'], {
        name: 'referrals_org_urgency_idx',
        transaction,
      });

      await queryInterface.addIndex('referrals', ['organisation_id', 'specialty'], {
        name: 'referrals_org_specialty_idx',
        transaction,
      });

      await queryInterface.addIndex('referrals', ['organisation_id', 'referring_practice'], {
        name: 'referrals_org_referring_practice_idx',
        transaction,
      });

      await queryInterface.sequelize.query(
        `
        CREATE INDEX referrals_org_overdue_idx
        ON referrals (organisation_id, urgent_deadline_at)
        WHERE urgent_deadline_at IS NOT NULL
          AND booked_at IS NULL
          AND state IN ('RECEIVED', 'AWAITING_TRIAGE', 'ON_HOLD', 'TRIAGED');
        `,
        { transaction },
      );

      await queryInterface.addIndex(
        'triage_assignments',
        ['organisation_id', 'referral_id', 'triage_cycle'],
        {
          name: 'triage_assignments_org_referral_cycle_idx',
          transaction,
        },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeIndex(
        'triage_assignments',
        'triage_assignments_org_referral_cycle_idx',
        { transaction },
      );
      await queryInterface.sequelize.query('DROP INDEX IF EXISTS referrals_org_overdue_idx;', {
        transaction,
      });
      await queryInterface.removeIndex('referrals', 'referrals_org_referring_practice_idx', {
        transaction,
      });
      await queryInterface.removeIndex('referrals', 'referrals_org_specialty_idx', {
        transaction,
      });
      await queryInterface.removeIndex('referrals', 'referrals_org_urgency_idx', {
        transaction,
      });
      await queryInterface.removeIndex('referrals', 'referrals_org_updated_at_idx', {
        transaction,
      });
      await queryInterface.sequelize.query('DROP INDEX IF EXISTS referrals_org_reference_unique;', {
        transaction,
      });

      await queryInterface.removeColumn('referrals', 'referring_doctor', { transaction });
      await queryInterface.removeColumn('referrals', 'referring_practice', { transaction });
      await queryInterface.removeColumn('referrals', 'specialty', { transaction });
      await queryInterface.removeColumn('referrals', 'urgency', { transaction });
      await queryInterface.removeColumn('referrals', 'reference_number', { transaction });
      await queryInterface.removeColumn('referrals', 'version', { transaction });
    });
  },
};
