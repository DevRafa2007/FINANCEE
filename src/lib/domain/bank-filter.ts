import type { FinanceState } from "@/types/finance";

export const ALL_BANKS = "all";

const norm = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();

/**
 * Unique bank/institution names present in the user's data.
 */
export function getBankNames(state: FinanceState): string[] {
  const seen = new Map<string, string>();
  const add = (name?: string | null) => {
    const raw = (name ?? "").trim();
    if (!raw) return;
    const key = norm(raw);
    if (!seen.has(key)) seen.set(key, raw);
  };
  for (const account of state.accounts) add(account.institution_name);
  for (const card of state.cards) add(card.bank_name);
  for (const conn of state.bankConnections) add(conn.institution_name);
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/**
 * Returns a FinanceState narrowed to a single bank/institution.
 * "all" (or an unknown bank) returns the original state untouched.
 * Data that has no bank link (categories, budgets, incomes, bills, settings...)
 * is kept as-is; only bank-attributable data is filtered.
 */
export function filterFinanceStateByBank(state: FinanceState, bank: string): FinanceState {
  if (!bank || bank === ALL_BANKS) return state;
  const key = norm(bank);
  const known = getBankNames(state).some((name) => norm(name) === key);
  if (!known) return state;

  const accountIds = new Set(
    state.accounts
      .filter((account) => norm(account.institution_name) === key)
      .map((account) => account.id)
  );

  const cardIds = new Set(
    state.cards
      .filter(
        (card) =>
          norm(card.bank_name) === key ||
          (card.account_id ? accountIds.has(card.account_id) : false)
      )
      .map((card) => card.id)
  );

  const accounts = state.accounts.filter((account) => accountIds.has(account.id));
  const cards = state.cards.filter((card) => cardIds.has(card.id));
  const transactions = state.transactions.filter((tx) =>
    tx.account_id ? accountIds.has(tx.account_id) : false
  );
  const cardPurchases = state.cardPurchases.filter((purchase) =>
    cardIds.has(purchase.card_id)
  );
  const cardInstallments = state.cardInstallments.filter((inst) => cardIds.has(inst.card_id));
  const goals = state.goals.filter((goal) =>
    goal.linked_account_id ? accountIds.has(goal.linked_account_id) : true
  );
  const goalIds = new Set(goals.map((goal) => goal.id));
  const goalContributions = state.goalContributions.filter((contrib) =>
    goalIds.has(contrib.goal_id)
  );
  const bankConnections = state.bankConnections.filter(
    (conn) => norm(conn.institution_name) === key
  );

  return {
    ...state,
    bankConnections,
    accounts,
    cards,
    transactions,
    cardPurchases,
    cardInstallments,
    goals,
    goalContributions,
  };
}
