'use strict';

const bcrypt = require('bcryptjs');

const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS || 10);

const DEMO_ORGANISATIONS = [
  {
    name: 'Heron Specialist Clinic',
    slug: 'heron-clinic',
    timezone: 'Australia/Sydney',
    urgent_deadline_hours: 48,
    is_active: true,
  },
  {
    name: 'Bayside Medical Specialists',
    slug: 'bayside-medical',
    timezone: 'Australia/Melbourne',
    urgent_deadline_hours: 24,
    is_active: true,
  },
];

const DEMO_USERS = [
  {
    organisationSlug: 'heron-clinic',
    first_name: 'Sarah',
    last_name: 'Jenkins',
    email: 'admin.heron.a@yopmail.com',
    legacyEmail: 'admin@heronclinic.example',
    password: 'HeronDemo!2026',
    role: 'ADMIN',
    timezone: 'Australia/Sydney',
  },
  {
    organisationSlug: 'heron-clinic',
    first_name: 'Marcus',
    last_name: 'Chen',
    email: 'clinician.heron.a@yopmail.com',
    legacyEmail: 'clinician@heronclinic.example',
    password: 'HeronDemo!2026',
    role: 'CLINICIAN',
    timezone: 'Australia/Sydney',
  },
  {
    organisationSlug: 'heron-clinic',
    first_name: 'Priya',
    last_name: 'Patel',
    email: 'coordinator.heron.a@yopmail.com',
    legacyEmail: 'coordinator@heronclinic.example',
    password: 'HeronDemo!2026',
    role: 'COORDINATOR',
    timezone: 'Australia/Sydney',
  },
  {
    organisationSlug: 'bayside-medical',
    first_name: 'Liam',
    last_name: "O'Connor",
    email: 'admin.heron.b@yopmail.com',
    legacyEmail: 'admin@baysidemedical.example',
    password: 'BaysideDemo!2026',
    role: 'ADMIN',
    timezone: 'Australia/Melbourne',
  },
  {
    organisationSlug: 'bayside-medical',
    first_name: 'Hannah',
    last_name: 'Wright',
    email: 'clinician.heron.b@yopmail.com',
    legacyEmail: 'clinician@baysidemedical.example',
    password: 'BaysideDemo!2026',
    role: 'CLINICIAN',
    timezone: 'Australia/Melbourne',
  },
  {
    organisationSlug: 'bayside-medical',
    first_name: 'Noah',
    last_name: 'Williams',
    email: 'coordinator.heron.b@yopmail.com',
    legacyEmail: 'coordinator@baysidemedical.example',
    password: 'BaysideDemo!2026',
    role: 'COORDINATOR',
    timezone: 'Australia/Melbourne',
  },
];

module.exports = {
  async up(queryInterface) {
    const now = new Date();
    const orgIdBySlug = new Map();

    for (const org of DEMO_ORGANISATIONS) {
      const [existing] = await queryInterface.sequelize.query(
        'SELECT id FROM organisations WHERE slug = :slug LIMIT 1',
        { replacements: { slug: org.slug } },
      );

      if (existing.length > 0) {
        orgIdBySlug.set(org.slug, Number(existing[0].id));
      } else {
        await queryInterface.bulkInsert('organisations', [
          {
            ...org,
            created_at: now,
            updated_at: now,
          },
        ]);
        const [created] = await queryInterface.sequelize.query(
          'SELECT id FROM organisations WHERE slug = :slug LIMIT 1',
          { replacements: { slug: org.slug } },
        );
        if (created.length > 0) {
          orgIdBySlug.set(org.slug, Number(created[0].id));
        }
      }
    }

    for (const user of DEMO_USERS) {
      const organisationId = orgIdBySlug.get(user.organisationSlug);
      if (!organisationId) {
        continue;
      }

      const [existingCurrent] = await queryInterface.sequelize.query(
        'SELECT id FROM users WHERE organisation_id = :organisationId AND email = :email LIMIT 1',
        { replacements: { organisationId, email: user.email } },
      );
      if (existingCurrent.length > 0) {
        continue;
      }

      const [existingLegacy] = await queryInterface.sequelize.query(
        'SELECT id FROM users WHERE organisation_id = :organisationId AND email = :legacyEmail LIMIT 1',
        { replacements: { organisationId, legacyEmail: user.legacyEmail } },
      );

      if (existingLegacy.length > 0) {
        await queryInterface.sequelize.query(
          'UPDATE users SET email = :email, updated_at = :now WHERE id = :id',
          { replacements: { email: user.email, now, id: Number(existingLegacy[0].id) } },
        );
        continue;
      }

      const passwordHash = await bcrypt.hash(user.password, BCRYPT_ROUNDS);
      await queryInterface.bulkInsert('users', [
        {
          organisation_id: organisationId,
          first_name: user.first_name,
          last_name: user.last_name,
          email: user.email,
          password_hash: passwordHash,
          role: user.role,
          timezone: user.timezone,
          is_active: true,
          created_at: now,
          updated_at: now,
        },
      ]);
    }
  },

  async down(queryInterface) {
    const demoEmails = DEMO_USERS.flatMap((user) => [user.email, user.legacyEmail]);
    await queryInterface.bulkDelete('users', { email: demoEmails });
    await queryInterface.bulkDelete('organisations', {
      slug: DEMO_ORGANISATIONS.map((org) => org.slug),
    });
  },
};
