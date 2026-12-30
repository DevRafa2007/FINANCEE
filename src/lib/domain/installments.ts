/**
 * Brazilian credit card billing cycles, installment planning, purchase simulation,
 * and Open Finance installment reconciliation.
 */

import {
  addMonths,
  formatBRL,
  formatMonthLabel,
  getCurrentDateISO,
  getDaysInMonth,
  parseDateParts,
  parseMonthKey,
  splitCentsEvenly,
} from "./money";

export interface InstallmentPlanInput {
  totalCents?: number;
  installmentCents?: number;
  installmentCount: number;
  purchaseDateISO: string;
  closingDay: number;
  userLabel: string;
}

export interface PlannedInstallmentItem {
  number: number;
  total: number;
  billingMonth: string;
  amountCents: number;
}

export interface InstallmentPlanResult {
  totalCents: number;
  installments: PlannedInstallmentItem[];
}

export interface FutureInvoiceSourceInstallment {
  billingMonth: string;
  amountCents: number;
  cardId: string;
}

export interface FutureInvoiceMonth {
  billingMonth: string;
  label: string;
  totalCents: number;
  byCard: Record<string, number>;
}

export interface BestPurchaseDayInfo {
  bestDay: number;
  daysUntilClosing: number;
  nextClosingDateISO: string;
  isBestDayToday: boolean;
}

export interface PurchaseImpactParams {
  cardLimitCents: number;
  currentUsedCents: number;
  newPurchaseTotalCents: number;
  installmentCount: number;
  purchaseDateISO: string;
  closingDay: number;
  monthlyFreeCashCents: number;
  primaryGoalMonthlyCents?: number;
  primaryGoalRemainingCents?: number;
}

export interface PurchaseImpactResult {
  fitsLimit: boolean;
  newUsedCents: number;
  limitUsagePercent: number;
  monthlyInstallmentCents: number;
  firstBillingMonth: string;
  fitsMonthlyFreeCash: boolean;
  primaryGoalDelayMonths: number;
  verdict: "safe" | "caution" | "danger";
  summary: string;
}

export interface BankTransactionForMatch {
  description: string;
  amountCents: number;
  occurredOn: string;
}

export interface PlannedInstallmentForMatch {
  id: string;
  billingMonth: string;
  amountCents: number;
  installmentNumber: number;
  totalInstallments: number;
  userLabel: string;
  status: string;
}

export interface InstallmentMatchResult {
  matchedId: string | null;
  confidence: number;
  extractedInstallment?: { current: number; total: number };
}

const MATCH_AMOUNT_TOLERANCE_CENTS = 50;
const MIN_MATCH_CONFIDENCE = 0.6;
const MAX_INSTALLMENTS_COUNT = 48;
const CAUTION_LIMIT_PERCENT = 80;
const CAUTION_FREE_CASH_RATIO = 0.7;

function clampClosingDay(closingDay: number): number {
  if (!Number.isInteger(closingDay) || closingDay < 1 || closingDay > 31) {
    throw new Error("closingDay must be an integer between 1 and 31");
  }
  return closingDay;
}

function effectiveClosingDayForMonth(
  year: number,
  month: number,
  closingDay: number
): number {
  return Math.min(closingDay, getDaysInMonth(year, month));
}

