import { describe, expect, it } from "vitest";
import { getAppCopy } from "../copy-mode";
import {
  buildSixMonthReport,
  buildWeeklyChallenges,
  calculateCompoundProjection,
  calculateEmergencyFundTarget,
  detectSubscriptions,
} from "../analytics-6m";

describe("copy-mode", () => {
  it("returns clear Brazilian Portuguese copy in direct mode by default", () => {
    const copy = getAppCopy("direct");
    expect(copy.homeHeader).toBe("Início");
    expect(copy.netWorthLabel).toBe("Patrimônio Total");
    expect(copy.freeCashLabel).toBe("Saldo Livre");
    expect(copy.savedMoneyLabel).toBe("Guardado");
    expect(copy.monthStatusTitle).toBe("Saúde do Mês");
    expect(copy.budgetBarLabel).toBe("Orçamento livre");
    expect(copy.goalsBarLabel).toBe("Guardado nas metas");
    expect(copy.menuTitle).toBe("Menu");
    expect(copy.menuAriaLabel).toBe("Abrir menu");
    expect(copy.paydayAction).toBe("Distribuir Salário");
    expect(copy.newGoalOrDebt).toBe("Nova Meta ou Dívida");
    expect(copy.payDebtAction).toBe("Registrar Pagamento");
    expect(copy.debtBadge).toBe("Dívida");
    expect(copy.debtBarLabel).toBe("Saldo devedor restante");
    expect(copy.envelopeLabel).toBe("Limites por Categoria");
    expect(copy.envelopeStatus).toEqual({
      full: "Tranquilo",
      half: "Atenção",
      low: "Quase no limite",
      empty: "Estourado",
    });
  });

  it("returns classic RPG terminology in rpg mode", () => {
    const copy = getAppCopy("rpg");
    expect(copy.homeHeader).toBe("Base");
    expect(copy.netWorthLabel).toBe("Tesouro Total");
    expect(copy.freeCashLabel).toBe("Ouro Livre");
    expect(copy.savedMoneyLabel).toBe("Cofre / Baú");
    expect(copy.monthStatusTitle).toBe("Status RPG do Mês");
    expect(copy.budgetBarLabel).toBe("HP do Orçamento");
    expect(copy.goalsBarLabel).toBe("MP Metas & Invest.");
    expect(copy.menuTitle).toBe("Mochila do Jogador");
    expect(copy.menuAriaLabel).toBe("Abrir Mochila");
    expect(copy.paydayAction).toBe("Ritual do Pagamento");
    expect(copy.newGoalOrDebt).toBe("Nova Meta / Chefão");
    expect(copy.payDebtAction).toBe("Atacar Chefão (Pagar)");
    expect(copy.debtBadge).toBe("Chefão");
    expect(copy.debtBarLabel).toBe("HP do Chefão (Dívida)");
    expect(copy.envelopeLabel).toBe("Envelopes (Poções)");
    expect(copy.envelopeStatus).toEqual({
      full: "Poção Cheia",
      half: "Meia Poção",
      low: "Poção Baixa",
      empty: "Poção Vazia",
    });
  });

  it("returns a fresh immutable copy on each call", () => {
    const first = getAppCopy("direct");
    first.homeHeader = "Mutated";
    first.envelopeStatus.full = "Mutated";

    const second = getAppCopy("direct");
    expect(second.homeHeader).toBe("Início");
    expect(second.envelopeStatus.full).toBe("Tranquilo");
  });
});

