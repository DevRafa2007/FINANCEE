import { describe, expect, it } from "vitest";
import {
  calculateCardInvoicesForMonth,
  calculateSafeDailySpend,
  detectRecurringExpensesFromHistory,
  suggestEnvelopesFromHistory,
} from "../plan-insights";

describe("plan-insights", () => {
  it("sums full monthly card invoices across all purchases and installments per card", () => {
    const cards = [
      { id: "c1", name: "Inter", bank_name: "Banco Inter", color: "#F97316", due_day: 20, closing_day: 14 },
      { id: "c2", name: "BB", bank_name: "Banco do Brasil", color: "#EAB308", due_day: 5, closing_day: 25 },
    ];
    const installments = [
      { card_id: "c1", billing_month: "2027-01", amount_cents: 15000 },
      { card_id: "c1", billing_month: "2027-01", amount_cents: 8500 },
      { card_id: "c2", billing_month: "2027-01", amount_cents: 42000 },
      { card_id: "c1", billing_month: "2027-02", amount_cents: 99000 },
    ];

    const res = calculateCardInvoicesForMonth(cards, installments, "2027-01");
    expect(res.totalInvoicesCents).toBe(65500);
    expect(res.byCard).toHaveLength(2);
    expect(res.byCard[0].cardId).toBe("c2");
    expect(res.byCard[0].totalCents).toBe(42000);
    expect(res.byCard[1].cardId).toBe("c1");
    expect(res.byCard[1].totalCents).toBe(23500);
    expect(res.byCard[1].itemCount).toBe(2);
  });

  it("calculates safe daily spend for remaining days of current month", () => {
    const res = calculateSafeDailySpend(300000, "2027-01", "2027-01-22");
    // Jan has 31 days; 31 - 22 + 1 = 10 days remaining -> 30000 cents/day
    expect(res.totalDaysInMonth).toBe(31);
    expect(res.daysRemaining).toBe(10);
    expect(res.safeDailyCents).toBe(30000);
  });

  it("returns 0 safe daily spend when free cash is negative", () => {
    const res = calculateSafeDailySpend(-50000, "2027-01", "2027-01-10");
    expect(res.safeDailyCents).toBe(0);
  });

  it("detects recurring expenses across multiple months and skips existing bills", () => {
    const txs = [
      { bank_description: "NETFLIX.COM SAO PAULO", user_label: "Netflix", amount_cents: 4490, type: "expense", occurred_on: "2026-11-12", category_id: "cat-subs" },
      { bank_description: "NETFLIX.COM SAO PAULO", user_label: "Netflix", amount_cents: 4490, type: "expense", occurred_on: "2026-12-12", category_id: "cat-subs" },
      { bank_description: "NETFLIX.COM SAO PAULO", user_label: "Netflix", amount_cents: 4490, type: "expense", occurred_on: "2027-01-12", category_id: "cat-subs" },
      { bank_description: "VIVO FIBRA INTERNET", user_label: null, amount_cents: 11990, type: "expense", occurred_on: "2026-11-20", category_id: "cat-home" },
      { bank_description: "VIVO FIBRA INTERNET", user_label: null, amount_cents: 11990, type: "expense", occurred_on: "2026-12-20", category_id: "cat-home" },
      { bank_description: "COMPRA UNICA LOJA", user_label: null, amount_cents: 25000, type: "expense", occurred_on: "2026-12-05", category_id: "cat-other" },
    ];

    const res = detectRecurringExpensesFromHistory(txs, ["Netflix"], "2027-01");
    expect(res).toHaveLength(1);
    expect(res[0].name).toContain("VIVO FIBRA");
    expect(res[0].monthsDetected).toBe(2);
    expect(res[0].typicalDueDay).toBe(20);
  });

  it("suggests rounded category envelopes from recent spending history", () => {
    const categories = [
      { id: "c-food", name: "Alimentação", type: "expense" },
      { id: "c-trans", name: "Transporte", type: "expense" },
    ];
    const txs = [
      { amount_cents: 60000, type: "expense", occurred_on: "2026-11-10", category_id: "c-food" },
      { amount_cents: 80000, type: "expense", occurred_on: "2026-12-10", category_id: "c-food" },
      { amount_cents: 21500, type: "expense", occurred_on: "2026-12-15", category_id: "c-trans" },
    ];

    const res = suggestEnvelopesFromHistory(txs, categories, 3, "2027-01");
    expect(res).toHaveLength(2);
    expect(res[0].categoryId).toBe("c-food");
    expect(res[0].averageMonthlyCents).toBe(70000);
    expect(res[0].suggestedLimitCents).toBe(70000);
    expect(res[1].categoryId).toBe("c-trans");
    expect(res[1].suggestedLimitCents).toBe(22000);
  });
});
