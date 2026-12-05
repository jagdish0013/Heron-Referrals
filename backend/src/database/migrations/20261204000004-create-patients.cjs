'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('patients', {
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
      full_name: {
        type: Sequelize.STRING(200),
        allowNull: false,
      },
      normalized_full_name: {
        type: Sequelize.STRING(200),
        allowNull: false,
      },
      date_of_birth: {
        type: Sequelize.DATEONLY,
        allowNull: false,
      },
      mrn: {
        type: Sequelize.STRING(80),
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

    await queryInterface.addIndex('patients', ['organisation_id'], {
      name: 'patients_organisation_id_idx',
    });

    await queryInterface.addIndex(
      'patients',
      ['organisation_id', 'normalized_full_name', 'date_of_birth'],
      {
        name: 'patients_org_norm_name_dob_idx',
      },
    );

    await queryInterface.sequelize.query(
      'CREATE UNIQUE INDEX patients_org_mrn_unique ON patients (organisation_id, LOWER(mrn)) WHERE mrn IS NOT NULL;',
    );
  },

  async down(queryInterface) {
    await queryInterface.dropTable('patients');
  },
};
