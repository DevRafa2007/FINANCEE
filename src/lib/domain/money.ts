/**
 * Pure monetary and calendar utilities for FINANCEE.
 * All accounting amounts are integer centavos (BRL) to prevent floating-point drift.
 */

const SAO_PAULO_TIMEZONE = "America/Sao_Paulo";

const MONTH_NAMES_FULL: readonly string[] = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const MONTH_NAMES_SHORT: readonly string[] = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

const MONTH_KEY_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ISO_DATE_PREFIX_REGEX = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])/;

export interface FormatBRLOptions {
  hide?: boolean;
  compact?: boolean;
  showSign?: boolean;
}

export interface ParsedDateParts {
  year: number;
  month: number;
  day: number;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\u00A0|\u202F/g, " ");
}

function formatStandardBRL(absCents: number): string {
  const reais = Math.trunc(absCents / 100);
  const centavos = absCents % 100;
  const reaisFormatted = new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: 0,
  }).format(reais);
  const centavosPadded = String(centavos).padStart(2, "0");
  return `R$ ${reaisFormatted},${centavosPadded}`;
}

function formatCompactBRL(absCents: number): string {
  const formatted = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(absCents / 100);
  return normalizeWhitespace(formatted);
}

/**
 * Formats integer centavos as Brazilian Real (pt-BR).
 * Supports privacy masking (`hide`), compact notation (`compact`), and explicit sign (`showSign`).
 */
export function formatBRL(cents: number, opts?: FormatBRLOptions): string {
  if (opts?.hide) {
    return "R$ •••••";
  }

  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const normalizedCents = safeCents === 0 ? 0 : safeCents;
  const isNegative = normalizedCents < 0;
  const absCents = Math.abs(normalizedCents);

  const base = opts?.compact
    ? formatCompactBRL(absCents)
    : formatStandardBRL(absCents);

  if (isNegative) {
    return `-${base}`;
  }

  if (opts?.showSign && normalizedCents > 0) {
    return `+${base}`;
  }

  return base;
}

function extractNumericParts(cleaned: string): {
  integerPart: string;
  fractionPart: string;
} {
  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");

  if (lastComma !== -1 && lastDot !== -1) {
    const decimalIndex = Math.max(lastComma, lastDot);
    return {
      integerPart: cleaned.slice(0, decimalIndex).replace(/[.,]/g, ""),
      fractionPart: cleaned.slice(decimalIndex + 1).replace(/[.,]/g, ""),
    };
  }

  if (lastComma !== -1) {
    const afterComma = cleaned.slice(lastComma + 1);
    if (afterComma.length <= 2) {
      return {
        integerPart: cleaned.slice(0, lastComma).replace(/,/g, ""),
        fractionPart: afterComma,
      };
    }
    return {
      integerPart: cleaned.replace(/,/g, ""),
      fractionPart: "",
    };
  }

  if (lastDot !== -1) {
    const dotCount = (cleaned.match(/\./g) ?? []).length;
    const afterDot = cleaned.slice(lastDot + 1);
    if (dotCount === 1 && afterDot.length <= 2) {
      return {
        integerPart: cleaned.slice(0, lastDot),
        fractionPart: afterDot,
      };
    }
    return {
      integerPart: cleaned.replace(/\./g, ""),
      fractionPart: "",
    };
  }

  return { integerPart: cleaned, fractionPart: "" };
}

/**
 * Parses a BRL currency string (e.g. "150", "150,50", "R$ 1.250,90", "-45.20")
 * into exact integer centavos without floating-point arithmetic.
 */
export function parseBRLToCents(input: string): number {
  const trimmed = input.trim();
  if (!trimmed) {
    return 0;
  }

  const isParenthesizedNegative =
    trimmed.startsWith("(") && trimmed.endsWith(")");
  const hasMinusSign = trimmed.includes("-");
  const isNegative = isParenthesizedNegative || hasMinusSign;

  const digitsAndSeparators = trimmed.replace(/[^0-9.,]/g, "");
  if (!digitsAndSeparators || !/\d/.test(digitsAndSeparators)) {
    return 0;
  }

  const { integerPart, fractionPart } = extractNumericParts(digitsAndSeparators);
  const safeInt = integerPart ? Number.parseInt(integerPart, 10) : 0;

  let centsFromFraction = 0;
  if (fractionPart.length === 1) {
    centsFromFraction = Number.parseInt(fractionPart, 10) * 10;
  } else if (fractionPart.length >= 2) {
    const firstTwo = Number.parseInt(fractionPart.slice(0, 2), 10);
    const thirdDigit =
      fractionPart.length >= 3 ? Number.parseInt(fractionPart[2], 10) : 0;
    centsFromFraction = firstTwo + (thirdDigit >= 5 ? 1 : 0);
  }

  const totalAbsCents = safeInt * 100 + centsFromFraction;
  if (!Number.isSafeInteger(totalAbsCents) || totalAbsCents === 0) {
    return 0;
  }

  return isNegative ? -totalAbsCents : totalAbsCents;
}

