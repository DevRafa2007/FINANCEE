/**
 * Pure, immutable 6-month financial analytics, subscription detector,
 * emergency fund calculator, compound interest simulator, and weekly
 * micro-challenges for FINANCEE.
 */

import { addMonths, formatMonthLabel, getCurrentMonthKey } from "./money";
import { normalizeForMatching } from "./categorizer";

const DEFAULT_EMERGENCY_MONTHLY_FALLBACK_CENTS = 250000; // R$ 2.500,00
const MAX_GENERIC_SUBSCRIPTION_CENTS = 40000; // R$ 400,00
const SIX_MONTH_WINDOW = 6;
const TOP_MERCHANTS_LIMIT = 10;
const TOP_CATEGORIES_LIMIT = 10;

const SUBSCRIPTION_KEYWORDS: readonly string[] = [
  "NETFLIX",
  "SPOTIFY",
  "AMAZON PRIME",
  "PRIME VIDEO",
  "DISNEY",
  "HBO",
  "MAX",
  "APPLE",
  "ICLOUD",
  "YOUTUBE",
  "GLOBOPLAY",
  "PARAMOUNT",
  "CRUNCHYROLL",
  "CHATGPT",
  "OPENAI",
  "CLAUDE",
  "GITHUB",
  "NOTION",
  "CANVA",
  "ADOBE",
  "MICROSOFT",
  "OFFICE 365",
  "GAME PASS",
  "XBOX",
  "PLAYSTATION",
  "PSN",
  "NINTENDO",
  "GYMPASS",
  "WELLHUB",
  "TOTALPASS",
  "SMART FIT",
  "SMARTFIT",
  "MELI+",
  "MELI MAIS",
  "RAPPI PRIME",
  "IFOOD CLUB",
  "UBER ONE",
  "UBER PASS",
  "KINDLE",
  "AUDIBLE",
  "DEEZER",
  "TIDAL",
  "STAR+",
  "TELECINE",
  "PREMIERE",
  "DUOLINGO",
  "STRAVA",
  "LINKEDIN",
  "DROPBOX",
  "GOOGLE ONE",
  "1PASSWORD",
  "NORDVPN",
  "CLUBE",
  "ASSINATURA",
];

export interface AnalyticsTransactionInput {
  bank_description: string;
  user_label: string | null;
  amount_cents: number;
  type: string;
  occurred_on: string;
  category_id: string | null;
  is_labeled?: boolean;
  tags?: readonly string[];
}

export interface AnalyticsCategoryInput {
  id: string;
  name: string;
  color: string;
  icon: string;
  type?: string;
}

export interface AnalyticsRecurringBillInput {
  id?: string;
  name: string;
  amount_cents: number;
  category_id?: string | null;
  match_keyword?: string | null;
  is_active?: boolean;
}

export interface AnalyticsGoalInput {
  id?: string;
  name?: string;
  current_cents: number;
  target_cents?: number;
  is_completed?: boolean;
}

export interface AnalyticsStreakInput {
  current_months?: number;
  current_weeks?: number;
}

export interface MonthlySummary {
  month: string;
  label: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  savingsRatePercent: number;
}

export interface TopMerchantSummary {
  name: string;
  totalCents: number;
  count: number;
  avgCents: number;
}

export interface CategoryComparisonItem {
  categoryId: string;
  name: string;
  color: string;
  icon: string;
  currentMonthCents: number;
  sixMonthAvgCents: number;
  deltaPercent: number;
}

export interface SixMonthReport {
  months: MonthlySummary[];
  totalIncome6mCents: number;
  totalExpense6mCents: number;
  avgMonthlyExpenseCents: number;
  avgMonthlyIncomeCents: number;
  currentMonthSavingsRate: number;
  topMerchants: TopMerchantSummary[];
  categoryComparison: CategoryComparisonItem[];
}

export interface SubscriptionItem {
  key: string;
  name: string;
  monthlyCents: number;
  annualCents: number;
  monthsDetected: number;
  source: "detected" | "bill";
}