describe("buildSixMonthReport", () => {
  const categories = [
    { id: "cat-food", name: "Alimentação", color: "#F97316", icon: "utensils" },
    { id: "cat-trans", name: "Transporte", color: "#3B82F6", icon: "car" },
    { id: "cat-subs", name: "Assinaturas", color: "#8B5CF6", icon: "tv" },
  ];

  it("computes chronological 6-month totals, averages, savings rate, top merchants, and category comparison", () => {
    const transactions = [
      // Outside 6m window (should be ignored)
      { bank_description: "SALARIO ANTIGO", user_label: null, amount_cents: 999900, type: "income", occurred_on: "2026-07-05", category_id: null },
      // Transfer (should be ignored)
      { bank_description: "TRANSF POUPANCA", user_label: null, amount_cents: 50000, type: "transfer", occurred_on: "2027-01-10", category_id: null },
      // 2026-11
      { bank_description: "SALARIO EMPRESA", user_label: "Salário", amount_cents: 500000, type: "income", occurred_on: "2026-11-05", category_id: null },
      { bank_description: "IFOOD *RESTAURANTE", user_label: "iFood", amount_cents: 60000, type: "expense", occurred_on: "2026-11-12", category_id: "cat-food" },
      { bank_description: "UBER *TRIP", user_label: "Uber", amount_cents: 20000, type: "expense", occurred_on: "2026-11-18", category_id: "cat-trans" },
      // 2026-12
      { bank_description: "SALARIO EMPRESA", user_label: "Salário", amount_cents: 500000, type: "income", occurred_on: "2026-12-05", category_id: null },
      { bank_description: "IFOOD *RESTAURANTE", user_label: "iFood", amount_cents: 80000, type: "expense", occurred_on: "2026-12-10", category_id: "cat-food" },
      { bank_description: "UBER *TRIP", user_label: "Uber", amount_cents: 40000, type: "expense", occurred_on: "2026-12-15", category_id: "cat-trans" },
      // 2027-01 (referenceMonth)
      { bank_description: "SALARIO EMPRESA", user_label: "Salário", amount_cents: 600000, type: "income", occurred_on: "2027-01-05", category_id: null },
      { bank_description: "IFOOD *RESTAURANTE", user_label: "iFood", amount_cents: 100000, type: "expense", occurred_on: "2027-01-09", category_id: "cat-food" },
      { bank_description: "UBER *TRIP", user_label: "Uber", amount_cents: 20000, type: "expense", occurred_on: "2027-01-11", category_id: "cat-trans" },
    ];

    const report = buildSixMonthReport({
      transactions,
      categories,
      referenceMonth: "2027-01",
    });

    expect(report.months).toHaveLength(6);
    expect(report.months.map((m) => m.month)).toEqual([
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
      "2027-01",
    ]);
    expect(report.months[5].label).toBe("Jan/27");
    expect(report.months[5].incomeCents).toBe(600000);
    expect(report.months[5].expenseCents).toBe(120000);
    expect(report.months[5].netCents).toBe(480000);
    expect(report.months[5].savingsRatePercent).toBe(80);
    expect(report.currentMonthSavingsRate).toBe(80);

    expect(report.totalIncome6mCents).toBe(1600000);
    expect(report.totalExpense6mCents).toBe(320000);
    // 3 active months with expenses: 320000 / 3 = 106667
    expect(report.avgMonthlyExpenseCents).toBe(106667);
    // 3 active months with income: 1600000 / 3 = 533333
    expect(report.avgMonthlyIncomeCents).toBe(533333);

    expect(report.topMerchants[0]).toEqual({
      name: "iFood",
      totalCents: 240000,
      count: 3,
      avgCents: 80000,
    });
    expect(report.topMerchants[1]).toEqual({
      name: "Uber",
      totalCents: 80000,
      count: 3,
      avgCents: 26667,
    });

    const foodComp = report.categoryComparison.find((c) => c.categoryId === "cat-food");
    expect(foodComp).toEqual({
      categoryId: "cat-food",
      name: "Alimentação",
      color: "#F97316",
      icon: "utensils",
      currentMonthCents: 100000,
      sixMonthAvgCents: 80000,
      deltaPercent: 25,
    });
  });

  it("handles empty transaction history safely", () => {
    const report = buildSixMonthReport({
      transactions: [],
      categories: [],
      referenceMonth: "2027-01",
    });

    expect(report.months).toHaveLength(6);
    expect(report.totalIncome6mCents).toBe(0);
    expect(report.totalExpense6mCents).toBe(0);
    expect(report.avgMonthlyExpenseCents).toBe(0);
    expect(report.avgMonthlyIncomeCents).toBe(0);
    expect(report.currentMonthSavingsRate).toBe(0);
    expect(report.topMerchants).toEqual([]);
    expect(report.categoryComparison).toEqual([]);
  });
});

