import { describe, expect, it } from "vitest";
import {
  applyBudgetTemplate,
  autoMatchBillPayment,
  calculateEnvelopePotion,
  calculateMonthlyPlanSummary,
} from "../budget";

describe("budget domain engine", () => {
  describe("calculateMonthlyPlanSummary", () => {
    it("calculates committed total, free cash, HP, and MP accurately", () => {
      const summary = calculateMonthlyPlanSummary({
        totalIncomeCents: 500000,
        fixedBillsCents: 150000,
        cardInstallmentsCents: 80000,
        investmentsCents: 50000,
        goalsMonthlyCents: 50000,
        envelopesTotalCents: 120000,
        actualSpentCents: 200000,
        actualSavedCents: 75000,
      });

      expect(summary.totalCommittedCents).toBe(450000);
      expect(summary.freeCashCents).toBe(50000);
      expect(summary.isDeficit).toBe(false);
      expect(summary.hpPercent).toBe(60);
      expect(summary.hpStatus).toBe("healthy");
      expect(summary.mpPercent).toBe(75);
    });

    it("detects deficit and critical HP states", () => {
      const deficit = calculateMonthlyPlanSummary({
        totalIncomeCents: 300000,
        fixedBillsCents: 200000,
        cardInstallmentsCents: 100000,
        investmentsCents: 20000,
        goalsMonthlyCents: 30000,
        envelopesTotalCents: 50000,
        actualSpentCents: 270000,
        actualSavedCents: 0,
      });

      expect(deficit.freeCashCents).toBe(-100000);
      expect(deficit.isDeficit).toBe(true);
      expect(deficit.hpPercent).toBe(10);
      expect(deficit.hpStatus).toBe("critical");
      expect(deficit.mpPercent).toBe(0);
    });

    it("detects warning HP status between 20% and 49%", () => {
      const warning = calculateMonthlyPlanSummary({
        totalIncomeCents: 400000,
        fixedBillsCents: 100000,
        cardInstallmentsCents: 50000,
        investmentsCents: 0,
        goalsMonthlyCents: 0,
        envelopesTotalCents: 100000,
        actualSpentCents: 280000,
        actualSavedCents: 10000,
      });

      expect(warning.hpPercent).toBe(30);
      expect(warning.hpStatus).toBe("warning");
      expect(warning.mpPercent).toBe(100);
    });
  });

  describe("calculateEnvelopePotion", () => {
    it("computes full, half, low, and empty/over-budget potion states", () => {
      expect(calculateEnvelopePotion(100000, 20000)).toEqual({
        remainingCents: 80000,
        fillPercent: 80,
        isOverBudget: false,
        status: "full",
      });

      expect(calculateEnvelopePotion(100000, 50000)).toEqual({
        remainingCents: 50000,
        fillPercent: 50,
        isOverBudget: false,
        status: "half",
      });

      expect(calculateEnvelopePotion(100000, 85000)).toEqual({
        remainingCents: 15000,
        fillPercent: 15,
        isOverBudget: false,
        status: "low",
      });

      expect(calculateEnvelopePotion(100000, 125000)).toEqual({
        remainingCents: -25000,
        fillPercent: 0,
        isOverBudget: true,
        status: "empty",
      });
    });
  });

  describe("applyBudgetTemplate", () => {
    it("allocates 50/30/20 and zero_based with exact integer centavo sum", () => {
      const fifty = applyBudgetTemplate(500001, "50_30_20");
      expect(
        fifty.essentialsCents + fifty.wantsCents + fifty.savingsCents
      ).toBe(500001);
      expect(fifty.essentialsCents).toBe(250000);
      expect(fifty.wantsCents).toBe(150000);
      expect(fifty.savingsCents).toBe(100001);

      const zero = applyBudgetTemplate(500000, "zero_based");
      expect(zero).toEqual({
        essentialsCents: 300000,
        wantsCents: 100000,
        savingsCents: 100000,
      });

      expect(applyBudgetTemplate(0, "50_30_20")).toEqual({
        essentialsCents: 0,
        wantsCents: 0,
        savingsCents: 0,
      });
    });
  });

  describe("autoMatchBillPayment", () => {
    const transactions = [
      {
        id: "tx-income",
        bankDescription: "ENEL REEMBOLSO",
        userLabel: null,
        amountCents: 18500,
        type: "income",
      },
      {
        id: "tx-enel",
        bankDescription: "PAGAMENTO BOLETO ENEL ENERGIA SP",
        userLabel: "Conta de Luz",
        amountCents: -19200,
        type: "expense",
      },
      {
        id: "tx-internet",
        bankDescription: "VIVO FIBRA DEBITO AUTOMATICO",
        userLabel: null,
        amountCents: -12990,
        type: "debit",
      },
    ];

    it("matches recurring bills by keyword or name within amount tolerance", () => {
      expect(
        autoMatchBillPayment(
          { name: "Energia Elétrica", amountCents: 18500, matchKeyword: "enel" },
          transactions
        )
      ).toBe("tx-enel");

      expect(
        autoMatchBillPayment(
          { name: "Vivo Fibra", amountCents: 12990 },
          transactions
        )
      ).toBe("tx-internet");
    });

    it("ignores income transactions and returns null when amount differs too much", () => {
      expect(
        autoMatchBillPayment(
          { name: "Aluguel", amountCents: 200000, matchKeyword: "quintoandar" },
          transactions
        )
      ).toBeNull();

      expect(
        autoMatchBillPayment(
          { name: "Energia", amountCents: 50000, matchKeyword: "enel" },
          transactions
        )
      ).toBeNull();
    });
  });
});
