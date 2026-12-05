import type { NextFunction, Request, Response } from 'express';

import { AppError } from '../../common/errors.js';
import { parseSafeDbInteger } from '../../common/identifiers.js';
import { getAuthenticatedTenantId } from '../../middleware/auth.middleware.js';

import type {
  CreateTriageRuleInput,
  ReorderTriageRulesInput,
  UpdateTriageRuleInput,
  UpdateTriageRuleStatusInput,
} from './triageRule.schema.js';
import {
  createOrganisationTriageRule,
  deleteOrganisationTriageRule,
  getOrganisationTriageRule,
  listOrganisationTriageRules,
  reorderOrganisationTriageRules,
  updateOrganisationTriageRule,
  updateOrganisationTriageRuleStatus,
} from './triageRule.service.js';

export async function listTriageRulesController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const rules = await listOrganisationTriageRules(organisationId);
    res.status(200).json({ data: rules });
  } catch (error) {
    next(error);
  }
}

export async function getTriageRuleController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const ruleId = parseSafeDbInteger(req.params.id, 'ruleId');
    const rule = await getOrganisationTriageRule(organisationId, ruleId);
    res.status(200).json({ rule });
  } catch (error) {
    next(error);
  }
}

export async function createTriageRuleController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    const input = req.body as CreateTriageRuleInput;
    const rule = await createOrganisationTriageRule(organisationId, req.auth.userId, input);
    res.status(201).json({ rule });
  } catch (error) {
    next(error);
  }
}

export async function updateTriageRuleController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    const ruleId = parseSafeDbInteger(req.params.id, 'ruleId');
    const input = req.body as UpdateTriageRuleInput;
    const rule = await updateOrganisationTriageRule(organisationId, req.auth.userId, ruleId, input);
    res.status(200).json({ rule });
  } catch (error) {
    next(error);
  }
}

export async function updateTriageRuleStatusController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    const ruleId = parseSafeDbInteger(req.params.id, 'ruleId');
    const { isEnabled } = req.body as UpdateTriageRuleStatusInput;
    const rule = await updateOrganisationTriageRuleStatus(
      organisationId,
      req.auth.userId,
      ruleId,
      isEnabled,
    );
    res.status(200).json({ rule });
  } catch (error) {
    next(error);
  }
}

export async function reorderTriageRulesController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    const { ruleIds } = req.body as ReorderTriageRulesInput;
    const rules = await reorderOrganisationTriageRules(organisationId, req.auth.userId, ruleIds);
    res.status(200).json({ data: rules });
  } catch (error) {
    next(error);
  }
}

export async function deleteTriageRuleController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const ruleId = parseSafeDbInteger(req.params.id, 'ruleId');
    const result = await deleteOrganisationTriageRule(organisationId, ruleId, req.auth?.userId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