describe("detectSubscriptions", () => {
  it("detects keyword subscriptions, category subscriptions, recurring low-ticket charges, and merges bills without duplicates", () => {
    const categories = [
      { id: "cat-subs", name: "Assinaturas" },
      { id: "cat-home", name: "Moradia" },
    ];

    const transactions = [
      // Known keyword (also in recurringBills -> should not duplicate)
      { bank_description: "NETFLIX.COM SAO PAULO", user_label: "Netflix", amount_cents: 4490, type: "expense", occurred_on: "2026-11-10", category_id: "cat-subs" },
      { bank_description: "NETFLIX.COM SAO PAULO", user_label: "Netflix", amount_cents: 4490, type: "expense", occurred_on: "2026-12-10", category_id: "cat-subs" },
      // Known keyword seen once
      { bank_description: "SPOTIFY BRASIL", user_label: "Spotify", amount_cents: 2190, type: "expense", occurred_on: "2027-01-05", category_id: null },
      // Unknown name but repeating 2+ months with stable price <= R$ 400
      { bank_description: "ACADEMIA BAIRRO LTDA", user_label: "Academia Bairro", amount_cents: 12900, type: "expense", occurred_on: "2026-11-08", category_id: null },
      { bank_description: "ACADEMIA BAIRRO LTDA", user_label: "Academia Bairro", amount_cents: 12900, type: "expense", occurred_on: "2026-12-08", category_id: null },
      // Expensive repeating charge (> R$ 400, not a subscription keyword) -> should NOT be flagged
      { bank_description: "ALUGUEL IMOBILIARIA", user_label: "Aluguel", amount_cents: 180000, type: "expense", occurred_on: "2026-11-05", category_id: "cat-home" },
      { bank_description: "ALUGUEL IMOBILIARIA", user_label: "Aluguel", amount_cents: 180000, type: "expense", occurred_on: "2026-12-05", category_id: "cat-home" },
    ];

    const recurringBills = [
      { id: "b1", name: "Netflix", amount_cents: 4490, category_id: "cat-subs", is_active: true },
      { id: "b2", name: "Aluguel", amount_cents: 180000, category_id: "cat-home", is_active: true },
      { id: "b3", name: "Disney+", amount_cents: 3390, category_id: "cat-subs", is_active: false },
    ];

    const res = detectSubscriptions({
      transactions,
      recurringBills,
      categories,
      referenceMonth: "2027-01",
    });

    expect(res.items).toHaveLength(3);
    const netflix = res.items.find((i) => i.name === "Netflix");
    expect(netflix).toMatchObject({
      source: "bill",
      monthlyCents: 4490,
      annualCents: 4490 * 12,
      monthsDetected: 2,
    });

    const academia = res.items.find((i) => i.name === "Academia Bairro");
    expect(academia).toMatchObject({
      source: "detected",
      monthlyCents: 12900,
      monthsDetected: 2,
    });

    const spotify = res.items.find((i) => i.name === "Spotify");
    expect(spotify).toMatchObject({
      source: "detected",
      monthlyCents: 2190,
      monthsDetected: 1,
    });

    expect(res.totalMonthlyCents).toBe(12900 + 4490 + 2190);
    expect(res.totalAnnualCents).toBe((12900 + 4490 + 2190) * 12);
  });
});

describe("calculateEmergencyFundTarget", () => {
  it("computes average over the last 3 active expense months and monthsCoveredByCurrent", () => {
    const transactions = [
      { amount_cents: 900000, type: "expense", occurred_on: "2026-09-10" }, // older than last 3 active
      { amount_cents: 200000, type: "expense", occurred_on: "2026-11-10" },
      { amount_cents: 300000, type: "expense", occurred_on: "2026-12-10" },
      { amount_cents: 400000, type: "expense", occurred_on: "2027-01-10" },
      { amount_cents: 500000, type: "income", occurred_on: "2027-01-05" },
    ];

    const res = calculateEmergencyFundTarget({
      transactions,
      monthsCoverage: 6,
      referenceMonth: "2027-01",
    });

    expect(res.avgMonthlyExpenseCents).toBe(300000);
    expect(res.monthsCoverage).toBe(6);
    expect(res.targetCents).toBe(1800000);
    expect(res.monthsCoveredByCurrent(750000)).toBe(2.5);
    expect(res.monthsCoveredByCurrent(0)).toBe(0);
    expect(res.monthsCoveredByCurrent(-1000)).toBe(0);
  });

  it("falls back to R$ 2.500 monthly expense when there is no expense history", () => {
    const res = calculateEmergencyFundTarget({
      transactions: [],
      monthsCoverage: 6,
      referenceMonth: "2027-01",
    });

    expect(res.avgMonthlyExpenseCents).toBe(250000);
    expect(res.targetCents).toBe(1500000);
    expect(res.monthsCoveredByCurrent(500000)).toBe(2);
  });
});

