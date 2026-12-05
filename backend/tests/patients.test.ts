import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { closeDatabase } from '../src/database/index.js';
import { Organisation, Patient, RefreshToken, User } from '../src/database/models.js';
import { hashPassword } from '../src/utils/password.js';

interface PatientResponseBody {
  patient: {
    id: number;
    organisationId: number;
    fullName: string;
    normalizedFullName: string;
    dateOfBirth: string;
    mrn: string | null;
  };
}

interface PatientsListBody {
  data: Array<{ id: number; organisationId: number; fullName: string; mrn: string | null }>;
  pagination: { total: number };
}

const app = createApp();

describe('Patients API (RBAC & Multi-Tenancy)', () => {
  let orgAId = 0;
  let orgBId = 0;
  let orgACoordinatorToken = '';
  let orgAClinicianToken = '';
  let orgBCoordinatorToken = '';

  const orgASlug = 'test-patients-org-a';
  const orgBSlug = 'test-patients-org-b';
  const password = 'PatientsPassword!123';

  beforeAll(async () => {
    for (const slug of [orgASlug, orgBSlug]) {
      const existing = await Organisation.findOne({ where: { slug } });
      if (existing) {
        await Patient.destroy({ where: { organisationId: existing.id } });
        await RefreshToken.destroy({ where: { organisationId: existing.id } });
        await User.destroy({ where: { organisationId: existing.id } });
        await existing.destroy();
      }
    }

    const orgA = await Organisation.create({
      name: 'Patients Org A',
      slug: orgASlug,
      timezone: 'Australia/Sydney',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgAId = orgA.id;

    const orgB = await Organisation.create({
      name: 'Patients Org B',
      slug: orgBSlug,
      timezone: 'Australia/Melbourne',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgBId = orgB.id;

    const passwordHash = await hashPassword(password);
    await User.create({
      organisationId: orgA.id,
      firstName: 'Coord',
      lastName: 'Alpha',
      email: 'coord.a.patients@yopmail.com',
      passwordHash,
      role: 'COORDINATOR',
      timezone: 'UTC',
      isActive: true,
    });
    await User.create({
      organisationId: orgA.id,
      firstName: 'Clinician',
      lastName: 'Alpha',
      email: 'clinician.a.patients@yopmail.com',
      passwordHash,
      role: 'CLINICIAN',
      timezone: 'UTC',
      isActive: true,
    });
    await User.create({
      organisationId: orgB.id,
      firstName: 'Coord',
      lastName: 'Beta',
      email: 'coord.b.patients@yopmail.com',
      passwordHash,
      role: 'COORDINATOR',
      timezone: 'UTC',
      isActive: true,
    });

    const login = async (organisationSlug: string, email: string): Promise<string> => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ organisationSlug, email, password });
      return (res.body as { accessToken: string }).accessToken;
    };

    orgACoordinatorToken = await login(orgASlug, 'coord.a.patients@yopmail.com');
    orgAClinicianToken = await login(orgASlug, 'clinician.a.patients@yopmail.com');
    orgBCoordinatorToken = await login(orgBSlug, 'coord.b.patients@yopmail.com');
  });

  afterAll(async () => {
    for (const id of [orgAId, orgBId]) {
      if (id) {
        await Patient.destroy({ where: { organisationId: id } });
        await RefreshToken.destroy({ where: { organisationId: id } });
        await User.destroy({ where: { organisationId: id } });
        await Organisation.destroy({ where: { id } });
      }
    }
    await closeDatabase();
  });

  it('rejects unauthenticated and Clinician access to patient management', async () => {
    const unauth = await request(app).get('/api/v1/patients');
    expect(unauth.status).toBe(401);

    const clinicianList = await request(app)
      .get('/api/v1/patients')
      .set('Authorization', `Bearer ${orgAClinicianToken}`);
    expect(clinicianList.status).toBe(403);

    const clinicianCreate = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${orgAClinicianToken}`)
      .send({ fullName: 'Blocked Patient', dateOfBirth: '1980-01-01' });
    expect(clinicianCreate.status).toBe(403);
  });

  it('creates, retrieves, searches, updates patients, and rejects invalid DOBs', async () => {
    const invalidDob = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${orgACoordinatorToken}`)
      .send({ fullName: 'Invalid Date', dateOfBirth: '2999-01-01', mrn: 'HR-BAD' });
    expect(invalidDob.status).toBe(400);

    const createRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${orgACoordinatorToken}`)
      .send({
        fullName: 'TESTWELL, Ada',
        dateOfBirth: '1958-03-14',
        mrn: 'hr-204811',
      });
    expect(createRes.status).toBe(201);
    const created = (createRes.body as PatientResponseBody).patient;
    expect(created.fullName).toBe('TESTWELL, Ada');
    expect(created.normalizedFullName).toBe('ada testwell');
    expect(created.mrn).toBe('HR-204811');

    const getRes = await request(app)
      .get(`/api/v1/patients/${String(created.id)}`)
      .set('Authorization', `Bearer ${orgACoordinatorToken}`);
    expect(getRes.status).toBe(200);
    expect((getRes.body as PatientResponseBody).patient.id).toBe(created.id);

    const searchRes = await request(app)
      .get('/api/v1/patients?search=Ada%20Testwell')
      .set('Authorization', `Bearer ${orgACoordinatorToken}`);
    expect(searchRes.status).toBe(200);
    expect((searchRes.body as PatientsListBody).data).toHaveLength(1);

    const updateRes = await request(app)
      .patch(`/api/v1/patients/${String(created.id)}`)
      .set('Authorization', `Bearer ${orgACoordinatorToken}`)
      .send({ fullName: 'Ada Testwell' });
    expect(updateRes.status).toBe(200);
    expect((updateRes.body as PatientResponseBody).patient.fullName).toBe('Ada Testwell');
  });

  it('enforces MRN uniqueness per organisation while allowing same MRN in another organisation and denying cross-org access', async () => {
    const dupSameOrg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${orgACoordinatorToken}`)
      .send({
        fullName: 'Duplicate MRN',
        dateOfBirth: '1960-01-01',
        mrn: 'HR-204811',
      });
    expect(dupSameOrg.status).toBe(409);

    const sameMrnOtherOrg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${orgBCoordinatorToken}`)
      .send({
        fullName: 'Org B Patient',
        dateOfBirth: '1965-09-19',
        mrn: 'HR-204811',
      });
    expect(sameMrnOtherOrg.status).toBe(201);
    const orgBPatientId = (sameMrnOtherOrg.body as PatientResponseBody).patient.id;

    const crossGet = await request(app)
      .get(`/api/v1/patients/${String(orgBPatientId)}`)
      .set('Authorization', `Bearer ${orgACoordinatorToken}`);
    expect(crossGet.status).toBe(404);

    const crossPatch = await request(app)
      .patch(`/api/v1/patients/${String(orgBPatientId)}`)
      .set('Authorization', `Bearer ${orgACoordinatorToken}`)
      .send({ fullName: 'Tampered' });
    expect(crossPatch.status).toBe(404);
  });
});
