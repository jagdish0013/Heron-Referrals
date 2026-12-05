'use strict';

const TABLES = [
  'organisations',
  'users',
  'refresh_tokens',
  'patients',
  'triage_rules',
  'triage_rule_conditions',
  'api_keys',
  'referrals',
  'referral_extractions',
  'triage_evaluations',
  'triage_assignments',
  'triage_decisions',
  'triage_notes',
  'referral_bookings',
  'referral_workflow_history',
  'webhook_subscriptions',
  'webhook_events',
  'webhook_deliveries',
  'email_notifications',
  'audit_logs',
  'report_export_jobs',
];

const FK_COLUMNS = [
  {
    table: 'users',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'refresh_tokens',
    column: 'user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'refresh_tokens',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'refresh_tokens',
    column: 'replaced_by_token_id',
    parent: 'refresh_tokens',
    nullable: true,
    onDelete: null,
  },
  {
    table: 'patients',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'patients',
    column: 'created_by_user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'patients',
    column: 'updated_by_user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_rules',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_rules',
    column: 'created_by_user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_rules',
    column: 'updated_by_user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_rule_conditions',
    column: 'triage_rule_id',
    parent: 'triage_rules',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'triage_rule_conditions',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'api_keys',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'api_keys',
    column: 'created_by_user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'api_keys',
    column: 'revoked_by_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'referrals',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'referrals',
    column: 'patient_id',
    parent: 'patients',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'referrals',
    column: 'created_by_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'RESTRICT',
  },
  {
    table: 'referrals',
    column: 'updated_by_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'RESTRICT',
  },
  {
    table: 'referrals',
    column: 'submitted_by_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'referrals',
    column: 'applied_triage_rule_id',
    parent: 'triage_rules',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'referrals',
    column: 'booked_by_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'referrals',
    column: 'seen_by_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'referrals',
    column: 'created_by_api_key_id',
    parent: 'api_keys',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'referrals',
    column: 'updated_by_api_key_id',
    parent: 'api_keys',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'referrals',
    column: 'seen_by_api_key_id',
    parent: 'api_keys',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'referral_extractions',
    column: 'referral_id',
    parent: 'referrals',
    nullable: false,
    onDelete: 'CASCADE',
    unique: true,
  },
  {
    table: 'referral_extractions',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'referral_extractions',
    column: 'corrected_by_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'triage_evaluations',
    column: 'referral_id',
    parent: 'referrals',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'triage_evaluations',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_evaluations',
    column: 'submitted_by_user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_evaluations',
    column: 'applied_rule_id',
    parent: 'triage_rules',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'triage_assignments',
    column: 'referral_id',
    parent: 'referrals',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'triage_assignments',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_assignments',
    column: 'user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_assignments',
    column: 'assigned_by_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'triage_decisions',
    column: 'referral_id',
    parent: 'referrals',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'triage_decisions',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_decisions',
    column: 'user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_notes',
    column: 'referral_id',
    parent: 'referrals',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'triage_notes',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'triage_notes',
    column: 'author_user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'referral_bookings',
    column: 'referral_id',
    parent: 'referrals',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'referral_bookings',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'referral_bookings',
    column: 'booked_by_user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'referral_bookings',
    column: 'previous_booking_id',
    parent: 'referral_bookings',
    nullable: true,
    onDelete: null,
  },
  {
    table: 'referral_workflow_history',
    column: 'referral_id',
    parent: 'referrals',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'referral_workflow_history',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'referral_workflow_history',
    column: 'actor_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'RESTRICT',
  },
  {
    table: 'referral_workflow_history',
    column: 'actor_api_key_id',
    parent: 'api_keys',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'referral_workflow_history',
    column: 'triage_rule_id',
    parent: 'triage_rules',
    nullable: true,
    onDelete: null,
  },
  {
    table: 'referral_workflow_history',
    column: 'booking_id',
    parent: 'referral_bookings',
    nullable: true,
    onDelete: null,
  },
  {
    table: 'webhook_subscriptions',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'webhook_subscriptions',
    column: 'created_by_user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
  {
    table: 'webhook_events',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'webhook_events',
    column: 'referral_id',
    parent: 'referrals',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'webhook_deliveries',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'webhook_deliveries',
    column: 'webhook_event_id',
    parent: 'webhook_events',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'webhook_deliveries',
    column: 'webhook_subscription_id',
    parent: 'webhook_subscriptions',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'email_notifications',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'email_notifications',
    column: 'referral_id',
    parent: 'referrals',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'email_notifications',
    column: 'recipient_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'audit_logs',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'audit_logs',
    column: 'actor_user_id',
    parent: 'users',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'audit_logs',
    column: 'actor_api_key_id',
    parent: 'api_keys',
    nullable: true,
    onDelete: 'SET NULL',
  },
  {
    table: 'report_export_jobs',
    column: 'organisation_id',
    parent: 'organisations',
    nullable: false,
    onDelete: 'CASCADE',
  },
  {
    table: 'report_export_jobs',
    column: 'requested_by_user_id',
    parent: 'users',
    nullable: false,
    onDelete: 'RESTRICT',
  },
];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function replaceUuidsInValue(value, allIdMap) {
  if (typeof value === 'string') {
    if (UUID_REGEX.test(value)) {
      return allIdMap.get(value.toLowerCase()) ?? value;
    }
    return value.replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      (match) => String(allIdMap.get(match.toLowerCase()) ?? match),
    );
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceUuidsInValue(item, allIdMap));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = replaceUuidsInValue(v, allIdMap);
    }
    return out;
  }
  return value;
}

