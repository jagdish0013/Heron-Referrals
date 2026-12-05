'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.removeConstraint('referrals', 'referrals_state_check');

    await queryInterface.addColumn('referrals', 'submitted_by_user_id', {
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });

    await queryInterface.addColumn('referrals', 'submitted_at', {
      type: Sequelize.DATE,
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'current_triage_cycle', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0,
    });

    await queryInterface.addColumn('referrals', 'applied_triage_rule_id', {
      type: Sequelize.UUID,
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'triage_priority', {
      type: Sequelize.STRING(24),
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'required_acceptance_count', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0,
    });

    await queryInterface.addColumn('referrals', 'current_acceptance_count', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0,
    });

    await queryInterface.addColumn('referrals', 'on_hold_reason', {
      type: Sequelize.TEXT,
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'rejection_reason', {
      type: Sequelize.TEXT,
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'urgent_deadline_hours', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'urgent_deadline_at', {
      type: Sequelize.DATE,
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'urgent_deadline_timezone', {
      type: Sequelize.STRING(64),
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'booking_status', {
      type: Sequelize.STRING(24),
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'appointment_at', {
      type: Sequelize.DATE,
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'appointment_reference', {
      type: Sequelize.STRING(120),
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'booked_by_user_id', {
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });

    await queryInterface.addColumn('referrals', 'booked_at', {
      type: Sequelize.DATE,
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'booked_late', {
      type: Sequelize.BOOLEAN,
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'seen_by_user_id', {
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });

    await queryInterface.addColumn('referrals', 'seen_at', {
      type: Sequelize.DATE,
      allowNull: true,
    });

    await queryInterface.addColumn('referrals', 'seen_by_deadline', {
      type: Sequelize.BOOLEAN,
      allowNull: true,
    });

    await queryInterface.addConstraint('referrals', {
      fields: ['state'],
      type: 'check',
      name: 'referrals_state_check',
      where: {
        state: ['RECEIVED', 'AWAITING_TRIAGE', 'ON_HOLD', 'REJECTED', 'TRIAGED', 'BOOKED', 'SEEN'],
      },
    });

    await queryInterface.addIndex('referrals', ['organisation_id', 'urgent_deadline_at'], {
      name: 'referrals_org_urgent_deadline_idx',
    });

    await queryInterface.addIndex('referrals', ['organisation_id', 'submitted_at'], {
      name: 'referrals_org_submitted_at_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('referrals', 'referrals_org_submitted_at_idx');
    await queryInterface.removeIndex('referrals', 'referrals_org_urgent_deadline_idx');
    await queryInterface.removeConstraint('referrals', 'referrals_state_check');

    const columns = [
      'seen_by_deadline',
      'seen_at',
      'seen_by_user_id',
      'booked_late',
      'booked_at',
      'booked_by_user_id',
      'appointment_reference',
      'appointment_at',
      'booking_status',
      'urgent_deadline_timezone',
      'urgent_deadline_at',
      'urgent_deadline_hours',
      'rejection_reason',
      'on_hold_reason',
      'current_acceptance_count',
      'required_acceptance_count',
      'triage_priority',
      'applied_triage_rule_id',
      'current_triage_cycle',
      'submitted_at',
      'submitted_by_user_id',
    ];
    for (const column of columns) {
      await queryInterface.removeColumn('referrals', column);
    }

    await queryInterface.addConstraint('referrals', {
      fields: ['state'],
      type: 'check',
      name: 'referrals_state_check',
      where: { state: ['RECEIVED'] },
    });
  },
};
