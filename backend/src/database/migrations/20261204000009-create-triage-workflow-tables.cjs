'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('triage_evaluations', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      referral_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'referrals', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      organisation_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'organisations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      triage_cycle: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      submitted_by_user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      submitted_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      evaluated_age_years: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      organisation_timezone: {
        type: Sequelize.STRING(64),
        allowNull: false,
      },
      applied_rule_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'triage_rules', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      is_default_rule: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      rule_snapshot: {
        type: Sequelize.JSONB,
        allowNull: false,
      },
      evaluated_referral_snapshot: {
        type: Sequelize.JSONB,
        allowNull: false,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
    });

    await queryInterface.addConstraint('triage_evaluations', {
      fields: ['referral_id', 'triage_cycle'],
      type: 'unique',
      name: 'triage_evaluations_referral_cycle_unique',
    });

    await queryInterface.createTable('triage_assignments', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      referral_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'referrals', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      organisation_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'organisations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      triage_cycle: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      status: {
        type: Sequelize.STRING(24),
        allowNull: false,
        defaultValue: 'PENDING',
      },
      assigned_by_user_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      reassigned_at: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
    });

    await queryInterface.addIndex('triage_assignments', ['organisation_id', 'user_id', 'status'], {
      name: 'triage_assignments_org_user_status_idx',
    });

    await queryInterface.sequelize.query(
      "CREATE UNIQUE INDEX triage_assignments_active_user_unique ON triage_assignments (referral_id, triage_cycle, user_id) WHERE status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'ON_HOLD');",
    );

    await queryInterface.createTable('triage_decisions', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      referral_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'referrals', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      organisation_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'organisations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      triage_cycle: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      decision: {
        type: Sequelize.STRING(24),
        allowNull: false,
      },
      reason: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
    });

    await queryInterface.addIndex('triage_decisions', ['referral_id', 'triage_cycle'], {
      name: 'triage_decisions_referral_cycle_idx',
    });

    await queryInterface.createTable('triage_notes', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      referral_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'referrals', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      organisation_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'organisations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      author_user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      triage_cycle: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      content: {
        type: Sequelize.TEXT,
        allowNull: false,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
    });

    await queryInterface.addIndex('triage_notes', ['referral_id', 'organisation_id'], {
      name: 'triage_notes_referral_org_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('triage_notes');
    await queryInterface.dropTable('triage_decisions');
    await queryInterface.dropTable('triage_assignments');
    await queryInterface.dropTable('triage_evaluations');
  },
};
