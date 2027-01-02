/**
 * Pure, immutable Brazilian transaction auto-categorizer and spending profile analyzer.
 * Zero external dependencies — operates exclusively on integer centavos (BRL) and ISO dates.
 */

import type { TransactionType } from "@/types/finance";
import { addMonths, formatMonthLabel, getCurrentMonthKey } from "./money";

export type CategorizationConfidence = "high" | "medium" | "none";

export interface CategoryRef {
  readonly id: string;
  readonly name: string;
  readonly type: string;
}

export interface AutoCategorizeResult {
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly suggestedLabel: string | null;
  readonly confidence: CategorizationConfidence;
}

export interface SpendingProfileTransactionInput {
  readonly amount_cents: number;
  readonly type: string;
  readonly occurred_on: string;
  readonly category_id: string | null;
  readonly bank_description: string;
  readonly user_label: string | null;
}

export interface SpendingProfileCategoryInput {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly color: string;
}

export interface AnalyzeSpendingProfileParams {
  readonly transactions: ReadonlyArray<SpendingProfileTransactionInput>;
  readonly categories: ReadonlyArray<SpendingProfileCategoryInput>;
  readonly monthsWindow: 1 | 3 | 6;
  readonly referenceMonth?: string;
}

export interface CategorySpendingBreakdown {
  readonly categoryId: string | null;
  readonly name: string;
  readonly icon: string;
  readonly color: string;
  readonly totalCents: number;
  readonly percentage: number;
  readonly count: number;
  readonly monthlyAvgCents: number;
}

export interface MonthlySpendingPoint {
  readonly month: string;
  readonly label: string;
  readonly expenseCents: number;
  readonly incomeCents: number;
}

export type SpendingAlertLevel = "healthy" | "watch" | "high";

export interface SpendingArchetype {
  readonly title: string;
  readonly badge: string;
  readonly summary: string;
  readonly alertLevel: SpendingAlertLevel;
}

export interface SpendingProfileSummary {
  readonly totalExpenseCents: number;
  readonly totalIncomeCents: number;
  readonly monthlyAverageExpenseCents: number;
  readonly transactionCount: number;
  readonly uncategorizedCount: number;
  readonly byCategory: ReadonlyArray<CategorySpendingBreakdown>;
  readonly monthlyTrend: ReadonlyArray<MonthlySpendingPoint>;
  readonly archetype: SpendingArchetype;
}

interface PatternSpec {
  readonly pattern: string;
  readonly label: string | null;
  readonly confidence: "high" | "medium";
  readonly wordBoundary?: boolean;
}

interface CategoryRuleGroup {
  readonly canonicalName: string;
  readonly normalizedName: string;
  readonly allowedTxTypes: ReadonlyArray<TransactionType>;
  readonly patterns: ReadonlyArray<PatternSpec>;
}

const UNCATEGORIZED_META = {
  name: "Sem categoria",
  icon: "help-circle",
  color: "#94a3b8",
} as const;

const ALPHANUMERIC_REGEX = /^[A-Z0-9]$/;

/**
 * Strips diacritics (NFD), normalizes ordinals/apostrophes/whitespace, and uppercases.
 */
