/**
 * Dual-language copy dictionary for FINANCEE.
 * Supports "direct" (default, clear Brazilian Portuguese for young adults)
 * and "rpg" (optional classic RPG terminology).
 */

export type LanguageMode = "direct" | "rpg";

export interface EnvelopeStatusCopy {
  full: string;
  half: string;
  low: string;
  empty: string;
}

export interface AppCopy {
  homeHeader: string;
  netWorthLabel: string;
  freeCashLabel: string;
  savedMoneyLabel: string;
  monthStatusTitle: string;
  budgetBarLabel: string;
  goalsBarLabel: string;
  menuTitle: string;
  menuAriaLabel: string;
  paydayAction: string;
  newGoalOrDebt: string;
  payDebtAction: string;
  debtBadge: string;
  debtBarLabel: string;
  envelopeLabel: string;
  envelopeStatus: EnvelopeStatusCopy;
}

const DIRECT_COPY: Readonly<AppCopy> = {
  homeHeader: "Início",
  netWorthLabel: "Patrimônio Total",
  freeCashLabel: "Saldo Livre",
  savedMoneyLabel: "Guardado",
  monthStatusTitle: "Saúde do Mês",
  budgetBarLabel: "Orçamento livre",
  goalsBarLabel: "Guardado nas metas",
  menuTitle: "Menu",
  menuAriaLabel: "Abrir menu",
  paydayAction: "Distribuir Salário",
  newGoalOrDebt: "Nova Meta ou Dívida",
  payDebtAction: "Registrar Pagamento",
  debtBadge: "Dívida",
  debtBarLabel: "Saldo devedor restante",
  envelopeLabel: "Limites por Categoria",
  envelopeStatus: {
    full: "Tranquilo",
    half: "Atenção",
    low: "Quase no limite",
    empty: "Estourado",
  },
};

const RPG_COPY: Readonly<AppCopy> = {
  homeHeader: "Base",
  netWorthLabel: "Tesouro Total",
  freeCashLabel: "Ouro Livre",
  savedMoneyLabel: "Cofre / Baú",
  monthStatusTitle: "Status RPG do Mês",
  budgetBarLabel: "HP do Orçamento",
  goalsBarLabel: "MP Metas & Invest.",
  menuTitle: "Mochila do Jogador",
  menuAriaLabel: "Abrir Mochila",
  paydayAction: "Ritual do Pagamento",
  newGoalOrDebt: "Nova Meta / Chefão",
  payDebtAction: "Atacar Chefão (Pagar)",
  debtBadge: "Chefão",
  debtBarLabel: "HP do Chefão (Dívida)",
  envelopeLabel: "Envelopes (Poções)",
  envelopeStatus: {
    full: "Poção Cheia",
    half: "Meia Poção",
    low: "Poção Baixa",
    empty: "Poção Vazia",
  },
};

/**
 * Returns an immutable copy of the UI vocabulary for the selected language mode.
 */
export function getAppCopy(mode: LanguageMode = "direct"): AppCopy {
  const source = mode === "rpg" ? RPG_COPY : DIRECT_COPY;
  return {
    ...source,
    envelopeStatus: { ...source.envelopeStatus },
  };
}
