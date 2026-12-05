const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function buildVerifiedIsoDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${String(year)}-${mm}-${dd}`;
}

export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    return false;
  }
  return (
    buildVerifiedIsoDate(Number(match[1]), Number(match[2]), Number(match[3])) === value.trim()
  );
}

export function isPastOrTodayIsoDate(value: string): boolean {
  if (!isValidIsoDate(value)) {
    return false;
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  return value <= todayIso;
}

export function parseFlexibleDate(raw: string): string | null {
  const trimmed = raw.trim();

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    return buildVerifiedIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  const dmyMatch = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    return buildVerifiedIsoDate(Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]));
  }

  const dMonYMatch = /^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(trimmed);
  if (dMonYMatch && dMonYMatch[2]) {
    const month = MONTHS[dMonYMatch[2].toLowerCase()];
    if (month) {
      return buildVerifiedIsoDate(Number(dMonYMatch[3]), month, Number(dMonYMatch[1]));
    }
  }

  const monDYMatch = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(trimmed);
  if (monDYMatch && monDYMatch[1]) {
    const month = MONTHS[monDYMatch[1].toLowerCase()];
    if (month) {
      return buildVerifiedIsoDate(Number(monDYMatch[3]), month, Number(monDYMatch[2]));
    }
  }

  return null;
}

export function normalizePatientName(rawName: string): string {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return '';
  }

  let reordered = trimmed;
  const commaIndex = trimmed.indexOf(',');
  if (commaIndex !== -1) {
    const surname = trimmed.slice(0, commaIndex).trim();
    const givenNames = trimmed.slice(commaIndex + 1).trim();
    if (surname.length > 0 && givenNames.length > 0) {
      reordered = `${givenNames} ${surname}`;
    }
  }

  return reordered
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeMrn(rawMrn: string): string {
  return rawMrn.trim().toUpperCase();
}