export function normalizeForMatching(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[º°]/g, "")
    .replace(/['’]/g, " ")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

function brand(
  pattern: string,
  label: string,
  wordBoundary?: boolean
): PatternSpec {
  return { pattern, label, confidence: "high", wordBoundary };
}

function generic(
  pattern: string,
  confidence: "high" | "medium" = "medium",
  wordBoundary?: boolean
): PatternSpec {
  return { pattern, label: null, confidence, wordBoundary };
}

/**
 * Ordered rule groups. Higher-specificity categories (e.g. Assinaturas before Eletrônicos,
 * Alimentação before Transporte, Eletrônicos before Mercado) come first to prevent shadowing.
 */
const CATEGORY_RULE_GROUPS: ReadonlyArray<CategoryRuleGroup> = [
  {
    canonicalName: "Salário",
    normalizedName: "SALARIO",
    allowedTxTypes: ["income"],
    patterns: [
      brand("13 SALARIO", "13º Salário"),
      brand("PRO LABORE", "Pró-Labore"),
      brand("PRO-LABORE", "Pró-Labore"),
      brand("PAGAMENTO EMP", "Salário"),
      generic("SALARIO", "high"),
      generic("FOLHA", "high"),
      generic("REMUNERACAO", "high"),
      generic("FERIAS", "high"),
      generic("BONUS", "medium"),
    ],
  },
  {
    canonicalName: "Freelance",
    normalizedName: "FREELANCE",
    allowedTxTypes: ["income"],
    patterns: [
      generic("FREELANCE", "high"),
      generic("FREELA", "high"),
      generic("HONORARIOS", "high"),
      generic("CONSULTORIA", "medium"),
      generic("PRESTACAO DE SERVICO", "medium"),
    ],
  },
  {
    canonicalName: "Assinaturas",
    normalizedName: "ASSINATURAS",
    allowedTxTypes: ["expense", "transfer"],
    patterns: [
      brand("NETFLIX", "Netflix"),
      brand("SPOTIFY", "Spotify"),
      brand("AMAZON PRIME", "Amazon Prime"),
      brand("PRIME VIDEO", "Prime Video"),
      brand("DISNEY", "Disney+"),
      brand("HBO", "HBO Max", true),
      brand("MAX.COM", "Max"),
      brand("YOUTUBE", "YouTube"),
      brand("APPLE.COM/BILL", "Apple"),
      brand("ICLOUD", "iCloud"),
      brand("GOOGLE ONE", "Google One"),
      brand("GOOGLE STORAGE", "Google One"),
      brand("CHATGPT", "ChatGPT"),
      brand("OPENAI", "OpenAI"),
      brand("CLAUDE", "Claude"),
      brand("ANTHROPIC", "Anthropic"),
      brand("GLOBOPLAY", "Globoplay"),
      brand("MELI+", "Meli+"),
      brand("DEEZER", "Deezer"),
      brand("CRUNCHYROLL", "Crunchyroll"),
      brand("GAME PASS", "Xbox Game Pass"),
      brand("XBOX", "Xbox"),
      brand("PLAYSTATION", "PlayStation"),
      brand("PSN", "PlayStation", true),
      brand("PARAMOUNT", "Paramount+"),
      brand("TELECINE", "Telecine"),
      brand("TWITCH", "Twitch"),
      brand("CANVA", "Canva"),
      brand("NOTION", "Notion"),
      brand("FIGMA", "Figma"),
      brand("GITHUB", "GitHub"),
      brand("VERCEL", "Vercel"),
    ],
  },
  {
    canonicalName: "Alimentação",
    normalizedName: "ALIMENTACAO",
    allowedTxTypes: ["expense"],
    patterns: [
      brand("IFOOD", "iFood"),
      brand("IFD*", "iFood"),
      brand("RAPPI", "Rappi"),
      brand("99FOOD", "99Food"),
      brand("ZDELIVERY", "Zé Delivery"),
      brand("ZE DELIVERY", "Zé Delivery"),
      brand("MCDONALD", "McDonald's"),
      brand("MC DONALD", "McDonald's"),
      brand("SUBWAY", "Subway"),
      brand("STARBUCKS", "Starbucks"),
      brand("OUTBACK", "Outback"),
      brand("MADERO", "Madero"),
      brand("KFC", "KFC", true),
      brand("POPEYES", "Popeyes"),
      brand("HABIBS", "Habib's"),
      brand("HABIB S", "Habib's"),
      brand("COCO BAMBU", "Coco Bambu"),
      brand("GIRAFFAS", "Giraffas"),
      brand("SPOLETO", "Spoleto"),
      generic("PADARIA", "medium"),
      generic("RESTAURANTE", "medium"),
      generic("LANCHONETE", "medium"),
      generic("BURGER", "medium"),
      generic("PIZZA", "medium"),
      generic("CAFE", "medium"),
      generic("ACAI", "medium"),
      generic("SUSHI", "medium"),
      generic("CHURRASC", "medium"),
      generic("SORVETE", "medium"),
      generic("CONFEITARIA", "medium"),
      generic("CANTINA", "medium"),
      generic("BISTRO", "medium"),
      generic("DOCERIA", "medium"),
      generic("PANIFICADORA", "medium"),
    ],
  },
  {
    canonicalName: "Eletrônicos",
    normalizedName: "ELETRONICOS",
    allowedTxTypes: ["expense"],
    patterns: [
      brand("MERCADOLIVRE", "Mercado Livre"),
      brand("MERCADO LIVRE", "Mercado Livre"),
      brand("MERCADOPAGO", "Mercado Pago"),
      brand("SHOPEE", "Shopee"),
      brand("AMAZON.COM", "Amazon"),
      brand("AMAZON BR", "Amazon"),
      brand("MAGALU", "Magalu"),
      brand("MAGAZINE LUIZA", "Magazine Luiza"),
      brand("KABUM", "KaBuM!"),
      brand("PICHAU", "Pichau"),
      brand("TERABYTE", "Terabyte"),
      brand("CASAS BAHIA", "Casas Bahia"),
      brand("AMERICANAS", "Americanas"),
      brand("ALIEXPRESS", "AliExpress"),
      brand("FAST SHOP", "Fast Shop"),
      brand("APPLE STORE", "Apple Store"),
      brand("SAMSUNG", "Samsung"),
      brand("DELL ", "Dell", true),
      brand("LENOVO", "Lenovo"),
      brand("KALUNGA", "Kalunga"),
    ],
  },
  {
    canonicalName: "Saúde",
    normalizedName: "SAUDE",
    allowedTxTypes: ["expense"],
    patterns: [
      brand("DROGASIL", "Drogasil"),
      brand("DROGA RAIA", "Droga Raia"),
      brand("RAIA", "Droga Raia", true),
      brand("PACHECO", "Drogarias Pacheco"),
      brand("PAGUE MENOS", "Pague Menos"),
      brand("PANVEL", "Panvel"),
      brand("ULTRAFARMA", "Ultrafarma"),
      brand("UNIMED", "Unimed"),
      brand("AMIL", "Amil", true),
      brand("SULAMERICA", "SulAmérica"),
      brand("BRADESCO SAUDE", "Bradesco Saúde"),
      brand("HAPVIDA", "Hapvida"),
      brand("NOTREDAME", "NotreDame"),
      brand("FLEURY", "Fleury"),
      brand("DELBONI", "Delboni"),
      brand("LAVOISIER", "Lavoisier"),
      brand("SMARTFIT", "Smart Fit"),
      brand("SMART FIT", "Smart Fit"),
      brand("BLUEFIT", "Bluefit"),
      brand("WELLHUB", "Wellhub"),
      brand("GYMPASS", "Gympass"),
      brand("TOTALPASS", "TotalPass"),
      generic("DROGARIA", "high"),
      generic("FARMACIA", "high"),
      generic("CLINICA", "medium"),
      generic("HOSPITAL", "high"),
      generic("LABORATORIO", "medium"),
      generic("DENTISTA", "high"),
      generic("ODONTO", "high"),
      generic("EXAME", "medium"),
      generic("MEDICO", "medium"),
      generic("PSICOLOG", "high"),
      generic("ACADEMIA", "high"),
    ],
  },
  {
    canonicalName: "Moradia",
    normalizedName: "MORADIA",
    allowedTxTypes: ["expense"],
    patterns: [
      brand("QUINTOANDAR", "QuintoAndar"),
      brand("ENEL", "Enel", true),
      brand("LIGHT ", "Light", true),
      brand("CEMIG", "Cemig"),
      brand("CPFL", "CPFL"),
      brand("COPEL", "Copel"),
      brand("CELESC", "Celesc"),
      brand("NEOENERGIA", "Neoenergia"),
      brand("ENERGISA", "Energisa"),
      brand("EQUATORIAL", "Equatorial"),
      brand("SABESP", "Sabesp"),
      brand("CEDAE", "Cedae"),
      brand("SANEPAR", "Sanepar"),
      brand("COPASA", "Copasa"),
      brand("CORSAN", "Corsan"),
      brand("COMGAS", "Comgás"),
      brand("VIVO", "Vivo", true),
      brand("CLARO", "Claro", true),
      brand("TIM ", "TIM", true),
      brand("OI ", "Oi", true),
      brand("LEROY MERLIN", "Leroy Merlin"),
      brand("TELHANORTE", "Telhanorte"),
      brand("C&C", "C&C"),
      brand("OBRAMAX", "Obramax"),
      brand("FERREIRA COSTA", "Ferreira Costa"),
      generic("ALUGUEL", "high"),
      generic("CONDOMINIO", "high"),
      generic("IMOBILIARIA", "high"),
      generic("IPTU", "high", true),
      generic("FIBRA", "medium"),
      generic("INTERNET", "medium"),
      generic("GAS ", "medium", true),
    ],
  },
  {
    canonicalName: "Transporte",
    normalizedName: "TRANSPORTE",
    allowedTxTypes: ["expense"],
    patterns: [
      brand("UBER", "Uber"),
      brand("99APP", "99"),
      brand("99POP", "99"),
      brand("99*", "99"),
      brand("CABIFY", "Cabify"),
      brand("SHELL", "Shell"),
      brand("IPIRANGA", "Ipiranga"),
      brand("PETROBRAS", "Petrobras"),
      brand("ALE COMB", "ALE Combustíveis"),
      brand("ESTAPAR", "Estapar"),
      brand("ZONA AZUL", "Zona Azul"),
      brand("SEM PARAR", "Sem Parar"),
      brand("VELOE", "Veloe"),
      brand("CONECTCAR", "ConectCar"),
      brand("TAGGY", "Taggy"),
      brand("CPTM", "CPTM"),
      brand("BILHETE UNICO", "Bilhete Único"),
      brand("LOCALIZA", "Localiza"),
      brand("MOVIDA", "Movida"),
      brand("UNIDAS", "Unidas"),
      brand("BUSER", "Buser"),
      brand("CLICKBUS", "ClickBus"),
      generic("AUTO POSTO", "high"),
      generic("COMBUSTIVEL", "high"),
      generic("ESTACIONAMENTO", "high"),
      generic("PEDAGIO", "high"),
      generic("METRO", "medium", true),
      generic("ONIBUS", "medium"),
      generic("POSTO", "medium"),
      generic("OFICINA", "medium"),
      generic("BORRACHARIA", "medium"),
    ],
  },
  {
    canonicalName: "Mercado",
    normalizedName: "MERCADO",
    allowedTxTypes: ["expense"],
    patterns: [
      brand("CARREFOUR", "Carrefour"),
      brand("ASSAI", "Assaí"),
      brand("ATACADAO", "Atacadão"),
      brand("EXTRA ", "Extra", true),
      brand("PAO DE ACUCAR", "Pão de Açúcar"),
      brand("SONDA", "Sonda"),
      brand("ZAFFARI", "Zaffari"),
      brand("OXXO", "Oxxo"),
      brand("HIROTA", "Hirota"),
      brand("SAVEGNAGO", "Savegnago"),
      brand("GUANABARA", "Guanabara"),
      brand("MUNDIAL", "Mundial"),
      brand("MATEUS", "Mateus"),
      brand("BIG BOX", "Big Box"),
      brand("SAM S CLUB", "Sam's Club"),
      brand("SAMS CLUB", "Sam's Club"),
      generic("SUPERMERCADO", "high"),
      generic("MINIMERCADO", "high"),
      generic("HORTIFRUTI", "high"),
      generic("MERCADO", "medium"),
      generic("ACOUGUE", "medium"),
      generic("FEIRA", "medium"),
      generic("MERCEARIA", "medium"),
      generic("SACOLAO", "medium"),
    ],
  },
  {
    canonicalName: "Lazer",
    normalizedName: "LAZER",
    allowedTxTypes: ["expense"],
    patterns: [
      brand("CINEMARK", "Cinemark"),
      brand("CINEPOLIS", "Cinépolis"),
      brand("KINOPLEX", "Kinoplex"),
      brand("UCI ", "UCI Cinemas", true),
      brand("SYMPLA", "Sympla"),
      brand("EVENTIM", "Eventim"),
      brand("TICKETMASTER", "Ticketmaster"),
      brand("STEAM", "Steam"),
      brand("RIOT", "Riot Games", true),
      brand("EPIC GAMES", "Epic Games"),
      brand("NINTENDO", "Nintendo"),
      brand("AIRBNB", "Airbnb"),
      brand("BOOKING", "Booking.com"),
      brand("DECOLAR", "Decolar"),
      brand("LATAM", "LATAM"),
      brand("GOL LINHAS", "GOL"),
      brand("AZUL LINHAS", "Azul"),
      brand("SMILE", "Smiles"),
      brand("LIVELO", "Livelo"),
      generic("INGRESSO", "medium"),
      generic("CHOPERIA", "medium"),
      generic("BAR ", "medium", true),
      generic("PUB ", "medium", true),
      generic("SHOW", "medium", true),
      generic("TEATRO", "medium"),
      generic("PARQUE", "medium"),
      generic("HOTEL", "medium"),
      generic("POUSADA", "medium"),
    ],
  },
  {
    canonicalName: "Educação",
    normalizedName: "EDUCACAO",
    allowedTxTypes: ["expense"],
    patterns: [
      brand("HOTMART", "Hotmart"),
      brand("UDEMY", "Udemy"),
      brand("ALURA", "Alura"),
      brand("COURSERA", "Coursera"),
      brand("ROCKETSEAT", "Rocketseat"),
      brand("DOMESTIKA", "Domestika"),
      brand("KIWIFY", "Kiwify"),
      brand("EDUZZ", "Eduzz"),
      brand("UNIP", "UNIP", true),
      brand("ESTACIO", "Estácio"),
      brand("ANHANGUERA", "Anhanguera"),
      brand("MACKENZIE", "Mackenzie"),
      brand("PUC", "PUC", true),
      brand("DUOLINGO", "Duolingo"),
      generic("LIVRARIA", "high"),
      generic("CULTURA", "medium"),
      generic("LEITURA", "medium"),
      generic("FACULDADE", "high"),
      generic("UNIVERSIDADE", "high"),
      generic("ESCOLA", "high"),
      generic("COLEGIO", "high"),
      generic("CURSO", "medium"),
    ],
  },
  {
    canonicalName: "Vestuário",
    normalizedName: "VESTUARIO",
    allowedTxTypes: ["expense"],
    patterns: [
      brand("RENNER", "Renner"),
      brand("RIACHUELO", "Riachuelo"),
      brand("C&A", "C&A"),
      brand("CEA ", "C&A", true),
      brand("ZARA", "Zara", true),
      brand("NIKE", "Nike", true),
      brand("ADIDAS", "Adidas"),
      brand("CENTAURO", "Centauro"),
      brand("NETSHOES", "Netshoes"),
      brand("HERING", "Hering"),
      brand("SHOESTOCK", "Shoestock"),
      brand("AREZZO", "Arezzo"),
      brand("SHEIN", "Shein"),
      brand("MARISA", "Marisa"),
      brand("PERNAMBUCANAS", "Pernambucanas"),
      brand("TRACK FIELD", "Track&Field"),
      brand("TRACK&FIELD", "Track&Field"),
      brand("HAVAIANAS", "Havaianas"),
      brand("RESERVA", "Reserva", true),
      brand("FARM RIO", "Farm"),
    ],
  },
  {
    canonicalName: "Investimentos",
    normalizedName: "INVESTIMENTOS",
    allowedTxTypes: ["income", "expense", "transfer"],
    patterns: [
      brand("TESOURO", "Tesouro Direto"),
      brand("NUINVEST", "NuInvest"),
      brand("RICO ", "Rico", true),
      brand("CLEAR ", "Clear", true),
      brand("XP INV", "XP Investimentos"),
      brand("BTG ", "BTG Pactual", true),
      brand("B3 ", "B3", true),
      generic("CDB", "high", true),
      generic("LCI", "high", true),
      generic("LCA", "high", true),
      generic("CORRETORA", "high"),
      generic("DIVIDENDO", "high"),
      generic("JCP", "high", true),
      generic("RENDIMENTO", "medium"),
      generic("APLICACAO", "medium"),
      generic("RESGATE", "medium"),
    ],
  },
];

function matchesPattern(normalizedDesc: string, spec: PatternSpec): boolean {
  const core = spec.pattern.trim();
  if (!core) {
    return false;
  }

  const requiresBoundary = Boolean(spec.wordBoundary) || spec.pattern.endsWith(" ");
  if (!requiresBoundary) {
    return normalizedDesc.includes(core);
  }

  let searchIndex = 0;
  while (searchIndex <= normalizedDesc.length - core.length) {
    const foundAt = normalizedDesc.indexOf(core, searchIndex);
    if (foundAt === -1) {
      return false;
    }

    const beforeChar = foundAt > 0 ? normalizedDesc[foundAt - 1] : "";
    const afterIndex = foundAt + core.length;
    const afterChar =
      afterIndex < normalizedDesc.length ? normalizedDesc[afterIndex] : "";

    const leftOk = !beforeChar || !ALPHANUMERIC_REGEX.test(beforeChar);
    const rightOk = !afterChar || !ALPHANUMERIC_REGEX.test(afterChar);

    if (leftOk && rightOk) {
      return true;
    }

    searchIndex = foundAt + 1;
  }

  return false;
}

function findUserCategory(
  categories: ReadonlyArray<CategoryRef>,
  normalizedTargetName: string,
  txType: TransactionType
): CategoryRef | undefined {
  const matching = categories.filter(
    (category) => normalizeForMatching(category.name) === normalizedTargetName
  );
  if (matching.length === 0) {
    return undefined;
  }

  const compatible = matching.find(
    (category) => category.type === txType || category.type === "both"
  );
  return compatible ?? matching[0];
}

/**
 * Automatically categorizes a Brazilian bank/card transaction description against
 * the user's existing categories, returning category match, clean merchant label, and confidence.
 */
export function autoCategorizeTransaction(
  description: string,
  txType: TransactionType,
  categories: ReadonlyArray<CategoryRef>
): AutoCategorizeResult {
  const normalizedDesc = normalizeForMatching(description);
  if (!normalizedDesc) {
    return {
      categoryId: null,
      categoryName: null,
      suggestedLabel: null,
      confidence: "none",
    };
  }

  for (const group of CATEGORY_RULE_GROUPS) {
    if (!group.allowedTxTypes.includes(txType)) {
      continue;
    }

    for (const spec of group.patterns) {
      if (matchesPattern(normalizedDesc, spec)) {
        const matchedCategory = findUserCategory(
          categories,
          group.normalizedName,
          txType
        );
        return {
          categoryId: matchedCategory ? matchedCategory.id : null,
          categoryName: matchedCategory ? matchedCategory.name : group.canonicalName,
          suggestedLabel: spec.label,
          confidence: spec.confidence,
        };
      }
    }
  }

  return {
    categoryId: null,
    categoryName: null,
    suggestedLabel: null,
    confidence: "none",
  };
}

function buildWindowMonths(
  monthsWindow: 1 | 3 | 6,
  referenceMonth?: string
): readonly string[] {
  const endMonth = referenceMonth ?? getCurrentMonthKey();
  return Array.from({ length: monthsWindow }, (_, index) =>
    addMonths(endMonth, index - (monthsWindow - 1))
  );
}

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function classifyArchetype(
  byCategory: ReadonlyArray<CategorySpendingBreakdown>,
  totalExpenseCents: number,
  totalIncomeCents: number
): SpendingArchetype {
  if (totalExpenseCents === 0) {
    return {
      title: "Cofre Intacto",
      badge: "🛡️",
      summary: "Nenhum gasto registrado no período selecionado.",
      alertLevel: "healthy",
    };
  }

  const pctByNormalizedName = new Map<string, number>();
  for (const item of byCategory) {
    const key = normalizeForMatching(item.name);
    pctByNormalizedName.set(key, (pctByNormalizedName.get(key) ?? 0) + item.percentage);
  }

  const moradiaPct = pctByNormalizedName.get("MORADIA") ?? 0;
  const alimentacaoPct = pctByNormalizedName.get("ALIMENTACAO") ?? 0;
  const transportePct = pctByNormalizedName.get("TRANSPORTE") ?? 0;
  const lazerEletronicosPct = roundToOneDecimal(
    (pctByNormalizedName.get("LAZER") ?? 0) +
      (pctByNormalizedName.get("ELETRONICOS") ?? 0)
  );
  const assinaturasPct = pctByNormalizedName.get("ASSINATURAS") ?? 0;
  const vestuarioPct = pctByNormalizedName.get("VESTUARIO") ?? 0;

  const candidates: Array<{ score: number; archetype: SpendingArchetype }> = [];

  if (moradiaPct >= 45) {
    candidates.push({
      score: moradiaPct,
      archetype: {
        title: "Guardião do Castelo",
        badge: "🏰",
        summary: `Moradia concentra ${moradiaPct}% das suas despesas no período.`,
        alertLevel: moradiaPct >= 55 ? "high" : "watch",
      },
    });
  }

  if (alimentacaoPct >= 30) {
    candidates.push({
      score: alimentacaoPct,
      archetype: {
        title: "Mestre do Delivery / Gourmet",
        badge: "🍔",
        summary: `Alimentação representa ${alimentacaoPct}% dos seus gastos no período.`,
        alertLevel: alimentacaoPct >= 40 ? "high" : "watch",
      },
    });
  }

  if (lazerEletronicosPct >= 25) {
    candidates.push({
      score: lazerEletronicosPct,
      archetype: {
        title: "Caçador de Loot",
        badge: "🎮",
        summary: `Lazer e Eletrônicos somam ${lazerEletronicosPct}% das suas despesas.`,
        alertLevel: lazerEletronicosPct >= 35 ? "high" : "watch",
      },
    });
  }

  if (transportePct >= 22) {
    candidates.push({
      score: transportePct,
      archetype: {
        title: "Viajante Urbano",
        badge: "🚗",
        summary: `Transporte responde por ${transportePct}% das suas despesas no período.`,
        alertLevel: transportePct >= 32 ? "high" : "watch",
      },
    });
  }

  if (assinaturasPct >= 15) {
    candidates.push({
      score: assinaturasPct,
      archetype: {
        title: "Colecionador de Assinaturas",
        badge: "📺",
        summary: `Assinaturas recorrentes somam ${assinaturasPct}% dos seus gastos.`,
        alertLevel: assinaturasPct >= 25 ? "high" : "watch",
      },
    });
  }

  if (vestuarioPct >= 20) {
    candidates.push({
      score: vestuarioPct,
      archetype: {
        title: "Guardião do Estilo",
        badge: "👕",
        summary: `Vestuário representa ${vestuarioPct}% das suas despesas no período.`,
        alertLevel: vestuarioPct >= 30 ? "high" : "watch",
      },
    });
  }

  if (candidates.length > 0) {
    const sorted = [...candidates].sort((a, b) => b.score - a.score);
    return sorted[0].archetype;
  }

  const overspending = totalIncomeCents > 0 && totalExpenseCents > totalIncomeCents;
  return {
    title: "Estrategista Equilibrado",
    badge: "⚖️",
    summary: overspending
      ? "Gastos distribuídos entre categorias, mas acima das receitas do período."
      : "Seus gastos estão bem distribuídos entre as categorias no período.",
    alertLevel: overspending ? "high" : "healthy",
  };
}

/**
 * Analyzes spending distribution, monthly trends, and behavioral archetype
 * across a 1-, 3-, or 6-month window.
 */
export function analyzeSpendingProfile(
  params: AnalyzeSpendingProfileParams
): SpendingProfileSummary {
  const months = buildWindowMonths(params.monthsWindow, params.referenceMonth);
  const monthSet = new Set(months);

  const categoryById = new Map<string, SpendingProfileCategoryInput>();
  for (const category of params.categories) {
    categoryById.set(category.id, category);
  }

  const monthlyTotals = new Map<string, { expenseCents: number; incomeCents: number }>();
  for (const month of months) {
    monthlyTotals.set(month, { expenseCents: 0, incomeCents: 0 });
  }

  const categoryTotals = new Map<
    string,
    {
      categoryId: string | null;
      name: string;
      icon: string;
      color: string;
      totalCents: number;
      count: number;
    }
  >();

  let totalExpenseCents = 0;
  let totalIncomeCents = 0;
  let transactionCount = 0;
  let uncategorizedCount = 0;
  const activeExpenseMonths = new Set<string>();

  for (const tx of params.transactions) {
    const monthKey = tx.occurred_on.slice(0, 7);
    if (!monthSet.has(monthKey)) {
      continue;
    }

    const absCents = Math.abs(Math.round(tx.amount_cents));
    const bucket = monthlyTotals.get(monthKey);
    if (!bucket) {
      continue;
    }

    if (tx.type === "income") {
      totalIncomeCents += absCents;
      monthlyTotals.set(monthKey, {
        expenseCents: bucket.expenseCents,
        incomeCents: bucket.incomeCents + absCents,
      });
      continue;
    }

    if (tx.type !== "expense") {
      continue;
    }

    totalExpenseCents += absCents;
    transactionCount += 1;
    activeExpenseMonths.add(monthKey);
    monthlyTotals.set(monthKey, {
      expenseCents: bucket.expenseCents + absCents,
      incomeCents: bucket.incomeCents,
    });

    if (tx.category_id === null) {
      uncategorizedCount += 1;
    }

    const resolvedCat =
      tx.category_id !== null ? categoryById.get(tx.category_id) : undefined;
    const groupKey = resolvedCat ? resolvedCat.id : "__uncategorized__";
    const existing = categoryTotals.get(groupKey);

    if (existing) {
      categoryTotals.set(groupKey, {
        ...existing,
        totalCents: existing.totalCents + absCents,
        count: existing.count + 1,
      });
    } else {
      categoryTotals.set(groupKey, {
        categoryId: resolvedCat ? resolvedCat.id : null,
        name: resolvedCat ? resolvedCat.name : UNCATEGORIZED_META.name,
        icon: resolvedCat ? resolvedCat.icon : UNCATEGORIZED_META.icon,
        color: resolvedCat ? resolvedCat.color : UNCATEGORIZED_META.color,
        totalCents: absCents,
        count: 1,
      });
    }
  }

  const activeMonthsCount = Math.max(1, activeExpenseMonths.size);
  const monthlyAverageExpenseCents = Math.round(totalExpenseCents / activeMonthsCount);

  const byCategory: CategorySpendingBreakdown[] = Array.from(categoryTotals.values())
    .map((entry) => ({
      categoryId: entry.categoryId,
      name: entry.name,
      icon: entry.icon,
      color: entry.color,
      totalCents: entry.totalCents,
      percentage:
        totalExpenseCents > 0
          ? roundToOneDecimal((entry.totalCents / totalExpenseCents) * 100)
          : 0,
      count: entry.count,
      monthlyAvgCents: Math.round(entry.totalCents / activeMonthsCount),
    }))
    .sort((a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name));

  const monthlyTrend: MonthlySpendingPoint[] = months.map((month) => {
    const totals = monthlyTotals.get(month) ?? { expenseCents: 0, incomeCents: 0 };
    return {
      month,
      label: formatMonthLabel(month, true),
      expenseCents: totals.expenseCents,
      incomeCents: totals.incomeCents,
    };
  });

  const archetype = classifyArchetype(byCategory, totalExpenseCents, totalIncomeCents);

  return {
    totalExpenseCents,
    totalIncomeCents,
    monthlyAverageExpenseCents,
    transactionCount,
    uncategorizedCount,
    byCategory,
    monthlyTrend,
    archetype,
  };
}
