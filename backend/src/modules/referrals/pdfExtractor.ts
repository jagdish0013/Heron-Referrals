import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

import { isPastOrTodayIsoDate, parseFlexibleDate } from '../patients/patientNormalization.js';

import type {
  ExtractedField,
  ExtractedReferralFields,
  ReferralSpecialty,
  UrgencyLevel,
} from './referral.types.js';

export class PdfExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfExtractionError';
  }
}

interface TextItemLike {
  str?: string;
  hasEOL?: boolean;
}

export async function extractTextFromPdfBuffer(buffer: Buffer): Promise<string> {
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      isEvalSupported: false,
      verbosity: 0,
    });

    const pdf = await loadingTask.promise;
    const pages: string[] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';

      for (const rawItem of textContent.items as TextItemLike[]) {
        const chunk = rawItem.str ?? '';
        currentLine += currentLine && chunk ? ` ${chunk}` : chunk;
        if (rawItem.hasEOL) {
          lines.push(currentLine.trim());
          currentLine = '';
        }
      }

      if (currentLine.trim()) {
        lines.push(currentLine.trim());
      }

      pages.push(lines.filter((line) => line.length > 0).join('\n'));
    }

    const combined = pages
      .filter((pageText) => pageText.length > 0)
      .join('\n')
      .trim();
    if (!combined) {
      throw new PdfExtractionError(
        'PDF contains no extractable text (scanned or image-only PDFs are not supported)',
      );
    }

    return combined;
  } catch (error) {
    if (error instanceof PdfExtractionError) {
      throw error;
    }
    throw new PdfExtractionError('Unable to parse PDF document content');
  }
}

function missingField<T>(): ExtractedField<T> {
  return {
    value: null,
    confidence: 0,
    status: 'MISSING',
  };
}

function clampConfidence(value: number): number {
  return Math.round(Math.min(0.99, Math.max(0, value)) * 100) / 100;
}

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
}

interface LabelMatch {
  label: string;
  value: string;
}

function findAllLabeledValues(lines: string[], labelPatterns: RegExp[]): LabelMatch[] {
  const matches: LabelMatch[] = [];

  for (const line of lines) {
    for (const pattern of labelPatterns) {
      const match = pattern.exec(line);
      if (match && match[1]) {
        const value = match[1].trim();
        if (value.length > 0) {
          const rawLabel = match[0]
            .slice(0, Math.max(0, match[0].length - match[1].length))
            .trim()
            .replace(/[:-]+$/g, '')
            .trim();
          matches.push({
            label: rawLabel || 'Label',
            value,
          });
          break;
        }
      }
    }
  }

  return matches;
}

