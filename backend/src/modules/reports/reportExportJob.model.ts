import {
  DataTypes,
  Model,
  type CreationOptional,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
  type NonAttribute,
} from 'sequelize';

import { bigIntForeignKey, bigIntPrimaryKey } from '../../common/identifiers.js';
import { sequelize } from '../../database/index.js';
import type { Organisation } from '../organisations/organisation.model.js';
import type { User } from '../users/user.model.js';

export const REPORT_EXPORT_STATUSES = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'] as const;
export type ReportExportStatus = (typeof REPORT_EXPORT_STATUSES)[number];

export interface ReportExportFilters {
  from?: string;
  to?: string;
  state?: string;
  specialty?: string;
  urgency?: string;
}

export class ReportExportJob extends Model<
  InferAttributes<ReportExportJob>,
  InferCreationAttributes<ReportExportJob>
> {
  declare id: CreationOptional<number>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare requestedByUserId: ForeignKey<User['id']>;
  declare exportType: CreationOptional<'REFERRALS'>;
  declare filters: ReportExportFilters;
  declare status: CreationOptional<ReportExportStatus>;
  declare fileObjectKey: CreationOptional<string | null>;
  declare recordCount: CreationOptional<number | null>;
  declare failureSummary: CreationOptional<string | null>;
  declare startedAt: CreationOptional<Date | null>;
  declare completedAt: CreationOptional<Date | null>;
  declare expiresAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare requestedBy?: NonAttribute<User>;
}

ReportExportJob.init(
  {
    id: bigIntPrimaryKey(),
    organisationId: bigIntForeignKey('organisationId'),
    requestedByUserId: bigIntForeignKey('requestedByUserId'),
    exportType: {
      type: DataTypes.STRING(40),
      allowNull: false,
      defaultValue: 'REFERRALS',
    },
    filters: {
      type: DataTypes.JSONB,
      allowNull: false,
    },
    status: {
      type: DataTypes.STRING(24),
      allowNull: false,
      defaultValue: 'PENDING',
      validate: {
        isIn: [REPORT_EXPORT_STATUSES],
      },
    },
    fileObjectKey: {
      type: DataTypes.STRING(512),
      allowNull: true,
    },
    recordCount: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    failureSummary: {
      type: DataTypes.STRING(500),
      allowNull: true,
    },
    startedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    completedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'report_export_jobs',
    modelName: 'ReportExportJob',
  },
);
