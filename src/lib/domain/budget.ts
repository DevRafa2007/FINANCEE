/**
 * Monthly budget RPG telemetry (HP/MP), spending envelope potions,
 * budget templates, and recurring bill auto-matching.
 */

export interface MonthlyPlanSummaryInput {
  totalIncomeCents: number;
  fixedBillsCents: number;
  cardInstallmentsCents: number;
  investmentsCents: number;
  goalsMonthlyCents: number;
  envelopesTotalCents: number;
  actualSpentCents: number;
  actualSavedCents: number;
}

export interface MonthlyPlanSummaryResult {
  totalCommittedCents: number;
  freeCashCents: number;
  hpPercent: number;
  hpStatus: "healthy" | "warning" | "critical";
  mpPercent: number;
  isDeficit: boolean;
}

export interface EnvelopePotionResult {
  remainingCents: number;
  fillPercent: number;
  isOverBudget: boolean;
  status: "full" | "half" | "low" | "empty";
}

export type BudgetTemplateType = "50_30_20" | "zero_based";

export interface BudgetTemplateAllocation {
  essentialsCents: number;
  wantsCents: number;
  savingsCents: number;
}

export interface BillForMatching {
  name: string;
  amountCents: number;
  matchKeyword?: string | null;
}

export interface TransactionForBillMatching {
  id: string;
  bankDescription: string;
  userLabel?: string | null;
  amountCents: number;
  type: string;
}

const HP_HEALTHY_THRESHOLD = 50;
const HP_WARNING_THRESHOLD = 20;
const POTION_LOW_THRESHOLD = 25;
const POTION_HALF_THRESHOLD = 65;
const BILL_MIN_AMOUNT_TOLERANCE_CENTS = 500;
const BILL_AMOUNT_TOLERANCE_RATIO = 0.15;

/**
 * Calculates committed budget, free cash, HP (remaining monthly health),
 * and MP (savings & goals progress).
 */
export function calculateMonthlyPlanSummary(
  input: MonthlyPlanSummaryInput
): MonthlyPlanSummaryResult {
  const totalCommittedCents =
    input.fixedBillsCents +
    input.cardInstallmentsCents +
    input.investmentsCents +
    input.goalsMonthlyCents +
    input.envelopesTotalCents;

  const freeCashCents = input.totalIncomeCents - totalCommittedCents;
  const isDeficit = freeCashCents < 0;

  const hpPercent =
    input.totalIncomeCents > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              ((input.totalIncomeCents - input.actualSpentCents) /
                input.totalIncomeCents) *
                100
            )
          )
        )
      : 0;

  let hpStatus: MonthlyPlanSummaryResult["hpStatus"] = "critical";
  if (hpPercent >= HP_HEALTHY_THRESHOLD) {
    hpStatus = "healthy";
  } else if (hpPercent >= HP_WARNING_THRESHOLD) {
    hpStatus = "warning";
  }

  const savingsTargetCents = input.investmentsCents + input.goalsMonthlyCents;
  const mpPercent =
    savingsTargetCents > 0
      ? Math.min(
          100,
          Math.max(0, Math.round((input.actualSavedCents / savingsTargetCents) * 100))
        )
      : input.actualSavedCents > 0
        ? 100
        : 0;

  return {
    totalCommittedCents,
    freeCashCents,
    hpPercent,
    hpStatus,
    mpPercent,
    isDeficit,
  };
}

/**
 * Calculates the remaining potion level and visual state for a spending envelope.
 */
export function calculateEnvelopePotion(
  limitCents: number,
  spentCents: number
): EnvelopePotionResult {
  const remainingCents = limitCents - spentCents;
  const isOverBudget = spentCents > limitCents;
  const fillPercent =
    limitCents > 0
      ? Math.min(
          100,
          Math.max(0, Math.round(((limitCents - spentCents) / limitCents) * 100))
        )
      : 0;

  let status: EnvelopePotionResult["status"] = "full";
  if (isOverBudget || fillPercent === 0) {
    status = "empty";
  } else if (fillPercent <= POTION_LOW_THRESHOLD) {
    status = "low";
  } else if (fillPercent <= POTION_HALF_THRESHOLD) {
    status = "half";
  }

  return {
    remainingCents,
    fillPercent,
    isOverBudget,
    status,
  };
}

/**
 * Applies a budget allocation template using exact integer centavos
 * so the sum of categories always equals `incomeCents`.
 */
export function applyBudgetTemplate(
  incomeCents: number,
  template: BudgetTemplateType
): BudgetTemplateAllocation {
  const safeIncome = Math.max(0, Math.round(incomeCents));
  if (safeIncome === 0) {
    return { essentialsCents: 0, wantsCents: 0, savingsCents: 0 };
  }

  const ratios =
    template === "50_30_20"
      ? { essentials: 50, wants: 30 }
      : { essentials: 60, wants: 20 };

  const essentialsCents = Math.floor((safeIncome * ratios.essentials) / 100);
  const wantsCents = Math.floor((safeIncome * ratios.wants) / 100);
  const savingsCents = safeIncome - essentialsCents - wantsCents;

  return {
    essentialsCents,
    wantsCents,
    savingsCents,
  };
}

function normalizeMatchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function isExpenseTransaction(type: string): boolean {
  const normalized = type.toLowerCase();
  return (
    normalized === "expense" ||
    normalized === "debit" ||
    normalized === "bill"
  );
}

/**
 * Finds the best matching expense transaction for a recurring bill using
 * keyword/name matching (accent-insensitive) and amount proximity.
 */
export function autoMatchBillPayment(
  bill: BillForMatching,
  transactions: ReadonlyArray<TransactionForBillMatching>
): string | null {
  const keyword = bill.matchKeyword?.trim()
    ? normalizeMatchText(bill.matchKeyword)
    : "";
  const billName = normalizeMatchText(bill.name);
  const billTokens = billName.split(" ").filter((token) => token.length >= 3);

  const expectedAmount = Math.abs(bill.amountCents);
  const maxTolerance = Math.max(
    BILL_MIN_AMOUNT_TOLERANCE_CENTS,
    Math.round(expectedAmount * BILL_AMOUNT_TOLERANCE_RATIO)
  );

  let bestId: string | null = null;
  let bestScore = -1;

  for (const tx of transactions) {
    if (!isExpenseTransaction(tx.type)) {
      continue;
    }

    const haystack = normalizeMatchText(
      `${tx.bankDescription} ${tx.userLabel ?? ""}`
    );

    const hasKeywordMatch = keyword.length > 0 && haystack.includes(keyword);
    const hasNameMatch = billName.length > 0 && haystack.includes(billName);
    const hasTokenMatch =
      billTokens.length > 0 &&
      billTokens.some((token) => haystack.includes(token));

    if (!hasKeywordMatch && !hasNameMatch && !hasTokenMatch) {
      continue;
    }

    const amountDiff = Math.abs(Math.abs(tx.amountCents) - expectedAmount);
    if (amountDiff > maxTolerance) {
      continue;
    }

    const textScore = hasKeywordMatch ? 3 : hasNameMatch ? 2 : 1;
    const amountScore =
      expectedAmount > 0 ? 1 - amountDiff / (maxTolerance + 1) : 1;
    const totalScore = textScore * 10 + amountScore;

    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestId = tx.id;
    }
  }

  return bestId;
}
