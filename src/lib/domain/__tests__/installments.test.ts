import { describe, expect, it } from "vitest";
import {
  buildFutureInvoicesTimeline,
  determineFirstBillingMonth,
  generateInstallmentPlan,
  getBestPurchaseDay,
  matchOpenFinanceInstallment,
  simulatePurchaseImpact,
} from "../installments";

describe("installments domain engine", () => {
  describe("determineFirstBillingMonth", () => {
    it("places purchases before closingDay in current month and on/after in next month", () => {
      expect(determineFirstBillingMonth("2026-05-09", 10)).toBe("2026-05");
      expect(determineFirstBillingMonth("2026-05-10", 10)).toBe("2026-06");
      expect(determineFirstBillingMonth("2026-05-11", 10)).toBe("2026-06");
      expect(determineFirstBillingMonth("2026-12-20", 15)).toBe("2027-01");
    });

    it("handles closingDay 31 across short months and leap years", () => {
      // Jan 31 with closing 31 -> next month
      expect(determineFirstBillingMonth("2026-01-31", 31)).toBe("2026-02");
      expect(determineFirstBillingMonth("2026-01-30", 31)).toBe("2026-01");

      // Non-leap Feb 2026 (28 days): effective closing is 28
      expect(determineFirstBillingMonth("2026-02-27", 31)).toBe("2026-02");
      expect(determineFirstBillingMonth("2026-02-28", 31)).toBe("2026-03");

      // Leap Feb 2024 (29 days): effective closing is 29
      expect(determineFirstBillingMonth("2024-02-28", 31)).toBe("2024-02");
      expect(determineFirstBillingMonth("2024-02-29", 31)).toBe("2024-03");

      // April (30 days): effective closing is 30
      expect(determineFirstBillingMonth("2026-04-30", 31)).toBe("2026-05");
    });

    it("rejects invalid closingDay values", () => {
      expect(() => determineFirstBillingMonth("2026-05-10", 0)).toThrow();
      expect(() => determineFirstBillingMonth("2026-05-10", 32)).toThrow();
    });
  });

  describe("generateInstallmentPlan", () => {
    it("generates plan from totalCents preserving exact centavo sum", () => {
      const plan = generateInstallmentPlan({
        totalCents: 10000,
        installmentCount: 3,
        purchaseDateISO: "2026-11-15",
        closingDay: 10,
        userLabel: "Tênis de corrida",
      });

      expect(plan.totalCents).toBe(10000);
      expect(plan.installments).toEqual([
        { number: 1, total: 3, billingMonth: "2026-12", amountCents: 3334 },
        { number: 2, total: 3, billingMonth: "2027-01", amountCents: 3333 },
        { number: 3, total: 3, billingMonth: "2027-02", amountCents: 3333 },
      ]);
      expect(
        plan.installments.reduce((acc, item) => acc + item.amountCents, 0)
      ).toBe(10000);
    });

    it("generates plan from installmentCents", () => {
      const plan = generateInstallmentPlan({
        installmentCents: 15000,
        installmentCount: 3,
        purchaseDateISO: "2026-05-05",
        closingDay: 10,
        userLabel: "Fones Bluetooth",
      });

      expect(plan.totalCents).toBe(45000);
      expect(plan.installments).toEqual([
        { number: 1, total: 3, billingMonth: "2026-05", amountCents: 15000 },
        { number: 2, total: 3, billingMonth: "2026-06", amountCents: 15000 },
        { number: 3, total: 3, billingMonth: "2026-07", amountCents: 15000 },
      ]);
    });

    it("throws when neither totalCents nor installmentCents is provided", () => {
      expect(() =>
        generateInstallmentPlan({
          installmentCount: 3,
          purchaseDateISO: "2026-05-05",
          closingDay: 10,
          userLabel: "Teste",
        })
      ).toThrow();
    });
  });

  describe("buildFutureInvoicesTimeline", () => {
    it("builds a 12-month default timeline aggregated by card without mutating input", () => {
      const source = [
        { billingMonth: "2026-05", amountCents: 15000, cardId: "nubank" },
        { billingMonth: "2026-05", amountCents: 10000, cardId: "inter" },
        { billingMonth: "2026-05", amountCents: 5000, cardId: "nubank" },
        { billingMonth: "2026-06", amountCents: 15000, cardId: "nubank" },
        { billingMonth: "2025-12", amountCents: 99999, cardId: "nubank" }, // outside window
      ];
      const snapshot = structuredClone(source);

      const timeline = buildFutureInvoicesTimeline(source, "2026-05");
      expect(timeline).toHaveLength(12);
      expect(source).toEqual(snapshot);

      expect(timeline[0]).toEqual({
        billingMonth: "2026-05",
        label: "Mai/26",
        totalCents: 30000,
        byCard: { nubank: 20000, inter: 10000 },
      });
      expect(timeline[1]).toEqual({
        billingMonth: "2026-06",
        label: "Jun/26",
        totalCents: 15000,
        byCard: { nubank: 15000 },
      });
      expect(timeline[2]).toEqual({
        billingMonth: "2026-07",
        label: "Jul/26",
        totalCents: 0,
        byCard: {},
      });
    });
  });

  describe("getBestPurchaseDay", () => {
    it("returns closing day as best day and days until next closing", () => {
      const before = getBestPurchaseDay(15, "2026-05-10");
      expect(before).toEqual({
        bestDay: 15,
        daysUntilClosing: 5,
        nextClosingDateISO: "2026-05-15",
        isBestDayToday: false,
      });

      const onDay = getBestPurchaseDay(15, "2026-05-15");
      expect(onDay).toEqual({
        bestDay: 15,
        daysUntilClosing: 0,
        nextClosingDateISO: "2026-05-15",
        isBestDayToday: true,
      });

      const after = getBestPurchaseDay(31, "2026-01-31");
      expect(after.isBestDayToday).toBe(true);

      const afterClosingIntoShortMonth = getBestPurchaseDay(31, "2026-02-01");
      expect(afterClosingIntoShortMonth).toEqual({
        bestDay: 31,
        daysUntilClosing: 27,
        nextClosingDateISO: "2026-02-28",
        isBestDayToday: false,
      });
    });
  });

  describe("simulatePurchaseImpact", () => {
    it("returns safe verdict when purchase fits comfortably within limit and free cash", () => {
      const result = simulatePurchaseImpact({
        cardLimitCents: 500000,
        currentUsedCents: 100000,
        newPurchaseTotalCents: 60000,
        installmentCount: 3,
        purchaseDateISO: "2026-05-12",
        closingDay: 10,
        monthlyFreeCashCents: 100000,
      });

      expect(result.fitsLimit).toBe(true);
      expect(result.newUsedCents).toBe(160000);
      expect(result.limitUsagePercent).toBe(32);
      expect(result.monthlyInstallmentCents).toBe(20000);
      expect(result.firstBillingMonth).toBe("2026-06");
      expect(result.fitsMonthlyFreeCash).toBe(true);
      expect(result.primaryGoalDelayMonths).toBe(0);
      expect(result.verdict).toBe("safe");
    });

    it("returns caution when limit usage >= 80%", () => {
      const result = simulatePurchaseImpact({
        cardLimitCents: 100000,
        currentUsedCents: 60000,
        newPurchaseTotalCents: 25000,
        installmentCount: 5,
        purchaseDateISO: "2026-05-05",
        closingDay: 10,
        monthlyFreeCashCents: 50000,
      });

      expect(result.fitsLimit).toBe(true);
      expect(result.limitUsagePercent).toBe(85);
      expect(result.verdict).toBe("caution");
    });

    it("returns danger and calculates primary goal delay when exceeding free cash", () => {
      const result = simulatePurchaseImpact({
        cardLimitCents: 500000,
        currentUsedCents: 50000,
        newPurchaseTotalCents: 300000,
        installmentCount: 3,
        purchaseDateISO: "2026-05-05",
        closingDay: 10,
        monthlyFreeCashCents: 50000,
        primaryGoalMonthlyCents: 50000,
        primaryGoalRemainingCents: 500000,
      });

      // Installment is 100_000, free cash is 50_000 -> shortfall 50_000 * 3 = 150_000 -> 3 months delay
      expect(result.fitsMonthlyFreeCash).toBe(false);
      expect(result.primaryGoalDelayMonths).toBe(3);
      expect(result.verdict).toBe("danger");
      expect(result.summary).toContain("3 meses");
    });
  });

  describe("matchOpenFinanceInstallment", () => {
    const planned = [
      {
        id: "inst-1",
        billingMonth: "2026-05",
        amountCents: 15000,
        installmentNumber: 1,
        totalInstallments: 3,
        userLabel: "Amazon Livros",
        status: "paid",
      },
      {
        id: "inst-2",
        billingMonth: "2026-06",
        amountCents: 15000,
        installmentNumber: 2,
        totalInstallments: 3,
        userLabel: "Amazon Livros",
        status: "planned",
      },
      {
        id: "inst-3",
        billingMonth: "2026-07",
        amountCents: 20000,
        installmentNumber: 2,
        totalInstallments: 5,
        userLabel: "Mercado Livre Teclado",
        status: "planned",
      },
    ];

    it("matches PARC 2/3, 02/03, and 2 DE 3 formats with R$ 0,50 tolerance", () => {
      const matchParc = matchOpenFinanceInstallment(
        {
          description: "AMAZON BR PARC 2/3",
          amountCents: -15030, // within 50 cents
          occurredOn: "2026-06-02",
        },
        planned
      );
      expect(matchParc.matchedId).toBe("inst-2");
      expect(matchParc.confidence).toBeGreaterThanOrEqual(0.8);
      expect(matchParc.extractedInstallment).toEqual({ current: 2, total: 3 });

      const matchZeroPadded = matchOpenFinanceInstallment(
        {
          description: "COMPRA AMAZON 02/03",
          amountCents: -15000,
          occurredOn: "2026-05-29", // adjacent month
        },
        planned
      );
      expect(matchZeroPadded.matchedId).toBe("inst-2");
      expect(matchZeroPadded.extractedInstallment).toEqual({
        current: 2,
        total: 3,
      });

      const matchDe = matchOpenFinanceInstallment(
        {
          description: "MERCADO LIVRE 2 DE 5",
          amountCents: -20000,
          occurredOn: "2026-07-05",
        },
        planned
      );
      expect(matchDe.matchedId).toBe("inst-3");
      expect(matchDe.extractedInstallment).toEqual({ current: 2, total: 5 });
    });

    it("rejects mismatched installment numbers, paid installments, or amounts outside tolerance", () => {
      const wrongAmount = matchOpenFinanceInstallment(
        {
          description: "AMAZON BR PARC 2/3",
          amountCents: -15100, // 100 cents diff > 50 cents
          occurredOn: "2026-06-02",
        },
        planned
      );
      expect(wrongAmount.matchedId).toBeNull();
      expect(wrongAmount.confidence).toBe(0);

      const alreadyPaid = matchOpenFinanceInstallment(
        {
          description: "AMAZON BR PARC 1/3",
          amountCents: -15000,
          occurredOn: "2026-05-02",
        },
        planned
      );
      expect(alreadyPaid.matchedId).toBeNull();
    });
  });
});
