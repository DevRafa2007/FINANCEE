import { describe, expect, it } from "vitest";
import {
  analyzeSpendingProfile,
  autoCategorizeTransaction,
  normalizeForMatching,
  type CategoryRef,
  type SpendingProfileCategoryInput,
  type SpendingProfileTransactionInput,
} from "../categorizer";

const SAMPLE_CATEGORIES: ReadonlyArray<CategoryRef> = [
  { id: "cat-alim", name: "Alimentação", type: "expense" },
  { id: "cat-merc", name: "Mercado", type: "expense" },
  { id: "cat-transp", name: "Transporte", type: "expense" },
  { id: "cat-assin", name: "Assinaturas", type: "expense" },
  { id: "cat-saude", name: "Saúde", type: "expense" },
  { id: "cat-moradia", name: "Moradia", type: "expense" },
  { id: "cat-lazer", name: "Lazer", type: "expense" },
  { id: "cat-eletr", name: "Eletrônicos", type: "expense" },
  { id: "cat-educ", name: "Educação", type: "expense" },
  { id: "cat-vest", name: "Vestuário", type: "expense" },
  { id: "cat-sal", name: "Salário", type: "income" },
  { id: "cat-free", name: "Freelance", type: "income" },
  { id: "cat-inv", name: "Investimentos", type: "both" },
  { id: "cat-outros", name: "Outros", type: "both" },
];

const PROFILE_CATEGORIES: ReadonlyArray<SpendingProfileCategoryInput> = [
  { id: "cat-alim", name: "Alimentação", icon: "utensils", color: "#f97316" },
  { id: "cat-merc", name: "Mercado", icon: "shopping-cart", color: "#22c55e" },
  { id: "cat-transp", name: "Transporte", icon: "car", color: "#3b82f6" },
  { id: "cat-assin", name: "Assinaturas", icon: "tv", color: "#a855f7" },
  { id: "cat-moradia", name: "Moradia", icon: "home", color: "#eab308" },
  { id: "cat-lazer", name: "Lazer", icon: "gamepad-2", color: "#ec4899" },
  { id: "cat-eletr", name: "Eletrônicos", icon: "laptop", color: "#06b6d4" },
  { id: "cat-vest", name: "Vestuário", icon: "shirt", color: "#f43f5e" },
];

function makeTx(
  overrides: Partial<SpendingProfileTransactionInput>
): SpendingProfileTransactionInput {
  return {
    amount_cents: 10000,
    type: "expense",
    occurred_on: "2026-04-10",
    category_id: "cat-alim",
    bank_description: "IFOOD *IFD BR",
    user_label: null,
    ...overrides,
  };
}

describe("normalizeForMatching", () => {
  it("strips diacritics, ordinals, apostrophes, and collapses whitespace", () => {
    expect(normalizeForMatching("  Pão de Açúcar  ")).toBe("PAO DE ACUCAR");
    expect(normalizeForMatching("13º Salário")).toBe("13 SALARIO");
    expect(normalizeForMatching("Sam's Club")).toBe("SAM S CLUB");
  });
});

