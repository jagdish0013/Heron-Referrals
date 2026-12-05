'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        'api_keys',
        {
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
            onDelete: 'CASCADE',
          },
          name: {
            type: Sequelize.STRING(120),
            allowNull: false,
          },
          key_prefix: {
            type: Sequelize.STRING(32),
            allowNull: false,
          },
          key_hash: {
            type: Sequelize.STRING(128),
            allowNull: false,
          },
          permission: {
            type: Sequelize.STRING(24),
            allowNull: false,
          },
          created_by_user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          last_used_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          expires_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          revoked_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          revoked_by_user_id: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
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
        },
        { transaction },
      );

      await queryInterface.addConstraint('api_keys', {
        fields: ['permission'],
        type: 'check',
        name: 'api_keys_permission_check',
        where: {
          permission: ['READ_ONLY', 'READ_WRITE'],
        },
        transaction,
      });

      await queryInterface.addIndex('api_keys', ['key_hash'], {
        unique: true,
        name: 'api_keys_key_hash_unique',
        transaction,
      });

      await queryInterface.addIndex('api_keys', ['organisation_id', 'created_at'], {
        name: 'api_keys_org_created_idx',
        transaction,
      });

      await queryInterface.changeColumn(
        'referrals',
        'created_by_user_id',
        {
          type: Sequelize.UUID,
          allowNull: true,
        },
        { transaction },
      );

      await queryInterface.changeColumn(
        'referrals',
        'updated_by_user_id',
        {
          type: Sequelize.UUID,
          allowNull: true,
        },
        { transaction },
      );

      await queryInterface.addColumn(
        'referrals',
        'created_by_api_key_id',
        {
          type: Sequelize.UUID,
          allowNull: true,
          references: { model: 'api_keys', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        { transaction },
      );

      await queryInterface.addColumn(
        'referrals',
        'updated_by_api_key_id',
        {
          type: Sequelize.UUID,
          allowNull: true,
          references: { model: 'api_keys', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        { transaction },
      );

      await queryInterface.addColumn(
        'referrals',
        'seen_by_api_key_id',
        {
          type: Sequelize.UUID,
          allowNull: true,
          references: { model: 'api_keys', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        { transaction },
      );

      await queryInterface.addColumn(
        'referrals',
        'external_reference',
        {
          type: Sequelize.STRING(128),
          allowNull: true,
        },
        { transaction },
      );

      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX referrals_org_external_ref_unique ON referrals (organisation_id, external_reference) WHERE external_reference IS NOT NULL;',
        { transaction },
      );

      await queryInterface.sequelize.query(
        'CREATE INDEX referrals_org_booked_at_idx ON referrals (organisation_id, booked_at) WHERE booked_at IS NOT NULL;',
        { transaction },
      );

      await queryInterface.changeColumn(
        'referral_workflow_history',
        'actor_user_id',
        {
          type: Sequelize.UUID,
          allowNull: true,
        },
        { transaction },
      );

      await queryInterface.addColumn(
        'referral_workflow_history',
        'actor_api_key_id',
        {
          type: Sequelize.UUID,
          allowNull: true,
          references: { model: 'api_keys', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        { transaction },
      );

      await queryInterface.createTable(
        'webhook_subscriptions',
        {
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
            onDelete: 'CASCADE',
          },
          name: {
            type: Sequelize.STRING(120),
            allowNull: false,
          },
          target_url: {
            type: Sequelize.STRING(512),
            allowNull: false,
          },
          events: {
            type: Sequelize.JSONB,
            allowNull: false,
          },
          is_enabled: {
            type: Sequelize.BOOLEAN,
            allowNull: false,
            defaultValue: true,
          },
          signing_secret_encrypted: {
            type: Sequelize.TEXT,
            allowNull: false,
          },
          created_by_user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          last_delivery_at: {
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
        },
        { transaction },
      );

      await queryInterface.addIndex('webhook_subscriptions', ['organisation_id', 'is_enabled'], {
        name: 'webhook_subscriptions_org_enabled_idx',
        transaction,
      });

      await queryInterface.createTable(
        'webhook_events',
        {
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
            onDelete: 'CASCADE',
          },
          referral_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: 'referrals', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          event_type: {
            type: Sequelize.STRING(48),
            allowNull: false,
          },
          payload: {
            type: Sequelize.JSONB,
            allowNull: false,
          },
          dedupe_key: {
            type: Sequelize.STRING(128),
            allowNull: true,
          },
          created_at: {
            type: Sequelize.DATE,
            allowNull: false,
            defaultValue: Sequelize.fn('NOW'),
          },
        },
        { transaction },
      );

      await queryInterface.addIndex('webhook_events', ['organisation_id', 'created_at'], {
        name: 'webhook_events_org_created_idx',
        transaction,
      });

      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX webhook_events_org_dedupe_unique ON webhook_events (organisation_id, dedupe_key) WHERE dedupe_key IS NOT NULL;',
        { transaction },
      );

      await queryInterface.createTable(
        'webhook_deliveries',
        {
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
            onDelete: 'CASCADE',
          },
          webhook_event_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: 'webhook_events', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          webhook_subscription_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: 'webhook_subscriptions', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          status: {
            type: Sequelize.STRING(24),
            allowNull: false,
            defaultValue: 'PENDING',
          },
          attempt_count: {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0,
          },
          max_attempts: {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 5,
          },
          next_retry_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          last_attempt_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          delivered_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          response_status_code: {
            type: Sequelize.INTEGER,
            allowNull: true,
          },
          error_summary: {
            type: Sequelize.STRING(500),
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
        },
        { transaction },
      );

      await queryInterface.addConstraint('webhook_deliveries', {
        fields: ['status'],
        type: 'check',
        name: 'webhook_deliveries_status_check',
        where: {
          status: ['PENDING', 'DELIVERED', 'FAILED', 'DEAD_LETTER'],
        },
        transaction,
      });

      await queryInterface.addIndex(
        'webhook_deliveries',
        ['webhook_event_id', 'webhook_subscription_id'],
        {
          unique: true,
          name: 'webhook_deliveries_event_sub_unique',
          transaction,
        },
      );

      await queryInterface.addIndex('webhook_deliveries', ['organisation_id', 'created_at'], {
        name: 'webhook_deliveries_org_created_idx',
        transaction,
      });

      await queryInterface.sequelize.query(
        "CREATE INDEX webhook_deliveries_pending_idx ON webhook_deliveries (status, next_retry_at) WHERE status IN ('PENDING', 'FAILED');",
        { transaction },
      );

      await queryInterface.createTable(
        'email_notifications',
        {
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
            onDelete: 'CASCADE',
          },
          referral_id: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: 'referrals', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          recipient_user_id: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          recipient_email: {
            type: Sequelize.STRING(255),
            allowNull: false,
          },
          notification_type: {
            type: Sequelize.STRING(48),
            allowNull: false,
          },
          dedupe_key: {
            type: Sequelize.STRING(160),
            allowNull: false,
          },
          subject: {
            type: Sequelize.STRING(255),
            allowNull: false,
          },
          template_data: {
            type: Sequelize.JSONB,
            allowNull: false,
          },
          status: {
            type: Sequelize.STRING(24),
            allowNull: false,
            defaultValue: 'PENDING',
          },
          attempt_count: {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0,
          },
          max_attempts: {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 4,
          },
          next_retry_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          last_attempt_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          sent_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          error_summary: {
            type: Sequelize.STRING(500),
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
        },
        { transaction },
      );

      await queryInterface.addConstraint('email_notifications', {
        fields: ['status'],
        type: 'check',
        name: 'email_notifications_status_check',
        where: {
          status: ['PENDING', 'SENT', 'FAILED'],
        },
        transaction,
      });

      await queryInterface.addIndex('email_notifications', ['organisation_id', 'dedupe_key'], {
        unique: true,
        name: 'email_notifications_org_dedupe_unique',
        transaction,
      });

      await queryInterface.addIndex('email_notifications', ['organisation_id', 'created_at'], {
        name: 'email_notifications_org_created_idx',
        transaction,
      });

      await queryInterface.sequelize.query(
        "CREATE INDEX email_notifications_retry_idx ON email_notifications (status, next_retry_at) WHERE status IN ('PENDING', 'FAILED');",
        { transaction },
      );

      await queryInterface.createTable(
        'audit_logs',
        {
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
            onDelete: 'CASCADE',
          },
          actor_user_id: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          actor_api_key_id: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: 'api_keys', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          actor_type: {
            type: Sequelize.STRING(16),
            allowNull: false,
          },
          entity_type: {
            type: Sequelize.STRING(40),
            allowNull: false,
          },
          entity_id: {
            type: Sequelize.UUID,
            allowNull: false,
          },
          action: {
            type: Sequelize.STRING(64),
            allowNull: false,
          },
          before_data: {
            type: Sequelize.JSONB,
            allowNull: true,
          },
          after_data: {
            type: Sequelize.JSONB,
            allowNull: true,
          },
          metadata: {
            type: Sequelize.JSONB,
            allowNull: true,
          },
          ip_address: {
            type: Sequelize.STRING(64),
            allowNull: true,
          },
          user_agent: {
            type: Sequelize.STRING(512),
            allowNull: true,
          },
          created_at: {
            type: Sequelize.DATE,
            allowNull: false,
            defaultValue: Sequelize.fn('NOW'),
          },
        },
        { transaction },
      );

      await queryInterface.addConstraint('audit_logs', {
        fields: ['actor_type'],
        type: 'check',
        name: 'audit_logs_actor_type_check',
        where: {
          actor_type: ['USER', 'API_KEY', 'SYSTEM'],
        },
        transaction,
      });

      await queryInterface.addIndex('audit_logs', ['organisation_id', 'created_at', 'id'], {
        name: 'audit_logs_org_created_id_idx',
        transaction,
      });

      await queryInterface.addIndex('audit_logs', ['organisation_id', 'entity_type', 'entity_id'], {
        name: 'audit_logs_org_entity_idx',
        transaction,
      });

      await queryInterface.addIndex('audit_logs', ['organisation_id', 'actor_user_id'], {
        name: 'audit_logs_org_actor_user_idx',
        transaction,
      });

      await queryInterface.addIndex('audit_logs', ['organisation_id', 'actor_api_key_id'], {
        name: 'audit_logs_org_actor_key_idx',
        transaction,
      });

      await queryInterface.addIndex('audit_logs', ['organisation_id', 'action'], {
        name: 'audit_logs_org_action_idx',
        transaction,
      });

      await queryInterface.createTable(
        'report_export_jobs',
        {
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
            onDelete: 'CASCADE',
          },
          requested_by_user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          export_type: {
            type: Sequelize.STRING(40),
            allowNull: false,
            defaultValue: 'REFERRALS',
          },
          filters: {
            type: Sequelize.JSONB,
            allowNull: false,
          },
          status: {
            type: Sequelize.STRING(24),
            allowNull: false,
            defaultValue: 'PENDING',
          },
          file_object_key: {
            type: Sequelize.STRING(512),
            allowNull: true,
          },
          record_count: {
            type: Sequelize.INTEGER,
            allowNull: true,
          },
          failure_summary: {
            type: Sequelize.STRING(500),
            allowNull: true,
          },
          started_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          completed_at: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          expires_at: {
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
        },
        { transaction },
      );

      await queryInterface.addConstraint('report_export_jobs', {
        fields: ['status'],
        type: 'check',
        name: 'report_export_jobs_status_check',
        where: {
          status: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
        },
        transaction,
      });

      await queryInterface.addIndex('report_export_jobs', ['organisation_id', 'created_at'], {
        name: 'report_export_jobs_org_created_idx',
        transaction,
      });
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable('report_export_jobs', { transaction });
      await queryInterface.dropTable('audit_logs', { transaction });
      await queryInterface.dropTable('email_notifications', { transaction });
      await queryInterface.dropTable('webhook_deliveries', { transaction });
      await queryInterface.dropTable('webhook_events', { transaction });
      await queryInterface.dropTable('webhook_subscriptions', { transaction });

      await queryInterface.removeColumn('referral_workflow_history', 'actor_api_key_id', {
        transaction,
      });
      await queryInterface.changeColumn(
        'referral_workflow_history',
        'actor_user_id',
        {
          type: Sequelize.UUID,
          allowNull: false,
        },
        { transaction },
      );

      await queryInterface.sequelize.query('DROP INDEX IF EXISTS referrals_org_booked_at_idx;', {
        transaction,
      });
      await queryInterface.sequelize.query(
        'DROP INDEX IF EXISTS referrals_org_external_ref_unique;',
        {
          transaction,
        },
      );
      await queryInterface.removeColumn('referrals', 'external_reference', { transaction });
      await queryInterface.removeColumn('referrals', 'seen_by_api_key_id', { transaction });
      await queryInterface.removeColumn('referrals', 'updated_by_api_key_id', { transaction });
      await queryInterface.removeColumn('referrals', 'created_by_api_key_id', { transaction });

      await queryInterface.changeColumn(
        'referrals',
        'updated_by_user_id',
        {
          type: Sequelize.UUID,
          allowNull: false,
        },
        { transaction },
      );
      await queryInterface.changeColumn(
        'referrals',
        'created_by_user_id',
        {
          type: Sequelize.UUID,
          allowNull: false,
        },
        { transaction },
      );

      await queryInterface.dropTable('api_keys', { transaction });
    });
  },
};
