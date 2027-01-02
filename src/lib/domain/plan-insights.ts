/**
 * Organic monthly planning helpers: full monthly card invoices, safe daily
 * spend budget, recurring expense detection from 3-6 months of real bank
 * history, and automatic envelope limit suggestions.
 */

import { addMonths, getCurrentDateISO, getCurrentMonthKey, getDaysInMonth, parseDateParts, parseMonthKey } from "./money";
import { normalizeForMatching } from "./categorizer";

export interface CardInvoiceSummaryItem {
  cardId: string;
  cardName: string;
  bankName: string;
  color: string;
  dueDay: number;
  closingDay: number;
  totalCents: number;
  itemCount: number;
}

export interface SafeDailySpendResult {
  daysRemaining: number;
  totalDaysInMonth: number;
  safeDailyCents: number;
  isCurrentMonth: boolean;
}

export interface RecurringSuggestion {
  key: string;
  name: string;
  averageAmountCents: number;
  typicalDueDay: number;
  monthsDetected: number;
  categoryId: string | null;
  matchKeyword: string;
}

export interface EnvelopeSuggestion {
  categoryId: string;
  categoryName: string;
  averageMonthlyCents: number;
  suggestedLimitCents: number;
  monthsActive: number;
}

/**
 * Computes the FULL monthly credit card invoice per card (sum of ALL
 * installments & itemized purchases falling in `billingMonth`).
 */
export function calculateCardInvoicesForMonth(
  cards: ReadonlyArray<{
    id: string;
    name: string;
    bank_name: string;
    color: string;
    due_day: number;
    closing_day: number;
    is_archived?: boolean;
  }>,
  installments: ReadonlyArray<{
    card_id: string;
    billing_month: string;
    amount_cents: number;
  }>,
  billingMonth: string
): { totalInvoicesCents: number; byCard: CardInvoiceSummaryItem[] } {
  const byCardMap = new Map<string, { total: number; count: number }>();

  for (const inst of installments) {
    if (inst.billing_month !== billingMonth) continue;
    const prev = byCardMap.get(inst.card_id) ?? { total: 0, count: 0 };
    byCardMap.set(inst.card_id, {
      total: prev.total + Math.max(0, Math.round(inst.amount_cents)),
      count: prev.count + 1,
    });
  }

  const byCard: CardInvoiceSummaryItem[] = cards
    .filter((c) => !c.is_archived)
    .map((c) => {
      const agg = byCardMap.get(c.id) ?? { total: 0, count: 0 };
      return {
        cardId: c.id,
        cardName: c.name,
        bankName: c.bank_name,
        color: c.color,
        dueDay: c.due_day,
        closingDay: c.closing_day,
        totalCents: agg.total,
        itemCount: agg.count,
      };
    })
    .filter((item) => item.totalCents > 0)
    .sort((a, b) => b.totalCents - a.totalCents);

  const totalInvoicesCents = byCard.reduce((sum, item) => sum + item.totalCents, 0);
  return { totalInvoicesCents, byCard };
}

/**
 * Computes how much the user can safely spend per remaining day in the month
 * without breaking their monthly plan.
 */
export function calculateSafeDailySpend(
  freeCashCents: number,
  monthKey: string,
  todayISO: string = getCurrentDateISO()
): SafeDailySpendResult {
  const { year, month } = parseMonthKey(monthKey);
  const totalDaysInMonth = getDaysInMonth(year, month);
  const currentMonth = getCurrentMonthKey();

  if (monthKey !== currentMonth) {
    const safeDailyCents =
      freeCashCents > 0 ? Math.floor(freeCashCents / totalDaysInMonth) : 0;
    return {
      daysRemaining: totalDaysInMonth,
      totalDaysInMonth,
      safeDailyCents,
      isCurrentMonth: false,
    };
  }

  const today = parseDateParts(todayISO);
  const daysRemaining = Math.max(1, totalDaysInMonth - today.day + 1);
  const safeDailyCents =
    freeCashCents > 0 ? Math.floor(freeCashCents / daysRemaining) : 0;

  return {
    daysRemaining,
    totalDaysInMonth,
    safeDailyCents,
    isCurrentMonth: true,
  };
}

