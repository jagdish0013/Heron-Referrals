import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { hasPermission, PERMISSIONS } from '../src/common/permissions.js';
import { closeDatabase } from '../src/database/index.js';
import { Organisation, RefreshToken, User } from '../src/database/models.js';
import { hashPassword } from '../src/utils/password.js';

interface UserRecordBody {
  id: number;
  organisationId: number;
  email: string;
}

interface UsersListBody {
  data: UserRecordBody[];
}

interface SingleUserBody {
  user: UserRecordBody;
}

interface OrganisationBody {
  organisation: {
    slug: string;
    urgentDeadlineHours: number;
  };
}

const app = createApp();

describe('RBAC and Multi-Tenant Isolation', () => {
  let orgAId = 0;
  let orgBId = 0;
  let orgAAdminId = 0;
  let orgBAdminId = 0;

  let orgAAdminToken = '';
  let orgAClinicianToken = '';
  let orgACoordinatorToken = '';
  let orgBAdminToken = '';

  const orgASlug = 'test-rbac-org-a';
  const orgBSlug = 'test-rbac-org-b';
  const sharedEmail = 'shared.person@yopmail.com';
  const password = 'RbacPassword!123';

  beforeAll(async () => {
    for (const slug of [orgASlug, orgBSlug]) {
      const existing = await Organisation.findOne({ where: { slug } });
      if (existing) {
        await RefreshToken.destroy({ where: { organisationId: existing.id } });
        await User.destroy({ where: { organisationId: existing.id } });
        await existing.destroy();
      }
    }

    const orgA = await Organisation.create({
      name: 'RBAC Org A',
      slug: orgASlug,
      timezone: 'Australia/Sydney',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgAId = orgA.id;

    const orgB = await Organisation.create({
      name: 'RBAC Org B',
      slug: orgBSlug,
      timezone: 'Australia/Melbourne',
      urgentDeadlineHours: 24,
      isActive: true,
    });
    orgBId = orgB.id;

    const passwordHash = await hashPassword(password);

    const orgAAdmin = await User.create({
      organisationId: orgA.id,
      firstName: 'Admin',
      lastName: 'Alpha',
      email: 'admin.a.rbac@yopmail.com',
      passwordHash,
      role: 'ADMIN',
      timezone: 'Australia/Sydney',
      isActive: true,
    });
    orgAAdminId = orgAAdmin.id;

    await User.create({
      organisationId: orgA.id,
      firstName: 'Clinician',
      lastName: 'Alpha',
      email: 'clinician.a.rbac@yopmail.com',
      passwordHash,
      role: 'CLINICIAN',
      timezone: 'Australia/Sydney',
      isActive: true,
    });

    await User.create({
      organisationId: orgA.id,
      firstName: 'Coordinator',
      lastName: 'Alpha',
      email: 'coordinator.a.rbac@yopmail.com',
      passwordHash,
      role: 'COORDINATOR',
      timezone: 'Australia/Sydney',
      isActive: true,
    });

    const orgBAdmin = await User.create({
      organisationId: orgB.id,
      firstName: 'Admin',
      lastName: 'Beta',
      email: 'admin.b.rbac@yopmail.com',
      passwordHash,
      role: 'ADMIN',
      timezone: 'Australia/Melbourne',
      isActive: true,
    });
    orgBAdminId = orgBAdmin.id;

    const login = async (organisationSlug: string, email: string): Promise<string> => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ organisationSlug, email, password });
      return (res.body as { accessToken: string }).accessToken;
    };

    orgAAdminToken = await login(orgASlug, 'admin.a.rbac@yopmail.com');
    orgAClinicianToken = await login(orgASlug, 'clinician.a.rbac@yopmail.com');
    orgACoordinatorToken = await login(orgASlug, 'coordinator.a.rbac@yopmail.com');
    orgBAdminToken = await login(orgBSlug, 'admin.b.rbac@yopmail.com');
  });

  afterAll(async () => {
    for (const id of [orgAId, orgBId]) {
      if (id) {
        await RefreshToken.destroy({ where: { organisationId: id } });
        await User.destroy({ where: { organisationId: id } });
        await Organisation.destroy({ where: { id } });
      }
    }
    await closeDatabase();
  });

  it('enforces centralised role permissions including triage notes isolation', () => {
    expect(hasPermission('ADMIN', PERMISSIONS.USERS_MANAGE)).toBe(true);
    expect(hasPermission('ADMIN', PERMISSIONS.TRIAGE_NOTES_ACCESS)).toBe(true);
    expect(hasPermission('CLINICIAN', PERMISSIONS.TRIAGE_NOTES_ACCESS)).toBe(true);
    expect(hasPermission('CLINICIAN', PERMISSIONS.USERS_MANAGE)).toBe(false);
    expect(hasPermission('COORDINATOR', PERMISSIONS.TRIAGE_NOTES_ACCESS)).toBe(false);
    expect(hasPermission('COORDINATOR', PERMISSIONS.COORDINATOR_ACCESS)).toBe(true);
  });

  it('returns 401 for unauthenticated requests and 403 for non-admin roles', async () => {
    const unauthUsers = await request(app).get('/api/v1/users');
    expect(unauthUsers.status).toBe(401);

    const clinicianUsers = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${orgAClinicianToken}`);
    expect(clinicianUsers.status).toBe(403);

    const coordinatorUsers = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${orgACoordinatorToken}`);
    expect(coordinatorUsers.status).toBe(403);

    const coordinatorOrg = await request(app)
      .get('/api/v1/organisation')
      .set('Authorization', `Bearer ${orgACoordinatorToken}`);
    expect(coordinatorOrg.status).toBe(403);
  });

  it('allows Admin to manage users within their organisation and prevents self-elevation/deactivation', async () => {
    const listRes = await request(app)
      .get('/api/v1/users?search=Alpha&page=1&limit=10')
      .set('Authorization', `Bearer ${orgAAdminToken}`);
    expect(listRes.status).toBe(200);
    expect((listRes.body as UsersListBody).data).toHaveLength(3);

    const createRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({
        firstName: 'Shared',
        lastName: 'Person',
        email: sharedEmail,
        password,
        role: 'CLINICIAN',
        timezone: 'Australia/Sydney',
      });
    expect(createRes.status).toBe(201);
    const createdBody = createRes.body as SingleUserBody;
    expect(createdBody.user.organisationId).toBe(orgAId);
    expect(createdBody.user).not.toHaveProperty('passwordHash');

    const duplicateSameOrg = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({
        firstName: 'Duplicate',
        lastName: 'Person',
        email: sharedEmail,
        password,
        role: 'COORDINATOR',
        timezone: 'Australia/Sydney',
      });
    expect(duplicateSameOrg.status).toBe(409);

    const selfRoleChange = await request(app)
      .patch(`/api/v1/users/${String(orgAAdminId)}`)
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({ role: 'CLINICIAN' });
    expect(selfRoleChange.status).toBe(400);

    const selfDeactivate = await request(app)
      .patch(`/api/v1/users/${String(orgAAdminId)}/status`)
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({ isActive: false });
    expect(selfDeactivate.status).toBe(400);
  });

  it('enforces multi-tenant isolation across organisations and allows same email in separate organisations', async () => {
    const orgBCreateSameEmail = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${orgBAdminToken}`)
      .send({
        firstName: 'Shared',
        lastName: 'OrgB',
        email: sharedEmail,
        password,
        role: 'COORDINATOR',
        timezone: 'Australia/Melbourne',
      });
    expect(orgBCreateSameEmail.status).toBe(201);
    expect((orgBCreateSameEmail.body as SingleUserBody).user.organisationId).toBe(orgBId);

    const orgAList = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${orgAAdminToken}`);
    const orgAUserIds = (orgAList.body as UsersListBody).data.map((u) => u.organisationId);
    expect(orgAUserIds.every((id) => id === orgAId)).toBe(true);

    const crossTenantGet = await request(app)
      .get(`/api/v1/users/${String(orgBAdminId)}`)
      .set('Authorization', `Bearer ${orgAAdminToken}`);
    expect(crossTenantGet.status).toBe(404);

    const crossTenantPatch = await request(app)
      .patch(`/api/v1/users/${String(orgBAdminId)}`)
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({ firstName: 'Tampered' });
    expect(crossTenantPatch.status).toBe(404);

    const crossTenantStatus = await request(app)
      .patch(`/api/v1/users/${String(orgBAdminId)}/status`)
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({ isActive: false });
    expect(crossTenantStatus.status).toBe(404);

    const injectedOrgIdCreate = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({
        organisationId: orgBId,
        firstName: 'Injected',
        lastName: 'User',
        email: 'injected.rbac@yopmail.com',
        password,
        role: 'COORDINATOR',
        timezone: 'UTC',
      });
    expect(injectedOrgIdCreate.status).toBe(400);
  });

  it('allows Admin to read and update own organisation settings', async () => {
    const getRes = await request(app)
      .get('/api/v1/organisation')
      .set('Authorization', `Bearer ${orgAAdminToken}`);
    expect(getRes.status).toBe(200);
    expect((getRes.body as OrganisationBody).organisation.slug).toBe(orgASlug);

    const patchRes = await request(app)
      .patch('/api/v1/organisation')
      .set('Authorization', `Bearer ${orgAAdminToken}`)
      .send({ urgentDeadlineHours: 36 });
    expect(patchRes.status).toBe(200);
    expect((patchRes.body as OrganisationBody).organisation.urgentDeadlineHours).toBe(36);
  });
});