describe("autoCategorizeTransaction", () => {
  it("categorizes high-confidence Brazilian merchants with clean suggested labels", () => {
    const cases: Array<[string, string, string]> = [
      ["IFOOD *IFD BR 9942", "cat-alim", "iFood"],
      ["IFD*RESTAURANTE PAULISTA", "cat-alim", "iFood"],
      ["UBER *TRIP HELP.UBER.COM", "cat-transp", "Uber"],
      ["NETFLIX.COM SAO PAULO", "cat-assin", "Netflix"],
      ["PAG*DROGASIL 0412", "cat-saude", "Drogasil"],
      ["CARREFOUR HIPER SP", "cat-merc", "Carrefour"],
      ["MERCADOLIVRE*COMPRA 8821", "cat-eletr", "Mercado Livre"],
      ["QUINTOANDAR ALUGUEL", "cat-moradia", "QuintoAndar"],
      ["CINEMARK ELDORADO", "cat-lazer", "Cinemark"],
      ["HOTMART *CURSO TS", "cat-educ", "Hotmart"],
      ["LOJAS RENNER SA", "cat-vest", "Renner"],
      ["TESOURO DIRETO SELIC", "cat-inv", "Tesouro Direto"],
    ];

    for (const [description, expectedCatId, expectedLabel] of cases) {
      const result = autoCategorizeTransaction(description, "expense", SAMPLE_CATEGORIES);
      expect(result.categoryId).toBe(expectedCatId);
      expect(result.suggestedLabel).toBe(expectedLabel);
      expect(result.confidence).toBe("high");
    }
  });

  it("handles accents and lowercase inputs transparently", () => {
    const res1 = autoCategorizeTransaction(
      "Compra Pão de Açúcar Jardins",
      "expense",
      SAMPLE_CATEGORIES
    );
    expect(res1.categoryId).toBe("cat-merc");
    expect(res1.suggestedLabel).toBe("Pão de Açúcar");
    expect(res1.confidence).toBe("high");

    const res2 = autoCategorizeTransaction(
      "Zé Delivery Bebidas",
      "expense",
      SAMPLE_CATEGORIES
    );
    expect(res2.categoryId).toBe("cat-alim");
    expect(res2.suggestedLabel).toBe("Zé Delivery");

    const res3 = autoCategorizeTransaction(
      "Açaí da Barra",
      "expense",
      SAMPLE_CATEGORIES
    );
    expect(res3.categoryId).toBe("cat-alim");
    expect(res3.confidence).toBe("medium");
    expect(res3.suggestedLabel).toBeNull();
  });

  it("resolves overlapping merchant prefixes without shadowing", () => {
    // 99Food -> Alimentação, not Transporte (99*)
    const food99 = autoCategorizeTransaction("99FOOD *PEDIDO 123", "expense", SAMPLE_CATEGORIES);
    expect(food99.categoryId).toBe("cat-alim");
    expect(food99.suggestedLabel).toBe("99Food");

    const ride99 = autoCategorizeTransaction("99*CORRIDA SP", "expense", SAMPLE_CATEGORIES);
    expect(ride99.categoryId).toBe("cat-transp");
    expect(ride99.suggestedLabel).toBe("99");

    // Amazon Prime -> Assinaturas, Amazon.com -> Eletrônicos
    const prime = autoCategorizeTransaction("AMAZON PRIME BR", "expense", SAMPLE_CATEGORIES);
    expect(prime.categoryId).toBe("cat-assin");
    expect(prime.suggestedLabel).toBe("Amazon Prime");

    const amazonStore = autoCategorizeTransaction("AMAZON.COM.BR COMPRA", "expense", SAMPLE_CATEGORIES);
    expect(amazonStore.categoryId).toBe("cat-eletr");
    expect(amazonStore.suggestedLabel).toBe("Amazon");

    // Mercado Livre -> Eletrônicos, not Mercado
    const ml = autoCategorizeTransaction("MERCADO LIVRE PRODUTO", "expense", SAMPLE_CATEGORIES);
    expect(ml.categoryId).toBe("cat-eletr");
    expect(ml.suggestedLabel).toBe("Mercado Livre");

    const supermercado = autoCategorizeTransaction("SUPERMERCADO SAO JORGE", "expense", SAMPLE_CATEGORIES);
    expect(supermercado.categoryId).toBe("cat-merc");
  });

  it("enforces word boundaries on short/ambiguous tokens to prevent false positives", () => {
    // "EXTRA " should not match "EXTRAORDINARIO"
    expect(
      autoCategorizeTransaction("PAGAMENTO EXTRAORDINARIO", "expense", SAMPLE_CATEGORIES).confidence
    ).toBe("none");
    expect(
      autoCategorizeTransaction("EXTRA HIPER SP", "expense", SAMPLE_CATEGORIES).categoryId
    ).toBe("cat-merc");

    // "RAIA" should not match "PRAIA"
    expect(
      autoCategorizeTransaction("HOTEL PRAIA GRANDE", "expense", SAMPLE_CATEGORIES).categoryId
    ).toBe("cat-lazer");
    expect(
      autoCategorizeTransaction("RAIA 0345 SP", "expense", SAMPLE_CATEGORIES).categoryId
    ).toBe("cat-saude");

    // "TIM " should not match "ESTIMATIVA" or "BOLETIM"
    expect(
      autoCategorizeTransaction("BOLETIM MENSAL", "expense", SAMPLE_CATEGORIES).confidence
    ).toBe("none");
    expect(
      autoCategorizeTransaction("TIM CONTROLE SP", "expense", SAMPLE_CATEGORIES).categoryId
    ).toBe("cat-moradia");

    // "BAR " should not match "BARBEARIA"
    expect(
      autoCategorizeTransaction("BARBEARIA DO JOAO", "expense", SAMPLE_CATEGORIES).confidence
    ).toBe("none");
    expect(
      autoCategorizeTransaction("BAR DO ZE", "expense", SAMPLE_CATEGORIES).categoryId
    ).toBe("cat-lazer");
  });

  it("matches Salário and Freelance only for income transactions", () => {
    const salaryIncome = autoCategorizeTransaction(
      "CREDITO SALARIO EMPRESA LTDA",
      "income",
      SAMPLE_CATEGORIES
    );
    expect(salaryIncome.categoryId).toBe("cat-sal");
    expect(salaryIncome.confidence).toBe("high");

    const thirteenth = autoCategorizeTransaction(
      "13º SALÁRIO PARCELA 1",
      "income",
      SAMPLE_CATEGORIES
    );
    expect(thirteenth.categoryId).toBe("cat-sal");
    expect(thirteenth.suggestedLabel).toBe("13º Salário");

    const salaryExpense = autoCategorizeTransaction(
      "ADIANTAMENTO SALARIO",
      "expense",
      SAMPLE_CATEGORIES
    );
    expect(salaryExpense.categoryId).toBeNull();
    expect(salaryExpense.confidence).toBe("none");

    const freelance = autoCategorizeTransaction(
      "PIX HONORARIOS PROJETO",
      "income",
      SAMPLE_CATEGORIES
    );
    expect(freelance.categoryId).toBe("cat-free");
  });

  it("matches Investimentos across income, expense, and transfer", () => {
    const dividend = autoCategorizeTransaction("DIVIDENDOS PETR4", "income", SAMPLE_CATEGORIES);
    expect(dividend.categoryId).toBe("cat-inv");
    expect(dividend.confidence).toBe("high");

    const cdb = autoCategorizeTransaction("APLICACAO CDB BANCO", "transfer", SAMPLE_CATEGORIES);
    expect(cdb.categoryId).toBe("cat-inv");

    const btg = autoCategorizeTransaction("BTG PACTUAL INVEST", "expense", SAMPLE_CATEGORIES);
    expect(btg.categoryId).toBe("cat-inv");
    expect(btg.suggestedLabel).toBe("BTG Pactual");
  });

  it("returns categoryId null while preserving canonical name and label if user lacks that category", () => {
    const result = autoCategorizeTransaction("SPOTIFY PREMIUM", "expense", [
      { id: "cat-outros", name: "Outros", type: "both" },
    ]);
    expect(result).toEqual({
      categoryId: null,
      categoryName: "Assinaturas",
      suggestedLabel: "Spotify",
      confidence: "high",
    });
  });

  it("returns none for empty or unrecognized descriptions", () => {
    expect(autoCategorizeTransaction("   ", "expense", SAMPLE_CATEGORIES)).toEqual({
      categoryId: null,
      categoryName: null,
      suggestedLabel: null,
      confidence: "none",
    });

    expect(
      autoCategorizeTransaction("PIX JOAO SILVA 1234", "expense", SAMPLE_CATEGORIES)
    ).toEqual({
      categoryId: null,
      categoryName: null,
      suggestedLabel: null,
      confidence: "none",
    });
  });
});

