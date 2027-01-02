"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useFinance } from "@/lib/store/FinanceContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import { PixelCard } from "@/components/pixel/PixelCard";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { PixelBar } from "@/components/pixel/PixelBar";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";
import { PixelMascot } from "@/components/pixel/PixelMascot";
import { PixelModal } from "@/components/pixel/PixelModal";
import {
  PixelBarChart,
  PixelStepLineChart,
  type PixelChartPoint,
} from "@/components/pixel/PixelCharts";
import { QuickAddModal } from "@/components/shell/QuickAddModal";
import { BankFilterBar } from "@/components/shell/BankFilterBar";
import { filterFinanceStateByBank } from "@/lib/domain/bank-filter";
import { analyzeSpendingProfile } from "@/lib/domain/categorizer";
import {
  addMonths,
  formatBRL,
  formatMonthLabel,
  getCurrentDateISO,
  getCurrentMonthKey,
  getDaysInMonth,
  parseDateParts,
} from "@/lib/domain/money";
import { calculateMonthlyPlanSummary } from "@/lib/domain/budget";
import { calculateGoalPlan } from "@/lib/domain/goals";
import { getFlameStage } from "@/lib/domain/gamification";
import { getBestPurchaseDay } from "@/lib/domain/installments";
import { getAppCopy } from "@/lib/domain/copy-mode";
import { calculateSafeDailySpend } from "@/lib/domain/plan-insights";
import type { Account, Goal, Priority, WidgetKey } from "@/types/finance";

const DEFAULT_WIDGET_ORDER: readonly WidgetKey[] = [
  "treasury",
  "spending_profile",
  "hp_month",
  "streak",
  "separate_month",
  "upcoming_bills",
  "cards_summary",
  "active_goals",
  "mascot_tip",
];

const SPENDING_WINDOW_OPTIONS: ReadonlyArray<{
  value: 1 | 3 | 6;
  shortLabel: string;
  label: string;
}> = [
  { value: 1, shortLabel: "1M", label: "Este mês" },
  { value: 3, shortLabel: "3M", label: "3 meses" },
  { value: 6, shortLabel: "6M", label: "6 meses" },
];

const WIDGET_META: Record<
  WidgetKey,
  { label: string; description: string; icon: PixelIconName }
> = {
  treasury: {
    label: "Tesouro Total",
    description: "Saldo consolidado, gráfico e ações rápidas",
    icon: "chest",
  },
  spending_profile: {
    label: "Controle de Gastos",
    description: "Raio-X por categoria (1m, 3m e 6m)",
    icon: "chart",
  },
  hp_month: {
    label: "HP & MP do Mês",
    description: "Saúde do orçamento e progresso de reserva",
    icon: "heart",
  },
  streak: {
    label: "Foguinho da Ofensiva",
    description: "Meses seguidos, estágio da chama e escudos",
    icon: "flame",
  },
  separate_month: {
    label: "Separar este Mês",
    description: "Quanto guardar para metas e investimentos",
    icon: "gem",
  },
  upcoming_bills: {
    label: "Próximas Contas Fixas",
    description: "Pague com 1 toque e ganhe +5 XP",
    icon: "calendar",
  },
  cards_summary: {
    label: "Resumo dos Cartões",
    description: "Fatura do mês e dias até fechamento",
    icon: "card",
  },
  active_goals: {
    label: "Metas Prioritárias",
    description: "Acompanhamento das 2 metas principais",
    icon: "target",
  },
  mascot_tip: {
    label: "Dica do Mascote",
    description: "Sugestões inteligentes sobre seu mês",
    icon: "sparkle",
  },
};

const PRIORITY_RANK: Record<Priority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function getPriorityLabel(priority: Priority): string {
  if (priority === "high") return "Alta";
  if (priority === "medium") return "Média";
  return "Baixa";
}

function getHpColor(status: "healthy" | "warning" | "critical"): string {
  if (status === "healthy") return "var(--fin-income-color, #15803D)";
  if (status === "warning") return "#D97706";
  return "var(--fin-hp-color, #DC2626)";
}