function extractPatientName(lines: string[]): ExtractedField {
  const matches = findAllLabeledValues(lines, [
    /^(?:patient\s*name|patient|client|re)\s*[:-]\s*(.+)$/i,
    /^name\s*[:-]\s*(.+)$/i,
  ]);

  if (matches.length === 0) {
    return missingField();
  }

  const uniqueValues = Array.from(new Set(matches.map((m) => m.value.replace(/\s+/g, ' ').trim())));
  const primary = matches[0];
  if (!primary) {
    return missingField();
  }

  const cleaned = primary.value.replace(/\s+/g, ' ').trim();
  const looksValid = /^[\p{L}\s,'’.-]{2,120}$/u.test(cleaned);
  if (!looksValid) {
    return missingField();
  }

  if (uniqueValues.length > 1) {
    return {
      value: cleaned,
      confidence: 0.48,
      status: 'AMBIGUOUS',
      sourceLabel: primary.label,
    };
  }

  const isCommaSurnameFirst = cleaned.includes(',');
  const baseConfidence = /^name$/i.test(primary.label) ? 0.9 : 0.96;
  return {
    value: cleaned,
    confidence: clampConfidence(isCommaSurnameFirst ? baseConfidence - 0.03 : baseConfidence),
    status: 'EXTRACTED',
    sourceLabel: primary.label,
  };
}

function extractDateOfBirth(lines: string[]): ExtractedField {
  const matches = findAllLabeledValues(lines, [
    /^(?:date\s*of\s*birth|birth\s*date|d\.?o\.?b\.?|dob)\s*[:-]\s*(.+)$/i,
  ]);

  if (matches.length === 0) {
    return missingField();
  }

  const parsedDates: Array<{ label: string; iso: string }> = [];
  for (const item of matches) {
    const candidateToken =
      item.value.split(/\s{2,}|\s+(?:mrn|sex|gender)/i)[0]?.trim() ?? item.value;
    const iso = parseFlexibleDate(candidateToken);
    if (iso && isPastOrTodayIsoDate(iso)) {
      parsedDates.push({ label: item.label, iso });
    }
  }

  if (parsedDates.length === 0) {
    return missingField();
  }

  const uniqueIsos = Array.from(new Set(parsedDates.map((d) => d.iso)));
  const first = parsedDates[0];
  if (!first) {
    return missingField();
  }

  if (uniqueIsos.length > 1) {
    return {
      value: first.iso,
      confidence: 0.45,
      status: 'AMBIGUOUS',
      sourceLabel: first.label,
    };
  }

  return {
    value: first.iso,
    confidence: 0.95,
    status: 'EXTRACTED',
    sourceLabel: first.label,
  };
}

function extractMrn(lines: string[]): ExtractedField {
  const matches = findAllLabeledValues(lines, [
    /^(?:medical\s*record\s*number|hospital\s*number|hospital\s*no\.?|mrn|ur\s*number|unit\s*record)\s*(?:[:-]\s*|\s+)([A-Za-z0-9/-]+)\b/i,
  ]);

  if (matches.length === 0) {
    return missingField();
  }

  const normalized = Array.from(new Set(matches.map((m) => m.value.trim().toUpperCase())));
  const first = matches[0];
  if (!first || !normalized[0]) {
    return missingField();
  }

  if (normalized.length > 1) {
    return {
      value: normalized[0],
      confidence: 0.5,
      status: 'AMBIGUOUS',
      sourceLabel: first.label,
    };
  }

  const isExplicitMrn = /^mrn$/i.test(first.label);
  return {
    value: normalized[0],
    confidence: isExplicitMrn ? 0.97 : 0.94,
    status: 'EXTRACTED',
    sourceLabel: first.label,
  };
}

function extractReferringInfo(lines: string[]): {
  referringPractice: ExtractedField;
  referringDoctor: ExtractedField;
} {
  let doctorMatch = findAllLabeledValues(lines, [
    /^(?:referring\s*doctor|referring\s*clinician|referrer|doctor)\s*[:-]\s*(.+)$/i,
  ])[0];

  let practiceMatch = findAllLabeledValues(lines, [
    /^(?:referring\s*practice|practice|clinic|medical\s*centre)\s*[:-]\s*(.+)$/i,
  ])[0];

  const fromLine = findAllLabeledValues(lines, [/^from\s*[:-]\s*(.+)$/i])[0];
  if (fromLine) {
    const parts = fromLine.value.split(',').map((part) => part.trim());
    if (!doctorMatch && parts[0]) {
      doctorMatch = { label: fromLine.label, value: parts[0] };
    }
    if (!practiceMatch && parts.length > 1) {
      practiceMatch = { label: fromLine.label, value: parts.slice(1).join(', ') };
    }
  }

  const headerLines: string[] = [];
  for (const line of lines.slice(0, 8)) {
    if (
      /^(?:patient(?:\s*name)?|client|re|dob|d\.?o\.?b\.?|date\s*of\s*birth|birth\s*date|mrn|hospital\s*(?:number|no\.?)|urgency|priority|reason\s*for\s*referral|clinical\s*notes|dear\b)\b/i.test(
        line,
      )
    ) {
      break;
    }
    headerLines.push(line);
  }

  if (!doctorMatch) {
    const letterheadDoctor = headerLines.find((line) =>
      /^(?:Dr|Prof(?:essor)?|A\/Prof|Associate\s+Professor)\.?\s+[\p{L}'’.-]+(?:\s+[\p{L}'’.-]+){1,3}$/u.test(
        line,
      ),
    );
    if (letterheadDoctor) {
      doctorMatch = { label: 'Letterhead', value: letterheadDoctor };
    }
  }

  if (!practiceMatch) {
    const letterheadPractice = headerLines.find(
      (line) =>
        !/^(?:referral\s*letter|specialist\s*referral(?:\s*letter)?)$/i.test(line) &&
        !/^(?:Dr|Prof(?:essor)?|A\/Prof|Associate\s+Professor)\.?\s+/i.test(line) &&
        /\b(?:practice|medical\s*(?:group|centre|center|clinic)|health\s*(?:centre|center|group)|clinic|hospital|surgery|specialists)\b/i.test(
          line,
        ),
    );
    if (letterheadPractice) {
      practiceMatch = { label: 'Letterhead', value: letterheadPractice };
    }
  }

  const referringDoctor: ExtractedField = doctorMatch
    ? {
        value: doctorMatch.value,
        confidence:
          doctorMatch.label === 'Letterhead'
            ? 0.82
            : /^from$/i.test(doctorMatch.label)
              ? 0.87
              : 0.91,
        status: 'EXTRACTED',
        sourceLabel: doctorMatch.label,
      }
    : missingField();

  const referringPractice: ExtractedField = practiceMatch
    ? {
        value: practiceMatch.value,
        confidence:
          practiceMatch.label === 'Letterhead'
            ? 0.8
            : /^from$/i.test(practiceMatch.label)
              ? 0.85
              : 0.9,
        status: 'EXTRACTED',
        sourceLabel: practiceMatch.label,
      }
    : missingField();

  return { referringPractice, referringDoctor };
}