describe("analyzeSpendingProfile", () => {
  it("filters transactions to the requested monthsWindow and ignores transfers", () => {
    const transactions: SpendingProfileTransactionInput[] = [
      // Outside 3-month window ending 2026-04 (window: 2026-02, 2026-03, 2026-04)
      makeTx({ occurred_on: "2026-01-15", amount_cents: 99900, category_id: "cat-alim" }),
      // Inside window
      makeTx({ occurred_on: "2026-02-10", amount_cents: 30000, category_id: "cat-alim" }),
      makeTx({ occurred_on: "2026-03-12", amount_cents: 50000, category_id: "cat-merc" }),
      makeTx({ occurred_on: "2026-04-05", amount_cents: 20000, category_id: null }),
      makeTx({ occurred_on: "2026-04-01", amount_cents: 400000, type: "income", category_id: null }),
      makeTx({ occurred_on: "2026-04-02", amount_cents: 150000, type: "transfer", category_id: null }),
    ];

    const result = analyzeSpendingProfile({
      transactions,
      categories: PROFILE_CATEGORIES,
      monthsWindow: 3,
      referenceMonth: "2026-04",
    });

    expect(result.totalExpenseCents).toBe(100000);
    expect(result.totalIncomeCents).toBe(400000);
    expect(result.monthlyAverageExpenseCents).toBe(33333);
    expect(result.transactionCount).toBe(3);
    expect(result.uncategorizedCount).toBe(1);

    expect(result.monthlyTrend).toEqual([
      { month: "2026-02", label: "Fev/26", expenseCents: 30000, incomeCents: 0 },
      { month: "2026-03", label: "Mar/26", expenseCents: 50000, incomeCents: 0 },
      { month: "2026-04", label: "Abr/26", expenseCents: 20000, incomeCents: 400000 },
    ]);

    expect(result.byCategory).toEqual([
      {
        categoryId: "cat-merc",
        name: "Mercado",
        icon: "shopping-cart",
        color: "#22c55e",
        totalCents: 50000,
        percentage: 50,
        count: 1,
        monthlyAvgCents: 16667,
      },
      {
        categoryId: "cat-alim",
        name: "Alimentação",
        icon: "utensils",
        color: "#f97316",
        totalCents: 30000,
        percentage: 30,
        count: 1,
        monthlyAvgCents: 10000,
      },
      {
        categoryId: null,
        name: "Sem categoria",
        icon: "help-circle",
        color: "#94a3b8",
        totalCents: 20000,
        percentage: 20,
        count: 1,
        monthlyAvgCents: 6667,
      },
    ]);
  });

  it("divides monthly averages by active expense months count", () => {
    const transactions: SpendingProfileTransactionInput[] = [
      makeTx({ occurred_on: "2026-04-05", amount_cents: 60000, category_id: "cat-merc" }),
      makeTx({ occurred_on: "2026-04-15", amount_cents: 40000, category_id: "cat-merc" }),
    ];

    const result = analyzeSpendingProfile({
      transactions,
      categories: PROFILE_CATEGORIES,
      monthsWindow: 6,
      referenceMonth: "2026-04",
    });

    // Only 1 active month has expenses, so average = 100000 / 1
    expect(result.monthlyAverageExpenseCents).toBe(100000);
    expect(result.monthlyTrend).toHaveLength(6);
    expect(result.monthlyTrend[0].month).toBe("2025-11");
    expect(result.monthlyTrend[5].month).toBe("2026-04");
  });

  it("classifies archetypes accurately for each spending profile", () => {
    // 1. Alimentação >= 30% -> Mestre do Delivery / Gourmet
    const gourmet = analyzeSpendingProfile({
      transactions: [
        makeTx({ amount_cents: 35000, category_id: "cat-alim" }),
        makeTx({ amount_cents: 65000, category_id: "cat-merc" }),
      ],
      categories: PROFILE_CATEGORIES,
      monthsWindow: 1,
      referenceMonth: "2026-04",
    });
    expect(gourmet.archetype.title).toBe("Mestre do Delivery / Gourmet");
    expect(gourmet.archetype.alertLevel).toBe("watch");

    // 2. Transporte >= 22% -> Viajante Urbano
    const traveler = analyzeSpendingProfile({
      transactions: [
        makeTx({ amount_cents: 35000, category_id: "cat-transp" }),
        makeTx({ amount_cents: 65000, category_id: "cat-merc" }),
      ],
      categories: PROFILE_CATEGORIES,
      monthsWindow: 1,
      referenceMonth: "2026-04",
    });
    expect(traveler.archetype.title).toBe("Viajante Urbano");
    expect(traveler.archetype.alertLevel).toBe("high");

    // 3. Lazer + Eletrônicos >= 25% -> Caçador de Loot
    const lootHunter = analyzeSpendingProfile({
      transactions: [
        makeTx({ amount_cents: 15000, category_id: "cat-lazer" }),
        makeTx({ amount_cents: 15000, category_id: "cat-eletr" }),
        makeTx({ amount_cents: 70000, category_id: "cat-merc" }),
      ],
      categories: PROFILE_CATEGORIES,
      monthsWindow: 1,
      referenceMonth: "2026-04",
    });
    expect(lootHunter.archetype.title).toBe("Caçador de Loot");
    expect(lootHunter.archetype.alertLevel).toBe("watch");

    // 4. Moradia >= 45% -> Guardião do Castelo
    const castle = analyzeSpendingProfile({
      transactions: [
        makeTx({ amount_cents: 50000, category_id: "cat-moradia" }),
        makeTx({ amount_cents: 50000, category_id: "cat-merc" }),
      ],
      categories: PROFILE_CATEGORIES,
      monthsWindow: 1,
      referenceMonth: "2026-04",
    });
    expect(castle.archetype.title).toBe("Guardião do Castelo");
    expect(castle.archetype.alertLevel).toBe("watch");

    // 5. Balanced -> Estrategista Equilibrado
    const balanced = analyzeSpendingProfile({
      transactions: [
        makeTx({ amount_cents: 25000, category_id: "cat-moradia" }),
        makeTx({ amount_cents: 20000, category_id: "cat-alim" }),
        makeTx({ amount_cents: 20000, category_id: "cat-merc" }),
        makeTx({ amount_cents: 15000, category_id: "cat-transp" }),
        makeTx({ amount_cents: 10000, category_id: "cat-lazer" }),
        makeTx({ amount_cents: 10000, category_id: "cat-assin" }),
        makeTx({ amount_cents: 200000, type: "income", category_id: null }),
      ],
      categories: PROFILE_CATEGORIES,
      monthsWindow: 1,
      referenceMonth: "2026-04",
    });
    expect(balanced.archetype.title).toBe("Estrategista Equilibrado");
    expect(balanced.archetype.alertLevel).toBe("healthy");
  });

  it("handles empty transactions gracefully without mutating inputs", () => {
    const emptyTxs: readonly SpendingProfileTransactionInput[] = Object.freeze([]);
    const frozenCats = Object.freeze([...PROFILE_CATEGORIES]);

    const result = analyzeSpendingProfile({
      transactions: emptyTxs,
      categories: frozenCats,
      monthsWindow: 1,
      referenceMonth: "2026-04",
    });

    expect(result.totalExpenseCents).toBe(0);
    expect(result.totalIncomeCents).toBe(0);
    expect(result.monthlyAverageExpenseCents).toBe(0);
    expect(result.transactionCount).toBe(0);
    expect(result.uncategorizedCount).toBe(0);
    expect(result.byCategory).toEqual([]);
    expect(result.monthlyTrend).toEqual([
      { month: "2026-04", label: "Abr/26", expenseCents: 0, incomeCents: 0 },
    ]);
    expect(result.archetype.title).toBe("Cofre Intacto");
    expect(result.archetype.alertLevel).toBe("healthy");
  });
});
