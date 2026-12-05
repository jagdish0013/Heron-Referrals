import { DateTime } from 'luxon';

export function calculatePatientAgeOnDate(
  dateOfBirthIso: string,
  referenceDate: Date,
  organisationTimezone: string,
): number {
  const dobParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirthIso.trim());
  if (!dobParts) {
    throw new Error(`Invalid date of birth format: ${dateOfBirthIso}`);
  }

  const dobYear = Number(dobParts[1]);
  const dobMonth = Number(dobParts[2]);
  const dobDay = Number(dobParts[3]);

  const zonedRef = DateTime.fromJSDate(referenceDate, { zone: organisationTimezone });
  if (!zonedRef.isValid) {
    throw new Error(`Invalid organisation timezone: ${organisationTimezone}`);
  }

  let age = zonedRef.year - dobYear;
  if (zonedRef.month < dobMonth || (zonedRef.month === dobMonth && zonedRef.day < dobDay)) {
    age -= 1;
  }

  return Math.max(0, age);
}