function extractMerchantSignature(raw: string): string {
  const normalized = normalizeForMatching(raw)
    .replace(/\b(PIX|TED|DOC|DEBITO|CREDITO|COMPRA|PAGTO|PAGAMENTO|ENVIADO|RECEBIDO|PARC|PARCELA)\b/g, " ")
    .replace(/\d+\/\d+/g, " ")
    .replace(/\d+/g, " ")
    .replace(/[^A-Z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const words = normalized.split(" ").filter((w) => w.length >= 3);
  return words.slice(0, 2).join(" ");
}

/**
 * Scans the last 3-6 months of real expense transactions to find recurring
 * fixed expenses (same merchant appearing in >= 2 distinct months with similar amounts).
 */
export function detectRecurringExpensesFromHistory(
  transactions: ReadonlyArray<{
    bank_description: string;
    user_label: string | null;
    amount_cents: number;
    type: string;
    occurred_on: string;
    category_id: string | null;
  }>,
  existingBillNames: ReadonlyArray<string> = [],
  referenceMonth: string = getCurrentMonthKey()
): RecurringSuggestion[] {
  const cutoffMonth = addMonths(referenceMonth, -5);
  const existingNorm = new Set(existingBillNames.map((n) => normalizeForMatching(n)));

  const groups = new Map<
    string,
    {
      displayName: string;
      months: Set<string>;
      amounts: number[];
      days: number[];
      categoryId: string | null;
    }
  >();

  for (const tx of transactions) {
    if (tx.type !== "expense") continue;
    const txMonth = tx.occurred_on.slice(0, 7);
    if (txMonth < cutoffMonth || txMonth > referenceMonth) continue;

    const label = tx.user_label?.trim() || tx.bank_description.trim();
    const sig = extractMerchantSignature(label);
    if (!sig || sig.length < 4) continue;

    const entry = groups.get(sig) ?? {
      displayName: label,
      months: new Set<string>(),
      amounts: [],
      days: [],
      categoryId: tx.category_id,
    };
    entry.months.add(txMonth);
    entry.amounts.push(Math.abs(Math.round(tx.amount_cents)));
    const dayNum = Number(tx.occurred_on.slice(8, 10));
    if (dayNum >= 1 && dayNum <= 31) entry.days.push(dayNum);
    if (!entry.categoryId && tx.category_id) entry.categoryId = tx.category_id;
    groups.set(sig, entry);
  }

  const suggestions: RecurringSuggestion[] = [];
  for (const [sig, entry] of groups.entries()) {
    if (entry.months.size < 2) continue;
    if (existingNorm.has(normalizeForMatching(entry.displayName))) continue;

    const avg = Math.round(
      entry.amounts.reduce((sum, a) => sum + a, 0) / entry.amounts.length
    );
    const min = Math.min(...entry.amounts);
    const max = Math.max(...entry.amounts);
    // Keep reasonably stable recurring charges (within 40% variance)
    if (avg <= 0 || max > min * 1.6 + 1500) continue;

    const avgDay =
      entry.days.length > 0
        ? Math.max(
            1,
            Math.min(
              28,
              Math.round(entry.days.reduce((s, d) => s + d, 0) / entry.days.length)
            )
          )
        : 10;

    suggestions.push({
      key: sig,
      name: entry.displayName.slice(0, 42),
      averageAmountCents: avg,
      typicalDueDay: avgDay,
      monthsDetected: entry.months.size,
      categoryId: entry.categoryId,
      matchKeyword: sig.split(" ")[0] ?? sig,
    });
  }

  return suggestions
    .sort((a, b) => b.monthsDetected - a.monthsDetected || b.averageAmountCents - a.averageAmountCents)
    .slice(0, 8);
}

/**
 * Suggests realistic monthly category envelope limits based on the user's
 * real spending average over the last `monthsBack` months (default 3).
 */
export function suggestEnvelopesFromHistory(
  transactions: ReadonlyArray<{
    amount_cents: number;
    type: string;
    occurred_on: string;
    category_id: string | null;
  }>,
  categories: ReadonlyArray<{ id: string; name: string; type: string }>,
  monthsBack = 3,
  referenceMonth: string = getCurrentMonthKey()
): EnvelopeSuggestion[] {
  const cutoffMonth = addMonths(referenceMonth, -(Math.max(1, monthsBack) - 1));
  const catById = new Map(categories.map((c) => [c.id, c]));
  const totalsByCat = new Map<string, { total: number; months: Set<string> }>();

  for (const tx of transactions) {
    if (tx.type !== "expense" || !tx.category_id) continue;
    const txMonth = tx.occurred_on.slice(0, 7);
    if (txMonth < cutoffMonth || txMonth > referenceMonth) continue;
    if (!catById.has(tx.category_id)) continue;

    const prev = totalsByCat.get(tx.category_id) ?? { total: 0, months: new Set<string>() };
    prev.total += Math.abs(Math.round(tx.amount_cents));
    prev.months.add(txMonth);
    totalsByCat.set(tx.category_id, prev);
  }

  const out: EnvelopeSuggestion[] = [];
  for (const [catId, data] of totalsByCat.entries()) {
    const cat = catById.get(catId);
    if (!cat) continue;
    const divisor = Math.max(1, data.months.size);
    const avg = Math.round(data.total / divisor);
    // Round suggested limit to nearest R$ 10 (1000 cents) for clean budgeting
    const suggested = Math.max(5000, Math.ceil(avg / 1000) * 1000);
    out.push({
      categoryId: catId,
      categoryName: cat.name,
      averageMonthlyCents: avg,
      suggestedLimitCents: suggested,
      monthsActive: data.months.size,
    });
  }

  return out.sort((a, b) => b.averageMonthlyCents - a.averageMonthlyCents);
}
