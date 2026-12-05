import { z } from 'zod';

import { isPastOrTodayIsoDate } from '../modules/patients/patientNormalization.js';
import { isValidTimeZone } from '../utils/timezone.js';

export const timezoneSchema = z
  .string()
  .trim()
  .min(1, 'Timezone is required')
  .max(64)
  .refine(isValidTimeZone, 'Invalid IANA timezone');

export const dobSchema = z
  .string()
  .trim()
  .refine(isPastOrTodayIsoDate, 'Date of birth must be a valid past or current YYYY-MM-DD date');

export const mrnSchema = z
  .string()
  .trim()
  .min(1, 'MRN cannot be empty when provided')
  .max(80, 'MRN must not exceed 80 characters')
  .regex(
    /^[A-Za-z0-9\-/_]+$/,
    'MRN may only contain letters, numbers, hyphens, slashes, or underscores',
  );