/**
 * Splits integer centavos into `parts` installments whose sum equals `totalCents` exactly.
 * Remainder centavos are distributed one-by-one to the earliest installments.
 */
export function splitCentsEvenly(totalCents: number, parts: number): number[] {
  if (!Number.isInteger(totalCents)) {
    throw new Error("totalCents must be an integer");
  }
  if (!Number.isInteger(parts) || parts < 1) {
    throw new Error("parts must be a positive integer");
  }

  const sign = totalCents < 0 ? -1 : 1;
  const absTotal = Math.abs(totalCents);
  const base = Math.floor(absTotal / parts);
  const remainder = absTotal % parts;

  return Array.from({ length: parts }, (_, index) => {
    const value = base + (index < remainder ? 1 : 0);
    return value === 0 ? 0 : sign * value;
  });
}

/**
 * Returns the current `YYYY-MM` month key in `America/Sao_Paulo` timezone.
 */
export function getCurrentMonthKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SAO_PAULO_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;

  if (!year || !month) {
    throw new Error("Failed to resolve current month key in America/Sao_Paulo");
  }

  return `${year}-${month}`;
}

/**
 * Returns the current `YYYY-MM-DD` ISO date in `America/Sao_Paulo` timezone.
 */
export function getCurrentDateISO(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SAO_PAULO_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error("Failed to resolve current date in America/Sao_Paulo");
  }

  return `${year}-${month}-${day}`;
}

export function parseMonthKey(monthKey: string): { year: number; month: number } {
  const match = MONTH_KEY_REGEX.exec(monthKey.trim());
  if (!match) {
    throw new Error(`Invalid monthKey "${monthKey}". Expected YYYY-MM.`);
  }
  return {
    year: Number.parseInt(match[1], 10),
    month: Number.parseInt(match[2], 10),
  };
}

/**
 * Adds (or subtracts) `delta` months to a `YYYY-MM` key.
 */
export function addMonths(monthKey: string, delta: number): string {
  if (!Number.isInteger(delta)) {
    throw new Error("delta must be an integer");
  }

  const { year, month } = parseMonthKey(monthKey);
  const totalMonths = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (((totalMonths % 12) + 12) % 12) + 1;

  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

/**
 * Formats a `YYYY-MM` month key in Brazilian Portuguese.
 * Example: `"2026-12"` -> `"Dezembro 2026"` (or `"Dez/26"` when `short: true`).
 */
export function formatMonthLabel(monthKey: string, short = false): string {
  const { year, month } = parseMonthKey(monthKey);
  const index = month - 1;

  if (short) {
    const shortYear = String(year).slice(-2);
    return `${MONTH_NAMES_SHORT[index]}/${shortYear}`;
  }

  return `${MONTH_NAMES_FULL[index]} ${year}`;
}

export function parseDateParts(isoDate: string): ParsedDateParts {
  const trimmed = isoDate.trim();
  const fullMatch = ISO_DATE_PREFIX_REGEX.exec(trimmed);
  if (fullMatch) {
    return {
      year: Number.parseInt(fullMatch[1], 10),
      month: Number.parseInt(fullMatch[2], 10),
      day: Number.parseInt(fullMatch[3], 10),
    };
  }

  const monthOnly = MONTH_KEY_REGEX.exec(trimmed);
  if (monthOnly) {
    return {
      year: Number.parseInt(monthOnly[1], 10),
      month: Number.parseInt(monthOnly[2], 10),
      day: 1,
    };
  }

  throw new Error(`Invalid ISO date "${isoDate}". Expected YYYY-MM-DD or YYYY-MM.`);
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function compareDateParts(a: ParsedDateParts, b: ParsedDateParts): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

/**
 * Returns the number of months between `fromDate` and `toDate`.
 * Returns `0` if `toDate` is in the past or equal to `fromDate`,
 * and at least `1` whenever `toDate` is in the future.
 */
export function monthsBetween(fromDate: string, toDate: string): number {
  const from = parseDateParts(fromDate);
  const to = parseDateParts(toDate);

  if (compareDateParts(to, from) <= 0) {
    return 0;
  }

  const calendarMonthDiff = (to.year - from.year) * 12 + (to.month - from.month);
  return Math.max(1, calendarMonthDiff);
}