const INDEX_DDL = [
  'CREATE UNIQUE INDEX users_organisation_id_email_unique ON users (organisation_id, email);',
  'CREATE INDEX users_organisation_id_role_idx ON users (organisation_id, role);',
  'CREATE INDEX refresh_tokens_organisation_id_idx ON refresh_tokens (organisation_id);',
  'CREATE INDEX refresh_tokens_user_id_idx ON refresh_tokens (user_id);',
  'CREATE INDEX patients_organisation_id_idx ON patients (organisation_id);',
  'CREATE INDEX patients_org_norm_name_dob_idx ON patients (organisation_id, normalized_full_name, date_of_birth);',
  'CREATE UNIQUE INDEX patients_org_mrn_unique ON patients (organisation_id, LOWER(mrn)) WHERE mrn IS NOT NULL;',
  'CREATE INDEX triage_rules_org_sort_idx ON triage_rules (organisation_id, sort_order);',
  'CREATE INDEX triage_rule_conditions_rule_sort_idx ON triage_rule_conditions (triage_rule_id, sort_order);',
  'CREATE INDEX api_keys_org_created_idx ON api_keys (organisation_id, created_at);',
  'CREATE INDEX referrals_organisation_id_idx ON referrals (organisation_id);',
  'CREATE INDEX referrals_patient_id_idx ON referrals (patient_id);',
  'CREATE INDEX referrals_org_state_idx ON referrals (organisation_id, state);',
  'CREATE INDEX referrals_org_processing_status_idx ON referrals (organisation_id, processing_status);',
  'CREATE INDEX referrals_org_received_at_idx ON referrals (organisation_id, received_at);',
  'CREATE INDEX referrals_org_updated_at_idx ON referrals (organisation_id, updated_at);',
  'CREATE INDEX referrals_org_submitted_at_idx ON referrals (organisation_id, submitted_at);',
  'CREATE INDEX referrals_org_urgent_deadline_idx ON referrals (organisation_id, urgent_deadline_at);',
  'CREATE INDEX referrals_org_specialty_idx ON referrals (organisation_id, specialty);',
  'CREATE INDEX referrals_org_urgency_idx ON referrals (organisation_id, urgency);',
  'CREATE INDEX referrals_org_referring_practice_idx ON referrals (organisation_id, referring_practice);',
  'CREATE INDEX referrals_org_booked_at_idx ON referrals (organisation_id, booked_at) WHERE booked_at IS NOT NULL;',
  "CREATE INDEX referrals_org_overdue_idx ON referrals (organisation_id, urgent_deadline_at) WHERE urgent_deadline_at IS NOT NULL AND booked_at IS NULL AND state IN ('RECEIVED', 'AWAITING_TRIAGE', 'ON_HOLD', 'TRIAGED');",
  'CREATE UNIQUE INDEX referrals_org_reference_unique ON referrals (organisation_id, reference_number);',
  'CREATE UNIQUE INDEX referrals_org_idempotency_unique ON referrals (organisation_id, upload_idempotency_key) WHERE upload_idempotency_key IS NOT NULL;',
  'CREATE UNIQUE INDEX referrals_org_external_ref_unique ON referrals (organisation_id, external_reference) WHERE external_reference IS NOT NULL;',
  'CREATE INDEX referral_extractions_organisation_id_idx ON referral_extractions (organisation_id);',
  'CREATE INDEX triage_assignments_org_referral_cycle_idx ON triage_assignments (organisation_id, referral_id, triage_cycle);',
  'CREATE INDEX triage_assignments_org_user_status_idx ON triage_assignments (organisation_id, user_id, status);',
  "CREATE UNIQUE INDEX triage_assignments_active_user_unique ON triage_assignments (referral_id, triage_cycle, user_id) WHERE status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'ON_HOLD');",
  'CREATE INDEX triage_decisions_referral_cycle_idx ON triage_decisions (referral_id, triage_cycle);',
  'CREATE INDEX triage_notes_referral_org_idx ON triage_notes (referral_id, organisation_id);',
  'CREATE INDEX referral_bookings_referral_booked_at_idx ON referral_bookings (referral_id, booked_at);',
  'CREATE INDEX referral_workflow_history_referral_created_idx ON referral_workflow_history (referral_id, created_at);',
  'CREATE INDEX webhook_subscriptions_org_enabled_idx ON webhook_subscriptions (organisation_id, is_enabled);',
  'CREATE INDEX webhook_events_org_created_idx ON webhook_events (organisation_id, created_at);',
  'CREATE UNIQUE INDEX webhook_events_org_dedupe_unique ON webhook_events (organisation_id, dedupe_key) WHERE dedupe_key IS NOT NULL;',
  'CREATE UNIQUE INDEX webhook_deliveries_event_sub_unique ON webhook_deliveries (webhook_event_id, webhook_subscription_id);',
  'CREATE INDEX webhook_deliveries_org_created_idx ON webhook_deliveries (organisation_id, created_at);',
  'CREATE INDEX email_notifications_org_created_idx ON email_notifications (organisation_id, created_at);',
  'CREATE UNIQUE INDEX email_notifications_org_dedupe_unique ON email_notifications (organisation_id, dedupe_key);',
  'CREATE INDEX audit_logs_org_created_id_idx ON audit_logs (organisation_id, created_at, id);',
  'CREATE INDEX audit_logs_org_entity_idx ON audit_logs (organisation_id, entity_type, entity_id);',
  'CREATE INDEX audit_logs_org_action_idx ON audit_logs (organisation_id, action);',
  'CREATE INDEX audit_logs_org_actor_user_idx ON audit_logs (organisation_id, actor_user_id);',
  'CREATE INDEX audit_logs_org_actor_key_idx ON audit_logs (organisation_id, actor_api_key_id);',
  'CREATE INDEX report_export_jobs_org_created_idx ON report_export_jobs (organisation_id, created_at);',
];