function extractLetterDate(lines: string[]): ExtractedField {
  const matches = findAllLabeledValues(lines, [
    /^(?:letter\s*date|referral\s*date|date\s*of\s*referral|date)\s*[:-]\s*(.+)$/i,
  ]);

  if (matches.length === 0) {
    for (const line of lines.slice(0, 8)) {
      if (/^(?:dob|d\.?o\.?b\.?|date\s*of\s*birth|birth\s*date)\b/i.test(line)) {
        continue;
      }
      const iso = parseFlexibleDate(line);
      if (iso) {
        return {
          value: iso,
          confidence: 0.8,
          status: 'EXTRACTED',
          sourceLabel: 'Letterhead date',
        };
      }
    }
    return missingField();
  }

  for (const item of matches) {
    const iso = parseFlexibleDate(item.value);
    if (iso) {
      return {
        value: iso,
        confidence: /^date$/i.test(item.label) ? 0.91 : 0.95,
        status: 'EXTRACTED',
        sourceLabel: item.label,
      };
    }
  }

  return missingField();
}

function mapUrgencyToken(raw: string): UrgencyLevel | null {
  const lower = raw.toLowerCase();
  if (/\b(urgent|urgently|immediate|emergency|asap)\b/.test(lower)) {
    return 'Urgent';
  }
  if (/\b(soon|semi[- ]?urgent|priority|prompt)\b/.test(lower)) {
    return 'Soon';
  }
  if (/\b(routine|standard|non[- ]?urgent|elective)\b/.test(lower)) {
    return 'Routine';
  }
  return null;
}

function extractUrgency(lines: string[], fullText: string): ExtractedField<UrgencyLevel> {
  const labeled = findAllLabeledValues(lines, [
    /^(?:urgency|priority|triage\s*priority)\s*[:-]\s*(.+)$/i,
  ]);

  if (labeled.length > 0) {
    const mappedValues = labeled
      .map((item) => ({ label: item.label, urgency: mapUrgencyToken(item.value) }))
      .filter((entry): entry is { label: string; urgency: UrgencyLevel } => entry.urgency !== null);

    if (mappedValues.length > 0) {
      const unique = Array.from(new Set(mappedValues.map((m) => m.urgency)));
      const first = mappedValues[0];
      if (first) {
        if (unique.length > 1) {
          return {
            value: first.urgency,
            confidence: 0.45,
            status: 'AMBIGUOUS',
            sourceLabel: first.label,
          };
        }
        return {
          value: first.urgency,
          confidence: 0.92,
          status: 'EXTRACTED',
          sourceLabel: first.label,
        };
      }
    }
  }

  const lowerText = fullText.toLowerCase();
  const hasUrgent = /\b(please see urgently|urgent assessment|urgent review|urgently)\b/.test(
    lowerText,
  );
  const hasSoon = /\b(see soon|within (?:2|two) weeks|semi[- ]?urgent)\b/.test(lowerText);
  const hasRoutine = /\b(routine appointment|routine review|routine referral)\b/.test(lowerText);

  const matchedLevels: UrgencyLevel[] = [];
  if (hasUrgent) {
    matchedLevels.push('Urgent');
  }
  if (hasSoon) {
    matchedLevels.push('Soon');
  }
  if (hasRoutine) {
    matchedLevels.push('Routine');
  }

  if (matchedLevels.length === 1 && matchedLevels[0]) {
    return {
      value: matchedLevels[0],
      confidence: 0.76,
      status: 'EXTRACTED',
      sourceLabel: 'Sentence inference',
    };
  }

  if (matchedLevels.length > 1 && matchedLevels[0]) {
    return {
      value: matchedLevels[0],
      confidence: 0.42,
      status: 'AMBIGUOUS',
      sourceLabel: 'Conflicting text inference',
    };
  }

  return missingField();
}

