import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { closeDatabase } from '../src/database/index.js';
import {
  Organisation,
  Patient,
  Referral,
  ReferralExtraction,
  ReferralWorkflowHistory,
  RefreshToken,
  TriageAssignment,
  TriageDecision,
  TriageEvaluation,
  TriageRule,
  TriageRuleCondition,
  User,
} from '../src/database/models.js';
import {
  evaluateTriageRules,
  type RuleEvaluationInput,
} from '../src/modules/rules/triageRuleEngine.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp();

async function runOrgRuleEvaluation(organisationId: number, input: RuleEvaluationInput) {
  const rules = await TriageRule.findAll({
    where: { organisationId, isArchived: false },
    include: [{ model: TriageRuleCondition, as: 'conditions' }],
    order: [['sortOrder', 'ASC']],
  });
  return evaluateTriageRules(rules, input);
}

interface RuleResponseBody {
  rule: {
    id: number;
    name: string;
    sortOrder: number;
    isEnabled: boolean;
    isArchived: boolean;
    outcomeType: string;
    requiredAcceptanceCount: number | null;
    approverGroup: string | null;
    priority: string;
    autoRejectReason: string | null;
  };
}

describe('Triage Rules Management & Ordered Rule Engine', () => {
  let orgAId = 0;
  let orgBId = 0;
  let adminToken = '';
  let clinicianToken = '';
  let coordinatorToken = '';
  let clinicianId = 0;
  let inactiveUserId = 0;
  let orgBUserId = 0;

  beforeAll(async () => {
    const suffix = String(Date.now());
    const orgA = await Organisation.create({
      name: 'Rules Clinic A',
      slug: `phase4-rules-a-${suffix}`,
      timezone: 'Australia/Sydney',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    const orgB = await Organisation.create({
      name: 'Rules Clinic B',
      slug: `phase4-rules-b-${suffix}`,
      timezone: 'UTC',
      urgentDeadlineHours: 48,
      isActive: true,
    });
    orgAId = orgA.id;
    orgBId = orgB.id;

    const passwordHash = await hashPassword('RulesPass!2026');
    await User.create({
      organisationId: orgA.id,
      firstName: 'Admin',
      lastName: 'User',
      email: 'admin.rules@yopmail.com',
      passwordHash,
      role: 'ADMIN',
      timezone: 'Australia/Sydney',
      isActive: true,
    });

    await User.create({
      organisationId: orgA.id,
      firstName: 'Admin',
      lastName: 'Two',
      email: 'admin2.rules@yopmail.com',
      passwordHash,
      role: 'ADMIN',
      timezone: 'Australia/Sydney',
      isActive: true,
    });

    const clinician = await User.create({
      organisationId: orgA.id,
      firstName: 'Clin',
      lastName: 'One',
      email: 'clinician.rules@yopmail.com',
      passwordHash,
      role: 'CLINICIAN',
      timezone: 'Australia/Sydney',
      isActive: true,
    });
    clinicianId = clinician.id;

    await User.create({
      organisationId: orgA.id,
      firstName: 'Coord',
      lastName: 'One',
      email: 'coord.rules@yopmail.com',
      passwordHash,
      role: 'COORDINATOR',
      timezone: 'Australia/Sydney',
      isActive: true,
    });

    const inactive = await User.create({
      organisationId: orgA.id,
      firstName: 'Inactive',
      lastName: 'Clin',
      email: 'inactive.rules@yopmail.com',
      passwordHash,
      role: 'CLINICIAN',
      timezone: 'Australia/Sydney',
      isActive: false,
    });
    inactiveUserId = inactive.id;

    const foreign = await User.create({
      organisationId: orgB.id,
      firstName: 'Foreign',
      lastName: 'User',
      email: 'foreign.rules@yopmail.com',
      passwordHash,
      role: 'CLINICIAN',
      timezone: 'UTC',
      isActive: true,
    });
    orgBUserId = foreign.id;

    const [adminLogin, clinLogin, coordLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'admin.rules@yopmail.com',
        password: 'RulesPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'clinician.rules@yopmail.com',
        password: 'RulesPass!2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        organisationSlug: orgA.slug,
        email: 'coord.rules@yopmail.com',
        password: 'RulesPass!2026',
      }),
    ]);

    adminToken = (adminLogin.body as { accessToken: string }).accessToken;
    clinicianToken = (clinLogin.body as { accessToken: string }).accessToken;
    coordinatorToken = (coordLogin.body as { accessToken: string }).accessToken;
  });

  afterAll(async () => {
    for (const oid of [orgAId, orgBId].filter(Boolean)) {
      await TriageDecision.destroy({ where: { organisationId: oid } });
      await TriageAssignment.destroy({ where: { organisationId: oid } });
      await TriageEvaluation.destroy({ where: { organisationId: oid } });
      await ReferralWorkflowHistory.destroy({ where: { organisationId: oid } });
      await ReferralExtraction.destroy({ where: { organisationId: oid } });
      await Referral.destroy({ where: { organisationId: oid } });
      await Patient.destroy({ where: { organisationId: oid } });
      const rules = await TriageRule.findAll({ where: { organisationId: oid } });
      for (const r of rules) {
        await TriageRuleCondition.destroy({ where: { triageRuleId: r.id } });
      }
      await TriageRule.destroy({ where: { organisationId: oid } });
      await RefreshToken.destroy({ where: { organisationId: oid } });
      await User.destroy({ where: { organisationId: oid } });
      await Organisation.destroy({ where: { id: oid } });
    }
    await closeDatabase();
  });

  it('enforces ADMIN-only access and validates condition compatibility and named users', async () => {
    const clinRes = await request(app)
      .get('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${clinicianToken}`);
    expect(clinRes.status).toBe(403);

    const coordRes = await request(app)
      .get('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${coordinatorToken}`);
    expect(coordRes.status).toBe(403);

    // Invalid operator for URGENCY
    const badOp = await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Bad Op',
        conditionCombinator: 'AND',
        conditions: [{ field: 'URGENCY', operator: 'GREATER_THAN', value: 'Urgent' }],
        outcomeType: 'REQUIRE_ACCEPTANCES',
        requiredAcceptanceCount: 1,
        approverGroup: 'ALL_CLINICIANS',
        priority: 'NORMAL',
      });
    expect(badOp.status).toBe(400);

    // Invalid IS_ONE_OF for PATIENT_AGE
    const badAgeOp = await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Bad Age Op',
        conditionCombinator: 'AND',
        conditions: [{ field: 'PATIENT_AGE', operator: 'IS_ONE_OF', value: ['60'] }],
        outcomeType: 'REQUIRE_ACCEPTANCES',
        requiredAcceptanceCount: 1,
        approverGroup: 'ALL_CLINICIANS',
        priority: 'NORMAL',
      });
    expect(badAgeOp.status).toBe(400);

    // AUTO_REJECT without reason
    const missingReason = await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Missing Reason',
        conditionCombinator: 'AND',
        conditions: [{ field: 'SPECIALTY', operator: 'EQUALS', value: 'Other' }],
        outcomeType: 'AUTO_REJECT',
      });
    expect(missingReason.status).toBe(400);

    // Named users from another organisation or inactive rejected
    const badForeignNamed = await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Foreign Named',
        conditionCombinator: 'AND',
        conditions: [{ field: 'URGENCY', operator: 'EQUALS', value: 'Soon' }],
        outcomeType: 'REQUIRE_ACCEPTANCES',
        requiredAcceptanceCount: 1,
        approverGroup: 'NAMED_USERS',
        namedUserIds: [orgBUserId],
        priority: 'HIGH',
      });
    expect(badForeignNamed.status).toBe(400);

    const badInactiveNamed = await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Inactive Named',
        conditionCombinator: 'AND',
        conditions: [{ field: 'URGENCY', operator: 'EQUALS', value: 'Soon' }],
        outcomeType: 'REQUIRE_ACCEPTANCES',
        requiredAcceptanceCount: 1,
        approverGroup: 'NAMED_USERS',
        namedUserIds: [inactiveUserId],
        priority: 'HIGH',
      });
    expect(badInactiveNamed.status).toBe(400);

    // Unachievable acceptance count (only 1 clinician exists, asking for 3 ALL_CLINICIANS)
    const unachievable = await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Too Many Clinicians',
        conditionCombinator: 'AND',
        conditions: [{ field: 'URGENCY', operator: 'EQUALS', value: 'Soon' }],
        outcomeType: 'REQUIRE_ACCEPTANCES',
        requiredAcceptanceCount: 3,
        approverGroup: 'ALL_CLINICIANS',
        priority: 'HIGH',
      });
    expect(unachievable.status).toBe(400);
  });

  it('evaluates AND/OR conditions, operators, first-matching-rule priority, reorder, disable, and default fallback', async () => {
    const r1Res = await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Rule 1: Paediatric or Ortho Auto Reject',
        conditionCombinator: 'OR',
        conditions: [
          { field: 'PATIENT_AGE', operator: 'LESS_THAN', value: 16 },
          { field: 'SPECIALTY', operator: 'IS_ONE_OF', value: ['Orthopaedics', 'Dermatology'] },
        ],
        outcomeType: 'AUTO_REJECT',
        autoRejectReason: 'Service not offered for this specialty/age group',
        priority: 'NORMAL',
      });
    expect(r1Res.status).toBe(201);
    const rule1Id = (r1Res.body as RuleResponseBody).rule.id;

    const r2Res = await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Rule 2: Senior Named Cardiology',
        conditionCombinator: 'AND',
        conditions: [
          { field: 'URGENCY', operator: 'NOT_EQUALS', value: 'Routine' },
          { field: 'REFERRING_PRACTICE', operator: 'EQUALS', value: 'North Shore Medical' },
          { field: 'PATIENT_AGE', operator: 'GREATER_THAN', value: 65 },
        ],
        outcomeType: 'REQUIRE_ACCEPTANCES',
        requiredAcceptanceCount: 1,
        approverGroup: 'NAMED_USERS',
        namedUserIds: [clinicianId],
        priority: 'URGENT',
      });
    expect(r2Res.status).toBe(201);
    const rule2Id = (r2Res.body as RuleResponseBody).rule.id;

    const r3Res = await request(app)
      .post('/api/v1/triage-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Rule 3: Dual Admin Cardiology',
        conditionCombinator: 'AND',
        conditions: [{ field: 'SPECIALTY', operator: 'EQUALS', value: 'Cardiology' }],
        outcomeType: 'REQUIRE_ACCEPTANCES',
        requiredAcceptanceCount: 2,
        approverGroup: 'ALL_ADMINS',
        priority: 'HIGH',
      });
    expect(r3Res.status).toBe(201);
    const rule3Id = (r3Res.body as RuleResponseBody).rule.id;

    // Input that matches BOTH Rule 2 and Rule 3 -> Rule 2 (lower sortOrder) wins
    const eval1 = await runOrgRuleEvaluation(orgAId, {
      urgency: 'Urgent',
      specialty: 'Cardiology',
      referringPractice: 'north shore medical',
      patientAgeYears: 70,
    });
    expect(eval1.isDefaultRule).toBe(false);
    expect(eval1.matchedRule?.id).toBe(rule2Id);
    expect(eval1.snapshot.priority).toBe('URGENT');
    expect(eval1.snapshot.approverGroup).toBe('NAMED_USERS');

    // Reorder Rule 3 before Rule 2 -> Rule 3 wins now
    const reorderRes = await request(app)
      .patch('/api/v1/triage-rules/reorder')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ruleIds: [rule1Id, rule3Id, rule2Id] });
    expect(reorderRes.status).toBe(200);

    const eval2 = await runOrgRuleEvaluation(orgAId, {
      urgency: 'Urgent',
      specialty: 'Cardiology',
      referringPractice: 'North Shore Medical',
      patientAgeYears: 70,
    });
    expect(eval2.matchedRule?.id).toBe(rule3Id);
    expect(eval2.snapshot.requiredAcceptanceCount).toBe(2);
    expect(eval2.snapshot.approverGroup).toBe('ALL_ADMINS');

    // Disable Rule 3 -> falls back to Rule 2
    const disableRes = await request(app)
      .patch(`/api/v1/triage-rules/${String(rule3Id)}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isEnabled: false });
    expect(disableRes.status).toBe(200);

    const eval3 = await runOrgRuleEvaluation(orgAId, {
      urgency: 'Urgent',
      specialty: 'Cardiology',
      referringPractice: 'North Shore Medical',
      patientAgeYears: 70,
    });
    expect(eval3.matchedRule?.id).toBe(rule2Id);

    // Input matching Rule 1 (OR: age < 16 OR Ortho/Derm) -> AUTO_REJECT
    const evalAutoReject = await runOrgRuleEvaluation(orgAId, {
      urgency: 'Routine',
      specialty: 'Cardiology',
      referringPractice: 'City GP',
      patientAgeYears: 12,
    });
    expect(evalAutoReject.matchedRule?.id).toBe(rule1Id);
    expect(evalAutoReject.snapshot.outcomeType).toBe('AUTO_REJECT');

    // Input matching nothing -> default fallback policy (1 clinician, NORMAL priority)
    const evalDefault = await runOrgRuleEvaluation(orgAId, {
      urgency: 'Routine',
      specialty: 'Neurology',
      referringPractice: 'City GP',
      patientAgeYears: 40,
    });
    expect(evalDefault.isDefaultRule).toBe(true);
    expect(evalDefault.matchedRule).toBeNull();
    expect(evalDefault.snapshot.requiredAcceptanceCount).toBe(1);
    expect(evalDefault.snapshot.approverGroup).toBe('ALL_CLINICIANS');
    expect(evalDefault.snapshot.priority).toBe('NORMAL');

    // Unreferenced rule deletion hard-deletes
    const hardDelRes = await request(app)
      .delete(`/api/v1/triage-rules/${String(rule1Id)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(hardDelRes.status).toBe(200);
    expect((hardDelRes.body as { archived: boolean }).archived).toBe(false);

    // Referenced rule deletion safely archives and preserves historical snapshot
    const adminUser = await User.findOne({
      where: { organisationId: orgAId, email: 'admin.rules@yopmail.com' },
    });
    if (!adminUser) {
      throw new Error('Expected admin user');
    }
    const pat = await Patient.create({
      organisationId: orgAId,
      fullName: 'Rule Snapshot Patient',
      normalizedFullName: 'rule snapshot patient',
      dateOfBirth: '1950-01-01',
      createdByUserId: adminUser.id,
      updatedByUserId: adminUser.id,
    });
    const ref = await Referral.create({
      organisationId: orgAId,
      patientId: pat.id,
      createdByUserId: adminUser.id,
      updatedByUserId: adminUser.id,
      state: 'AWAITING_TRIAGE',
      processingStatus: 'COMPLETED',
      originalFilename: 'snap.pdf',
      pdfObjectKey: `org/${String(orgAId)}/snap.pdf`,
      mimeType: 'application/pdf',
      fileSize: 512,
      receivedAt: new Date(),
      appliedTriageRuleId: rule2Id,
    });
    const evalRow = await TriageEvaluation.create({
      organisationId: orgAId,
      referralId: ref.id,
      triageCycle: 1,
      submittedByUserId: adminUser.id,
      submittedAt: new Date(),
      evaluatedAgeYears: 76,
      organisationTimezone: 'Australia/Sydney',
      appliedRuleId: rule2Id,
      isDefaultRule: false,
      ruleSnapshot: eval3.snapshot,
      evaluatedReferralSnapshot: {
        urgency: 'Urgent',
        specialty: 'Cardiology',
        referringPractice: 'North Shore Medical',
        patientDateOfBirth: '1950-01-01',
        patientAgeYears: 76,
      },
    });

    // Update rule name then archive via delete
    await request(app)
      .patch(`/api/v1/triage-rules/${String(rule2Id)}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Rule 2 Renamed' });

    const archiveDelRes = await request(app)
      .delete(`/api/v1/triage-rules/${String(rule2Id)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(archiveDelRes.status).toBe(200);
    expect((archiveDelRes.body as { archived: boolean }).archived).toBe(true);

    const refreshedEval = await TriageEvaluation.findByPk(evalRow.id);
    expect(refreshedEval?.ruleSnapshot.name).toBe('Rule 2: Senior Named Cardiology');
    const archivedRule = await TriageRule.findByPk(rule2Id);
    expect(archivedRule?.isArchived).toBe(true);
    expect(archivedRule?.isEnabled).toBe(false);
  });
});