export default function HomePage() {
  const {
    state: fullState,
    loading,
    bankFilter,
    updateLayout,
    toggleBillPayment,
    loadSampleData,
    autoCategorizeExistingTransactions,
  } = useFinance();
  const state = useMemo(
    () => filterFinanceStateByBank(fullState, bankFilter),
    [fullState, bankFilter]
  );
  const { tokens, playSfx } = useTheme();
  const copy = useMemo(
    () => getAppCopy(tokens.languageMode ?? "direct"),
    [tokens.languageMode]
  );

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [organizerOpen, setOrganizerOpen] = useState(false);
  const [seedingSample, setSeedingSample] = useState(false);
  const [togglingBillId, setTogglingBillId] = useState<string | null>(null);
  const [spendingWindow, setSpendingWindow] = useState<1 | 3 | 6>(1);
  const [autoCategorizing, setAutoCategorizing] = useState(false);

  const hide = state.profile.privacy_mode;
  const currentMonth = useMemo(() => getCurrentMonthKey(), []);
  const todayISO = useMemo(() => getCurrentDateISO(), []);

  const spendingProfile = useMemo(
    () =>
      analyzeSpendingProfile({
        transactions: state.transactions,
        categories: state.categories,
        monthsWindow: spendingWindow,
        referenceMonth: currentMonth,
      }),
    [state.transactions, state.categories, spendingWindow, currentMonth]
  );

  const activeWidgets = useMemo<WidgetKey[]>(() => {
    const raw = state.layout.widgets;
    if (!Array.isArray(raw) || raw.length === 0) {
      return [...DEFAULT_WIDGET_ORDER];
    }
    const validSet = new Set<WidgetKey>(DEFAULT_WIDGET_ORDER);
    const deduped: WidgetKey[] = [];
    for (const key of raw) {
      if (validSet.has(key) && !deduped.includes(key)) {
        deduped.push(key);
      }
    }
    if (deduped.length === 8 && !deduped.includes("spending_profile")) {
      deduped.splice(1, 0, "spending_profile");
    }
    return deduped.length > 0 ? deduped : [...DEFAULT_WIDGET_ORDER];
  }, [state.layout.widgets]);

  const hiddenWidgets = useMemo<WidgetKey[]>(
    () => DEFAULT_WIDGET_ORDER.filter((w) => !activeWidgets.includes(w)),
    [activeWidgets]
  );

  // Core financial metrics - balances grouped by institution & liquidity
  const activeAccounts = useMemo(
    () => state.accounts.filter((a) => !a.is_archived),
    [state.accounts]
  );

  const totalBalanceCents = useMemo(
    () => activeAccounts.reduce((acc, item) => acc + item.balance_cents, 0),
    [activeAccounts]
  );

  const freeCashBalanceCents = useMemo(
    () =>
      activeAccounts
        .filter((a) => a.type === "checking" || a.type === "cash")
        .reduce((acc, item) => acc + item.balance_cents, 0),
    [activeAccounts]
  );

  const savedMoneyBalanceCents = useMemo(
    () =>
      activeAccounts
        .filter((a) => a.type === "savings" || a.type === "investment")
        .reduce((acc, item) => acc + item.balance_cents, 0),
    [activeAccounts]
  );

  // Countdown to nearest expected payday from state.incomes
  const nextPaydayInfo = useMemo(() => {
    const relevant = state.incomes.filter(
      (inc) => inc.is_recurring || inc.month === currentMonth
    );
    if (relevant.length === 0) return null;

    const today = parseDateParts(todayISO);
    const daysInCurrMonth = getDaysInMonth(today.year, today.month);
    const nextMonthKey = addMonths(currentMonth, 1);
    const nextMonthParts = parseDateParts(`${nextMonthKey}-01`);
    const daysInNextMonth = getDaysInMonth(
      nextMonthParts.year,
      nextMonthParts.month
    );

    let best: { name: string; daysUntil: number } | null = null;

    for (const inc of relevant) {
      const clampedCurr = Math.min(Math.max(1, inc.expected_day), daysInCurrMonth);
      let daysUntil: number;
      if (clampedCurr >= today.day) {
        daysUntil = clampedCurr - today.day;
      } else if (inc.is_recurring) {
        const clampedNext = Math.min(
          Math.max(1, inc.expected_day),
          daysInNextMonth
        );
        daysUntil = daysInCurrMonth - today.day + clampedNext;
      } else {
        continue;
      }

      if (!best || daysUntil < best.daysUntil) {
        best = { name: inc.name.trim() || "Salário", daysUntil };
      }
    }

    return best;
  }, [currentMonth, state.incomes, todayISO]);

  // Group accounts by institution for separate display
  const accountsByInstitution = useMemo(
    () => {
      const groups: Record<string, { institution_name: string; accounts: Account[]; totalCents: number }> = {};
      state.accounts
        .filter((a) => !a.is_archived)
        .forEach((a) => {
          const inst = a.institution_name || "Manual";
          if (!groups[inst]) {
            groups[inst] = { institution_name: inst, accounts: [], totalCents: 0 };
          }
          groups[inst].accounts.push(a);
          groups[inst].totalCents += a.balance_cents;
        });
      return groups;
    },
    [state.accounts]
  );

  const currentMonthTxs = useMemo(
    () =>
      state.transactions.filter((tx) => tx.occurred_on.startsWith(currentMonth)),
    [state.transactions, currentMonth]
  );

  const monthIncomeActualCents = useMemo(
    () =>
      currentMonthTxs
        .filter((tx) => tx.type === "income")
        .reduce((sum, tx) => sum + tx.amount_cents, 0),
    [currentMonthTxs]
  );

  const monthExpenseActualCents = useMemo(
    () =>
      currentMonthTxs
        .filter((tx) => tx.type === "expense")
        .reduce((sum, tx) => sum + tx.amount_cents, 0),
    [currentMonthTxs]
  );

  const monthNetVariationCents =
    monthIncomeActualCents - monthExpenseActualCents;

  // Balance progression over the last 6 months (walking back from current total balance)
  const balanceSeries = useMemo<PixelChartPoint[]>(() => {
    const months = Array.from({ length: 6 }, (_, idx) =>
      addMonths(currentMonth, idx - 5)
    );
    const closingByMonth = new Map(
      state.monthClosings.map((c) => [c.month, c])
    );

    // Compute net delta per month from closings or transactions
    const netByMonth = new Map<string, number>();
    for (const m of months) {
      const closing = closingByMonth.get(m);
      if (closing) {
        netByMonth.set(
          m,
          closing.total_income_cents - closing.total_spent_cents
        );
      } else {
        const monthDelta = state.transactions
          .filter((tx) => tx.occurred_on.startsWith(m))
          .reduce((acc, tx) => {
            if (tx.type === "income") return acc + tx.amount_cents;
            if (tx.type === "expense") return acc - tx.amount_cents;
            return acc;
          }, 0);
        netByMonth.set(m, monthDelta);
      }
    }

    const balancesCents = new Array<number>(months.length).fill(0);
    balancesCents[months.length - 1] = totalBalanceCents;
    for (let i = months.length - 2; i >= 0; i -= 1) {
      const nextMonthDelta = netByMonth.get(months[i + 1]) ?? 0;
      balancesCents[i] = Math.max(0, balancesCents[i + 1] - nextMonthDelta);
    }

    return months.map((m, idx) => ({
      label: formatMonthLabel(m, true),
      value: Math.round(balancesCents[idx] / 100),
      meta: m === currentMonth ? "Mês atual" : "Saldo estimado no fechamento",
    }));
  }, [currentMonth, state.monthClosings, state.transactions, totalBalanceCents]);

  // Goals & monthly separation totals
  const activeSavingsGoals = useMemo(
    () => state.goals.filter((g) => g.kind === "savings" && !g.is_completed),
    [state.goals]
  );

  const goalsMonthlyTargetCents = useMemo(
    () =>
      activeSavingsGoals.reduce((sum, goal) => {
        const plan = calculateGoalPlan({
          targetCents: goal.target_cents,
          currentCents: goal.current_cents,
          deadlineISO: goal.deadline,
          monthlyYieldRate: goal.monthly_yield_rate,
          todayISO,
        });
        return sum + plan.compoundMonthlyCents;
      }, 0),
    [activeSavingsGoals, todayISO]
  );

  const investmentsMonthlyTargetCents = useMemo(
    () =>
      state.investmentPlans
        .filter((p) => p.is_active)
        .reduce((sum, plan) => sum + plan.monthly_target_cents, 0),
    [state.investmentPlans]
  );

  const totalSeparateTargetCents =
    goalsMonthlyTargetCents + investmentsMonthlyTargetCents;

  const actualSavedMonthCents = useMemo(() => {
    const goalContribs = state.goalContributions
      .filter((c) => c.contributed_on.startsWith(currentMonth))
      .reduce((sum, c) => sum + c.amount_cents, 0);

    const investCategoryIds = new Set(
      state.categories
        .filter((c) =>
          c.name.toLowerCase().includes("invest")
        )
        .map((c) => c.id)
    );

    const investTxs = currentMonthTxs
      .filter(
        (tx) =>
          tx.type === "expense" &&
          tx.category_id !== null &&
          investCategoryIds.has(tx.category_id)
      )
      .reduce((sum, tx) => sum + tx.amount_cents, 0);

    return goalContribs + investTxs;
  }, [currentMonth, currentMonthTxs, state.categories, state.goalContributions]);

  const separateRemainingCents = Math.max(
    0,
    totalSeparateTargetCents - actualSavedMonthCents
  );

  // HP & MP telemetry
  const monthlySummary = useMemo(() => {
    const plannedIncomeCents = state.incomes
      .filter((inc) => inc.is_recurring || inc.month === currentMonth)
      .reduce((sum, inc) => sum + inc.amount_cents, 0);

    const totalIncomeCents =
      plannedIncomeCents > 0 ? plannedIncomeCents : monthIncomeActualCents;

    const fixedBillsCents = state.recurringBills
      .filter((b) => b.is_active)
      .reduce((sum, b) => sum + b.amount_cents, 0);

    const cardInstallmentsCents = state.cardInstallments
      .filter((inst) => inst.billing_month === currentMonth)
      .reduce((sum, inst) => sum + inst.amount_cents, 0);

    const envelopesTotalCents = state.budgets
      .filter((b) => b.month === currentMonth)
      .reduce((sum, b) => sum + b.limit_cents, 0);

    return {
      totalIncomeCents,
      summary: calculateMonthlyPlanSummary({
        totalIncomeCents,
        fixedBillsCents,
        cardInstallmentsCents,
        investmentsCents: investmentsMonthlyTargetCents,
        goalsMonthlyCents: goalsMonthlyTargetCents,
        envelopesTotalCents,
        actualSpentCents: monthExpenseActualCents,
        actualSavedCents: actualSavedMonthCents,
      }),
    };
  }, [
    actualSavedMonthCents,
    currentMonth,
    goalsMonthlyTargetCents,
    investmentsMonthlyTargetCents,
    monthExpenseActualCents,
    monthIncomeActualCents,
    state.budgets,
    state.cardInstallments,
    state.incomes,
    state.recurringBills,
  ]);

  const safeDailySpend = useMemo(() => {
    const spendableBaseCents =
      monthlySummary.totalIncomeCents > 0
        ? monthlySummary.summary.freeCashCents
        : freeCashBalanceCents;
    return calculateSafeDailySpend(spendableBaseCents, currentMonth, todayISO);
  }, [
    currentMonth,
    freeCashBalanceCents,
    monthlySummary.summary.freeCashCents,
    monthlySummary.totalIncomeCents,
    todayISO,
  ]);

  // Next 3 recurring bills (pending first, then sorted by due_day)
  const upcomingBills = useMemo(() => {
    const paymentByBill = new Map(
      state.billPayments
        .filter((bp) => bp.month === currentMonth)
        .map((bp) => [bp.bill_id, bp])
    );

    return state.recurringBills
      .filter((b) => b.is_active)
      .map((bill) => {
        const payment = paymentByBill.get(bill.id);
        return {
          bill,
          isPaid: payment?.status === "paid",
        };
      })
      .sort((a, b) => {
        if (a.isPaid !== b.isPaid) return a.isPaid ? 1 : -1;
        return a.bill.due_day - b.bill.due_day;
      })
      .slice(0, 3);
  }, [currentMonth, state.billPayments, state.recurringBills]);

  // Active cards summary
  const cardsSummary = useMemo(() => {
    return state.cards
      .filter((c) => !c.is_archived)
      .map((card) => {
        const invoiceCents = state.cardInstallments
          .filter(
            (inst) =>
              inst.card_id === card.id && inst.billing_month === currentMonth
          )
          .reduce((sum, inst) => sum + inst.amount_cents, 0);

        const bestDayInfo = getBestPurchaseDay(card.closing_day, todayISO);
        const usagePct =
          card.credit_limit_cents > 0
            ? Math.min(
                100,
                Math.round((invoiceCents / card.credit_limit_cents) * 100)
              )
            : 0;

        return {
          card,
          invoiceCents,
          bestDayInfo,
          usagePct,
        };
      });
  }, [currentMonth, state.cardInstallments, state.cards, todayISO]);

  // Top 2 priority goals
  const priorityGoals = useMemo<Goal[]>(() => {
    return [...state.goals]
      .filter((g) => !g.is_completed)
      .sort((a, b) => {
        const prioDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        if (prioDiff !== 0) return prioDiff;
        const pctA = a.target_cents > 0 ? a.current_cents / a.target_cents : 0;
        const pctB = b.target_cents > 0 ? b.current_cents / b.target_cents : 0;
        return pctB - pctA;
      })
      .slice(0, 2);
  }, [state.goals]);

  // Flame & mascot smart tip
  const flame = useMemo(
    () => getFlameStage(state.streak.current_months),
    [state.streak.current_months]
  );

  const unlabeledCount = useMemo(
    () => state.transactions.filter((tx) => !tx.is_labeled).length,
    [state.transactions]
  );

  const mascotTip = useMemo(() => {
    if (unlabeledCount > 0) {
      const potentialXp = unlabeledCount * 2 + 20;
      return {
        message: `Você tem ${unlabeledCount} ${
          unlabeledCount === 1
            ? "transação sem legenda"
            : "transações sem legenda"
        } no Extrato! Legende agora para ganhar até +${potentialXp} XP e abrir o baú.`,
        ctaHref: "/extrato",
        ctaLabel: "Ir legendar",
      };
    }

    const spendByCategory = new Map<string, number>();
    for (const tx of currentMonthTxs) {
      if (tx.type !== "expense" || !tx.category_id) continue;
      spendByCategory.set(
        tx.category_id,
        (spendByCategory.get(tx.category_id) ?? 0) + tx.amount_cents
      );
    }

    let topCatId: string | null = null;
    let topCatCents = 0;
    for (const [catId, amount] of spendByCategory.entries()) {
      if (amount > topCatCents) {
        topCatCents = amount;
        topCatId = catId;
      }
    }

    if (topCatId && topCatCents > 0) {
      const category = state.categories.find((c) => c.id === topCatId);
      if (category) {
        return {
          message: `Seu maior gasto em ${formatMonthLabel(
            currentMonth,
            true
          )} foi em ${category.name} (${formatBRL(topCatCents, {
            hide,
          })}). Ajuste seus envelopes para proteger o HP do mês!`,
          ctaHref: "/plano",
          ctaLabel: "Ver Plano",
        };
      }
    }

    if (state.streak.current_months > 0) {
      return {
        message: `Mandou bem! Seu foguinho está em ${
          state.streak.current_months
        } ${state.streak.current_months === 1 ? "mês" : "meses"} (${
          flame.label
        }). Continue separando o valor das metas para manter a chama acesa!`,
        ctaHref: "/metas",
        ctaLabel: "Ver Metas",
      };
    }

    return {
      message:
        "Sua Base está pronta! Registre seus gastos ou conecte seu banco para acompanhar o HP do mês e subir de nível.",
      ctaHref: "/bancos",
      ctaLabel: "Conectar Banco",
    };
  }, [
    currentMonth,
    currentMonthTxs,
    flame.label,
    hide,
    state.categories,
    state.streak.current_months,
    unlabeledCount,
  ]);

  // Widget organizer actions (immutable updates)
  function handleMoveWidget(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= activeWidgets.length) return;
    playSfx("click");
    const next = [...activeWidgets];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    void updateLayout({ widgets: next });
  }

  function handleHideWidget(key: WidgetKey) {
    if (activeWidgets.length <= 1) return;
    playSfx("click");
    const next = activeWidgets.filter((item) => item !== key);
    void updateLayout({ widgets: next });
  }

  function handleShowWidget(key: WidgetKey) {
    if (activeWidgets.includes(key)) return;
    playSfx("click");
    void updateLayout({ widgets: [...activeWidgets, key] });
  }

  function handleResetWidgets() {
    playSfx("click");
    void updateLayout({ widgets: [...DEFAULT_WIDGET_ORDER] });
  }

  async function handleToggleBill(billId: string, amountCents: number) {
    setTogglingBillId(billId);
    try {
      await toggleBillPayment(billId, currentMonth, amountCents);
    } finally {
      setTogglingBillId(null);
    }
  }

  async function handleLoadSampleData() {
    setSeedingSample(true);
    try {
      await loadSampleData();
    } finally {
      setSeedingSample(false);
    }
  }

  async function handleAutoCategorize() {
    setAutoCategorizing(true);
    try {
      await autoCategorizeExistingTransactions();
    } finally {
      setAutoCategorizing(false);
    }
  }

  // Loading state
  if (loading) {
    return (
      <div className="space-y-4">
        <PixelCard variant="hero" padding="lg">
          <div className="flex items-center gap-3">
            <PixelIcon name="chest" size={24} />
            <div className="space-y-1.5 flex-1 min-w-0">
              <div
                className="h-4 w-36 opacity-40"
                style={{ backgroundColor: "var(--fin-border)" }}
              />
              <div
                className="h-7 w-48 opacity-30"
                style={{ backgroundColor: "var(--fin-border)" }}
              />
            </div>
          </div>
        </PixelCard>
        <PixelCard padding="md">
          <p
            className="text-xs font-bold text-center py-4"
            style={{ color: "var(--fin-text-muted)" }}
          >
            Carregando sua Base financeira...
          </p>
        </PixelCard>
      </div>
    );
  }

  // Fresh Supabase onboarding state (0 accounts AND 0 transactions)
  const isFreshAccount =
    fullState.accounts.length === 0 && fullState.transactions.length === 0;

  if (isFreshAccount) {
    return (
      <div className="space-y-4">
        <PixelCard variant="hero" padding="lg" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <PixelBadge variant="warning" icon="sparkle">
              NOVA JORNADA
            </PixelBadge>
            <PixelBadge variant="default" icon="trophy">
              Nv.{state.profile.level} {state.profile.title}
            </PixelBadge>
          </div>

          <PixelMascot
            mascot={tokens.mascot}
            size={68}
            speech={`Olá, ${state.profile.display_name}! Sua Base está novinha em folha. Escolha uma das 3 missões iniciais abaixo para ativar seu Tesouro!`}
          />
        </PixelCard>

        <div className="space-y-3">
          <h1
            className="font-pixel-heading text-base font-bold uppercase tracking-wide flex items-center gap-2"
            style={{ color: "var(--fin-text)" }}
          >
            <PixelIcon name="scroll" size={18} />
            <span>3 Missões Iniciais</span>
          </h1>

          {/* Quest 1: Conectar Banco */}
          <Link href="/bancos" className="block">
            <PixelCard interactive padding="md">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-11 h-11 shrink-0 flex items-center justify-center"
                    style={{
                      backgroundColor: "var(--fin-primary)",
                      color: "var(--fin-primary-text)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <PixelIcon name="bank" size={20} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-sm">
                        1. Conectar Banco
                      </span>
                      <PixelBadge variant="accent">Open Finance / OFX</PixelBadge>
                    </div>
                    <p
                      className="text-xs mt-0.5"
                      style={{ color: "var(--fin-text-muted)" }}
                    >
                      Sincronize contas ou importe extrato bancário em segundos.
                    </p>
                  </div>
                </div>
                <PixelIcon
                  name="chevron-right"
                  size={16}
                  className="shrink-0"
                />
              </div>
            </PixelCard>
          </Link>

          {/* Quest 2: Criar Primeiro Cartão */}
          <Link href="/cartoes" className="block">
            <PixelCard interactive padding="md">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-11 h-11 shrink-0 flex items-center justify-center"
                    style={{
                      backgroundColor: "var(--fin-secondary)",
                      color: "var(--fin-secondary-text)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <PixelIcon name="card" size={20} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-sm">
                        2. Criar Primeiro Cartão
                      </span>
                      <PixelBadge variant="default">Parcelas & Faturas</PixelBadge>
                    </div>
                    <p
                      className="text-xs mt-0.5"
                      style={{ color: "var(--fin-text-muted)" }}
                    >
                      Descubra o melhor dia de compra e projete faturas futuras.
                    </p>
                  </div>
                </div>
                <PixelIcon
                  name="chevron-right"
                  size={16}
                  className="shrink-0"
                />
              </div>
            </PixelCard>
          </Link>

          {/* Quest 3: Popular Dados de Exemplo */}
          <PixelCard variant="alt" padding="md" className="space-y-3">
            <div className="flex items-start gap-3">
              <div
                className="w-11 h-11 shrink-0 flex items-center justify-center"
                style={{
                  backgroundColor: "var(--fin-accent)",
                  color: "#FFFFFF",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon name="chest" size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-bold text-sm">
                    3. Popular Dados de Exemplo
                  </span>
                  <PixelBadge variant="warning">Teste Rápido</PixelBadge>
                </div>
                <p
                  className="text-xs mt-0.5"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  Carregue contas, cartões, metas e transações reais de teste
                  para explorar o FINANCEE imediatamente.
                </p>
              </div>
            </div>
            <PixelButton
              variant="primary"
              fullWidth
              icon="sparkle"
              loading={seedingSample}
              onClick={() => void handleLoadSampleData()}
            >
              Popular Dados de Exemplo
            </PixelButton>
          </PixelCard>

          <PixelButton
            variant="secondary"
            fullWidth
            icon="plus"
            onClick={() => setQuickAddOpen(true)}
          >
            Ou fazer meu primeiro lançamento manual
          </PixelButton>
        </div>

        <QuickAddModal
          open={quickAddOpen}
          onClose={() => setQuickAddOpen(false)}
        />
      </div>
    );
  }

  function renderWidget(widgetKey: WidgetKey) {
    switch (widgetKey) {
      case "treasury": {
        const isPositiveVar = monthNetVariationCents >= 0;
        const instKeys = Object.keys(accountsByInstitution).sort();
        const paydayLabel = nextPaydayInfo
          ? nextPaydayInfo.daysUntil === 0
            ? `${nextPaydayInfo.name} hoje!`
            : nextPaydayInfo.daysUntil === 1
              ? `${nextPaydayInfo.name} amanhã`
              : `${nextPaydayInfo.name} em ${nextPaydayInfo.daysUntil} dias`
          : "Configure sua renda";

        return (
          <PixelCard key="treasury" variant="hero" padding="md" className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <PixelIcon name="chest" size={16} />
                  <span className="text-[11px] font-bold uppercase tracking-wider">
                    {copy.netWorthLabel}
                  </span>
                </div>
                <p
                  className="font-pixel-heading font-bold tabular-nums mt-1 break-words"
                  style={{
                    color: "var(--fin-text)",
                    fontSize:
                      tokens.headingFont === "Press Start 2P"
                        ? "clamp(14px, 4.3vw, 22px)"
                        : "clamp(22px, 6vw, 30px)",
                  }}
                >
                  {formatBRL(totalBalanceCents, { hide })}
                </p>
              </div>

              <div className="flex flex-col items-end gap-1 shrink-0">
                <PixelBadge
                  variant={isPositiveVar ? "income" : "expense"}
                  icon={isPositiveVar ? "sparkle" : "alert"}
                >
                  {formatBRL(monthNetVariationCents, { hide, showSign: true })}
                </PixelBadge>
                <span
                  className="text-[10px] font-bold"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  {activeAccounts.length}{" "}
                  {activeAccounts.length === 1 ? "conta" : "contas"} •{" "}
                  {formatMonthLabel(currentMonth, true)}
                </span>
              </div>
            </div>

            {/* 2 Side-by-Side Balance Mini-Tiles: Free Cash vs Saved */}
            <div className="grid grid-cols-2 gap-2">
              <div
                className="p-2.5 min-w-0"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--fin-surface) 88%, transparent)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <div className="flex items-center gap-1.5">
                  <PixelIcon
                    name="wallet"
                    size={13}
                    color="var(--fin-income-color)"
                  />
                  <span
                    className="text-[10px] font-bold uppercase tracking-wide truncate"
                    style={{ color: "var(--fin-text-muted)" }}
                  >
                    {copy.freeCashLabel}
                  </span>
                </div>
                <p className="text-sm font-bold tabular-nums mt-1 truncate">
                  {formatBRL(freeCashBalanceCents, { hide })}
                </p>
              </div>

              <div
                className="p-2.5 min-w-0"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--fin-surface) 88%, transparent)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <div className="flex items-center gap-1.5">
                  <PixelIcon
                    name="gem"
                    size={13}
                    color="var(--fin-accent)"
                  />
                  <span
                    className="text-[10px] font-bold uppercase tracking-wide truncate"
                    style={{ color: "var(--fin-text-muted)" }}
                  >
                    {copy.savedMoneyLabel}
                  </span>
                </div>
                <p className="text-sm font-bold tabular-nums mt-1 truncate">
                  {formatBRL(savedMoneyBalanceCents, { hide })}
                </p>
              </div>
            </div>

            {/* Compact Info Strip: Safe Daily Spend + Next Payday Countdown */}
            <div
              className="px-2.5 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[11px] font-bold"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--fin-surface) 84%, transparent)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <PixelIcon
                  name="coin"
                  size={13}
                  color={
                    safeDailySpend.safeDailyCents > 0
                      ? "var(--fin-income-color)"
                      : "var(--fin-expense-color)"
                  }
                  className="shrink-0"
                />
                <span className="truncate tabular-nums">
                  {safeDailySpend.safeDailyCents > 0
                    ? `Pode gastar até ${formatBRL(
                        safeDailySpend.safeDailyCents,
                        { hide }
                      )}/dia`
                    : "Orçamento diário zerado"}
                </span>
              </div>

              <Link
                href="/plano"
                onClick={() => playSfx("click")}
                className="flex items-center gap-1.5 min-w-0 hover:underline"
                style={{ color: "var(--fin-text-muted)" }}
              >
                <PixelIcon name="calendar" size={13} className="shrink-0" />
                <span className="truncate">{paydayLabel}</span>
              </Link>
            </div>

            {/* Institution breakdown */}
            {Object.keys(accountsByInstitution).length > 0 && (
              <div className="space-y-2 text-xs">
                {instKeys.map((instKey) => {
                  const inst = accountsByInstitution[instKey];
                  const isPositive = inst.totalCents >= 0;
                  return (
                    <div key={instKey} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <PixelIcon name="bank" size={12} color={instKey === "Manual" ? "#22C55E" : instKey === "Nubank" ? "#8B5CF6" : "#F97316"} />
                        <span className="font-bold truncate">
                          {inst.institution_name}
                        </span>
                      </div>
                      <div>
                        <PixelBadge variant={isPositive ? "income" : "expense"}>
                          {formatBRL(inst.totalCents)}
                        </PixelBadge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div
              className="p-2"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--fin-surface) 84%, transparent)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <PixelStepLineChart
                data={balanceSeries}
                height={150}
                valueLabel="Tesouro"
                formatValue={(val) =>
                  formatBRL(Math.round(val * 100), { hide })
                }
                emptyMessage="Adicione contas ou movimentações para ver a evolução."
              />
            </div>

            {/* 2 Big Rectangular Action Buttons (Ref 1 inspired) */}
            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <PixelButton
                variant="primary"
                size="md"
                icon="sparkle"
                fullWidth
                onClick={() => setQuickAddOpen(true)}
                className="min-h-[48px]"
              >
                + Lançar
              </PixelButton>

              <Link
                href="/bancos"
                onClick={() => playSfx("click")}
                className="inline-flex items-center justify-center gap-2 font-bold text-sm min-h-[48px] px-3 py-2.5 pixel-press text-center"
                style={{
                  backgroundColor: "var(--fin-secondary)",
                  color: "var(--fin-secondary-text)",
                  borderWidth: "var(--fin-border-width, 3px)",
                  borderStyle: "solid",
                  borderColor: "var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                  boxShadow: "var(--fin-shadow)",
                }}
              >
                <PixelIcon name="bank" size={18} className="shrink-0" />
                <span className="truncate">Conectar Banco</span>
              </Link>
            </div>
          </PixelCard>
        );
      }

      case "spending_profile": {
        const topCategories = spendingProfile.byCategory.slice(0, 6);
        const chartData: PixelChartPoint[] = topCategories.map((cat) => ({
          label: cat.name.length > 8 ? `${cat.name.slice(0, 7)}.` : cat.name,
          value: Math.round(cat.totalCents / 100),
          color: cat.color,
          meta: `${cat.name} • ${cat.percentage}% (${cat.count} ${
            cat.count === 1 ? "lançamento" : "lançamentos"
          })`,
        }));

        const { archetype } = spendingProfile;
        const alertVariant =
          archetype.alertLevel === "high"
            ? "expense"
            : archetype.alertLevel === "watch"
              ? "warning"
              : "income";
        const alertLabel =
          archetype.alertLevel === "high"
            ? "Alerta"
            : archetype.alertLevel === "watch"
              ? "Atenção"
              : "Equilibrado";
        const alertIcon: PixelIconName =
          archetype.alertLevel === "high"
            ? "alert"
            : archetype.alertLevel === "watch"
              ? "flame"
              : "shield";
        const bannerBg =
          archetype.alertLevel === "high"
            ? "color-mix(in srgb, var(--fin-expense-color) 12%, var(--fin-surface))"
            : archetype.alertLevel === "watch"
              ? "color-mix(in srgb, var(--fin-secondary) 28%, var(--fin-surface))"
              : "color-mix(in srgb, var(--fin-income-color) 12%, var(--fin-surface))";

        return (
          <PixelCard key="spending_profile" padding="md" className="space-y-3.5">
            {/* Header + period pills */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <PixelIcon name="chart" size={17} />
                  <h2 className="font-pixel-heading text-sm font-bold uppercase truncate">
                    Controle de Gastos
                  </h2>
                </div>
                <PixelBadge variant="accent" className="shrink-0">
                  {spendingWindow}M
                </PixelBadge>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {SPENDING_WINDOW_OPTIONS.map((opt) => {
                  const isActive = spendingWindow === opt.value;
                  return (
                    <button
                      key={`pill-${opt.value}`}
                      type="button"
                      onClick={() => {
                        playSfx("click");
                        setSpendingWindow(opt.value);
                      }}
                      className="min-h-[36px] px-2 text-xs font-bold cursor-pointer pixel-press text-center truncate"
                      style={{
                        backgroundColor: isActive
                          ? "var(--fin-primary)"
                          : "var(--fin-surface-alt)",
                        color: isActive
                          ? "var(--fin-primary-text)"
                          : "var(--fin-text)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                        boxShadow: isActive
                          ? "2px 2px 0px var(--fin-border)"
                          : "none",
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Perfil de Gasto Automático Banner */}
            <div
              className="p-3 space-y-2.5"
              style={{
                backgroundColor: bannerBg,
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className="w-9 h-9 shrink-0 flex items-center justify-center"
                    style={{
                      backgroundColor: "var(--fin-surface)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <PixelIcon name={alertIcon} size={18} />
                  </div>
                  <div className="min-w-0">
                    <span
                      className="block text-[10px] font-bold uppercase tracking-wide"
                      style={{ color: "var(--fin-text-muted)" }}
                    >
                      Perfil de Gasto Automático
                    </span>
                    <p className="text-sm font-bold leading-snug break-words">
                      <span aria-hidden="true" className="mr-1">
                        {archetype.badge}
                      </span>
                      {archetype.title}
                    </p>
                  </div>
                </div>
                <PixelBadge variant={alertVariant} className="shrink-0">
                  {alertLabel}
                </PixelBadge>
              </div>

              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--fin-text-muted)" }}
              >
                {archetype.summary}
              </p>

              <div className="grid grid-cols-2 gap-2">
                <div
                  className="p-2"
                  style={{
                    backgroundColor: "var(--fin-surface)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <span
                    className="block text-[10px] font-bold uppercase"
                    style={{ color: "var(--fin-text-muted)" }}
                  >
                    Total no período
                  </span>
                  <span
                    className="text-sm font-bold tabular-nums"
                    style={{ color: "var(--fin-expense-color)" }}
                  >
                    {formatBRL(spendingProfile.totalExpenseCents, { hide })}
                  </span>
                </div>
                <div
                  className="p-2"
                  style={{
                    backgroundColor: "var(--fin-surface)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <span
                    className="block text-[10px] font-bold uppercase"
                    style={{ color: "var(--fin-text-muted)" }}
                  >
                    Média mensal
                  </span>
                  <span className="text-sm font-bold tabular-nums">
                    {formatBRL(spendingProfile.monthlyAverageExpenseCents, {
                      hide,
                    })}
                  </span>
                </div>
              </div>
            </div>

            {/* PixelBarChart - Top 6 Categories */}
            <div
              className="p-2"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <PixelBarChart
                data={chartData}
                height={168}
                valueLabel="Gasto"
                formatValue={(val) =>
                  formatBRL(Math.round(val * 100), { hide })
                }
                emptyMessage="Nenhuma despesa registrada neste período."
              />
            </div>

            {/* Tipos de Gasto Breakdown */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide">
                  Tipos de Gasto
                </span>
                <span
                  className="text-[11px] font-semibold tabular-nums"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  {spendingProfile.transactionCount}{" "}
                  {spendingProfile.transactionCount === 1
                    ? "lançamento"
                    : "lançamentos"}
                </span>
              </div>

              {topCategories.length === 0 ? (
                <p
                  className="text-xs py-1"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  Lance ou importe suas despesas para ver o raio-x por categoria.
                </p>
              ) : (
                <div className="space-y-2">
                  {topCategories.map((cat) => (
                    <div
                      key={cat.categoryId ?? "__uncategorized__"}
                      className="p-2.5 space-y-1.5"
                      style={{
                        backgroundColor: "var(--fin-surface-alt)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-8 h-8 shrink-0 flex items-center justify-center"
                            style={{
                              backgroundColor: cat.color,
                              border: "2px solid var(--fin-border)",
                              borderRadius: "var(--fin-border-radius)",
                            }}
                          >
                            <PixelIcon
                              name={cat.icon}
                              size={15}
                              color="#FFFFFF"
                            />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">
                              {cat.name}
                            </p>
                            <p
                              className="text-[11px] font-semibold"
                              style={{ color: "var(--fin-text-muted)" }}
                            >
                              {cat.count}{" "}
                              {cat.count === 1 ? "lançamento" : "lançamentos"}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0 tabular-nums">
                          <p className="text-xs font-bold">
                            {formatBRL(cat.totalCents, { hide })}
                          </p>
                          <p
                            className="text-[11px] font-bold"
                            style={{ color: "var(--fin-text-muted)" }}
                          >
                            {cat.percentage}%
                          </p>
                        </div>
                      </div>

                      <div
                        className="h-2 w-full overflow-hidden"
                        style={{
                          backgroundColor: "var(--fin-surface)",
                          border: "1.5px solid var(--fin-border)",
                        }}
                      >
                        <div
                          className="h-full"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(cat.percentage > 0 ? 4 : 0, cat.percentage)
                            )}%`,
                            backgroundColor: cat.color,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 1-tap Auto-Categorizar CTA when uncategorized > 0 */}
            {spendingProfile.uncategorizedCount > 0 ? (
              <div
                className="p-2.5 space-y-2"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--fin-accent) 12%, var(--fin-surface))",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <div className="flex items-center gap-2 text-xs font-bold">
                  <PixelIcon name="sparkle" size={15} color="var(--fin-accent)" />
                  <span>
                    {spendingProfile.uncategorizedCount}{" "}
                    {spendingProfile.uncategorizedCount === 1
                      ? "gasto sem categoria"
                      : "gastos sem categoria"}{" "}
                    no período
                  </span>
                </div>
                <PixelButton
                  variant="primary"
                  size="sm"
                  icon="sparkle"
                  fullWidth
                  loading={autoCategorizing}
                  onClick={() => void handleAutoCategorize()}
                >
                  Auto-Categorizar ({spendingProfile.uncategorizedCount})
                </PixelButton>
              </div>
            ) : null}

            {/* Footer link to full reports */}
            <div className="pt-0.5 flex justify-end">
              <Link
                href="/relatorios"
                onClick={() => playSfx("click")}
                className="inline-flex items-center gap-1 text-xs font-bold"
                style={{ color: "var(--fin-accent)" }}
              >
                <span>Ver Relatórios completos</span>
                <PixelIcon name="chevron-right" size={14} />
              </Link>
            </div>
          </PixelCard>
        );
      }

      case "hp_month": {
        const { summary, totalIncomeCents } = monthlySummary;
        const hpColor = getHpColor(summary.hpStatus);
        const hpLabelText =
          summary.hpStatus === "critical"
            ? "Atenção Crítica!"
            : summary.hpStatus === "warning"
              ? "Em Atenção"
              : "Saudável";

        return (
          <PixelCard key="hp_month" padding="md" className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <PixelIcon name="heart" size={18} color={hpColor} />
                <h2 className="font-pixel-heading text-sm font-bold uppercase truncate">
                  {copy.monthStatusTitle}
                </h2>
              </div>
              <PixelBadge
                variant={
                  summary.hpStatus === "healthy"
                    ? "income"
                    : summary.hpStatus === "warning"
                      ? "warning"
                      : "expense"
                }
              >
                {hpLabelText}
              </PixelBadge>
            </div>

            <div className="space-y-1">
              <PixelBar
                value={summary.hpPercent}
                max={100}
                color={hpColor}
                label={copy.budgetBarLabel}
                rightLabel={`${summary.hpPercent}% livre`}
                icon="heart"
                pulse={summary.hpStatus === "critical"}
                segments={12}
              />
              <div
                className="flex items-center justify-between text-[11px] font-semibold tabular-nums"
                style={{ color: "var(--fin-text-muted)" }}
              >
                <span>Gasto: {formatBRL(monthExpenseActualCents, { hide })}</span>
                <span>Receita: {formatBRL(totalIncomeCents, { hide })}</span>
              </div>
            </div>

            <div className="space-y-1">
              <PixelBar
                value={summary.mpPercent}
                max={100}
                color="var(--fin-mp-color, #2563EB)"
                label={copy.goalsBarLabel}
                rightLabel={`${summary.mpPercent}%`}
                icon="gem"
                segments={12}
              />
              <div
                className="flex items-center justify-between text-[11px] font-semibold tabular-nums"
                style={{ color: "var(--fin-text-muted)" }}
              >
                <span>Guardado: {formatBRL(actualSavedMonthCents, { hide })}</span>
                <span>Meta: {formatBRL(totalSeparateTargetCents, { hide })}</span>
              </div>
            </div>
          </PixelCard>
        );
      }

      case "streak": {
        return (
          <PixelCard key="streak" variant="alt" padding="md">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-12 h-12 shrink-0 flex items-center justify-center"
                  style={{
                    backgroundColor: "var(--fin-surface)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                    boxShadow: "2px 2px 0px var(--fin-border)",
                  }}
                >
                  <PixelIcon name="flame" size={26} color={flame.color} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-pixel-heading text-lg font-bold leading-none tabular-nums">
                      {state.streak.current_months}{" "}
                      {state.streak.current_months === 1 ? "mês" : "meses"}
                    </span>
                    <PixelBadge variant="warning">{flame.label}</PixelBadge>
                  </div>
                  <div
                    className="flex items-center gap-3 mt-1 text-xs font-semibold flex-wrap"
                    style={{ color: "var(--fin-text-muted)" }}
                  >
                    <span className="inline-flex items-center gap-1">
                      <PixelIcon name="shield" size={13} />
                      <span>
                        {state.streak.shields_available}{" "}
                        {state.streak.shields_available === 1
                          ? "escudo"
                          : "escudos"}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <PixelIcon name="trophy" size={13} />
                      <span>Recorde: {state.streak.best_months}m</span>
                    </span>
                  </div>
                </div>
              </div>

              <Link
                href="/metas"
                onClick={() => playSfx("click")}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 min-h-[38px] text-xs font-bold pixel-press"
                style={{
                  backgroundColor: "var(--fin-surface)",
                  color: "var(--fin-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <span>Metas</span>
                <PixelIcon name="chevron-right" size={14} />
              </Link>
            </div>
          </PixelCard>
        );
      }

      case "separate_month": {
        const separatePct =
          totalSeparateTargetCents > 0
            ? Math.min(
                100,
                Math.round(
                  (actualSavedMonthCents / totalSeparateTargetCents) * 100
                )
              )
            : actualSavedMonthCents > 0
              ? 100
              : 0;

        return (
          <PixelCard key="separate_month" padding="md" className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <PixelIcon
                    name="gem"
                    size={16}
                    color="var(--fin-accent, #7C3AED)"
                  />
                  <h2 className="font-pixel-heading text-sm font-bold uppercase truncate">
                    Separar este mês
                  </h2>
                </div>
                <p
                  className="text-xs mt-0.5"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  {activeSavingsGoals.length}{" "}
                  {activeSavingsGoals.length === 1 ? "meta" : "metas"} +{" "}
                  {state.investmentPlans.filter((p) => p.is_active).length}{" "}
                  {state.investmentPlans.filter((p) => p.is_active).length === 1
                    ? "plano"
                    : "planos"}
                </p>
              </div>
              <PixelBadge
                variant={separateRemainingCents === 0 ? "income" : "accent"}
              >
                {separateRemainingCents === 0
                  ? "Completo!"
                  : `Falta ${formatBRL(separateRemainingCents, { hide })}`}
              </PixelBadge>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div
                className="p-2.5"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <span
                  className="block text-[10px] font-bold uppercase"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  Já separado
                </span>
                <span
                  className="font-bold text-sm tabular-nums"
                  style={{ color: "var(--fin-income-color)" }}
                >
                  {formatBRL(actualSavedMonthCents, { hide })}
                </span>
              </div>
              <div
                className="p-2.5"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <span
                  className="block text-[10px] font-bold uppercase"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  Meta mensal
                </span>
                <span className="font-bold text-sm tabular-nums">
                  {formatBRL(totalSeparateTargetCents, { hide })}
                </span>
              </div>
            </div>

            <PixelBar
              value={separatePct}
              max={100}
              color="var(--fin-accent, #7C3AED)"
              label="Progresso de separação"
              rightLabel={`${separatePct}%`}
              segments={10}
            />

            <Link
              href="/metas"
              onClick={() => playSfx("click")}
              className="w-full inline-flex items-center justify-center gap-2 font-bold text-xs min-h-[44px] px-4 py-2 pixel-press"
              style={{
                backgroundColor: "var(--fin-primary)",
                color: "var(--fin-primary-text)",
                borderWidth: "var(--fin-border-width, 3px)",
                borderStyle: "solid",
                borderColor: "var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
                boxShadow: "var(--fin-shadow)",
              }}
            >
              <PixelIcon name="target" size={16} />
              <span>Separar agora</span>
            </Link>
          </PixelCard>
        );
      }

      case "upcoming_bills": {
        return (
          <PixelCard key="upcoming_bills" padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <PixelIcon name="calendar" size={17} />
                <h2 className="font-pixel-heading text-sm font-bold uppercase truncate">
                  Próximas Contas Fixas
                </h2>
              </div>
              <Link
                href="/plano"
                className="text-xs font-bold inline-flex items-center gap-0.5 shrink-0"
                style={{ color: "var(--fin-accent)" }}
              >
                <span>Ver todas</span>
                <PixelIcon name="chevron-right" size={13} />
              </Link>
            </div>

            {upcomingBills.length === 0 ? (
              <p
                className="text-xs py-2"
                style={{ color: "var(--fin-text-muted)" }}
              >
                Nenhuma conta fixa cadastrada. Adicione suas contas na aba
                Plano.
              </p>
            ) : (
              <div className="space-y-2">
                {upcomingBills.map(({ bill, isPaid }) => (
                  <div
                    key={bill.id}
                    className="flex items-center justify-between gap-2 p-2.5"
                    style={{
                      backgroundColor: isPaid
                        ? "color-mix(in srgb, var(--fin-income-color) 10%, var(--fin-surface))"
                        : "var(--fin-surface-alt)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-sm font-bold truncate"
                        style={{
                          textDecoration: isPaid ? "line-through" : "none",
                          opacity: isPaid ? 0.75 : 1,
                        }}
                      >
                        {bill.name}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        <span
                          className="text-[11px] font-semibold"
                          style={{ color: "var(--fin-text-muted)" }}
                        >
                          Dia {String(bill.due_day).padStart(2, "0")}
                        </span>
                        <span className="text-xs font-bold tabular-nums">
                          {formatBRL(bill.amount_cents, { hide })}
                        </span>
                        <PixelBadge variant={isPaid ? "income" : "warning"}>
                          {isPaid ? "Paga" : "Pendente"}
                        </PixelBadge>
                      </div>
                    </div>

                    <PixelButton
                      size="sm"
                      variant={isPaid ? "secondary" : "primary"}
                      icon={isPaid ? "check" : "coin"}
                      loading={togglingBillId === bill.id}
                      onClick={() =>
                        void handleToggleBill(bill.id, bill.amount_cents)
                      }
                      className="shrink-0"
                    >
                      {isPaid ? "Pago" : "+5 XP"}
                    </PixelButton>
                  </div>
                ))}
              </div>
            )}
          </PixelCard>
        );
      }

      case "cards_summary": {
        return (
          <PixelCard key="cards_summary" padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <PixelIcon name="card" size={17} />
                <h2 className="font-pixel-heading text-sm font-bold uppercase truncate">
                  Resumo dos Cartões
                </h2>
              </div>
              <Link
                href="/cartoes"
                className="text-xs font-bold inline-flex items-center gap-0.5 shrink-0"
                style={{ color: "var(--fin-accent)" }}
              >
                <span>Cartões</span>
                <PixelIcon name="chevron-right" size={13} />
              </Link>
            </div>

            {cardsSummary.length === 0 ? (
              <div className="space-y-2">
                <p
                  className="text-xs"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  Nenhum cartão cadastrado ainda.
                </p>
                <Link
                  href="/cartoes"
                  className="inline-flex items-center gap-1.5 text-xs font-bold underline"
                  style={{ color: "var(--fin-accent)" }}
                >
                  <PixelIcon name="plus" size={13} />
                  <span>Adicionar primeiro cartão</span>
                </Link>
              </div>
            ) : (
              <div className="space-y-2.5">
                {cardsSummary.map(
                  ({ card, invoiceCents, bestDayInfo, usagePct }) => (
                    <Link
                      key={card.id}
                      href="/cartoes"
                      onClick={() => playSfx("click")}
                      className="block p-3 space-y-2 pixel-press"
                      style={{
                        backgroundColor: "var(--fin-surface-alt)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-9 h-9 shrink-0 flex items-center justify-center text-white"
                            style={{
                              backgroundColor: card.color || "#8B5CF6",
                              border: "2px solid var(--fin-border)",
                              borderRadius: "var(--fin-border-radius)",
                            }}
                          >
                            <PixelIcon name="card" size={16} color="#FFFFFF" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold truncate">
                              {card.name}
                            </p>
                            <p
                              className="text-[11px] font-semibold truncate"
                              style={{ color: "var(--fin-text-muted)" }}
                            >
                              {card.bank_name} •••• {card.last_four}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-sm font-bold tabular-nums">
                            {formatBRL(invoiceCents, { hide })}
                          </p>
                          <PixelBadge
                            variant={
                              bestDayInfo.isBestDayToday ? "income" : "default"
                            }
                            className="mt-0.5"
                          >
                            {bestDayInfo.isBestDayToday
                              ? "Melhor dia hoje!"
                              : bestDayInfo.daysUntilClosing === 1
                                ? "Fecha amanhã"
                                : `Fecha em ${bestDayInfo.daysUntilClosing}d`}
                          </PixelBadge>
                        </div>
                      </div>

                      <PixelBar
                        value={usagePct}
                        max={100}
                        color={
                          usagePct >= 85
                            ? "var(--fin-expense-color, #B91C1C)"
                            : card.color || "var(--fin-primary)"
                        }
                        height={12}
                        segments={10}
                      />
                    </Link>
                  )
                )}
              </div>
            )}
          </PixelCard>
        );
      }

      case "active_goals": {
        return (
          <PixelCard key="active_goals" padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <PixelIcon name="target" size={17} />
                <h2 className="font-pixel-heading text-sm font-bold uppercase truncate">
                  Metas Prioritárias
                </h2>
              </div>
              <Link
                href="/metas"
                className="text-xs font-bold inline-flex items-center gap-0.5 shrink-0"
                style={{ color: "var(--fin-accent)" }}
              >
                <span>Ver todas</span>
                <PixelIcon name="chevron-right" size={13} />
              </Link>
            </div>

            {priorityGoals.length === 0 ? (
              <p
                className="text-xs py-1"
                style={{ color: "var(--fin-text-muted)" }}
              >
                Sem metas ativas. Crie sua próxima missão na aba Metas!
              </p>
            ) : (
              <div className="space-y-2.5">
                {priorityGoals.map((goal) => {
                  const plan = calculateGoalPlan({
                    targetCents: goal.target_cents,
                    currentCents: goal.current_cents,
                    deadlineISO: goal.deadline,
                    monthlyYieldRate: goal.monthly_yield_rate,
                    todayISO,
                  });
                  const isBoss = goal.kind === "debt_boss";

                  return (
                    <Link
                      key={goal.id}
                      href="/metas"
                      onClick={() => playSfx("click")}
                      className="block p-3 space-y-2 pixel-press"
                      style={{
                        backgroundColor: "var(--fin-surface-alt)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-9 h-9 shrink-0 flex items-center justify-center"
                            style={{
                              backgroundColor: goal.color || "#F59E0B",
                              border: "2px solid var(--fin-border)",
                              borderRadius: "var(--fin-border-radius)",
                            }}
                          >
                            <PixelIcon
                              name={goal.sprite || (isBoss ? "dragon" : "target")}
                              size={18}
                              color="#FFFFFF"
                            />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold truncate">
                              {goal.name}
                            </p>
                            <p
                              className="text-[11px] font-semibold tabular-nums"
                              style={{ color: "var(--fin-text-muted)" }}
                            >
                              Meta mensal:{" "}
                              {formatBRL(plan.compoundMonthlyCents, { hide })}
                            </p>
                          </div>
                        </div>

                        <PixelBadge variant={isBoss ? "expense" : "accent"}>
                          {isBoss
                            ? copy.debtBadge
                            : getPriorityLabel(goal.priority)}
                        </PixelBadge>
                      </div>

                      <PixelBar
                        value={plan.progressPercent}
                        max={100}
                        color={
                          isBoss
                            ? "var(--fin-expense-color, #B91C1C)"
                            : goal.color || "var(--fin-primary)"
                        }
                        label={`${formatBRL(goal.current_cents, {
                          hide,
                        })} / ${formatBRL(goal.target_cents, { hide })}`}
                        rightLabel={`${plan.progressPercent}%`}
                        segments={10}
                      />
                    </Link>
                  );
                })}
              </div>
            )}
          </PixelCard>
        );
      }

      case "mascot_tip": {
        return (
          <PixelCard key="mascot_tip" variant="alt" padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <PixelIcon name="sparkle" size={16} />
                <h2 className="font-pixel-heading text-sm font-bold uppercase">
                  Dica do Mascote
                </h2>
              </div>
              <PixelBadge variant="default">Assistente RPG</PixelBadge>
            </div>

            <PixelMascot
              mascot={tokens.mascot}
              size={58}
              speech={mascotTip.message}
            />

            <div className="flex justify-end">
              <Link
                href={mascotTip.ctaHref}
                onClick={() => playSfx("click")}
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-bold pixel-press"
                style={{
                  backgroundColor: "var(--fin-surface)",
                  color: "var(--fin-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                  boxShadow: "2px 2px 0px var(--fin-border)",
                }}
              >
                <span>{mascotTip.ctaLabel}</span>
                <PixelIcon name="chevron-right" size={14} />
              </Link>
            </div>
          </PixelCard>
        );
      }

      default:
        return null;
    }
  }

  return (
    <div className="space-y-4">
      {/* Compact Base Header + Organizar Blocos */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1
            className="font-pixel-heading font-bold leading-tight truncate"
            style={{
              color: "var(--fin-text)",
              fontSize: tokens.headingFont === "Press Start 2P" ? "13px" : "18px",
            }}
          >
            {copy.homeHeader} • {formatMonthLabel(currentMonth, true)}
          </h1>
          <p
            className="text-xs font-medium truncate"
            style={{ color: "var(--fin-text-muted)" }}
          >
            Olá, {state.profile.display_name}!
          </p>
        </div>

        <PixelButton
          size="sm"
          variant="secondary"
          icon="sliders"
          onClick={() => setOrganizerOpen(true)}
          className="shrink-0"
        >
          Organizar Blocos
        </PixelButton>
      </div>

      {/* User-ordered Widgets */}
      <BankFilterBar />
      <div className="space-y-4">{activeWidgets.map(renderWidget)}</div>

      {/* Quick Add Modal */}
      <QuickAddModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
      />

      {/* Organizar Blocos Modal */}
      <PixelModal
        open={organizerOpen}
        onClose={() => setOrganizerOpen(false)}
        title="Organizar Blocos"
        subtitle="Reordene ou oculte blocos da sua Base"
        icon="sliders"
        footer={
          <div className="flex items-center justify-between gap-2">
            <PixelButton
              variant="secondary"
              size="sm"
              icon="refresh"
              onClick={handleResetWidgets}
            >
              Restaurar padrão
            </PixelButton>
            <PixelButton
              variant="primary"
              size="sm"
              icon="check"
              onClick={() => setOrganizerOpen(false)}
            >
              Pronto
            </PixelButton>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <p
              className="text-xs font-bold uppercase"
              style={{ color: "var(--fin-text-muted)" }}
            >
              Blocos visíveis ({activeWidgets.length})
            </p>
            {activeWidgets.map((key, idx) => {
              const meta = WIDGET_META[key];
              return (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 p-2.5"
                  style={{
                    backgroundColor: "var(--fin-surface-alt)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-8 h-8 shrink-0 flex items-center justify-center"
                      style={{
                        backgroundColor: "var(--fin-surface)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <PixelIcon name={meta.icon} size={16} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{meta.label}</p>
                      <p
                        className="text-[11px] truncate"
                        style={{ color: "var(--fin-text-muted)" }}
                      >
                        {meta.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveWidget(idx, -1)}
                      aria-label={`Mover ${meta.label} para cima`}
                      className="w-8 h-8 flex items-center justify-center cursor-pointer disabled:opacity-35"
                      style={{
                        backgroundColor: "var(--fin-surface)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <span className="-rotate-90 inline-flex">
                        <PixelIcon name="chevron-right" size={14} />
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={idx === activeWidgets.length - 1}
                      onClick={() => handleMoveWidget(idx, 1)}
                      aria-label={`Mover ${meta.label} para baixo`}
                      className="w-8 h-8 flex items-center justify-center cursor-pointer disabled:opacity-35"
                      style={{
                        backgroundColor: "var(--fin-surface)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <span className="rotate-90 inline-flex">
                        <PixelIcon name="chevron-right" size={14} />
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={activeWidgets.length <= 1}
                      onClick={() => handleHideWidget(key)}
                      aria-label={`Ocultar ${meta.label}`}
                      className="w-8 h-8 flex items-center justify-center cursor-pointer disabled:opacity-35"
                      style={{
                        backgroundColor: "var(--fin-surface)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <PixelIcon name="eye-off" size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {hiddenWidgets.length > 0 && (
            <div className="space-y-2">
              <p
                className="text-xs font-bold uppercase"
                style={{ color: "var(--fin-text-muted)" }}
              >
                Blocos ocultos ({hiddenWidgets.length})
              </p>
              {hiddenWidgets.map((key) => {
                const meta = WIDGET_META[key];
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-2 p-2.5 opacity-80"
                    style={{
                      backgroundColor: "var(--fin-surface)",
                      border: "2px dashed var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <PixelIcon name={meta.icon} size={16} />
                      <span className="text-xs font-bold truncate">
                        {meta.label}
                      </span>
                    </div>
                    <PixelButton
                      size="sm"
                      variant="secondary"
                      icon="eye"
                      onClick={() => handleShowWidget(key)}
                    >
                      Mostrar
                    </PixelButton>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </PixelModal>
    </div>
  );
}
