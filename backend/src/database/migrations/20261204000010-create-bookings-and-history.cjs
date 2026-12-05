'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('referral_bookings', {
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
      appointment_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      appointment_reference: {
        type: Sequelize.STRING(120),
        allowNull: true,
      },
      booked_by_user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      booked_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      is_rebooking: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      is_late: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      previous_booking_id: {
        type: Sequelize.UUID,
        allowNull: true,
      },
      previous_appointment_at: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      previous_appointment_reference: {
        type: Sequelize.STRING(120),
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

    await queryInterface.addIndex('referral_bookings', ['referral_id', 'booked_at'], {
      name: 'referral_bookings_referral_booked_at_idx',
    });

    await queryInterface.createTable('referral_workflow_history', {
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
      previous_state: {
        type: Sequelize.STRING(32),
        allowNull: true,
      },
      new_state: {
        type: Sequelize.STRING(32),
        allowNull: false,
      },
      action_type: {
        type: Sequelize.STRING(48),
        allowNull: false,
      },
      actor_user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      comment: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      triage_cycle: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      triage_rule_id: {
        type: Sequelize.UUID,
        allowNull: true,
      },
      booking_id: {
        type: Sequelize.UUID,
        allowNull: true,
      },
      metadata: {
        type: Sequelize.JSONB,
        allowNull: true,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
    });

    await queryInterface.addIndex('referral_workflow_history', ['referral_id', 'created_at'], {
      name: 'referral_workflow_history_referral_created_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('referral_workflow_history');
    await queryInterface.dropTable('referral_bookings');
  },
};
