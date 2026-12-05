import crypto from 'node:crypto';

import {
  DataTypes,
  Model,
  type CreationOptional,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
  type NonAttribute,
} from 'sequelize';

import {
  bigIntForeignKey,
  bigIntNullableForeignKey,
  bigIntPrimaryKey,
  parseSafeDbIntegerArray,
} from '../../common/identifiers.js';
import { sequelize } from '../../database/index.js';
import type { ApiKey } from '../apiKeys/apiKey.model.js';
import type { Organisation } from '../organisations/organisation.model.js';
import type { Patient } from '../patients/patient.model.js';
import type { TriageAssignment } from '../triage/triageAssignment.model.js';
import type { User } from '../users/user.model.js';

import type {
  BookingStatus,
  PatientMatchReason,
  PatientMatchStatus,
  ProcessingStatus,
  ReferralState,
  TriagePriority,
} from './referral.types.js';
import type { ReferralExtraction } from './referralExtraction.model.js';

export class Referral extends Model<InferAttributes<Referral>, InferCreationAttributes<Referral>> {
  declare id: CreationOptional<number>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare referenceNumber: CreationOptional<string>;
  declare version: CreationOptional<number>;
  declare patientId: CreationOptional<ForeignKey<Patient['id']> | null>;
  declare uploadIdempotencyKey: CreationOptional<string | null>;
  declare pdfObjectKey: string;
  declare originalFilename: string;
  declare fileSize: number;
  declare mimeType: string;
  declare receivedAt: Date;
  declare urgency: CreationOptional<string | null>;
  declare specialty: CreationOptional<string | null>;
  declare referringPractice: CreationOptional<string | null>;
  declare referringDoctor: CreationOptional<string | null>;
  declare state: CreationOptional<ReferralState>;
  declare processingStatus: CreationOptional<ProcessingStatus>;
  declare processingError: CreationOptional<string | null>;
  declare processingAttempts: CreationOptional<number>;
  declare processedAt: CreationOptional<Date | null>;
  declare patientMatchStatus: CreationOptional<PatientMatchStatus | null>;
  declare patientMatchReason: CreationOptional<PatientMatchReason | null>;
  declare suggestedPatientIds: CreationOptional<number[] | null>;
  declare submittedByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare submittedAt: CreationOptional<Date | null>;
  declare currentTriageCycle: CreationOptional<number>;
  declare appliedTriageRuleId: CreationOptional<number | null>;
  declare triagePriority: CreationOptional<TriagePriority | null>;
  declare requiredAcceptanceCount: CreationOptional<number>;
  declare currentAcceptanceCount: CreationOptional<number>;
  declare onHoldReason: CreationOptional<string | null>;
  declare rejectionReason: CreationOptional<string | null>;
  declare urgentDeadlineHours: CreationOptional<number | null>;
  declare urgentDeadlineAt: CreationOptional<Date | null>;
  declare urgentDeadlineTimezone: CreationOptional<string | null>;
  declare bookingStatus: CreationOptional<BookingStatus | null>;
  declare appointmentAt: CreationOptional<Date | null>;
  declare appointmentReference: CreationOptional<string | null>;
  declare bookedByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare bookedAt: CreationOptional<Date | null>;
  declare bookedLate: CreationOptional<boolean | null>;
  declare seenByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare seenByApiKeyId: CreationOptional<ForeignKey<ApiKey['id']> | null>;
  declare seenAt: CreationOptional<Date | null>;
  declare seenByDeadline: CreationOptional<boolean | null>;
  declare createdByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare updatedByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare createdByApiKeyId: CreationOptional<ForeignKey<ApiKey['id']> | null>;
  declare updatedByApiKeyId: CreationOptional<ForeignKey<ApiKey['id']> | null>;
  declare externalReference: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare patient?: NonAttribute<Patient | null>;
  declare extraction?: NonAttribute<ReferralExtraction | null>;
  declare triageAssignments?: NonAttribute<TriageAssignment[]>;
}

Referral.init(
  {
    id: bigIntPrimaryKey(),
    organisationId: bigIntForeignKey('organisationId'),
    referenceNumber: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: () => `REF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    },
    version: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    patientId: bigIntNullableForeignKey('patientId'),
    uploadIdempotencyKey: {
      type: DataTypes.STRING(128),
      allowNull: true,
    },
    pdfObjectKey: {
      type: DataTypes.STRING(512),
      allowNull: false,
      unique: true,
    },
    originalFilename: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    fileSize: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    mimeType: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    receivedAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    urgency: {
      type: DataTypes.STRING(24),
      allowNull: true,
    },
    specialty: {
      type: DataTypes.STRING(40),
      allowNull: true,
    },
    referringPractice: {
      type: DataTypes.STRING(200),
      allowNull: true,
    },
    referringDoctor: {
      type: DataTypes.STRING(200),
      allowNull: true,
    },
    state: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'RECEIVED',
    },
    processingStatus: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'PENDING',
    },
    processingError: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    processingAttempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    processedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    patientMatchStatus: {
      type: DataTypes.STRING(40),
      allowNull: true,
    },
    patientMatchReason: {
      type: DataTypes.STRING(40),
      allowNull: true,
    },
    suggestedPatientIds: {
      type: DataTypes.JSONB,
      allowNull: true,
      get(this: Model): number[] | null {
        return parseSafeDbIntegerArray(
          this.getDataValue('suggestedPatientIds'),
          'suggestedPatientIds',
        );
      },
    },
    submittedByUserId: bigIntNullableForeignKey('submittedByUserId'),
    submittedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    currentTriageCycle: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    appliedTriageRuleId: bigIntNullableForeignKey('appliedTriageRuleId'),
    triagePriority: {
      type: DataTypes.STRING(24),
      allowNull: true,
    },
    requiredAcceptanceCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    currentAcceptanceCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    onHoldReason: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    rejectionReason: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    urgentDeadlineHours: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    urgentDeadlineAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    urgentDeadlineTimezone: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },
    bookingStatus: {
      type: DataTypes.STRING(24),
      allowNull: true,
    },
    appointmentAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    appointmentReference: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    bookedByUserId: bigIntNullableForeignKey('bookedByUserId'),
    bookedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    bookedLate: {
      type: DataTypes.BOOLEAN,
      allowNull: true,
    },
    seenByUserId: bigIntNullableForeignKey('seenByUserId'),
    seenByApiKeyId: bigIntNullableForeignKey('seenByApiKeyId'),
    seenAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    seenByDeadline: {
      type: DataTypes.BOOLEAN,
      allowNull: true,
    },
    createdByUserId: bigIntNullableForeignKey('createdByUserId'),
    updatedByUserId: bigIntNullableForeignKey('updatedByUserId'),
    createdByApiKeyId: bigIntNullableForeignKey('createdByApiKeyId'),
    updatedByApiKeyId: bigIntNullableForeignKey('updatedByApiKeyId'),
    externalReference: {
      type: DataTypes.STRING(128),
      allowNull: true,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'referrals',
    modelName: 'Referral',
  },
);
