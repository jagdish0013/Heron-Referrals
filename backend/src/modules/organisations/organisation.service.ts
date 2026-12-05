import { AppError } from '../../common/errors.js';
import { sequelize } from '../../database/index.js';
import { Organisation } from '../../database/models.js';
import { recalculateOpenUrgentDeadlines } from '../../services/deadline.service.js';

import type { UpdateOrganisationInput } from './organisation.schema.js';

export interface OrganisationDto {
  id: number;
  name: string;
  slug: string;
  timezone: string;
  urgentDeadlineHours: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

function toOrganisationDto(org: Organisation): OrganisationDto {
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    timezone: org.timezone,
    urgentDeadlineHours: org.urgentDeadlineHours,
    isActive: org.isActive,
    createdAt: org.createdAt.toISOString(),
    updatedAt: org.updatedAt.toISOString(),
  };
}

export async function getOrganisationById(organisationId: number): Promise<OrganisationDto> {
  const organisation = await Organisation.findByPk(organisationId);
  if (!organisation) {
    throw new AppError('Organisation not found', 404, 'ORGANISATION_NOT_FOUND');
  }
  return toOrganisationDto(organisation);
}

export async function updateOrganisationById(
  organisationId: number,
  input: UpdateOrganisationInput,
): Promise<OrganisationDto> {
  const updatedOrg = await sequelize.transaction(async (transaction) => {
    const organisation = await Organisation.findByPk(organisationId, { transaction });
    if (!organisation) {
      throw new AppError('Organisation not found', 404, 'ORGANISATION_NOT_FOUND');
    }

    const deadlineSettingsChanged =
      (input.timezone !== undefined && input.timezone !== organisation.timezone) ||
      (input.urgentDeadlineHours !== undefined &&
        input.urgentDeadlineHours !== organisation.urgentDeadlineHours);

    if (input.name !== undefined) {
      organisation.name = input.name;
    }
    if (input.timezone !== undefined) {
      organisation.timezone = input.timezone;
    }
    if (input.urgentDeadlineHours !== undefined) {
      organisation.urgentDeadlineHours = input.urgentDeadlineHours;
    }

    await organisation.save({ transaction });

    if (deadlineSettingsChanged) {
      await recalculateOpenUrgentDeadlines(
        organisation.id,
        organisation.urgentDeadlineHours,
        organisation.timezone,
        transaction,
      );
    }

    return organisation;
  });

  return toOrganisationDto(updatedOrg);
}
