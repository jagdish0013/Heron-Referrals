'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('referrals', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      organisation_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: {
          model: 'organisations',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      patient_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: {
          model: 'patients',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      upload_idempotency_key: {
        type: Sequelize.STRING(128),
        allowNull: true,
      },
      pdf_object_key: {
        type: Sequelize.STRING(512),
        allowNull: false,
        unique: true,
      },
      original_filename: {
        type: Sequelize.STRING(255),
        allowNull: false,
      },
      file_size: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      mime_type: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      received_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      state: {
        type: Sequelize.STRING(32),
        allowNull: false,
        defaultValue: 'RECEIVED',
      },
      processing_status: {
        type: Sequelize.STRING(32),
        allowNull: false,
        defaultValue: 'PENDING',
      },
      processing_error: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      processing_attempts: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      processed_at: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      patient_match_status: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      patient_match_reason: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      suggested_patient_ids: {
        type: Sequelize.JSONB,
        allowNull: true,
      },
      created_by_user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: {
          model: 'users',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      updated_by_user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: {
          model: 'users',
          key: 'id',
        },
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

    await queryInterface.addConstraint('referrals', {
      fields: ['state'],
      type: 'check',
      name: 'referrals_state_check',
      where: {
        state: ['RECEIVED'],
      },
    });

    await queryInterface.addConstraint('referrals', {
      fields: ['processing_status'],
      type: 'check',
      name: 'referrals_processing_status_check',
      where: {
        processing_status: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
      },
    });

    await queryInterface.addIndex('referrals', ['organisation_id'], {
      name: 'referrals_organisation_id_idx',
    });

    await queryInterface.addIndex('referrals', ['patient_id'], {
      name: 'referrals_patient_id_idx',
    });

    await queryInterface.addIndex('referrals', ['organisation_id', 'state'], {
      name: 'referrals_org_state_idx',
    });

    await queryInterface.addIndex('referrals', ['organisation_id', 'received_at'], {
      name: 'referrals_org_received_at_idx',
    });

    await queryInterface.addIndex('referrals', ['organisation_id', 'processing_status'], {
      name: 'referrals_org_processing_status_idx',
    });

    await queryInterface.sequelize.query(
      'CREATE UNIQUE INDEX referrals_org_idempotency_unique ON referrals (organisation_id, upload_idempotency_key) WHERE upload_idempotency_key IS NOT NULL;',
    );
  },

  async down(queryInterface) {
    await queryInterface.dropTable('referrals');
  },
};