function formatDateISO(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Determines the first credit card billing month (`YYYY-MM`) for a purchase.
 *
 * Standard Brazilian credit card rule:
 * - Purchases made BEFORE the card's effective closing day fall into the CURRENT month's bill.
 * - Purchases made ON or AFTER the card's effective closing day fall into the NEXT month's bill.
 *
 * Edge cases:
 * - If `closingDay` exceeds the number of days in the purchase month (e.g., `closingDay = 31`
 *   in February with 28/29 days or April with 30 days), the effective closing day for that
 *   month is clamped to the last day of the month.
 */
export function determineFirstBillingMonth(
  purchaseDateISO: string,
  closingDay: number
): string {
  const validClosingDay = clampClosingDay(closingDay);
  const { year, month, day } = parseDateParts(purchaseDateISO);
  const purchaseMonthKey = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
  const effectiveClosing = effectiveClosingDayForMonth(
    year,
    month,
    validClosingDay
  );

  if (day >= effectiveClosing) {
    return addMonths(purchaseMonthKey, 1);
  }

  return purchaseMonthKey;
}

/**
 * Generates an immutable installment plan from either a total amount OR a per-installment amount.
 */
export function generateInstallmentPlan(
  input: InstallmentPlanInput
): InstallmentPlanResult {
  if (!Number.isInteger(input.installmentCount) || input.installmentCount < 1) {
    throw new Error("installmentCount must be a positive integer");
  }

  const hasTotal = input.totalCents !== undefined;
  const hasInstallment = input.installmentCents !== undefined;
  if (!hasTotal && !hasInstallment) {
    throw new Error("Either totalCents or installmentCents must be provided");
  }

  let totalCents: number;
  let amounts: number[];

  if (hasTotal) {
    if (!Number.isInteger(input.totalCents) || (input.totalCents as number) < 0) {
      throw new Error("totalCents must be a non-negative integer");
    }
    totalCents = input.totalCents as number;
    amounts = splitCentsEvenly(totalCents, input.installmentCount);
  } else {
    if (
      !Number.isInteger(input.installmentCents) ||
      (input.installmentCents as number) < 0
    ) {
      throw new Error("installmentCents must be a non-negative integer");
    }
    const perPart = input.installmentCents as number;
    totalCents = perPart * input.installmentCount;
    amounts = Array.from({ length: input.installmentCount }, () => perPart);
  }

  const firstBillingMonth = determineFirstBillingMonth(
    input.purchaseDateISO,
    input.closingDay
  );

  const installments: PlannedInstallmentItem[] = amounts.map(
    (amountCents, index) => ({
      number: index + 1,
      total: input.installmentCount,
      billingMonth: addMonths(firstBillingMonth, index),
      amountCents,
    })
  );

  return { totalCents, installments };
}

/**
 * Aggregates future credit card invoice totals month-by-month, broken down by cardId.
 */
export function buildFutureInvoicesTimeline(
  installments: ReadonlyArray<FutureInvoiceSourceInstallment>,
  startMonth: string,
  monthsAhead = 12
): FutureInvoiceMonth[] {
  if (!Number.isInteger(monthsAhead) || monthsAhead < 1) {
    throw new Error("monthsAhead must be a positive integer");
  }

  const monthKeys = Array.from({ length: monthsAhead }, (_, index) =>
    addMonths(startMonth, index)
  );
  const bucketMap = new Map<
    string,
    { totalCents: number; byCard: Record<string, number> }
  >();

  for (const monthKey of monthKeys) {
    bucketMap.set(monthKey, { totalCents: 0, byCard: {} });
  }

  for (const item of installments) {
    const bucket = bucketMap.get(item.billingMonth);
    if (!bucket) continue;

    bucket.totalCents += item.amountCents;
    bucket.byCard[item.cardId] =
      (bucket.byCard[item.cardId] ?? 0) + item.amountCents;
  }

  return monthKeys.map((billingMonth) => {
    const bucket = bucketMap.get(billingMonth)!;
    return {
      billingMonth,
      label: formatMonthLabel(billingMonth, true),
      totalCents: bucket.totalCents,
      byCard: { ...bucket.byCard },
    };
  });
}

/**
 * Returns the best purchase day for a Brazilian credit card (the closing day itself,
 * since purchases from closing day onward go to next month's invoice) along with
 * days remaining until the next closing date.
 */
export function getBestPurchaseDay(
  closingDay: number,
  todayISO: string = getCurrentDateISO()
): BestPurchaseDayInfo {
  const validClosingDay = clampClosingDay(closingDay);
  const today = parseDateParts(todayISO);
  const currentMonthClosing = effectiveClosingDayForMonth(
    today.year,
    today.month,
    validClosingDay
  );

  const todayUtc = Date.UTC(today.year, today.month - 1, today.day);

  if (today.day === currentMonthClosing) {
    return {
      bestDay: validClosingDay,
      daysUntilClosing: 0,
      nextClosingDateISO: formatDateISO(
        today.year,
        today.month,
        currentMonthClosing
      ),
      isBestDayToday: true,
    };
  }

  let targetYear = today.year;
  let targetMonth = today.month;
  let targetDay = currentMonthClosing;

  if (today.day > currentMonthClosing) {
    const nextKey = addMonths(
      `${String(today.year).padStart(4, "0")}-${String(today.month).padStart(2, "0")}`,
      1
    );
    const parsedNext = parseMonthKey(nextKey);
    targetYear = parsedNext.year;
    targetMonth = parsedNext.month;
    targetDay = effectiveClosingDayForMonth(
      targetYear,
      targetMonth,
      validClosingDay
    );
  }

  const targetUtc = Date.UTC(targetYear, targetMonth - 1, targetDay);
  const daysUntilClosing = Math.round(
    (targetUtc - todayUtc) / (24 * 60 * 60 * 1000)
  );

  return {
    bestDay: validClosingDay,
    daysUntilClosing,
    nextClosingDateISO: formatDateISO(targetYear, targetMonth, targetDay),
    isBestDayToday: false,
  };
}

function buildImpactSummary(params: {
  verdict: "safe" | "caution" | "danger";
  fitsLimit: boolean;
  fitsMonthlyFreeCash: boolean;
  monthlyInstallmentCents: number;
  installmentCount: number;
  firstBillingMonth: string;
  primaryGoalDelayMonths: number;
}): string {
  const firstLabel = formatMonthLabel(params.firstBillingMonth, true);
  const parcelText = `${params.installmentCount}x de ${formatBRL(params.monthlyInstallmentCents)} a partir de ${firstLabel}`;

  if (!params.fitsLimit) {
    return `Compra excede o limite do cartão (${parcelText}).`;
  }

  if (!params.fitsMonthlyFreeCash) {
    const delayNote =
      params.primaryGoalDelayMonths > 0
        ? ` Pode atrasar sua meta principal em ${params.primaryGoalDelayMonths} ${params.primaryGoalDelayMonths === 1 ? "mês" : "meses"}.`
        : "";
    return `Parcela ultrapassa seu caixa livre mensal (${parcelText}).${delayNote}`;
  }

  if (params.verdict === "caution") {
    return `Cabe no orçamento (${parcelText}), mas exige atenção ao limite ou folga mensal.`;
  }

  return `Compra segura! Cabe no limite e no caixa livre (${parcelText}).`;
}

/**
 * Simulates the financial impact of a planned credit card purchase on card limit,
 * monthly free cash, and primary goal timeline.
 */
export function simulatePurchaseImpact(
  params: PurchaseImpactParams
): PurchaseImpactResult {
  const count = Math.max(1, Math.trunc(params.installmentCount));
  const installments = splitCentsEvenly(params.newPurchaseTotalCents, count);
  const monthlyInstallmentCents = installments[0] ?? 0;
  const newUsedCents = params.currentUsedCents + params.newPurchaseTotalCents;
  const fitsLimit = newUsedCents <= params.cardLimitCents;
  const limitUsagePercent =
    params.cardLimitCents > 0
      ? Math.round((newUsedCents / params.cardLimitCents) * 100)
      : 100;

  const firstBillingMonth = determineFirstBillingMonth(
    params.purchaseDateISO,
    params.closingDay
  );
  const fitsMonthlyFreeCash =
    monthlyInstallmentCents <= params.monthlyFreeCashCents;

  let primaryGoalDelayMonths = 0;
  const goalMonthly = params.primaryGoalMonthlyCents ?? 0;
  if (!fitsMonthlyFreeCash && goalMonthly > 0) {
    const monthlyShortfall =
      monthlyInstallmentCents - Math.max(0, params.monthlyFreeCashCents);
    const totalShortfall = monthlyShortfall * count;
    primaryGoalDelayMonths = Math.ceil(totalShortfall / goalMonthly);
  }

  let verdict: "safe" | "caution" | "danger";
  if (!fitsLimit || !fitsMonthlyFreeCash) {
    verdict = "danger";
  } else if (
    limitUsagePercent >= CAUTION_LIMIT_PERCENT ||
    (params.monthlyFreeCashCents > 0 &&
      monthlyInstallmentCents / params.monthlyFreeCashCents >=
        CAUTION_FREE_CASH_RATIO)
  ) {
    verdict = "caution";
  } else {
    verdict = "safe";
  }

  const summary = buildImpactSummary({
    verdict,
    fitsLimit,
    fitsMonthlyFreeCash,
    monthlyInstallmentCents,
    installmentCount: count,
    firstBillingMonth,
    primaryGoalDelayMonths,
  });

  return {
    fitsLimit,
    newUsedCents,
    limitUsagePercent,
    monthlyInstallmentCents,
    firstBillingMonth,
    fitsMonthlyFreeCash,
    primaryGoalDelayMonths,
    verdict,
    summary,
  };
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractInstallmentNumbers(
  description: string
): { current: number; total: number } | undefined {
  const upper = description.toUpperCase();

  const explicitPatterns: RegExp[] = [
    /(?:PARC(?:ELA)?\.?\s*)(\d{1,2})\s*(?:\/|DE)\s*(\d{1,2})/i,
    /\b(\d{1,2})\s+DE\s+(\d{1,2})\b/i,
    /(?<![\d/])(\d{1,2})\s*\/\s*(\d{1,2})(?![\d/])/,
  ];

  for (const pattern of explicitPatterns) {
    const match = pattern.exec(upper);
    if (!match) continue;

    const current = Number.parseInt(match[1], 10);
    const total = Number.parseInt(match[2], 10);
    if (
      current >= 1 &&
      total >= 2 &&
      current <= total &&
      total <= MAX_INSTALLMENTS_COUNT
    ) {
      return { current, total };
    }
  }

  return undefined;
}

function monthDistance(monthA: string, monthB: string): number {
  const a = parseMonthKey(monthA);
  const b = parseMonthKey(monthB);
  return Math.abs((a.year - b.year) * 12 + (a.month - b.month));
}

function computeTokenOverlap(desc: string, label: string): number {
  const descTokens = new Set(
    normalizeText(desc)
      .split(" ")
      .filter((token) => token.length >= 3)
  );
  const labelTokens = normalizeText(label)
    .split(" ")
    .filter((token) => token.length >= 3);

  if (labelTokens.length === 0 || descTokens.size === 0) {
    return 0;
  }

  const hits = labelTokens.filter((token) => descTokens.has(token)).length;
  return hits / labelTokens.length;
}

/**
 * Reconciles an Open Finance / imported bank transaction against planned credit card
 * installments, recognizing Brazilian parcel markers (`PARC 2/3`, `02/03`, `2 DE 3`),
 * R$ 0,50 amount tolerance, and same/adjacent billing month.
 */
export function matchOpenFinanceInstallment(
  bankTx: BankTransactionForMatch,
  plannedInstallments: ReadonlyArray<PlannedInstallmentForMatch>
): InstallmentMatchResult {
  const extractedInstallment = extractInstallmentNumbers(bankTx.description);
  const txAbsAmount = Math.abs(bankTx.amountCents);
  const txParts = parseDateParts(bankTx.occurredOn);
  const txMonth = `${String(txParts.year).padStart(4, "0")}-${String(txParts.month).padStart(2, "0")}`;

  let bestId: string | null = null;
  let bestScore = 0;

  for (const planned of plannedInstallments) {
    const normalizedStatus = planned.status.toLowerCase();
    if (normalizedStatus === "paid" || normalizedStatus === "reconciled") {
      continue;
    }

    const amountDiff = Math.abs(txAbsAmount - Math.abs(planned.amountCents));
    if (amountDiff > MATCH_AMOUNT_TOLERANCE_CENTS) {
      continue;
    }

    const mDist = monthDistance(txMonth, planned.billingMonth);
    if (mDist > 1) {
      continue;
    }

    if (
      extractedInstallment &&
      (extractedInstallment.current !== planned.installmentNumber ||
        extractedInstallment.total !== planned.totalInstallments)
    ) {
      continue;
    }

    let score = amountDiff === 0 ? 0.45 : 0.35;
    score += mDist === 0 ? 0.25 : 0.15;

    if (extractedInstallment) {
      score += 0.25;
    }

    const overlap = computeTokenOverlap(bankTx.description, planned.userLabel);
    score += overlap * 0.15;

    const clampedScore = Math.min(1, Math.round(score * 100) / 100);
    if (clampedScore > bestScore) {
      bestScore = clampedScore;
      bestId = planned.id;
    }
  }

  if (!bestId || bestScore < MIN_MATCH_CONFIDENCE) {
    return {
      matchedId: null,
      confidence: 0,
      ...(extractedInstallment ? { extractedInstallment } : {}),
    };
  }

  return {
    matchedId: bestId,
    confidence: bestScore,
    ...(extractedInstallment ? { extractedInstallment } : {}),
  };
}
