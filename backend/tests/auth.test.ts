import jwt from 'jsonwebtoken';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { closeDatabase } from '../src/database/index.js';
import { Organisation, RefreshToken, User } from '../src/database/models.js';
import { hashPassword } from '../src/utils/password.js';

interface AuthBody {
  accessToken: string;
  user: {
    id: number;
    email: string;
    role: string;
    organisationId: number;
    organisationSlug: string;
  };
}

interface ErrorBody {
  error: {
    code: string;
    message: string;
  };
}

function getCookies(response: Response): string[] {
  const raw = response.headers['set-cookie'] as string | string[] | undefined;
  if (Array.isArray(raw)) {
    return raw;
  }
  return raw ? [raw] : [];
}

const app = createApp();

describe('Authentication API', () => {
  let orgId = 0;
  let activeUserId = 0;
  let inactiveUserId = 0;
  const orgSlug = 'test-auth-clinic';
  const activeEmail = 'auth.active@yopmail.com';
  const inactiveEmail = 'auth.inactive@yopmail.com';
  const validPassword = 'StrongPassword!123';

  beforeAll(async () => {
    const existingOrg = await Organisation.findOne({ where: { slug: orgSlug } });
    if (existingOrg) {
      await RefreshToken.destroy({ where: { organisationId: existingOrg.id } });
      await User.destroy({ where: { organisationId: existingOrg.id } });
      await existingOrg.destroy();
    }

    const org = await Organisation.create({
      name: 'Test Auth Clinic',
      slug: orgSlug,
      timezone: 'Australia/Sydney',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgId = org.id;

    const passwordHash = await hashPassword(validPassword);
    const activeUser = await User.create({
      organisationId: org.id,
      firstName: 'Alice',
      lastName: 'Morgan',
      email: activeEmail,
      passwordHash,
      role: 'CLINICIAN',
      timezone: 'Australia/Sydney',
      isActive: true,
    });
    activeUserId = activeUser.id;

    const inactiveUser = await User.create({
      organisationId: org.id,
      firstName: 'Bob',
      lastName: 'Disabled',
      email: inactiveEmail,
      passwordHash,
      role: 'COORDINATOR',
      timezone: 'UTC',
      isActive: false,
    });
    inactiveUserId = inactiveUser.id;
  });

  afterAll(async () => {
    if (orgId) {
      await RefreshToken.destroy({ where: { organisationId: orgId } });
      await User.destroy({ where: { organisationId: orgId } });
      await Organisation.destroy({ where: { id: orgId } });
    }
    await closeDatabase();
  });

  it('logs in with valid organisation, email, and password without exposing passwordHash', async () => {
    const response = await request(app).post('/api/v1/auth/login').send({
      organisationSlug: orgSlug,
      email: activeEmail,
      password: validPassword,
    });

    expect(response.status).toBe(200);
    const body = response.body as AuthBody;
    expect(body.accessToken).toBeTruthy();
    expect(body.user).toMatchObject({
      id: activeUserId,
      email: activeEmail,
      role: 'CLINICIAN',
      organisationId: orgId,
      organisationSlug: orgSlug,
    });
    expect(body.user).not.toHaveProperty('passwordHash');
    expect(getCookies(response).some((cookie) => cookie.startsWith('heron_refresh_token='))).toBe(
      true,
    );
  });

  it('rejects incorrect password, unknown user, and missing credentials', async () => {
    const wrongPassword = await request(app).post('/api/v1/auth/login').send({
      organisationSlug: orgSlug,
      email: activeEmail,
      password: 'WrongPassword!1',
    });
    expect(wrongPassword.status).toBe(401);
    expect((wrongPassword.body as ErrorBody).error.code).toBe('INVALID_CREDENTIALS');

    const unknownUser = await request(app).post('/api/v1/auth/login').send({
      organisationSlug: orgSlug,
      email: 'nobody@yopmail.com',
      password: validPassword,
    });
    expect(unknownUser.status).toBe(401);
    expect((unknownUser.body as ErrorBody).error.code).toBe('INVALID_CREDENTIALS');

    const missingCreds = await request(app).post('/api/v1/auth/login').send({
      organisationSlug: orgSlug,
    });
    expect(missingCreds.status).toBe(400);
    expect((missingCreds.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects inactive user sign-in', async () => {
    const response = await request(app).post('/api/v1/auth/login').send({
      organisationSlug: orgSlug,
      email: inactiveEmail,
      password: validPassword,
    });

    expect(response.status).toBe(403);
    expect((response.body as ErrorBody).error.code).toBe('ACCOUNT_INACTIVE');
    expect(inactiveUserId).toBeTruthy();
  });

  it('validates JWT on /auth/me, rejects invalid or expired JWT, and prevents self role changes', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      organisationSlug: orgSlug,
      email: activeEmail,
      password: validPassword,
    });
    const accessToken = (loginRes.body as AuthBody).accessToken;

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meRes.status).toBe(200);
    expect((meRes.body as { user: AuthBody['user'] }).user).toMatchObject({
      email: activeEmail,
      role: 'CLINICIAN',
      organisationSlug: orgSlug,
    });

    const missingRes = await request(app).get('/api/v1/auth/me');
    expect(missingRes.status).toBe(401);

    const invalidRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(invalidRes.status).toBe(401);

    const expiredToken = jwt.sign(
      { orgId, role: 'CLINICIAN', type: 'access' },
      env.JWT_ACCESS_SECRET,
      { expiresIn: -10, subject: String(activeUserId) },
    );
    const expiredRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);

    const roleChangeAttempt = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ firstName: 'Alice', role: 'ADMIN' });
    expect(roleChangeAttempt.status).toBe(400);
  });

  it('rotates refresh tokens and revokes sessions on logout and replay', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      organisationSlug: orgSlug,
      email: activeEmail,
      password: validPassword,
    });
    const initialCookies = getCookies(loginRes);

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', initialCookies);
    expect(refreshRes.status).toBe(200);
    expect((refreshRes.body as AuthBody).accessToken).toBeTruthy();
    const rotatedCookies = getCookies(refreshRes);

    const replayRes = await request(app).post('/api/v1/auth/refresh').set('Cookie', initialCookies);
    expect(replayRes.status).toBe(401);
    expect((replayRes.body as ErrorBody).error.code).toBe('TOKEN_REVOKED');

    const postReplayRotated = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookies);
    expect(postReplayRotated.status).toBe(401);

    const freshLogin = await request(app).post('/api/v1/auth/login').send({
      organisationSlug: orgSlug,
      email: activeEmail,
      password: validPassword,
    });
    const freshCookies = getCookies(freshLogin);

    const logoutRes = await request(app).post('/api/v1/auth/logout').set('Cookie', freshCookies);
    expect(logoutRes.status).toBe(200);

    const afterLogoutRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', freshCookies);
    expect(afterLogoutRefresh.status).toBe(401);
  });
});
