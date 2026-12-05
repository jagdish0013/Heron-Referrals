'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('triage_rules', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      organisation_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'organisations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      name: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      is_enabled: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      is_archived: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      sort_order: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      condition_combinator: {
        type: Sequelize.STRING(8),
        allowNull: false,
      },
      outcome_type: {
        type: Sequelize.STRING(32),
        allowNull: false,
      },
      required_acceptance_count: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      approver_group: {
        type: Sequelize.STRING(32),
        allowNull: true,
      },
      named_user_ids: {
        type: Sequelize.JSONB,
        allowNull: true,
      },
      priority: {
        type: Sequelize.STRING(24),
        allowNull: false,
        defaultValue: 'NORMAL',
      },
      auto_reject_reason: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      created_by_user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      updated_by_user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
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

    await queryInterface.addIndex('triage_rules', ['organisation_id', 'sort_order'], {
      name: 'triage_rules_org_sort_idx',
    });

    await queryInterface.createTable('triage_rule_conditions', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      triage_rule_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'triage_rules', key: 'id' },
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
      field: {
        type: Sequelize.STRING(32),
        allowNull: false,
      },
      operator: {
        type: Sequelize.STRING(24),
        allowNull: false,
      },
      value: {
        type: Sequelize.JSONB,
        allowNull: false,
      },
      sort_order: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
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

    await queryInterface.addIndex('triage_rule_conditions', ['triage_rule_id', 'sort_order'], {
      name: 'triage_rule_conditions_rule_sort_idx',
    });

    await queryInterface.addConstraint('referrals', {
      fields: ['applied_triage_rule_id'],
      type: 'foreign key',
      name: 'referrals_applied_triage_rule_fk',
      references: { table: 'triage_rules', field: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
  },

  async down(queryInterface) {
    await queryInterface.removeConstraint('referrals', 'referrals_applied_triage_rule_fk');
    await queryInterface.dropTable('triage_rule_conditions');
    await queryInterface.dropTable('triage_rules');
  },
};