describe("calculateCompoundProjection", () => {
  it("projects compound growth over multiple horizons and handles 0% interest", () => {
    const points = calculateCompoundProjection({
      monthlyCents: 50000, // R$ 500/mês
      initialCents: 100000, // R$ 1.000 inicial
      annualRatePercent: 12,
      yearsList: [1, 3, 5, 10],
    });

    expect(points).toHaveLength(4);
    expect(points[0].years).toBe(1);
    expect(points[0].totalInvestedCents).toBe(700000);
    expect(points[0].projectedTotalCents).toBeGreaterThan(700000);
    expect(points[0].interestEarnedCents).toBe(
      points[0].projectedTotalCents - points[0].totalInvestedCents
    );
    expect(points[3].projectedTotalCents).toBeGreaterThan(points[2].projectedTotalCents);

    const zeroRate = calculateCompoundProjection({
      monthlyCents: 10000,
      initialCents: 50000,
      annualRatePercent: 0,
      yearsList: [2],
    });
    expect(zeroRate[0]).toEqual({
      years: 2,
      totalInvestedCents: 290000,
      projectedTotalCents: 290000,
      interestEarnedCents: 0,
    });
  });
});

describe("buildWeeklyChallenges", () => {
  it("evaluates completion and claimed state for all 3 weekly micro-challenges", () => {
    const transactions = [
      { bank_description: "SALARIO", user_label: "Salário", amount_cents: 400000, type: "income", occurred_on: "2027-01-05", category_id: null, is_labeled: true },
      { bank_description: "PADARIA 1", user_label: "Padaria", amount_cents: 2000, type: "expense", occurred_on: "2027-01-06", category_id: "c1", is_labeled: true },
      { bank_description: "MERCADO 2", user_label: "Mercado", amount_cents: 15000, type: "expense", occurred_on: "2027-01-07", category_id: "c1", is_labeled: true },
      { bank_description: "UBER 3", user_label: "Uber", amount_cents: 3500, type: "expense", occurred_on: "2027-01-08", category_id: "c2", is_labeled: true },
      { bank_description: "FARMACIA 4", user_label: "Farmácia", amount_cents: 4500, type: "expense", occurred_on: "2027-01-09", category_id: "c3", is_labeled: true },
      { bank_description: "CAFE 5", user_label: "Café", amount_cents: 1500, type: "expense", occurred_on: "2027-01-10", category_id: "c1", is_labeled: true },
    ];

    const challenges = buildWeeklyChallenges({
      transactions,
      goals: [{ id: "g1", name: "Reserva", current_cents: 50000, target_cents: 100000 }],
      streak: { current_months: 2, current_weeks: 3 },
      currentMonth: "2027-01",
      claimedKeys: ["review_5_expenses"],
    });

    expect(challenges).toHaveLength(3);

    const review = challenges.find((c) => c.key === "review_5_expenses");
    expect(review).toMatchObject({
      current: 5,
      target: 5,
      completed: true,
      claimed: true,
    });

    const goal = challenges.find((c) => c.key === "contribute_goal");
    expect(goal).toMatchObject({
      current: 1,
      target: 1,
      completed: true,
      claimed: false,
    });

    const budget = challenges.find((c) => c.key === "budget_in_blue");
    expect(budget).toMatchObject({
      current: 1,
      target: 1,
      completed: true,
      claimed: false,
    });
  });

  it("reports incomplete progress when user has unreviewed expenses, no goals, and negative balance", () => {
    const transactions = [
      { bank_description: "COMPRA SEM LABEL", user_label: null, amount_cents: 50000, type: "expense", occurred_on: "2027-01-10", category_id: null, is_labeled: false },
    ];

    const challenges = buildWeeklyChallenges({
      transactions,
      goals: [],
      streak: { current_months: 0, current_weeks: 0 },
      currentMonth: "2027-01",
      claimedKeys: [],
    });

    expect(challenges.every((c) => !c.completed && !c.claimed)).toBe(true);
    expect(challenges[0].current).toBe(0);
    expect(challenges[1].current).toBe(0);
    expect(challenges[2].current).toBe(0);
  });
});
