import { sequelize } from '../database/index.js';
import { Organisation, Referral, ReferralExtraction } from '../database/models.js';
import { evaluatePatientMatch } from '../modules/patients/patientMatching.js';
import {
  extractReferralFields,
  extractTextFromPdfBuffer,
  PdfExtractionError,
} from '../modules/referrals/pdfExtractor.js';
import { emitRealtimeReferralEvent } from '../realtime/realtimeEmitter.js';
import { calculateBusinessDeadline } from '../services/deadline.service.js';
import { defaultStorageService, type ObjectStorageService } from '../services/storage.service.js';
import { logger } from '../utils/logger.js';

export interface ProcessReferralOptions {
  storageService?: ObjectStorageService;
  forceReprocess?: boolean;
}

function sanitizeProcessingError(error: unknown): string {
  if (error instanceof PdfExtractionError) {
    return error.message;
  }
  if (error instanceof Error) {
    if (/no extractable text|unable to parse/i.test(error.message)) {
      return error.message;
    }
    return 'Background PDF processing encountered an unexpected error';
  }
  return 'Background PDF processing failed';
}

export async function processReferralExtraction(
  referralId: number,
  organisationId: number,
  options: ProcessReferralOptions = {},
): Promise<void> {
  const storageService = options.storageService ?? defaultStorageService;

  const referral = await Referral.findOne({
    where: {
      id: referralId,
      organisationId,
    },
  });

  if (!referral) {
    logger.warn({ referralId, organisationId }, 'Skipping extraction: referral not found');
    return;
  }

  if (referral.processingStatus === 'COMPLETED' && !options.forceReprocess) {
    logger.info({ referralId }, 'Skipping extraction: referral already processed');
    return;
  }

  await referral.update({
    processingStatus: 'PROCESSING',
    processingAttempts: referral.processingAttempts + 1,
    processingError: null,
  });

  try {
    const pdfBuffer = await storageService.downloadPdf(referral.pdfObjectKey);
    const extractedText = await extractTextFromPdfBuffer(pdfBuffer);
    const extractedFields = extractReferralFields(extractedText);
    const matchEvaluation = await evaluatePatientMatch(organisationId, extractedFields);
    const organisation = await Organisation.findByPk(organisationId);

    await sequelize.transaction(async (transaction) => {
      const existingExtraction = await ReferralExtraction.findOne({
        where: { referralId: referral.id, organisationId },
        transaction,
      });

      if (existingExtraction) {
        await existingExtraction.update(
          {
            rawTextLength: extractedText.length,
            extractedFields,
          },
          { transaction },
        );
      } else {
        await ReferralExtraction.create(
          {
            referralId: referral.id,
            organisationId,
            rawTextLength: extractedText.length,
            extractedFields,
          },
          { transaction },
        );
      }

      const freshReferral = await Referral.findOne({
        where: { id: referral.id, organisationId },
        include: [{ model: ReferralExtraction, as: 'extraction', required: false }],
        transaction,
      });

      if (!freshReferral) {
        return;
      }

      const effectiveUrgency =
        existingExtraction?.manualCorrections?.urgency ?? extractedFields.urgency.value;
      const effectiveSpecialty =
        existingExtraction?.manualCorrections?.specialty ?? extractedFields.specialty.value;
      const effectivePractice =
        existingExtraction?.manualCorrections?.referringPractice ??
        extractedFields.referringPractice.value;
      const effectiveDoctor =
        existingExtraction?.manualCorrections?.referringDoctor ??
        extractedFields.referringDoctor.value;

      const deadlineUpdates =
        effectiveUrgency === 'Urgent' && organisation && freshReferral.bookedAt === null
          ? {
              urgentDeadlineHours: organisation.urgentDeadlineHours,
              urgentDeadlineAt: calculateBusinessDeadline(
                freshReferral.receivedAt,
                organisation.urgentDeadlineHours,
                organisation.timezone,
              ),
              urgentDeadlineTimezone: organisation.timezone,
            }
          : {};

      const matchUpdates =
        freshReferral.patientId === null
          ? {
              patientMatchStatus: matchEvaluation.status,
              patientMatchReason: matchEvaluation.reason,
              suggestedPatientIds: matchEvaluation.suggestedPatientIds,
            }
          : {};

      await freshReferral.update(
        {
          processingStatus: 'COMPLETED',
          processingError: null,
          processedAt: new Date(),
          urgency: effectiveUrgency,
          specialty: effectiveSpecialty,
          referringPractice: effectivePractice,
          referringDoctor: effectiveDoctor,
          version: freshReferral.version + 1,
          ...deadlineUpdates,
          ...matchUpdates,
        },
        { transaction },
      );
    });

    const refreshed = await Referral.findOne({
      where: { id: referralId, organisationId },
      attributes: ['id', 'referenceNumber', 'state', 'version'],
    });
    if (refreshed) {
      await emitRealtimeReferralEvent({
        eventType: 'referral.updated',
        organisationId,
        referralId: refreshed.id,
        referenceNumber: refreshed.referenceNumber,
        state: refreshed.state,
        version: refreshed.version,
        occurredAt: new Date().toISOString(),
      });
    }

    logger.info({ referralId, organisationId }, 'Completed referral PDF extraction');
  } catch (error) {
    const safeErrorMessage = sanitizeProcessingError(error);
    await referral.update({
      processingStatus: 'FAILED',
      processingError: safeErrorMessage,
    });
    logger.error(
      { referralId, organisationId, reason: safeErrorMessage },
      'Referral PDF extraction failed',
    );
    throw error;
  }
}