export interface SubscriptionReport {
  items: SubscriptionItem[];
  totalMonthlyCents: number;
  totalAnnualCents: number;
}

export interface EmergencyFundTarget {
  avgMonthlyExpenseCents: number;
  targetCents: number;
  monthsCoverage: number;
  monthsCoveredByCurrent: (currentSavedCents: number) => number;
}

export interface CompoundProjectionPoint {
  years: number;
  totalInvestedCents: number;
  projectedTotalCents: number;
  interestEarnedCents: number;
}

export interface WeeklyChallenge {
  key: string;
  title: string;
  description: string;
  current: number;
  target: number;
  completed: boolean;
  claimed: boolean;
  coinReward: number;
  xpReward: number;
  icon: string;
}

function getMerchantDisplayName(tx: AnalyticsTransactionInput): string {
  const preferred = tx.user_label?.trim() || tx.bank_description.trim();
  return preferred || "Estabelecimento";
}

function normalizeMerchantKey(raw: string): string {
  const normalized = normalizeForMatching(raw)
    .replace(/\b(PIX|TED|DOC|DEBITO|CREDITO|COMPRA|PAGTO|PAGAMENTO|ENVIADO|RECEBIDO|PARC|PARCELA)\b/g, " ")
    .replace(/\d+\/\d+/g, " ")
    .replace(/\d+/g, " ")
    .replace(/[^A-Z0-9+\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) {
    return normalizeForMatching(raw);
  }
  return normalized.split(" ").slice(0, 3).join(" ");
}

function matchesSubscriptionKeyword(raw: string): boolean {
  const normalized = normalizeForMatching(raw);
  if (!normalized) return false;
  return SUBSCRIPTION_KEYWORDS.some((kw) => {
    const normKw = normalizeForMatching(kw);
    if (normKw.length <= 3) {
      return new RegExp(`(^|\\s)${normKw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`).test(normalized);
    }
    return normalized.includes(normKw);
  });
}

function isSubscriptionCategory(
  categoryId: string | null | undefined,
  categoryNameById: ReadonlyMap<string, string>
): boolean {
  if (!categoryId) return false;
  const catName = categoryNameById.get(categoryId);
  if (catName && normalizeForMatching(catName).includes("ASSINATURA")) {
    return true;
  }
  const normId = normalizeForMatching(categoryId);
  return normId.includes("ASSINATURA") || normId.includes("SUBS");
}

function buildSixMonthKeys(referenceMonth: string): string[] {
  return Array.from({ length: SIX_MONTH_WINDOW }, (_, idx) =>
    addMonths(referenceMonth, idx - (SIX_MONTH_WINDOW - 1))
  );
}

/**
 * Builds a comprehensive 6-month financial report ending at `referenceMonth`.
 */
export function buildSixMonthReport(params: {
  transactions: ReadonlyArray<AnalyticsTransactionInput>;
  categories: ReadonlyArray<AnalyticsCategoryInput>;
  referenceMonth?: string;
}): SixMonthReport {
  const referenceMonth = params.referenceMonth ?? getCurrentMonthKey();
  const monthKeys = buildSixMonthKeys(referenceMonth);
  const startMonth = monthKeys[0];

  const monthlyTotals = new Map<string, { income: number; expense: number }>(
    monthKeys.map((m) => [m, { income: 0, expense: 0 }])
  );

  const merchantMap = new Map<
    string,
    { name: string; hasUserLabel: boolean; totalCents: number; count: number }
  >();

  const categoryTotals6m = new Map<string, number>();
  const categoryCurrentMonth = new Map<string, number>();

  for (const tx of params.transactions) {
    const txMonth = tx.occurred_on.slice(0, 7);
    if (txMonth < startMonth || txMonth > referenceMonth) continue;
    const bucket = monthlyTotals.get(txMonth);
    if (!bucket) continue;

    const absCents = Math.abs(Math.round(tx.amount_cents));
    if (tx.type === "income") {
      bucket.income += absCents;
      continue;
    }

    if (tx.type !== "expense") continue;
    bucket.expense += absCents;

    const displayName = getMerchantDisplayName(tx);
    const key = normalizeMerchantKey(displayName) || displayName;
    const existingMerchant = merchantMap.get(key);
    const hasUserLabel = Boolean(tx.user_label?.trim());

    if (existingMerchant) {
      merchantMap.set(key, {
        name: !existingMerchant.hasUserLabel && hasUserLabel ? displayName : existingMerchant.name,
        hasUserLabel: existingMerchant.hasUserLabel || hasUserLabel,
        totalCents: existingMerchant.totalCents + absCents,
        count: existingMerchant.count + 1,
      });
    } else {
      merchantMap.set(key, {
        name: displayName,
        hasUserLabel,
        totalCents: absCents,
        count: 1,
      });
    }

    if (tx.category_id) {
      categoryTotals6m.set(tx.category_id, (categoryTotals6m.get(tx.category_id) ?? 0) + absCents);
      if (txMonth === referenceMonth) {
        categoryCurrentMonth.set(
          tx.category_id,
          (categoryCurrentMonth.get(tx.category_id) ?? 0) + absCents
        );
      }
    }
  }

  const months: MonthlySummary[] = monthKeys.map((month) => {
    const agg = monthlyTotals.get(month) ?? { income: 0, expense: 0 };
    const netCents = agg.income - agg.expense;
    const savingsRatePercent =
      agg.income > 0 ? Math.round(((agg.income - agg.expense) / agg.income) * 100) : 0;
    return {
      month,
      label: formatMonthLabel(month, true),
      incomeCents: agg.income,
      expenseCents: agg.expense,
      netCents,
      savingsRatePercent,
    };
  });

  const totalIncome6mCents = months.reduce((sum, m) => sum + m.incomeCents, 0);
  const totalExpense6mCents = months.reduce((sum, m) => sum + m.expenseCents, 0);

  const activeExpenseMonths = months.filter((m) => m.expenseCents > 0).length;
  const activeIncomeMonths = months.filter((m) => m.incomeCents > 0).length;

  const avgMonthlyExpenseCents =
    activeExpenseMonths > 0 ? Math.round(totalExpense6mCents / activeExpenseMonths) : 0;
  const avgMonthlyIncomeCents =
    activeIncomeMonths > 0 ? Math.round(totalIncome6mCents / activeIncomeMonths) : 0;

  const currentMonthSavingsRate = months[months.length - 1]?.savingsRatePercent ?? 0;

  const topMerchants: TopMerchantSummary[] = Array.from(merchantMap.values())
    .map((m) => ({
      name: m.name,
      totalCents: m.totalCents,
      count: m.count,
      avgCents: Math.round(m.totalCents / m.count),
    }))
    .sort((a, b) => b.totalCents - a.totalCents || b.count - a.count)
    .slice(0, TOP_MERCHANTS_LIMIT);

  const categoryById = new Map(params.categories.map((c) => [c.id, c]));
  const avgDivisor = Math.max(1, activeExpenseMonths);

  const categoryComparison: CategoryComparisonItem[] = Array.from(categoryTotals6m.entries())
    .map(([categoryId, total6m]) => {
      const cat = categoryById.get(categoryId);
      const currentMonthCents = categoryCurrentMonth.get(categoryId) ?? 0;
      const sixMonthAvgCents = Math.round(total6m / avgDivisor);
      const deltaPercent =
        sixMonthAvgCents > 0
          ? Math.round(((currentMonthCents - sixMonthAvgCents) / sixMonthAvgCents) * 100)
          : 0;

      return {
        categoryId,
        name: cat?.name ?? "Outros",
        color: cat?.color ?? "#64748B",
        icon: cat?.icon ?? "tag",
        currentMonthCents,
        sixMonthAvgCents,
        deltaPercent,
        _total6m: total6m,
      };
    })
    .sort((a, b) => b._total6m - a._total6m || b.currentMonthCents - a.currentMonthCents)
    .slice(0, TOP_CATEGORIES_LIMIT)
    .map(({ _total6m: _ignored, ...item }) => item);

  return {
    months,
    totalIncome6mCents,
    totalExpense6mCents,
    avgMonthlyExpenseCents,
    avgMonthlyIncomeCents,
    currentMonthSavingsRate,
    topMerchants,
    categoryComparison,
  };
}

/**
 * Detects recurring subscriptions across 6 months from both transaction history
 * and registered recurring bills, deduplicated by normalized merchant key.
 */
export function detectSubscriptions(params: {
  transactions: ReadonlyArray<AnalyticsTransactionInput>;
  recurringBills?: ReadonlyArray<AnalyticsRecurringBillInput>;
  categories?: ReadonlyArray<Pick<AnalyticsCategoryInput, "id" | "name">>;
  referenceMonth?: string;
}): SubscriptionReport {
  const referenceMonth = params.referenceMonth ?? getCurrentMonthKey();
  const cutoffMonth = addMonths(referenceMonth, -(SIX_MONTH_WINDOW - 1));
  const recurringBills = params.recurringBills ?? [];
  const categoryNameById = new Map((params.categories ?? []).map((c) => [c.id, c.name]));

  const txGroups = new Map<
    string,
    {
      displayName: string;
      hasUserLabel: boolean;
      months: Set<string>;
      amounts: number[];
      matchesKeyword: boolean;
      inSubscriptionCategory: boolean;
    }
  >();

  for (const tx of params.transactions) {
    if (tx.type !== "expense") continue;
    const txMonth = tx.occurred_on.slice(0, 7);
    if (txMonth < cutoffMonth || txMonth > referenceMonth) continue;

    const absCents = Math.abs(Math.round(tx.amount_cents));
    if (absCents <= 0) continue;

    const displayName = getMerchantDisplayName(tx);
    const key = normalizeMerchantKey(displayName);
    if (!key) continue;

    const keywordHit =
      matchesSubscriptionKeyword(displayName) || matchesSubscriptionKeyword(tx.bank_description);
    const categoryHit = isSubscriptionCategory(tx.category_id, categoryNameById);
    const hasUserLabel = Boolean(tx.user_label?.trim());

    const prev = txGroups.get(key);
    if (prev) {
      prev.months.add(txMonth);
      prev.amounts.push(absCents);
      if (!prev.hasUserLabel && hasUserLabel) {
        prev.displayName = displayName;
        prev.hasUserLabel = true;
      }
      prev.matchesKeyword = prev.matchesKeyword || keywordHit;
      prev.inSubscriptionCategory = prev.inSubscriptionCategory || categoryHit;
    } else {
      txGroups.set(key, {
        displayName,
        hasUserLabel,
        months: new Set([txMonth]),
        amounts: [absCents],
        matchesKeyword: keywordHit,
        inSubscriptionCategory: categoryHit,
      });
    }
  }

  const itemsByKey = new Map<string, SubscriptionItem>();

  for (const bill of recurringBills) {
    if (bill.is_active === false) continue;
    const monthlyCents = Math.abs(Math.round(bill.amount_cents));
    if (monthlyCents <= 0) continue;

    const keywordHit =
      matchesSubscriptionKeyword(bill.name) ||
      (bill.match_keyword ? matchesSubscriptionKeyword(bill.match_keyword) : false);
    const categoryHit = isSubscriptionCategory(bill.category_id, categoryNameById);

    if (!keywordHit && !categoryHit) continue;

    const key = normalizeMerchantKey(bill.name) || normalizeForMatching(bill.name);
    const matchedTxGroup = txGroups.get(key);

    itemsByKey.set(key, {
      key,
      name: bill.name.trim(),
      monthlyCents,
      annualCents: monthlyCents * 12,
      monthsDetected: Math.max(1, matchedTxGroup?.months.size ?? 1),
      source: "bill",
    });
  }

  for (const [key, group] of txGroups.entries()) {
    if (itemsByKey.has(key)) continue;

    const avgCents = Math.round(
      group.amounts.reduce((sum, a) => sum + a, 0) / group.amounts.length
    );
    const minCents = Math.min(...group.amounts);
    const maxCents = Math.max(...group.amounts);
    const isStablePrice = maxCents <= minCents * 1.35 + 1000;

    const qualifiesByKeywordOrCategory = group.matchesKeyword || group.inSubscriptionCategory;
    const qualifiesByRecurrence =
      group.months.size >= 2 && isStablePrice && avgCents <= MAX_GENERIC_SUBSCRIPTION_CENTS;

    if (!qualifiesByKeywordOrCategory && !qualifiesByRecurrence) continue;

    itemsByKey.set(key, {
      key,
      name: group.displayName.slice(0, 48),
      monthlyCents: avgCents,
      annualCents: avgCents * 12,
      monthsDetected: group.months.size,
      source: "detected",
    });
  }

  const items = Array.from(itemsByKey.values()).sort(
    (a, b) => b.monthlyCents - a.monthlyCents || b.monthsDetected - a.monthsDetected
  );

  const totalMonthlyCents = items.reduce((sum, item) => sum + item.monthlyCents, 0);

  return {
    items,
    totalMonthlyCents,
    totalAnnualCents: totalMonthlyCents * 12,
  };
}

/**
 * Calculates the recommended emergency fund target based on average monthly
 * expenses over the last 3 active months (falling back to R$ 2.500,00).
 */
export function calculateEmergencyFundTarget(params: {
  transactions: ReadonlyArray<Pick<AnalyticsTransactionInput, "amount_cents" | "type" | "occurred_on">>;
  monthsCoverage?: number;
  referenceMonth?: string;
}): EmergencyFundTarget {
  const referenceMonth = params.referenceMonth ?? getCurrentMonthKey();
  const monthsCoverage = Math.max(1, Math.round(params.monthsCoverage ?? 6));

  const totalsByMonth = new Map<string, number>();

  for (const tx of params.transactions) {
    if (tx.type !== "expense") continue;
    const txMonth = tx.occurred_on.slice(0, 7);
    if (txMonth > referenceMonth) continue;
    const absCents = Math.abs(Math.round(tx.amount_cents));
    if (absCents <= 0) continue;
    totalsByMonth.set(txMonth, (totalsByMonth.get(txMonth) ?? 0) + absCents);
  }

  const recentActiveTotals = Array.from(totalsByMonth.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 3)
    .map(([, total]) => total);

  const avgMonthlyExpenseCents =
    recentActiveTotals.length > 0
      ? Math.round(
          recentActiveTotals.reduce((sum, v) => sum + v, 0) / recentActiveTotals.length
        )
      : DEFAULT_EMERGENCY_MONTHLY_FALLBACK_CENTS;

  const targetCents = avgMonthlyExpenseCents * monthsCoverage;

  return {
    avgMonthlyExpenseCents,
    targetCents,
    monthsCoverage,
    monthsCoveredByCurrent: (currentSavedCents: number): number => {
      if (!Number.isFinite(currentSavedCents) || currentSavedCents <= 0 || avgMonthlyExpenseCents <= 0) {
        return 0;
      }
      return Math.round((currentSavedCents / avgMonthlyExpenseCents) * 10) / 10;
    },
  };
}

/**
 * Pure compound interest simulator using effective annual rate compounded monthly.
 */
export function calculateCompoundProjection(params: {
  monthlyCents: number;
  initialCents?: number;
  annualRatePercent?: number;
  yearsList?: ReadonlyArray<number>;
}): CompoundProjectionPoint[] {
  const safeMonthly = Math.max(0, Math.round(params.monthlyCents));
  const safeInitial = Math.max(0, Math.round(params.initialCents ?? 0));
  const safeRate = Math.max(0, params.annualRatePercent ?? 10.5);
  const yearsList = params.yearsList ?? [1, 3, 5, 10];

  const monthlyRate = safeRate > 0 ? Math.pow(1 + safeRate / 100, 1 / 12) - 1 : 0;

  return yearsList.map((rawYears) => {
    const years = Math.max(0, Math.round(rawYears));
    const months = years * 12;
    let balance = safeInitial;

    for (let m = 0; m < months; m += 1) {
      balance = balance * (1 + monthlyRate) + safeMonthly;
    }

    const totalInvestedCents = safeInitial + safeMonthly * months;
    const projectedTotalCents = Math.round(balance);
    const interestEarnedCents = Math.max(0, projectedTotalCents - totalInvestedCents);

    return {
      years,
      totalInvestedCents,
      projectedTotalCents,
      interestEarnedCents,
    };
  });
}

/**
 * Builds 3 practical weekly micro-challenges tailored for young adults.
 */
export function buildWeeklyChallenges(params: {
  transactions: ReadonlyArray<AnalyticsTransactionInput>;
  goals?: ReadonlyArray<AnalyticsGoalInput>;
  streak?: AnalyticsStreakInput | null;
  currentMonth?: string;
  claimedKeys?: ReadonlyArray<string>;
}): WeeklyChallenge[] {
  const currentMonth = params.currentMonth ?? getCurrentMonthKey();
  const goals = params.goals ?? [];
  const claimedSet = new Set(params.claimedKeys ?? []);

  let reviewedExpensesCount = 0;
  let monthIncomeCents = 0;
  let monthExpenseCents = 0;
  let hasSavingsContributionTx = false;

  for (const tx of params.transactions) {
    const txMonth = tx.occurred_on.slice(0, 7);
    if (txMonth !== currentMonth) continue;
    const absCents = Math.abs(Math.round(tx.amount_cents));

    if (tx.type === "income") {
      monthIncomeCents += absCents;
      continue;
    }

    if (tx.type === "expense") {
      monthExpenseCents += absCents;
      const isReviewed = tx.is_labeled === true || Boolean(tx.category_id && tx.user_label?.trim());
      if (isReviewed) {
        reviewedExpensesCount += 1;
      }
    }

    const labelNorm = normalizeForMatching(
      `${tx.user_label ?? ""} ${tx.bank_description} ${(tx.tags ?? []).join(" ")}`
    );
    if (
      labelNorm.includes("RESERVA") ||
      labelNorm.includes("META") ||
      labelNorm.includes("APORTE") ||
      labelNorm.includes("INVEST")
    ) {
      hasSavingsContributionTx = true;
    }
  }

  const reviewTarget = 5;
  const reviewCurrent = Math.min(reviewedExpensesCount, reviewTarget);

  const hasGoalProgress =
    hasSavingsContributionTx || goals.some((g) => g.current_cents > 0);
  const goalCurrent = hasGoalProgress ? 1 : 0;

  const isBudgetInBlue =
    (monthIncomeCents > 0 && monthIncomeCents >= monthExpenseCents) ||
    ((params.streak?.current_weeks ?? 0) > 0 && monthExpenseCents === 0);
  const budgetCurrent = isBudgetInBlue ? 1 : 0;

  return [
    {
      key: "review_5_expenses",
      title: "Categorizar/revisar 5 gastos recentes",
      description: "Deixe seus gastos do mês organizados com categoria e nome claro.",
      current: reviewCurrent,
      target: reviewTarget,
      completed: reviewedExpensesCount >= reviewTarget,
      claimed: claimedSet.has("review_5_expenses"),
      coinReward: 25,
      xpReward: 40,
      icon: "tag",
    },
    {
      key: "contribute_goal",
      title: "Registrar 1 aporte em meta ou reserva",
      description: "Guarde qualquer valor em uma meta ou na sua reserva de emergência.",
      current: goalCurrent,
      target: 1,
      completed: goalCurrent >= 1,
      claimed: claimedSet.has("contribute_goal"),
      coinReward: 35,
      xpReward: 60,
      icon: "piggy-bank",
    },
    {
      key: "budget_in_blue",
      title: "Manter o orçamento no azul esta semana",
      description: "Mantenha suas receitas maiores ou iguais às despesas do mês.",
      current: budgetCurrent,
      target: 1,
      completed: budgetCurrent >= 1,
      claimed: claimedSet.has("budget_in_blue"),
      coinReward: 40,
      xpReward: 80,
      icon: "shield-check",
    },
  ];
}