const SPECIALTY_KEYWORDS: Array<{ specialty: ReferralSpecialty; pattern: RegExp }> = [
  {
    specialty: 'Cardiology',
    pattern:
      /\b(cardiol\w*|chest pain|angina|palpitations|ecg|ekg|echocardiogram|atrial fibrillation|arrhythmia|heart failure|murmur|coronary)\b/i,
  },
  {
    specialty: 'Dermatology',
    pattern:
      /\b(dermatol\w*|melanoma|mole|rash|skin|lesion|nevus|naevus|eczema|psoriasis|dermatitis|pruritus|keratosis|basal cell|squamous cell|biopsy)\b/i,
  },
  {
    specialty: 'Orthopaedics',
    pattern:
      /\b(orthop[a]?edic\w*|fracture|shoulder|knee|hip|ankle|wrist|elbow|spine|meniscus|rotator cuff|joint pain|arthritis|ligament|tendon|musculoskeletal)\b/i,
  },
  {
    specialty: 'Neurology',
    pattern:
      /\b(neurol\w*|migraine|seizure|epilepsy|neuropathy|parkinson|tremor|stroke|tia|weakness|slurred speech|aphasia|hemiparesis|numbness|tingling|vertigo)\b/i,
  },
  {
    specialty: 'Gastroenterology',
    pattern:
      /\b(gastroenterol\w*|endoscopy|colonoscopy|crohn|celiac|coeliac|reflux|dysphagia|hepatol\w*|abdominal pain|rectal bleeding|jaundice|ulcer)\b/i,
  },
];

function mapExplicitSpecialty(raw: string): ReferralSpecialty {
  const lower = raw.toLowerCase();
  for (const entry of SPECIALTY_KEYWORDS) {
    if (entry.pattern.test(lower)) {
      return entry.specialty;
    }
  }
  return 'Other';
}

function extractSpecialty(lines: string[], fullText: string): ExtractedField<ReferralSpecialty> {
  const labeled = findAllLabeledValues(lines, [
    /^(?:specialty|speciality|department|clinic\s*specialty)\s*[:-]\s*(.+)$/i,
  ]);

  if (labeled.length > 0 && labeled[0]) {
    const mapped = mapExplicitSpecialty(labeled[0].value);
    return {
      value: mapped,
      confidence: mapped === 'Other' ? 0.78 : 0.92,
      status: 'EXTRACTED',
      sourceLabel: labeled[0].label,
    };
  }

  const keywordMatches = SPECIALTY_KEYWORDS.filter((entry) => entry.pattern.test(fullText));
  if (keywordMatches.length === 1 && keywordMatches[0]) {
    return {
      value: keywordMatches[0].specialty,
      confidence: 0.72,
      status: 'EXTRACTED',
      sourceLabel: 'Keyword inference',
    };
  }

  if (keywordMatches.length > 1 && keywordMatches[0]) {
    return {
      value: keywordMatches[0].specialty,
      confidence: 0.44,
      status: 'AMBIGUOUS',
      sourceLabel: 'Multiple specialty keywords',
    };
  }

  return missingField();
}

export function extractReferralFields(text: string): ExtractedReferralFields {
  const lines = splitLines(text);
  const { referringPractice, referringDoctor } = extractReferringInfo(lines);

  return {
    patientName: extractPatientName(lines),
    dateOfBirth: extractDateOfBirth(lines),
    mrn: extractMrn(lines),
    referringPractice,
    referringDoctor,
    letterDate: extractLetterDate(lines),
    urgency: extractUrgency(lines, text),
    specialty: extractSpecialty(lines, text),
  };
}