module.exports = {
  async up(queryInterface) {
    const [colCheck] = await queryInterface.sequelize.query(
      "SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'organisations' AND column_name = 'id'",
    );
    if (colCheck[0] && colCheck[0].data_type === 'bigint') {
      return;
    }

    await queryInterface.sequelize.transaction(async (transaction) => {
      // 1. Add seq_id BIGINT column on all tables and assign deterministic sequential IDs
      const allIdMap = new Map();

      for (const table of TABLES) {
        await queryInterface.sequelize.query(`ALTER TABLE "${table}" ADD COLUMN seq_id BIGINT`, {
          transaction,
        });

        await queryInterface.sequelize.query(
          `
          WITH numbered AS (
            SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS rn
            FROM "${table}"
          )
          UPDATE "${table}" t
          SET seq_id = n.rn
          FROM numbered n
          WHERE t.id = n.id
          `,
          { transaction },
        );

        const [rows] = await queryInterface.sequelize.query(
          `SELECT id::text AS old_id, seq_id::text AS new_id FROM "${table}"`,
          { transaction },
        );
        for (const r of rows) {
          allIdMap.set(r.old_id.toLowerCase(), Number(r.new_id));
        }
      }

      // 2. Add and populate seq_<fk> BIGINT columns for every FK and cross-reference
      for (const fk of FK_COLUMNS) {
        const tempCol = `seq_${fk.column}`;
        await queryInterface.sequelize.query(
          `ALTER TABLE "${fk.table}" ADD COLUMN "${tempCol}" BIGINT`,
          { transaction },
        );
        await queryInterface.sequelize.query(
          `
          UPDATE "${fk.table}" c
          SET "${tempCol}" = p.seq_id
          FROM "${fk.parent}" p
          WHERE c."${fk.column}" = p.id
          `,
          { transaction },
        );
      }

      // 3. Migrate polymorphic audit_logs.entity_id
      await queryInterface.sequelize.query(
        `ALTER TABLE "audit_logs" ADD COLUMN seq_entity_id BIGINT`,
        {
          transaction,
        },
      );
      const [auditRows] = await queryInterface.sequelize.query(
        'SELECT id::text AS old_id, entity_id::text AS old_entity_id, before_data, after_data, metadata FROM audit_logs',
        { transaction },
      );
      for (const row of auditRows) {
        const mappedEntityId = allIdMap.get(String(row.old_entity_id).toLowerCase()) ?? 0;
        const nextBefore = row.before_data ? replaceUuidsInValue(row.before_data, allIdMap) : null;
        const nextAfter = row.after_data ? replaceUuidsInValue(row.after_data, allIdMap) : null;
        const nextMeta = row.metadata ? replaceUuidsInValue(row.metadata, allIdMap) : null;
        await queryInterface.sequelize.query(
          `UPDATE audit_logs SET seq_entity_id = :seqEntityId, before_data = :beforeData::jsonb, after_data = :afterData::jsonb, metadata = :meta::jsonb WHERE id = :id::uuid`,
          {
            replacements: {
              seqEntityId: mappedEntityId,
              beforeData: nextBefore ? JSON.stringify(nextBefore) : null,
              afterData: nextAfter ? JSON.stringify(nextAfter) : null,
              meta: nextMeta ? JSON.stringify(nextMeta) : null,
              id: row.old_id,
            },
            transaction,
          },
        );
      }

      // 4. Rewrite JSONB UUID references in referrals, triage_rules, triage_evaluations, webhook_events, email_notifications
      const [refSuggestedRows] = await queryInterface.sequelize.query(
        'SELECT id::text AS old_id, suggested_patient_ids FROM referrals WHERE suggested_patient_ids IS NOT NULL',
        { transaction },
      );
      for (const row of refSuggestedRows) {
        const nextVal = replaceUuidsInValue(row.suggested_patient_ids, allIdMap);
        await queryInterface.sequelize.query(
          'UPDATE referrals SET suggested_patient_ids = :val::jsonb WHERE id = :id::uuid',
          { replacements: { val: JSON.stringify(nextVal), id: row.old_id }, transaction },
        );
      }

      const [ruleNamedRows] = await queryInterface.sequelize.query(
        'SELECT id::text AS old_id, named_user_ids FROM triage_rules WHERE named_user_ids IS NOT NULL',
        { transaction },
      );
      for (const row of ruleNamedRows) {
        const nextVal = replaceUuidsInValue(row.named_user_ids, allIdMap);
        await queryInterface.sequelize.query(
          'UPDATE triage_rules SET named_user_ids = :val::jsonb WHERE id = :id::uuid',
          { replacements: { val: JSON.stringify(nextVal), id: row.old_id }, transaction },
        );
      }

      const [evalRows] = await queryInterface.sequelize.query(
        'SELECT id::text AS old_id, rule_snapshot FROM triage_evaluations',
        { transaction },
      );
      for (const row of evalRows) {
        const nextVal = replaceUuidsInValue(row.rule_snapshot, allIdMap);
        await queryInterface.sequelize.query(
          'UPDATE triage_evaluations SET rule_snapshot = :val::jsonb WHERE id = :id::uuid',
          { replacements: { val: JSON.stringify(nextVal), id: row.old_id }, transaction },
        );
      }

      const [eventRows] = await queryInterface.sequelize.query(
        'SELECT id::text AS old_id, payload, dedupe_key FROM webhook_events',
        { transaction },
      );
      for (const row of eventRows) {
        const nextPayload = replaceUuidsInValue(row.payload, allIdMap);
        const nextDedupe = row.dedupe_key ? replaceUuidsInValue(row.dedupe_key, allIdMap) : null;
        await queryInterface.sequelize.query(
          'UPDATE webhook_events SET payload = :payload::jsonb, dedupe_key = :dedupeKey WHERE id = :id::uuid',
          {
            replacements: {
              payload: JSON.stringify(nextPayload),
              dedupeKey: nextDedupe,
              id: row.old_id,
            },
            transaction,
          },
        );
      }

      const [emailRows] = await queryInterface.sequelize.query(
        'SELECT id::text AS old_id, template_data, dedupe_key FROM email_notifications',
        { transaction },
      );
      for (const row of emailRows) {
        const nextTemplate = replaceUuidsInValue(row.template_data, allIdMap);
        const nextDedupe = replaceUuidsInValue(row.dedupe_key, allIdMap);
        await queryInterface.sequelize.query(
          'UPDATE email_notifications SET template_data = :tmpl::jsonb, dedupe_key = :dedupeKey WHERE id = :id::uuid',
          {
            replacements: {
              tmpl: JSON.stringify(nextTemplate),
              dedupeKey: nextDedupe,
              id: row.old_id,
            },
            transaction,
          },
        );
      }

      // Preserve non-sequential delivery UUID header on webhook_deliveries
      await queryInterface.sequelize.query(
        'ALTER TABLE webhook_deliveries ADD COLUMN delivery_uuid UUID NOT NULL DEFAULT gen_random_uuid()',
        { transaction },
      );
      await queryInterface.sequelize.query('UPDATE webhook_deliveries SET delivery_uuid = id', {
        transaction,
      });

      // 5. Drop all foreign keys and UUID-backed constraints/indexes
      const [existingFks] = await queryInterface.sequelize.query(
        `
        SELECT conrelid::regclass::text AS tbl, conname
        FROM pg_constraint
        WHERE contype = 'f' AND connamespace = 'public'::regnamespace
        `,
        { transaction },
      );
      for (const fk of existingFks) {
        await queryInterface.sequelize.query(
          `ALTER TABLE ${fk.tbl} DROP CONSTRAINT IF EXISTS "${fk.conname}"`,
          { transaction },
        );
      }

      await queryInterface.sequelize.query(
        'ALTER TABLE referral_extractions DROP CONSTRAINT IF EXISTS "referral_extractions_referral_id_key"',
        { transaction },
      );
      await queryInterface.sequelize.query(
        'ALTER TABLE users DROP CONSTRAINT IF EXISTS "users_organisation_id_email_unique"',
        { transaction },
      );
      await queryInterface.sequelize.query(
        'ALTER TABLE triage_evaluations DROP CONSTRAINT IF EXISTS "triage_evaluations_referral_cycle_unique"',
        { transaction },
      );

      const dropIndexNames = [
        'users_organisation_id_email_unique',
        'users_organisation_id_role_idx',
        'refresh_tokens_organisation_id_idx',
        'refresh_tokens_user_id_idx',
        'patients_organisation_id_idx',
        'patients_org_norm_name_dob_idx',
        'patients_org_mrn_unique',
        'triage_rules_org_sort_idx',
        'triage_rule_conditions_rule_sort_idx',
        'api_keys_org_created_idx',
        'referrals_organisation_id_idx',
        'referrals_patient_id_idx',
        'referrals_org_state_idx',
        'referrals_org_processing_status_idx',
        'referrals_org_received_at_idx',
        'referrals_org_updated_at_idx',
        'referrals_org_submitted_at_idx',
        'referrals_org_urgent_deadline_idx',
        'referrals_org_specialty_idx',
        'referrals_org_urgency_idx',
        'referrals_org_referring_practice_idx',
        'referrals_org_booked_at_idx',
        'referrals_org_overdue_idx',
        'referrals_org_reference_unique',
        'referrals_org_idempotency_unique',
        'referrals_org_external_ref_unique',
        'referral_extractions_organisation_id_idx',
        'referral_extractions_referral_id_key',
        'triage_evaluations_referral_cycle_unique',
        'triage_assignments_org_referral_cycle_idx',
        'triage_assignments_org_user_status_idx',
        'triage_assignments_active_user_unique',
        'triage_decisions_referral_cycle_idx',
        'triage_notes_referral_org_idx',
        'referral_bookings_referral_booked_at_idx',
        'referral_workflow_history_referral_created_idx',
        'webhook_subscriptions_org_enabled_idx',
        'webhook_events_org_created_idx',
        'webhook_events_org_dedupe_unique',
        'webhook_deliveries_event_sub_unique',
        'webhook_deliveries_org_created_idx',
        'email_notifications_org_created_idx',
        'email_notifications_org_dedupe_unique',
        'audit_logs_org_created_id_idx',
        'audit_logs_org_entity_idx',
        'audit_logs_org_action_idx',
        'audit_logs_org_actor_user_idx',
        'audit_logs_org_actor_key_idx',
        'report_export_jobs_org_created_idx',
      ];
      for (const idxName of dropIndexNames) {
        await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "${idxName}"`, { transaction });
      }

      // 6. Drop old PKs and old UUID columns, rename seq_* columns, and set BIGINT IDENTITY + PKs
      for (const table of TABLES) {
        await queryInterface.sequelize.query(
          `ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "${table}_pkey"`,
          { transaction },
        );
        await queryInterface.sequelize.query(`ALTER TABLE "${table}" DROP COLUMN id`, {
          transaction,
        });
        await queryInterface.sequelize.query(`ALTER TABLE "${table}" RENAME COLUMN seq_id TO id`, {
          transaction,
        });
        await queryInterface.sequelize.query(
          `ALTER TABLE "${table}" ALTER COLUMN id SET NOT NULL`,
          {
            transaction,
          },
        );
        await queryInterface.sequelize.query(
          `ALTER TABLE "${table}" ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY`,
          { transaction },
        );
        await queryInterface.sequelize.query(`ALTER TABLE "${table}" ADD PRIMARY KEY (id)`, {
          transaction,
        });
        await queryInterface.sequelize.query(
          `SELECT setval(pg_get_serial_sequence('public.${table}', 'id'), GREATEST(COALESCE((SELECT MAX(id) FROM "${table}"), 0), 1), (SELECT COUNT(*) > 0 FROM "${table}"))`,
          { transaction },
        );
      }

      for (const fk of FK_COLUMNS) {
        await queryInterface.sequelize.query(
          `ALTER TABLE "${fk.table}" DROP COLUMN "${fk.column}"`,
          { transaction },
        );
        await queryInterface.sequelize.query(
          `ALTER TABLE "${fk.table}" RENAME COLUMN "seq_${fk.column}" TO "${fk.column}"`,
          { transaction },
        );
        if (!fk.nullable) {
          await queryInterface.sequelize.query(
            `ALTER TABLE "${fk.table}" ALTER COLUMN "${fk.column}" SET NOT NULL`,
            { transaction },
          );
        }
      }

      await queryInterface.sequelize.query('ALTER TABLE audit_logs DROP COLUMN entity_id', {
        transaction,
      });
      await queryInterface.sequelize.query(
        'ALTER TABLE audit_logs RENAME COLUMN seq_entity_id TO entity_id',
        { transaction },
      );
      await queryInterface.sequelize.query(
        'ALTER TABLE audit_logs ALTER COLUMN entity_id SET NOT NULL',
        { transaction },
      );

      await queryInterface.sequelize.query(
        "ALTER TABLE referrals ALTER COLUMN reference_number SET DEFAULT ('REF-' || upper(encode(gen_random_bytes(4), 'hex')))",
        { transaction },
      );

      // 7. Re-create FK constraints, unique constraints, and performance indexes
      await queryInterface.sequelize.query(
        'ALTER TABLE referral_extractions ADD CONSTRAINT referral_extractions_referral_id_key UNIQUE (referral_id)',
        { transaction },
      );
      await queryInterface.sequelize.query(
        'ALTER TABLE triage_evaluations ADD CONSTRAINT triage_evaluations_referral_cycle_unique UNIQUE (referral_id, triage_cycle)',
        { transaction },
      );

      for (const fk of FK_COLUMNS) {
        if (!fk.onDelete) {
          continue;
        }
        const constraintName =
          fk.table === 'referrals' && fk.column === 'applied_triage_rule_id'
            ? 'referrals_applied_triage_rule_fk'
            : `${fk.table}_${fk.column}_fkey`;
        await queryInterface.sequelize.query(
          `ALTER TABLE "${fk.table}" ADD CONSTRAINT "${constraintName}" FOREIGN KEY ("${fk.column}") REFERENCES "${fk.parent}"(id) ON UPDATE CASCADE ON DELETE ${fk.onDelete}`,
          { transaction },
        );
      }

      for (const ddl of INDEX_DDL) {
        await queryInterface.sequelize.query(ddl, { transaction });
      }
    });
  },

  async down() {
    throw new Error(
      'Reverting sequential BIGINT IDs back to historical UUIDs is irreversible without a snapshot restore.',
    );
  },
};
