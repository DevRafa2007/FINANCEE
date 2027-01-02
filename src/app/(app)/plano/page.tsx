"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { useFinance } from "@/lib/store/FinanceContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import { getAppCopy } from "@/lib/domain/copy-mode";
import { detectSubscriptions } from "@/lib/domain/analytics-6m";
import {
  applyBudgetTemplate,
  autoMatchBillPayment,
  calculateEnvelopePotion,
  calculateMonthlyPlanSummary,
  type BudgetTemplateType,
} from "@/lib/domain/budget";
import {
  calculateCardInvoicesForMonth,
  calculateSafeDailySpend,
  detectRecurringExpensesFromHistory,
  suggestEnvelopesFromHistory,
  type RecurringSuggestion,
} from "@/lib/domain/plan-insights";
import { calculateGoalPlan } from "@/lib/domain/goals";
import { evaluateStreakTransition, getFlameStage } from "@/lib/domain/gamification";
import {
  addMonths,
  formatBRL,
  formatMonthLabel,
  getCurrentDateISO,
  getCurrentMonthKey,
  getDaysInMonth,
  parseBRLToCents,
  parseMonthKey,
} from "@/lib/domain/money";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { PixelBar } from "@/components/pixel/PixelBar";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelCard } from "@/components/pixel/PixelCard";
import { PixelBarChart, type PixelChartPoint } from "@/components/pixel/PixelCharts";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";
import { BankFilterBar } from "@/components/shell/BankFilterBar";
import { filterFinanceStateByBank } from "@/lib/domain/bank-filter";
import { PixelInput, PixelSelect } from "@/components/pixel/PixelInput";
import { PixelModal } from "@/components/pixel/PixelModal";
import type { Category } from "@/types/finance";

type PlanSubTab = "overview" | "calendar" | "projection";
type OverviewSectionKey = "incomes" | "bills" | "cards" | "investments" | "envelopes";

const WEEKDAY_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

const INVESTMENT_SPRITES: ReadonlyArray<{ value: PixelIconName; label: string }> = [
  { value: "gem", label: "Gema" },
  { value: "coin", label: "Moeda" },
  { value: "chest", label: "Baú" },
  { value: "crown", label: "Coroa" },
  { value: "chart", label: "Gráfico" },
  { value: "shield", label: "Escudo" },
];

const RITUAL_STEPS = [
  { key: "bills", title: "1. Contas Fixas", icon: "receipt" as PixelIconName, desc: "Separe primeiro o valor de aluguel, luz, internet e contas recorrentes." },
  { key: "cards", title: "2. Faturas dos Cartões", icon: "card" as PixelIconName, desc: "Reserve o valor completo das faturas dos cartões que vencem neste mês." },
  { key: "investments", title: "3. Investimentos", icon: "gem" as PixelIconName, desc: "Pague a si mesmo primeiro: transfira seus aportes programados." },
  { key: "goals", title: "4. Metas do Mês", icon: "target" as PixelIconName, desc: "Alimente suas missões e ataque chefões de dívida." },
  { key: "envelopes", title: "5. Envelopes do Mês", icon: "potion" as PixelIconName, desc: "Defina seus limites por categoria e curta o mês sem culpa." },
] as const;

interface CalendarEvent {
  id: string;
  day: number;
  kind: "income" | "bill" | "card_closing" | "card_due";
  title: string;
  amountCents?: number;
  meta?: string;
}

function getPotionColor(status: "full" | "half" | "low" | "empty"): string {
  switch (status) {
    case "full":
      return "var(--fin-income-color, #15803D)";
    case "half":
      return "var(--fin-mp-color, #2563EB)";
    case "low":
      return "#F59E0B";
    case "empty":
    default:
      return "var(--fin-expense-color, #B91C1C)";
  }
}

function getHpColor(hpStatus: "healthy" | "warning" | "critical"): string {
  if (hpStatus === "healthy") return "var(--fin-income-color, #15803D)";
  if (hpStatus === "warning") return "#F59E0B";
  return "var(--fin-hp-color, #DC2626)";
}

export default function PlanoPage() {
  const {
    state: fullState,
    bankFilter,
    addIncome,
    deleteIncome,
    addRecurringBill,
    deleteRecurringBill,
    toggleBillPayment,
    upsertBudgetEnvelope,
    addInvestmentPlan,
    deleteInvestmentPlan,
    completePaydayRitual,
    closeCurrentMonth,
    pushToast,
  } = useFinance();
  const state = useMemo(
    () => filterFinanceStateByBank(fullState, bankFilter),
    [fullState, bankFilter]
  );
  const { tokens } = useTheme();
  const copy = useMemo(
    () => getAppCopy(tokens.languageMode ?? "direct"),
    [tokens.languageMode]
  );

  const hide = state.profile.privacy_mode;
  const todayISO = getCurrentDateISO();
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthKey());
  const [activeTab, setActiveTab] = useState<PlanSubTab>("overview");
  const [selectedCalendarDay, setSelectedCalendarDay] = useState<number | null>(null);
  const [openSections, setOpenSections] = useState<Record<OverviewSectionKey, boolean>>({
    incomes: false,
    bills: true,
    cards: true,
    investments: false,
    envelopes: false,
  });

  const toggleSection = (key: OverviewSectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Modals
  const [ritualOpen, setRitualOpen] = useState(false);
  const [ritualStep, setRitualStep] = useState(0);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<BudgetTemplateType>("50_30_20");
  const [closingOpen, setClosingOpen] = useState(false);
  const [smartPlanOpen, setSmartPlanOpen] = useState(false);
  const [smartChallenge10, setSmartChallenge10] = useState(false);
  const [addedSmartBills, setAddedSmartBills] = useState<Record<string, boolean>>({});
  const [showCardItems, setShowCardItems] = useState(false);

  const [incomeModalOpen, setIncomeModalOpen] = useState(false);
  const [billModalOpen, setBillModalOpen] = useState(false);
  const [investModalOpen, setInvestModalOpen] = useState(false);
  const [envelopeModalOpen, setEnvelopeModalOpen] = useState(false);

  // Income form
  const [incomeName, setIncomeName] = useState("");
  const [incomeAmount, setIncomeAmount] = useState("");
  const [incomeDay, setIncomeDay] = useState("5");
  const [incomeRecurring, setIncomeRecurring] = useState(true);

  // Bill form
  const [billName, setBillName] = useState("");
  const [billAmount, setBillAmount] = useState("");
  const [billDay, setBillDay] = useState("10");
  const [billCategoryId, setBillCategoryId] = useState("");
  const [billKeyword, setBillKeyword] = useState("");

  // Investment form
  const [investName, setInvestName] = useState("");
  const [investAmount, setInvestAmount] = useState("");
  const [investSprite, setInvestSprite] = useState<PixelIconName>("gem");

  // Envelope form
  const [envCategoryId, setEnvCategoryId] = useState("");
  const [envLimit, setEnvLimit] = useState("");

  const [submitting, setSubmitting] = useState(false);

  const expenseCategories = useMemo(
    () => state.categories.filter((c) => c.type === "expense" || c.type === "both"),
    [state.categories]
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of state.categories) {
      map.set(c.id, c);
    }
    return map;
  }, [state.categories]);

  const cardMap = useMemo(() => {
    const map = new Map(state.cards.map((c) => [c.id, c]));
    return map;
  }, [state.cards]);

  const purchaseMap = useMemo(() => {
    const map = new Map(state.cardPurchases.map((p) => [p.id, p]));
    return map;
  }, [state.cardPurchases]);

  // Month-scoped data
  const monthIncomes = useMemo(
    () =>
      state.incomes
        .filter((inc) => inc.is_recurring || inc.month === selectedMonth || inc.month === null)
        .sort((a, b) => a.expected_day - b.expected_day),
    [state.incomes, selectedMonth]
  );

  const activeBills = useMemo(
    () =>
      state.recurringBills
        .filter((b) => b.is_active)
        .sort((a, b) => a.due_day - b.due_day),
    [state.recurringBills]
  );

  const monthTransactions = useMemo(
    () => state.transactions.filter((tx) => tx.occurred_on.startsWith(selectedMonth)),
    [state.transactions, selectedMonth]
  );

  const monthInstallments = useMemo(
    () => state.cardInstallments.filter((inst) => inst.billing_month === selectedMonth),
    [state.cardInstallments, selectedMonth]
  );

  const activeInvestments = useMemo(
    () => state.investmentPlans.filter((inv) => inv.is_active),
    [state.investmentPlans]
  );

  const monthBudgets = useMemo(
    () => state.budgets.filter((b) => b.month === selectedMonth),
    [state.budgets, selectedMonth]
  );

  // Full credit card invoices for the selected month
  const cardInvoicesSummary = useMemo(
    () => calculateCardInvoicesForMonth(state.cards, state.cardInstallments, selectedMonth),
    [state.cards, state.cardInstallments, selectedMonth]
  );
  const cardInvoicesTotalCents = cardInvoicesSummary.totalInvoicesCents;

  // Totals (Planned + Real Extrato)
  const plannedIncomeCents = useMemo(
    () => monthIncomes.reduce((acc, inc) => acc + inc.amount_cents, 0),
    [monthIncomes]
  );

  const actualIncomeMonthCents = useMemo(
    () =>
      monthTransactions
        .filter((tx) => tx.type === "income")
        .reduce((acc, tx) => acc + tx.amount_cents, 0),
    [monthTransactions]
  );

  const usingActualIncomeFallback = plannedIncomeCents === 0 && actualIncomeMonthCents > 0;
  const totalIncomeCents = usingActualIncomeFallback
    ? actualIncomeMonthCents
    : plannedIncomeCents;

  const fixedBillsCents = useMemo(
    () => activeBills.reduce((acc, b) => acc + b.amount_cents, 0),
    [activeBills]
  );

  const investmentsCents = useMemo(
    () => activeInvestments.reduce((acc, inv) => acc + inv.monthly_target_cents, 0),
    [activeInvestments]
  );

  const goalsMonthlyCents = useMemo(() => {
    return state.goals
      .filter((g) => !g.is_completed)
      .reduce((acc, g) => {
        const plan = calculateGoalPlan({
          targetCents: g.target_cents,
          currentCents: g.current_cents,
          deadlineISO: g.deadline,
          monthlyYieldRate: g.monthly_yield_rate,
          todayISO,
        });
        return acc + plan.compoundMonthlyCents;
      }, 0);
  }, [state.goals, todayISO]);

  const envelopesTotalCents = useMemo(
    () => monthBudgets.reduce((acc, b) => acc + b.limit_cents, 0),
    [monthBudgets]
  );

  // Debit/Pix expenses from real Extrato (excluding credit-card tagged entries to avoid double counting)
  const actualDebitExpenseMonthCents = useMemo(
    () =>
      monthTransactions
        .filter((t) => t.type === "expense" && !(t.tags ?? []).includes("cartao"))
        .reduce((acc, t) => acc + t.amount_cents, 0),
    [monthTransactions]
  );

  // Total real month outflow = debit/pix expenses + full card invoices for the month
  const actualSpentCents = actualDebitExpenseMonthCents + cardInvoicesTotalCents;

  // Previous month pace comparison
  const prevMonthKey = useMemo(() => addMonths(selectedMonth, -1), [selectedMonth]);

  const prevMonthSpentCents = useMemo(() => {
    const prevDebit = state.transactions
      .filter(
        (t) =>
          t.occurred_on.startsWith(prevMonthKey) &&
          t.type === "expense" &&
          !(t.tags ?? []).includes("cartao")
      )
      .reduce((acc, t) => acc + t.amount_cents, 0);
    const prevCards = calculateCardInvoicesForMonth(
      state.cards,
      state.cardInstallments,
      prevMonthKey
    ).totalInvoicesCents;
    return prevDebit + prevCards;
  }, [prevMonthKey, state.cardInstallments, state.cards, state.transactions]);

  const paceDeltaPercent = useMemo(() => {
    if (prevMonthSpentCents <= 0) return null;
    return Math.round(((actualSpentCents - prevMonthSpentCents) / prevMonthSpentCents) * 100);
  }, [actualSpentCents, prevMonthSpentCents]);

  const actualSavedCents = useMemo(() => {
    const monthContribs = state.goalContributions.filter((gc) =>
      gc.contributed_on.startsWith(selectedMonth)
    );
    const linkedTxIds = new Set(
      monthContribs.map((gc) => gc.transaction_id).filter(Boolean)
    );
    const fromGoals = monthContribs.reduce((acc, gc) => acc + gc.amount_cents, 0);
    const fromTransfers = monthTransactions
      .filter((tx) => tx.type === "transfer" && !linkedTxIds.has(tx.id))
      .reduce((acc, tx) => acc + tx.amount_cents, 0);
    return fromGoals + fromTransfers;
  }, [monthTransactions, selectedMonth, state.goalContributions]);

  const summary = useMemo(
    () =>
      calculateMonthlyPlanSummary({
        totalIncomeCents,
        fixedBillsCents,
        cardInstallmentsCents: cardInvoicesTotalCents,
        investmentsCents,
        goalsMonthlyCents,
        envelopesTotalCents,
        actualSpentCents,
        actualSavedCents,
      }),
    [
      totalIncomeCents,
      fixedBillsCents,
      cardInvoicesTotalCents,
      investmentsCents,
      goalsMonthlyCents,
      envelopesTotalCents,
      actualSpentCents,
      actualSavedCents,
    ]
  );

  const safeDaily = useMemo(
    () => calculateSafeDailySpend(summary.freeCashCents, selectedMonth, todayISO),
    [selectedMonth, summary.freeCashCents, todayISO]
  );

  // Composition bar segments
  const compositionSegments = useMemo(() => {
    const metasAndInvestCents = investmentsCents + goalsMonthlyCents;
    const freePositiveCents = Math.max(0, summary.freeCashCents);
    const barBaseCents = Math.max(
      totalIncomeCents,
      fixedBillsCents +
        cardInvoicesTotalCents +
        metasAndInvestCents +
        envelopesTotalCents +
        freePositiveCents,
      1
    );
    const pctBase = totalIncomeCents > 0 ? totalIncomeCents : barBaseCents;

    return [
      {
        key: "fixed",
        label: "Fixas",
        cents: fixedBillsCents,
        color: "#F59E0B",
        widthPct: (fixedBillsCents / barBaseCents) * 100,
        incomePct: Math.round((fixedBillsCents / pctBase) * 100),
      },
      {
        key: "cards",
        label: "Faturas Cartão",
        cents: cardInvoicesTotalCents,
        color: "var(--fin-accent, #7C3AED)",
        widthPct: (cardInvoicesTotalCents / barBaseCents) * 100,
        incomePct: Math.round((cardInvoicesTotalCents / pctBase) * 100),
      },
      {
        key: "savings",
        label: "Metas & Invest.",
        cents: metasAndInvestCents,
        color: "var(--fin-mp-color, #2563EB)",
        widthPct: (metasAndInvestCents / barBaseCents) * 100,
        incomePct: Math.round((metasAndInvestCents / pctBase) * 100),
      },
      {
        key: "envelopes",
        label: "Envelopes",
        cents: envelopesTotalCents,
        color: "var(--fin-primary, #EC4899)",
        widthPct: (envelopesTotalCents / barBaseCents) * 100,
        incomePct: Math.round((envelopesTotalCents / pctBase) * 100),
      },
      {
        key: "free",
        label: "Sobra Livre",
        cents: freePositiveCents,
        color: "var(--fin-income-color, #15803D)",
        widthPct: (freePositiveCents / barBaseCents) * 100,
        incomePct: Math.round((freePositiveCents / pctBase) * 100),
      },
    ];
  }, [
    cardInvoicesTotalCents,
    envelopesTotalCents,
    fixedBillsCents,
    goalsMonthlyCents,
    investmentsCents,
    summary.freeCashCents,
    totalIncomeCents,
  ]);

  // Bill matching & payment lookup
  const billPaymentMap = useMemo(() => {
    const map = new Map(
      state.billPayments
        .filter((bp) => bp.month === selectedMonth)
        .map((bp) => [bp.bill_id, bp])
    );
    return map;
  }, [selectedMonth, state.billPayments]);

  const txsForBillMatching = useMemo(
    () =>
      monthTransactions.map((tx) => ({
        id: tx.id,
        bankDescription: tx.bank_description,
        userLabel: tx.user_label,
        amountCents: tx.amount_cents,
        type: tx.type,
      })),
    [monthTransactions]
  );

  const paidBillsCount = useMemo(
    () => activeBills.filter((b) => billPaymentMap.get(b.id)?.status === "paid").length,
    [activeBills, billPaymentMap]
  );

  // Category spending for envelopes
  const spentByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of monthTransactions) {
      if (tx.type !== "expense" || !tx.category_id) continue;
      map.set(tx.category_id, (map.get(tx.category_id) ?? 0) + tx.amount_cents);
    }
    return map;
  }, [monthTransactions]);

  // 3-month smart plan suggestions (envelopes, recurring bills, average income)
  const envelopeSuggestions3m = useMemo(
    () => suggestEnvelopesFromHistory(state.transactions, expenseCategories, 3, selectedMonth),
    [expenseCategories, selectedMonth, state.transactions]
  );

  const suggestionByCategoryId = useMemo(
    () => new Map(envelopeSuggestions3m.map((s) => [s.categoryId, s])),
    [envelopeSuggestions3m]
  );

  const unbudgetedCategories = useMemo(() => {
    const budgetedIds = new Set(monthBudgets.map((b) => b.category_id));
    const items: Array<{
      category: Category;
      spentCents: number;
      average3mCents: number;
      suggestedLimitCents: number;
    }> = [];

    for (const [catId, spentCents] of spentByCategory.entries()) {
      if (spentCents <= 0 || budgetedIds.has(catId)) continue;
      const category = categoryMap.get(catId);
      if (!category) continue;
      const sug = suggestionByCategoryId.get(catId);
      const suggestedLimitCents =
        sug?.suggestedLimitCents ?? Math.max(5000, Math.ceil(spentCents / 1000) * 1000);
      items.push({
        category,
        spentCents,
        average3mCents: sug?.averageMonthlyCents ?? spentCents,
        suggestedLimitCents,
      });
    }

    return items.sort((a, b) => b.spentCents - a.spentCents);
  }, [categoryMap, monthBudgets, spentByCategory, suggestionByCategoryId]);

  const recurringSuggestions = useMemo(
    () =>
      detectRecurringExpensesFromHistory(
        state.transactions,
        activeBills.map((b) => b.name),
        selectedMonth
      ),
    [activeBills, selectedMonth, state.transactions]
  );

  const subscriptionsReport = useMemo(
    () =>
      detectSubscriptions({
        transactions: state.transactions,
        recurringBills: state.recurringBills,
        categories: state.categories,
        referenceMonth: selectedMonth,
      }),
    [selectedMonth, state.categories, state.recurringBills, state.transactions]
  );

  const isFirstTimeSetup = state.incomes.length === 0 && state.budgets.length === 0;

  const averageIncome3m = useMemo(() => {
    const cutoffMonth = addMonths(selectedMonth, -2);
    const byMonth = new Map<string, number>();
    for (const tx of state.transactions) {
      if (tx.type !== "income") continue;
      const m = tx.occurred_on.slice(0, 7);
      if (m < cutoffMonth || m > selectedMonth) continue;
      byMonth.set(m, (byMonth.get(m) ?? 0) + Math.abs(Math.round(tx.amount_cents)));
    }
    if (byMonth.size === 0) return { averageCents: 0, monthsCount: 0 };
    let total = 0;
    for (const v of byMonth.values()) total += v;
    return {
      averageCents: Math.round(total / byMonth.size),
      monthsCount: byMonth.size,
    };
  }, [selectedMonth, state.transactions]);

  // Month closing check
  const existingClosing = useMemo(
    () => state.monthClosings.find((c) => c.month === selectedMonth),
    [selectedMonth, state.monthClosings]
  );

  const closingWithinBudget = totalIncomeCents > 0 ? actualSpentCents <= totalIncomeCents : true;
  const savingsTargetCents = investmentsCents + goalsMonthlyCents;
  const closingGoalsMet =
    savingsTargetCents > 0 ? actualSavedCents >= Math.round(savingsTargetCents * 0.8) : closingWithinBudget;

  const closingStreakPreview = useMemo(
    () =>
      evaluateStreakTransition(
        state.streak.current_months,
        state.streak.shields_available,
        closingGoalsMet,
        !closingGoalsMet && state.streak.shields_available > 0
      ),
    [closingGoalsMet, state.streak.current_months, state.streak.shields_available]
  );

  // Calendar computation
  const calendarData = useMemo(() => {
    const { year, month } = parseMonthKey(selectedMonth);
    const daysInMonth = getDaysInMonth(year, month);
    const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const eventsByDay = new Map<number, CalendarEvent[]>();

    const pushEvent = (day: number, event: CalendarEvent) => {
      const clampedDay = Math.max(1, Math.min(daysInMonth, day));
      const list = eventsByDay.get(clampedDay) ?? [];
      list.push(event);
      eventsByDay.set(clampedDay, list);
    };

    for (const inc of monthIncomes) {
      pushEvent(inc.expected_day, {
        id: `inc-${inc.id}`,
        day: inc.expected_day,
        kind: "income",
        title: inc.name,
        amountCents: inc.amount_cents,
        meta: "Dia de pagamento",
      });
    }

    for (const bill of activeBills) {
      const isPaid = billPaymentMap.get(bill.id)?.status === "paid";
      pushEvent(bill.due_day, {
        id: `bill-${bill.id}`,
        day: bill.due_day,
        kind: "bill",
        title: bill.name,
        amountCents: bill.amount_cents,
        meta: isPaid ? "Conta fixa paga" : "Vencimento conta fixa",
      });
    }

    for (const card of state.cards) {
      if (card.is_archived) continue;
      const cardMonthTotal = monthInstallments
        .filter((i) => i.card_id === card.id)
        .reduce((acc, i) => acc + i.amount_cents, 0);

      pushEvent(card.closing_day, {
        id: `close-${card.id}`,
        day: card.closing_day,
        kind: "card_closing",
        title: `Fechamento ${card.name}`,
        amountCents: cardMonthTotal > 0 ? cardMonthTotal : undefined,
        meta: `Final •••• ${card.last_four}`,
      });
      pushEvent(card.due_day, {
        id: `due-${card.id}`,
        day: card.due_day,
        kind: "card_due",
        title: `Vencimento ${card.name}`,
        amountCents: cardMonthTotal > 0 ? cardMonthTotal : undefined,
        meta: `Fatura cartão •••• ${card.last_four}`,
      });
    }

    return { year, month, daysInMonth, firstWeekday, eventsByDay };
  }, [activeBills, billPaymentMap, monthIncomes, monthInstallments, selectedMonth, state.cards]);

  // 6-Month projection computation (using full monthly card invoices)
  const projectionMonths = useMemo(() => {
    const recurringIncomeCents = state.incomes
      .filter((i) => i.is_recurring || i.month === null)
      .reduce((acc, i) => acc + i.amount_cents, 0);

    return Array.from({ length: 6 }, (_, idx) => {
      const monthKey = addMonths(selectedMonth, idx);
      const specificIncome = state.incomes
        .filter((i) => !i.is_recurring && i.month === monthKey)
        .reduce((acc, i) => acc + i.amount_cents, 0);
      const baseIncome = recurringIncomeCents + specificIncome;
      const projectedIncomeCents =
        baseIncome > 0
          ? baseIncome
          : monthKey === selectedMonth
            ? totalIncomeCents
            : averageIncome3m.averageCents;

      const invoicesCents = calculateCardInvoicesForMonth(
        state.cards,
        state.cardInstallments,
        monthKey
      ).totalInvoicesCents;

      const committedCoreCents = fixedBillsCents + invoicesCents;
      const committedWithSavingsCents = committedCoreCents + investmentsCents + goalsMonthlyCents;
      const freeAfterCoreCents = projectedIncomeCents - committedCoreCents;
      const freeAfterAllCents = projectedIncomeCents - committedWithSavingsCents;

      let status: "ok" | "tight" | "deficit" = "ok";
      if (freeAfterAllCents < 0 || freeAfterCoreCents < 0) {
        status = "deficit";
      } else if (
        projectedIncomeCents > 0 &&
        committedWithSavingsCents / projectedIncomeCents >= 0.8
      ) {
        status = "tight";
      }

      return {
        monthKey,
        shortLabel: formatMonthLabel(monthKey, true),
        fullLabel: formatMonthLabel(monthKey),
        projectedIncomeCents,
        fixedBillsCents,
        invoicesCents,
        committedCoreCents,
        committedWithSavingsCents,
        freeAfterAllCents,
        status,
      };
    });
  }, [
    averageIncome3m.averageCents,
    fixedBillsCents,
    goalsMonthlyCents,
    investmentsCents,
    selectedMonth,
    state.cardInstallments,
    state.cards,
    state.incomes,
    totalIncomeCents,
  ]);

  const projectionChartData: PixelChartPoint[] = useMemo(
    () =>
      projectionMonths.map((item) => ({
        label: item.shortLabel,
        value: Math.round(item.committedCoreCents / 100),
        secondaryValue: Math.round(item.projectedIncomeCents / 100),
        color:
          item.status === "deficit"
            ? "var(--fin-expense-color, #B91C1C)"
            : item.status === "tight"
              ? "#F59E0B"
              : "var(--fin-primary, #EC4899)",
        meta: hide
          ? "Modo privacidade ativo"
          : `Fixas ${formatBRL(item.fixedBillsCents)} + Faturas ${formatBRL(item.invoicesCents)}`,
      })),
    [hide, projectionMonths]
  );

  // Handlers
  const handleAddIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseBRLToCents(incomeAmount);
    if (!incomeName.trim() || amountCents <= 0) return;
    setSubmitting(true);
    try {
      const day = Math.max(1, Math.min(31, Number.parseInt(incomeDay, 10) || 5));
      await addIncome({
        name: incomeName.trim(),
        amount_cents: amountCents,
        expected_day: day,
        is_recurring: incomeRecurring,
        month: incomeRecurring ? null : selectedMonth,
      });
      setIncomeName("");
      setIncomeAmount("");
      setIncomeDay("5");
      setIncomeRecurring(true);
      setIncomeModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseBRLToCents(billAmount);
    if (!billName.trim() || amountCents <= 0) return;
    setSubmitting(true);
    try {
      const day = Math.max(1, Math.min(31, Number.parseInt(billDay, 10) || 10));
      await addRecurringBill({
        name: billName.trim(),
        amount_cents: amountCents,
        due_day: day,
        category_id: billCategoryId || null,
        match_keyword: billKeyword.trim() ? billKeyword.trim().toUpperCase() : null,
        is_active: true,
      });
      setBillName("");
      setBillAmount("");
      setBillDay("10");
      setBillCategoryId("");
      setBillKeyword("");
      setBillModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddInvestment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseBRLToCents(investAmount);
    if (!investName.trim() || amountCents <= 0) return;
    setSubmitting(true);
    try {
      await addInvestmentPlan({
        name: investName.trim(),
        monthly_target_cents: amountCents,
        percent_of_income:
          totalIncomeCents > 0 ? Math.round((amountCents / totalIncomeCents) * 100) : null,
        sprite: investSprite,
        is_active: true,
      });
      setInvestName("");
      setInvestAmount("");
      setInvestSprite("gem");
      setInvestModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const openEnvelopeEditor = (catId?: string, existingLimitCents?: number) => {
    const defaultCat = catId || expenseCategories[0]?.id || "";
    setEnvCategoryId(defaultCat);
    setEnvLimit(
      existingLimitCents && existingLimitCents > 0
        ? (existingLimitCents / 100).toFixed(2).replace(".", ",")
        : ""
    );
    setEnvelopeModalOpen(true);
  };

  const handleSaveEnvelope = async (e: React.FormEvent) => {
    e.preventDefault();
    const limitCents = parseBRLToCents(envLimit);
    if (!envCategoryId || limitCents <= 0) return;
    setSubmitting(true);
    try {
      await upsertBudgetEnvelope(envCategoryId, selectedMonth, limitCents);
      setEnvelopeModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const templatePreview = useMemo(
    () => applyBudgetTemplate(totalIncomeCents, selectedTemplate),
    [selectedTemplate, totalIncomeCents]
  );

  const handleApplyTemplate = async () => {
    if (totalIncomeCents <= 0) {
      pushToast({ message: "Cadastre ao menos uma renda antes de aplicar um modelo.", variant: "warning" });
      return;
    }
    setSubmitting(true);
    try {
      const allocation = applyBudgetTemplate(totalIncomeCents, selectedTemplate);
      // Distribute wants/envelopes across top 4 variable expense categories (Mercado, Alimentação, Lazer, Transporte)
      const preferredNames = ["Mercado", "Alimentação", "Lazer", "Transporte"];
      const matchedCats = preferredNames
        .map((n) => expenseCategories.find((c) => c.name === n))
        .filter((c): c is Category => Boolean(c));
      const targetCats =
        matchedCats.length > 0 ? matchedCats : expenseCategories.slice(0, 4);

      if (targetCats.length > 0) {
        const weights = [0.35, 0.25, 0.22, 0.18];
        let distributed = 0;
        for (let i = 0; i < targetCats.length; i += 1) {
          const isLast = i === targetCats.length - 1;
          const weight = weights[i] ?? 1 / targetCats.length;
          const amount = isLast
            ? Math.max(0, allocation.wantsCents - distributed)
            : Math.round(allocation.wantsCents * weight);
          distributed += amount;
          if (amount > 0) {
            await upsertBudgetEnvelope(targetCats[i].id, selectedMonth, amount);
          }
        }
      }

      pushToast({
        message:
          selectedTemplate === "50_30_20"
            ? "Modelo 50/30/20 aplicado nos envelopes do mês!"
            : "Modelo Base Zero aplicado nos envelopes do mês!",
        variant: "chest",
      });
      setTemplateOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinishRitual = async () => {
    setSubmitting(true);
    try {
      await completePaydayRitual();
      setRitualOpen(false);
      setRitualStep(0);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseMonth = async () => {
    setSubmitting(true);
    try {
      await closeCurrentMonth({
        month: selectedMonth,
        totalIncomeCents,
        totalSpentCents: actualSpentCents,
        totalSavedCents: actualSavedCents,
        withinBudget: closingWithinBudget,
        goalsMet: closingGoalsMet,
      });
      setClosingOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFixActualIncome = async () => {
    if (actualIncomeMonthCents <= 0) return;
    setSubmitting(true);
    try {
      await addIncome({
        name: "Renda do Extrato",
        amount_cents: actualIncomeMonthCents,
        expected_day: 5,
        is_recurring: true,
        month: null,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddSmartIncome = async () => {
    if (averageIncome3m.averageCents <= 0) return;
    setSubmitting(true);
    try {
      await addIncome({
        name: "Renda Média (Extrato 3m)",
        amount_cents: averageIncome3m.averageCents,
        expected_day: 5,
        is_recurring: true,
        month: null,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddSmartBill = async (sug: RecurringSuggestion) => {
    setSubmitting(true);
    try {
      await addRecurringBill({
        name: sug.name,
        amount_cents: sug.averageAmountCents,
        due_day: sug.typicalDueDay,
        category_id: sug.categoryId,
        match_keyword: sug.matchKeyword.toUpperCase(),
        is_active: true,
      });
      setAddedSmartBills((prev) => ({ ...prev, [sug.key]: true }));
    } finally {
      setSubmitting(false);
    }
  };

  const getAdjustedSmartLimit = (baseLimitCents: number): number => {
    if (!smartChallenge10) return baseLimitCents;
    return Math.max(5000, Math.round((baseLimitCents * 0.9) / 1000) * 1000);
  };

  const handleApplyAllSmartEnvelopes = async () => {
    if (envelopeSuggestions3m.length === 0) return;
    setSubmitting(true);
    try {
      for (const sug of envelopeSuggestions3m) {
        const limitCents = getAdjustedSmartLimit(sug.suggestedLimitCents);
        await upsertBudgetEnvelope(sug.categoryId, selectedMonth, limitCents);
      }
      pushToast({
        message: smartChallenge10
          ? `${envelopeSuggestions3m.length} envelopes aplicados com Desafio -10% Economia!`
          : `${envelopeSuggestions3m.length} envelopes aplicados com base nos seus últimos 3 meses!`,
        variant: "chest",
      });
      setSmartPlanOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickCreateEnvelope = async (categoryId: string, limitCents: number) => {
    setSubmitting(true);
    try {
      await upsertBudgetEnvelope(categoryId, selectedMonth, limitCents);
    } finally {
      setSubmitting(false);
    }
  };

  // Ritual step calculations
  const ritualBuckets = useMemo(() => {
    const afterBills = totalIncomeCents - fixedBillsCents;
    const afterCards = afterBills - cardInvoicesTotalCents;
    const afterInvest = afterCards - investmentsCents;
    const afterGoals = afterInvest - goalsMonthlyCents;
    const afterEnvelopes = afterGoals - envelopesTotalCents;
    return [
      { amount: fixedBillsCents, remainingAfter: afterBills, count: activeBills.length, unit: "contas fixas" },
      { amount: cardInvoicesTotalCents, remainingAfter: afterCards, count: cardInvoicesSummary.byCard.length, unit: cardInvoicesSummary.byCard.length === 1 ? "fatura no mês" : "faturas no mês" },
      { amount: investmentsCents, remainingAfter: afterInvest, count: activeInvestments.length, unit: "planos ativos" },
      { amount: goalsMonthlyCents, remainingAfter: afterGoals, count: state.goals.filter((g) => !g.is_completed).length, unit: "missões ativas" },
      { amount: envelopesTotalCents, remainingAfter: afterEnvelopes, count: monthBudgets.length, unit: "envelopes" },
    ];
  }, [
    activeBills.length,
    activeInvestments.length,
    cardInvoicesSummary.byCard.length,
    cardInvoicesTotalCents,
    envelopesTotalCents,
    fixedBillsCents,
    goalsMonthlyCents,
    investmentsCents,
    monthBudgets.length,
    state.goals,
    totalIncomeCents,
  ]);

  const activeDayEvents =
    selectedCalendarDay !== null ? (calendarData.eventsByDay.get(selectedCalendarDay) ?? []) : [];

  return (
    <div className="space-y-4 pb-6">
      <BankFilterBar />
      {/* Header + Month Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <PixelIcon name="scroll" size={22} color="var(--fin-primary, #EC4899)" />
            <h1
              className="text-xl sm:text-2xl font-bold leading-tight truncate"
              style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
            >
              Plano do Mês
            </h1>
          </div>
          <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
            Organize sua renda, contas, parcelas, metas e envelopes em um só lugar.
          </p>
        </div>

        {/* Month Switcher */}
        <div
          className="flex items-center justify-between gap-2 px-2 py-1 self-stretch sm:self-auto"
          style={{
            backgroundColor: "var(--fin-surface, #FFFFFF)",
            borderWidth: "var(--fin-border-width, 3px)",
            borderStyle: "solid",
            borderColor: "var(--fin-border, #111827)",
            borderRadius: "var(--fin-border-radius, 6px)",
            boxShadow: "var(--fin-shadow, 4px 4px 0px #111827)",
          }}
        >
          <PixelButton
            variant="ghost"
            size="sm"
            icon="chevron-left"
            aria-label="Mês anterior"
            onClick={() => {
              setSelectedMonth((m) => addMonths(m, -1));
              setSelectedCalendarDay(null);
            }}
          />
          <span
            className="text-sm font-bold px-2 text-center min-w-[136px] capitalize"
            style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
          >
            {formatMonthLabel(selectedMonth)}
          </span>
          <PixelButton
            variant="ghost"
            size="sm"
            icon="chevron-right"
            aria-label="Próximo mês"
            onClick={() => {
              setSelectedMonth((m) => addMonths(m, 1));
              setSelectedCalendarDay(null);
            }}
          />
        </div>
      </div>

      {/* Primeira vez aqui? Shortcut Card */}
      {isFirstTimeSetup ? (
        <PixelCard variant="alt" padding="md" className="space-y-3">
          <div className="flex items-start gap-2.5">
            <span
              className="h-10 w-10 flex items-center justify-center shrink-0"
              style={{
                backgroundColor: "var(--fin-primary, #EC4899)",
                color: "var(--fin-primary-text, #111827)",
                border: "2px solid var(--fin-border, #111827)",
                borderRadius: "var(--fin-border-radius, 6px)",
              }}
            >
              <PixelIcon name="sparkle" size={20} />
            </span>
            <div className="min-w-0 space-y-1">
              <h2
                className="text-base font-bold leading-tight"
                style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
              >
                Primeira vez aqui?
              </h2>
              <p className="text-xs leading-relaxed" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                Você ainda não configurou rendas nem limites por categoria. Monte seu plano em
                segundos usando a média real dos seus últimos 3 meses!
              </p>
            </div>
          </div>
          <PixelButton
            variant="primary"
            size="sm"
            icon="bot"
            fullWidth
            onClick={() => setSmartPlanOpen(true)}
          >
            Montar Plano Inteligente (3m)
          </PixelButton>
        </PixelCard>
      ) : null}

      {/* Resumo do Plano Card */}
      <PixelCard variant="hero" padding="md" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider opacity-80">
              {copy.monthStatusTitle}
            </p>
            <div className="flex items-baseline gap-2 mt-0.5 flex-wrap">
              <span
                className="text-2xl sm:text-3xl font-bold tabular-nums"
                style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
              >
                {formatBRL(summary.freeCashCents, { hide })}
              </span>
              <span className="text-xs font-bold opacity-80">
                {summary.isDeficit ? "de déficit no plano" : "de sobra livre"}
              </span>
            </div>
            {plannedIncomeCents > 0 && actualIncomeMonthCents > 0 ? (
              <p className="text-[11px] font-semibold mt-1 tabular-nums opacity-85">
                Planejado: {formatBRL(plannedIncomeCents, { hide })} • Recebido no extrato:{" "}
                {formatBRL(actualIncomeMonthCents, { hide })}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-1.5 justify-end">
            {paceDeltaPercent !== null ? (
              <PixelBadge
                variant={
                  paceDeltaPercent < 0
                    ? "income"
                    : paceDeltaPercent > 0
                      ? "warning"
                      : "muted"
                }
                icon="chart"
              >
                {paceDeltaPercent < 0
                  ? `${Math.abs(paceDeltaPercent)}% menor que no mês passado`
                  : paceDeltaPercent > 0
                    ? `${paceDeltaPercent}% acima do mês passado`
                    : "Mesmo ritmo do mês passado"}
              </PixelBadge>
            ) : null}
            {existingClosing ? (
              <PixelBadge variant="income" icon="check">
                Mês fechado
              </PixelBadge>
            ) : (
              <PixelBadge variant="default" icon="calendar">
                Em aberto
              </PixelBadge>
            )}
          </div>
        </div>

        {/* Smart Income Fallback Banner */}
        {usingActualIncomeFallback ? (
          <div
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3"
            style={{
              backgroundColor: "var(--fin-surface, #FFFFFF)",
              borderWidth: "2px",
              borderStyle: "solid",
              borderColor: "var(--fin-border, #111827)",
              borderRadius: "var(--fin-border-radius, 6px)",
            }}
          >
            <div className="flex items-start gap-2 min-w-0">
              <PixelIcon
                name="coin"
                size={18}
                color="var(--fin-income-color, #15803D)"
                className="shrink-0 mt-0.5"
              />
              <div className="text-xs min-w-0">
                <p className="font-bold">
                  Usando Renda Real do Extrato: {formatBRL(actualIncomeMonthCents, { hide })}
                </p>
                <p style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  Nenhuma renda fixa cadastrada ainda — puxamos automaticamente o que entrou no extrato.
                </p>
              </div>
            </div>
            <PixelButton
              variant="secondary"
              size="sm"
              icon="check"
              loading={submitting}
              onClick={() => void handleFixActualIncome()}
              className="shrink-0"
            >
              Fixar renda no Plano
            </PixelButton>
          </div>
        ) : null}

        {/* Orçamento Diário Seguro Callout */}
        <div
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3"
          style={{
            backgroundColor: "var(--fin-surface, #FFFFFF)",
            borderWidth: "2px",
            borderStyle: "solid",
            borderColor: "var(--fin-border, #111827)",
            borderRadius: "var(--fin-border-radius, 6px)",
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="h-9 w-9 flex items-center justify-center shrink-0"
              style={{
                backgroundColor: summary.isDeficit
                  ? "var(--fin-expense-color, #B91C1C)"
                  : "var(--fin-income-color, #15803D)",
                color: "#FFFFFF",
                border: "2px solid var(--fin-border, #111827)",
              }}
            >
              <PixelIcon name="wallet" size={18} color="#FFFFFF" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                Orçamento Diário Seguro
              </p>
              <p className="text-xs leading-snug" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                {summary.freeCashCents > 0
                  ? safeDaily.isCurrentMonth
                    ? `para os próximos ${safeDaily.daysRemaining} ${safeDaily.daysRemaining === 1 ? "dia" : "dias"} do mês sem estourar o plano`
                    : `média diária nos ${safeDaily.totalDaysInMonth} dias do mês sem estourar o plano`
                  : "Sem sobra livre — ajuste contas, faturas ou envelopes para liberar saldo diário"}
              </p>
            </div>
          </div>
          <span
            className="text-lg sm:text-xl font-bold tabular-nums shrink-0"
            style={{
              fontFamily: "var(--fin-font-heading, monospace)",
              color: summary.isDeficit
                ? "var(--fin-expense-color, #B91C1C)"
                : "var(--fin-income-color, #15803D)",
            }}
          >
            {formatBRL(safeDaily.safeDailyCents, { hide })}/dia
          </span>
        </div>

        {/* Barra de Composição da Renda */}
        <div
          className="p-3 space-y-2"
          style={{
            backgroundColor: "var(--fin-surface, #FFFFFF)",
            borderWidth: "2px",
            borderStyle: "solid",
            borderColor: "var(--fin-border, #111827)",
            borderRadius: "var(--fin-border-radius, 6px)",
          }}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
            <span className="uppercase tracking-wider" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
              Composição da Renda
            </span>
            <span className="tabular-nums" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
              Comprometido:{" "}
              {totalIncomeCents > 0
                ? `${Math.round((summary.totalCommittedCents / totalIncomeCents) * 100)}%`
                : "0%"}
            </span>
          </div>

          <div
            className="h-4 w-full flex overflow-hidden"
            style={{
              backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
              border: "2px solid var(--fin-border, #111827)",
            }}
            role="img"
            aria-label="Barra de composição da renda mensal"
          >
            {compositionSegments.map((seg) =>
              seg.widthPct > 0 ? (
                <div
                  key={seg.key}
                  title={`${seg.label}: ${seg.incomePct}% (${hide ? "R$ •••••" : formatBRL(seg.cents)})`}
                  style={{
                    width: `${seg.widthPct}%`,
                    backgroundColor: seg.color,
                  }}
                />
              ) : null
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {compositionSegments.map((seg) => (
              <span
                key={seg.key}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold tabular-nums"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 inline-block"
                  style={{
                    backgroundColor: seg.color,
                    border: "1px solid var(--fin-border, #111827)",
                  }}
                />
                <span>{seg.label}</span>
                <span style={{ color: "var(--fin-text-muted, #4B5563)" }}>{seg.incomePct}%</span>
              </span>
            ))}
          </div>
        </div>

        {/* Deficit Alert Banner */}
        {summary.isDeficit ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 text-xs font-semibold"
            style={{
              backgroundColor: "var(--fin-expense-color, #B91C1C)",
              color: "#FFFFFF",
              borderWidth: "2px",
              borderStyle: "solid",
              borderColor: "var(--fin-border, #111827)",
              borderRadius: "var(--fin-border-radius, 6px)",
            }}
          >
            <PixelIcon name="alert" size={18} color="#FFFFFF" className="shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">
                Atenção! Seu plano está {formatBRL(Math.abs(summary.freeCashCents), { hide })} acima da renda prevista.
              </p>
              <p className="opacity-95 font-normal">
                Sugestão: reduza temporariamente algum envelope de categoria, ajuste prazos das metas ou revise gastos no cartão.
              </p>
            </div>
          </div>
        ) : null}

        {/* HP & MP Bars + Realizado do Extrato */}
        <div
          className="space-y-3 p-3"
          style={{
            backgroundColor: "var(--fin-surface, #FFFFFF)",
            borderWidth: "2px",
            borderStyle: "solid",
            borderColor: "var(--fin-border, #111827)",
            borderRadius: "var(--fin-border-radius, 6px)",
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <PixelBar
              icon="heart"
              label={copy.budgetBarLabel}
              rightLabel={`${summary.hpPercent}% • Real ${formatBRL(actualSpentCents, { hide, compact: true })}`}
              value={summary.hpPercent}
              max={100}
              color={getHpColor(summary.hpStatus)}
              pulse={summary.hpStatus === "critical"}
              segments={10}
            />
            <PixelBar
              icon="sparkle"
              label={copy.goalsBarLabel}
              rightLabel={`${summary.mpPercent}% • Guardado ${formatBRL(actualSavedCents, { hide, compact: true })}`}
              value={summary.mpPercent}
              max={100}
              color="var(--fin-mp-color, #2563EB)"
              segments={10}
            />
          </div>

          <div
            className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] font-semibold tabular-nums"
            style={{
              borderTop: "1px dashed color-mix(in srgb, var(--fin-border, #111827) 35%, transparent)",
              color: "var(--fin-text-muted, #4B5563)",
            }}
          >
            <span>
              Extrato Débito/Pix:{" "}
              <strong style={{ color: "var(--fin-text, #111827)" }}>
                {formatBRL(actualDebitExpenseMonthCents, { hide })}
              </strong>
            </span>
            <span>
              Faturas Cartão:{" "}
              <strong style={{ color: "var(--fin-accent, #7C3AED)" }}>
                {formatBRL(cardInvoicesTotalCents, { hide })}
              </strong>
            </span>
            <span>
              Saída Real Total:{" "}
              <strong style={{ color: "var(--fin-expense-color, #B91C1C)" }}>
                {formatBRL(actualSpentCents, { hide })}
              </strong>
            </span>
          </div>
        </div>

        {/* 6-pillar breakdown */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {[
            {
              label: usingActualIncomeFallback ? "Renda Real (Extrato)" : "Renda Total",
              value: totalIncomeCents,
              icon: "coin" as PixelIconName,
              tone: "var(--fin-income-color, #15803D)",
            },
            { label: "Contas Fixas", value: fixedBillsCents, icon: "receipt" as PixelIconName, tone: "var(--fin-text, #111827)" },
            { label: "Faturas Cartão", value: cardInvoicesTotalCents, icon: "card" as PixelIconName, tone: "var(--fin-accent, #7C3AED)" },
            { label: "Investimentos", value: investmentsCents, icon: "gem" as PixelIconName, tone: "var(--fin-mp-color, #2563EB)" },
            { label: "Metas do Mês", value: goalsMonthlyCents, icon: "target" as PixelIconName, tone: "#D97706" },
            { label: copy.envelopeLabel, value: envelopesTotalCents, icon: "potion" as PixelIconName, tone: "var(--fin-primary, #EC4899)" },
          ].map((item) => (
            <div
              key={item.label}
              className="px-2.5 py-2 flex flex-col justify-between min-w-0"
              style={{
                backgroundColor: "var(--fin-surface, #FFFFFF)",
                borderWidth: "2px",
                borderStyle: "solid",
                borderColor: "var(--fin-border, #111827)",
                borderRadius: "var(--fin-border-radius, 6px)",
              }}
            >
              <span className="flex items-center gap-1.5 text-[11px] font-bold truncate" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                <PixelIcon name={item.icon} size={13} color={item.tone} className="shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              <span className="text-sm font-bold tabular-nums mt-0.5 truncate" style={{ color: item.tone }}>
                {formatBRL(item.value, { hide })}
              </span>
            </div>
          ))}
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          <PixelButton
            variant="primary"
            size="sm"
            icon="bot"
            fullWidth
            onClick={() => setSmartPlanOpen(true)}
          >
            Plano Inteligente (3m)
          </PixelButton>
          <PixelButton
            variant="secondary"
            size="sm"
            icon="sparkle"
            fullWidth
            onClick={() => {
              setRitualStep(0);
              setRitualOpen(true);
            }}
          >
            {copy.paydayAction}
          </PixelButton>
          <PixelButton
            variant="secondary"
            size="sm"
            icon="sliders"
            fullWidth
            onClick={() => setTemplateOpen(true)}
          >
            Modelos
          </PixelButton>
          <PixelButton
            variant="accent"
            size="sm"
            icon="flame"
            fullWidth
            onClick={() => setClosingOpen(true)}
          >
            Fechar Mês
          </PixelButton>
        </div>
      </PixelCard>

      {/* Sub-tabs */}
      <div
        role="tablist"
        aria-label="Visualizações do Plano"
        className="grid grid-cols-3 gap-2"
      >
        {(
          [
            { id: "overview", label: "Visão Geral", icon: "scroll" },
            { id: "calendar", label: "Calendário", icon: "calendar" },
            { id: "projection", label: "Projeção 6M", icon: "chart" },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className="min-h-[44px] px-2 py-2 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer pixel-press"
              style={{
                backgroundColor: isActive
                  ? "var(--fin-primary, #EC4899)"
                  : "var(--fin-surface, #FFFFFF)",
                color: isActive
                  ? "var(--fin-primary-text, #111827)"
                  : "var(--fin-text, #111827)",
                borderWidth: "var(--fin-border-width, 3px)",
                borderStyle: "solid",
                borderColor: "var(--fin-border, #111827)",
                borderRadius: "var(--fin-border-radius, 6px)",
                boxShadow: isActive ? "none" : "var(--fin-shadow, 4px 4px 0px #111827)",
              }}
            >
              <PixelIcon name={tab.icon} size={15} className="shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: VISÃO GERAL */}
      {activeTab === "overview" ? (
        <div className="space-y-3">
          {/* 1. Rendas (Accordion) */}
          <PixelCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={openSections.incomes}
                onClick={() => toggleSection("incomes")}
                className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer py-1"
              >
                <PixelIcon
                  name="chevron-right"
                  size={15}
                  className={clsx("shrink-0 transition-transform", openSections.incomes && "rotate-90")}
                />
                <PixelIcon name="coin" size={18} color="var(--fin-income-color, #15803D)" className="shrink-0" />
                <div className="min-w-0">
                  <h2
                    className="text-sm sm:text-base font-bold leading-tight truncate"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    Rendas
                  </h2>
                  <p className="text-[11px] sm:text-xs tabular-nums truncate" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    {monthIncomes.length} {monthIncomes.length === 1 ? "fonte" : "fontes"} •{" "}
                    {formatBRL(totalIncomeCents, { hide })}
                  </p>
                </div>
              </button>
              <PixelButton
                variant="secondary"
                size="sm"
                icon="plus"
                onClick={() => setIncomeModalOpen(true)}
                className="shrink-0"
              >
                Renda
              </PixelButton>
            </div>

            {openSections.incomes ? (
              monthIncomes.length === 0 ? (
                <div
                  className="p-4 text-center text-xs space-y-2"
                  style={{
                    backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                    border: "2px dashed var(--fin-border, #111827)",
                    color: "var(--fin-text-muted, #4B5563)",
                  }}
                >
                  {usingActualIncomeFallback ? (
                    <>
                      <p className="font-bold" style={{ color: "var(--fin-text, #111827)" }}>
                        Detectamos {formatBRL(actualIncomeMonthCents, { hide })} de entradas no seu Extrato neste mês!
                      </p>
                      <div className="flex justify-center">
                        <PixelButton
                          variant="secondary"
                          size="sm"
                          icon="check"
                          loading={submitting}
                          onClick={() => void handleFixActualIncome()}
                        >
                          Fixar renda no Plano
                        </PixelButton>
                      </div>
                    </>
                  ) : (
                    <p>Nenhuma renda cadastrada para este mês. Adicione seu salário ou ganhos extras!</p>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {monthIncomes.map((inc) => (
                    <div
                      key={inc.id}
                      className="flex items-center justify-between gap-2 p-2.5"
                      style={{
                        backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                        border: "2px solid var(--fin-border, #111827)",
                        borderRadius: "var(--fin-border-radius, 6px)",
                      }}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{inc.name}</p>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <PixelBadge variant="muted" icon="calendar">
                            Dia {inc.expected_day}
                          </PixelBadge>
                          <PixelBadge variant={inc.is_recurring ? "income" : "accent"}>
                            {inc.is_recurring ? "Recorrente" : "Extra"}
                          </PixelBadge>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className="text-sm font-bold tabular-nums"
                          style={{ color: "var(--fin-income-color, #15803D)" }}
                        >
                          {formatBRL(inc.amount_cents, { hide })}
                        </span>
                        <PixelButton
                          variant="ghost"
                          size="sm"
                          icon="trash"
                          aria-label={`Remover renda ${inc.name}`}
                          onClick={() => void deleteIncome(inc.id)}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : null}
          </PixelCard>

          {/* 2. Contas Fixas (Accordion - Default Open) */}
          <PixelCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={openSections.bills}
                onClick={() => toggleSection("bills")}
                className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer py-1"
              >
                <PixelIcon
                  name="chevron-right"
                  size={15}
                  className={clsx("shrink-0 transition-transform", openSections.bills && "rotate-90")}
                />
                <PixelIcon name="receipt" size={18} color="var(--fin-primary, #EC4899)" className="shrink-0" />
                <div className="min-w-0">
                  <h2
                    className="text-sm sm:text-base font-bold leading-tight truncate"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    Contas Fixas
                  </h2>
                  <p className="text-[11px] sm:text-xs tabular-nums truncate" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    {paidBillsCount}/{activeBills.length} pagas • {formatBRL(fixedBillsCents, { hide })}
                  </p>
                </div>
              </button>
              <PixelButton
                variant="secondary"
                size="sm"
                icon="plus"
                onClick={() => setBillModalOpen(true)}
                className="shrink-0"
              >
                Conta
              </PixelButton>
            </div>

            {openSections.bills ? (
              activeBills.length === 0 ? (
                <div
                  className="p-4 text-center text-xs"
                  style={{
                    backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                    border: "2px dashed var(--fin-border, #111827)",
                    color: "var(--fin-text-muted, #4B5563)",
                  }}
                >
                  Nenhuma conta fixa cadastrada. Cadastre aluguel, luz, internet e ganhe +5 XP ao pagar cada uma!
                </div>
              ) : (
                <div className="space-y-2">
                  {activeBills.map((bill) => {
                    const payment = billPaymentMap.get(bill.id);
                    const isPaid = payment?.status === "paid";
                    const matchedTxId = autoMatchBillPayment(
                      {
                        name: bill.name,
                        amountCents: bill.amount_cents,
                        matchKeyword: bill.match_keyword,
                      },
                      txsForBillMatching
                    );
                    const category = bill.category_id ? categoryMap.get(bill.category_id) : undefined;

                    return (
                      <div
                        key={bill.id}
                        className="flex items-center justify-between gap-2 p-2.5"
                        style={{
                          backgroundColor: isPaid
                            ? "color-mix(in srgb, var(--fin-income-color, #15803D) 10%, var(--fin-surface, #FFFFFF))"
                            : "var(--fin-surface, #FFFFFF)",
                          border: "2px solid var(--fin-border, #111827)",
                          borderRadius: "var(--fin-border-radius, 6px)",
                        }}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() =>
                              void toggleBillPayment(bill.id, selectedMonth, bill.amount_cents)
                            }
                            aria-label={
                              isPaid
                                ? `Desmarcar ${bill.name} como paga`
                                : `Marcar ${bill.name} como paga (+5 XP)`
                            }
                            className="min-h-[44px] min-w-[44px] -my-1 -ml-1 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <span
                              className="h-7 w-7 flex items-center justify-center"
                              style={{
                                backgroundColor: isPaid
                                  ? "var(--fin-income-color, #15803D)"
                                  : "var(--fin-surface-alt, #FEF3C7)",
                                color: isPaid ? "#FFFFFF" : "var(--fin-text, #111827)",
                                border: "2px solid var(--fin-border, #111827)",
                              }}
                            >
                              {isPaid ? <PixelIcon name="check" size={16} /> : null}
                            </span>
                          </button>

                          <div className="min-w-0 flex-1">
                            <p
                              className={clsx(
                                "text-sm font-bold truncate",
                                isPaid && "line-through opacity-75"
                              )}
                            >
                              {bill.name}
                            </p>
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              <PixelBadge variant="muted" icon="calendar">
                                Dia {bill.due_day}
                              </PixelBadge>
                              {category ? (
                                <PixelBadge variant="default" icon={category.icon as PixelIconName}>
                                  {category.name}
                                </PixelBadge>
                              ) : null}
                              {matchedTxId ? (
                                <PixelBadge variant="income" icon="sparkle">
                                  Achada no Extrato
                                </PixelBadge>
                              ) : null}
                              {!isPaid ? (
                                <PixelBadge variant="warning">+5 XP</PixelBadge>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-sm font-bold tabular-nums">
                            {formatBRL(bill.amount_cents, { hide })}
                          </span>
                          <PixelButton
                            variant="ghost"
                            size="sm"
                            icon="trash"
                            aria-label={`Remover conta ${bill.name}`}
                            onClick={() => void deleteRecurringBill(bill.id)}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : null}
          </PixelCard>

          {/* 3. Faturas dos Cartões (Accordion - Default Open) */}
          <PixelCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={openSections.cards}
                onClick={() => toggleSection("cards")}
                className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer py-1"
              >
                <PixelIcon
                  name="chevron-right"
                  size={15}
                  className={clsx("shrink-0 transition-transform", openSections.cards && "rotate-90")}
                />
                <PixelIcon name="card" size={18} color="var(--fin-accent, #7C3AED)" className="shrink-0" />
                <div className="min-w-0">
                  <h2
                    className="text-sm sm:text-base font-bold leading-tight truncate"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    Faturas dos Cartões
                  </h2>
                  <p className="text-[11px] sm:text-xs tabular-nums truncate" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    {cardInvoicesSummary.byCard.length}{" "}
                    {cardInvoicesSummary.byCard.length === 1 ? "cartão" : "cartões"} •{" "}
                    {formatBRL(cardInvoicesTotalCents, { hide })}
                  </p>
                </div>
              </button>
              <Link
                href="/cartoes"
                className="inline-flex items-center gap-1 min-h-[40px] px-2.5 py-1.5 text-xs font-bold shrink-0 pixel-press"
                style={{
                  backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                  color: "var(--fin-text, #111827)",
                  border: "2px solid var(--fin-border, #111827)",
                  borderRadius: "var(--fin-border-radius, 6px)",
                }}
              >
                <span>Cartões</span>
                <PixelIcon name="chevron-right" size={14} />
              </Link>
            </div>

            {openSections.cards ? (
              cardInvoicesSummary.byCard.length === 0 ? (
                <div
                  className="p-4 text-center text-xs"
                  style={{
                    backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                    border: "2px dashed var(--fin-border, #111827)",
                    color: "var(--fin-text-muted, #4B5563)",
                  }}
                >
                  Nenhuma fatura de cartão prevista para {formatMonthLabel(selectedMonth)}.
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {cardInvoicesSummary.byCard.map((cardInv) => (
                      <div
                        key={cardInv.cardId}
                        className="flex items-center justify-between gap-2 p-3"
                        style={{
                          backgroundColor: "var(--fin-surface, #FFFFFF)",
                          border: "2px solid var(--fin-border, #111827)",
                          borderLeftWidth: "6px",
                          borderLeftColor: cardInv.color || "var(--fin-accent, #7C3AED)",
                          borderRadius: "var(--fin-border-radius, 6px)",
                        }}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">{cardInv.cardName}</p>
                          <p className="text-[11px] truncate" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                            {cardInv.bankName}
                          </p>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <PixelBadge variant="expense" icon="calendar">
                              Vence dia {cardInv.dueDay}
                            </PixelBadge>
                            <PixelBadge variant="muted">
                              {cardInv.itemCount} {cardInv.itemCount === 1 ? "item" : "itens"}
                            </PixelBadge>
                          </div>
                        </div>
                        <span
                          className="text-base font-bold tabular-nums shrink-0"
                          style={{ color: "var(--fin-accent, #7C3AED)" }}
                        >
                          {formatBRL(cardInv.totalCents, { hide })}
                        </span>
                      </div>
                    ))}
                  </div>

                  {monthInstallments.length > 0 ? (
                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowCardItems((v) => !v)}
                        className="w-full min-h-[38px] px-3 py-1.5 flex items-center justify-between text-xs font-bold cursor-pointer"
                        style={{
                          backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                          border: "2px solid var(--fin-border, #111827)",
                          borderRadius: "var(--fin-border-radius, 6px)",
                        }}
                      >
                        <span>
                          {showCardItems
                            ? "Ocultar lançamentos das faturas"
                            : `Ver lançamentos das faturas (${monthInstallments.length})`}
                        </span>
                        <PixelIcon name={showCardItems ? "chevron-left" : "chevron-right"} size={14} />
                      </button>

                      {showCardItems ? (
                        <div className="space-y-1.5">
                          {monthInstallments.map((inst) => {
                            const purchase = purchaseMap.get(inst.purchase_id);
                            const card = cardMap.get(inst.card_id);
                            return (
                              <div
                                key={inst.id}
                                className="flex items-center justify-between gap-2 p-2.5"
                                style={{
                                  backgroundColor: "var(--fin-surface, #FFFFFF)",
                                  border: "2px solid var(--fin-border, #111827)",
                                  borderRadius: "var(--fin-border-radius, 6px)",
                                }}
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-bold truncate">
                                    {purchase?.user_label ?? "Compra no cartão"}
                                  </p>
                                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                    <PixelBadge variant="accent" icon="card">
                                      {card?.name ?? "Cartão"}
                                    </PixelBadge>
                                    <PixelBadge variant="muted">
                                      {inst.total_installments > 1
                                        ? `Parcela ${inst.installment_number}/${inst.total_installments}`
                                        : "À vista"}
                                    </PixelBadge>
                                    <PixelBadge
                                      variant={
                                        inst.status === "paid"
                                          ? "income"
                                          : inst.status === "reconciled"
                                            ? "warning"
                                            : "default"
                                      }
                                    >
                                      {inst.status === "paid"
                                        ? "Paga"
                                        : inst.status === "reconciled"
                                          ? "Conciliada"
                                          : "Aberta"}
                                    </PixelBadge>
                                  </div>
                                </div>
                                <span className="text-xs font-bold tabular-nums shrink-0">
                                  {formatBRL(inst.amount_cents, { hide })}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )
            ) : null}
          </PixelCard>

          {/* 4. Investimentos (Accordion) */}
          <PixelCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={openSections.investments}
                onClick={() => toggleSection("investments")}
                className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer py-1"
              >
                <PixelIcon
                  name="chevron-right"
                  size={15}
                  className={clsx("shrink-0 transition-transform", openSections.investments && "rotate-90")}
                />
                <PixelIcon name="gem" size={18} color="var(--fin-mp-color, #2563EB)" className="shrink-0" />
                <div className="min-w-0">
                  <h2
                    className="text-sm sm:text-base font-bold leading-tight truncate"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    Investimentos
                  </h2>
                  <p className="text-[11px] sm:text-xs tabular-nums truncate" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    {activeInvestments.length} {activeInvestments.length === 1 ? "plano" : "planos"} •{" "}
                    {formatBRL(investmentsCents, { hide })}/mês
                  </p>
                </div>
              </button>
              <PixelButton
                variant="secondary"
                size="sm"
                icon="plus"
                onClick={() => setInvestModalOpen(true)}
                className="shrink-0"
              >
                Investir
              </PixelButton>
            </div>

            {openSections.investments ? (
              activeInvestments.length === 0 ? (
                <div
                  className="p-4 text-center text-xs"
                  style={{
                    backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                    border: "2px dashed var(--fin-border, #111827)",
                    color: "var(--fin-text-muted, #4B5563)",
                  }}
                >
                  Nenhum plano de investimento ainda. Ex.: &quot;Tesouro Selic R$ 500/mês&quot;.
                </div>
              ) : (
                <div className="space-y-2">
                  {activeInvestments.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 p-2.5"
                      style={{
                        backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                        border: "2px solid var(--fin-border, #111827)",
                        borderRadius: "var(--fin-border-radius, 6px)",
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-9 w-9 flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: "var(--fin-surface, #FFFFFF)",
                            border: "2px solid var(--fin-border, #111827)",
                          }}
                        >
                          <PixelIcon
                            name={inv.sprite as PixelIconName}
                            size={18}
                            color="var(--fin-mp-color, #2563EB)"
                          />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">{inv.name}</p>
                          {totalIncomeCents > 0 ? (
                            <p className="text-[11px]" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                              {Math.round((inv.monthly_target_cents / totalIncomeCents) * 100)}% da renda
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className="text-sm font-bold tabular-nums"
                          style={{ color: "var(--fin-mp-color, #2563EB)" }}
                        >
                          {formatBRL(inv.monthly_target_cents, { hide })}
                        </span>
                        <PixelButton
                          variant="ghost"
                          size="sm"
                          icon="trash"
                          aria-label={`Remover investimento ${inv.name}`}
                          onClick={() => void deleteInvestmentPlan(inv.id)}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : null}
          </PixelCard>

          {/* 5. Limites por Categoria / Envelopes (Accordion) */}
          <PixelCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={openSections.envelopes}
                onClick={() => toggleSection("envelopes")}
                className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer py-1"
              >
                <PixelIcon
                  name="chevron-right"
                  size={15}
                  className={clsx("shrink-0 transition-transform", openSections.envelopes && "rotate-90")}
                />
                <PixelIcon name="potion" size={18} color="var(--fin-primary, #EC4899)" className="shrink-0" />
                <div className="min-w-0">
                  <h2
                    className="text-sm sm:text-base font-bold leading-tight truncate"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    {copy.envelopeLabel}
                  </h2>
                  <p className="text-[11px] sm:text-xs tabular-nums truncate" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    {monthBudgets.length} {monthBudgets.length === 1 ? "limite" : "limites"} •{" "}
                    {formatBRL(envelopesTotalCents, { hide })}
                  </p>
                </div>
              </button>
              <PixelButton
                variant="primary"
                size="sm"
                icon="plus"
                onClick={() => openEnvelopeEditor()}
                className="shrink-0"
              >
                Limite
              </PixelButton>
            </div>

            {openSections.envelopes ? (
              <div className="space-y-3">
                {monthBudgets.length === 0 ? (
                  <div
                    className="p-4 text-center text-xs space-y-2"
                    style={{
                      backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                      border: "2px dashed var(--fin-border, #111827)",
                      color: "var(--fin-text-muted, #4B5563)",
                    }}
                  >
                    <p>Nenhum limite configurado para {formatMonthLabel(selectedMonth)}.</p>
                    <p>Use &quot;Modelos&quot; (50/30/20 ou Base Zero) ou configure manualmente!</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {monthBudgets.map((env) => {
                      const category = categoryMap.get(env.category_id);
                      const spentCents = spentByCategory.get(env.category_id) ?? 0;
                      const potion = calculateEnvelopePotion(env.limit_cents, spentCents);
                      const potionColor = getPotionColor(potion.status);
                      const statusLabel = potion.isOverBudget
                        ? copy.envelopeStatus.empty
                        : copy.envelopeStatus[potion.status];

                      return (
                        <div
                          key={env.id}
                          className="p-3 space-y-2"
                          style={{
                            backgroundColor: "var(--fin-surface, #FFFFFF)",
                            border: "2px solid var(--fin-border, #111827)",
                            borderRadius: "var(--fin-border-radius, 6px)",
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="h-8 w-8 flex items-center justify-center shrink-0"
                                style={{
                                  backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                                  border: "2px solid var(--fin-border, #111827)",
                                }}
                              >
                                <PixelIcon
                                  name={(category?.icon as PixelIconName) ?? "potion"}
                                  size={16}
                                  color={category?.color ?? potionColor}
                                />
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-bold truncate">
                                  {category?.name ?? "Categoria"}
                                </p>
                                <PixelBadge
                                  variant={
                                    potion.isOverBudget
                                      ? "expense"
                                      : potion.status === "low"
                                        ? "warning"
                                        : potion.status === "full"
                                          ? "income"
                                          : "accent"
                                  }
                                >
                                  {statusLabel}
                                </PixelBadge>
                              </div>
                            </div>

                            <PixelButton
                              variant="ghost"
                              size="sm"
                              icon="edit"
                              aria-label={`Editar limite ${category?.name ?? ""}`}
                              onClick={() => openEnvelopeEditor(env.category_id, env.limit_cents)}
                            />
                          </div>

                          <PixelBar
                            icon="potion"
                            label={`Resta ${potion.fillPercent}%`}
                            rightLabel={`${formatBRL(spentCents, { hide })} / ${formatBRL(env.limit_cents, { hide })}`}
                            value={potion.fillPercent}
                            max={100}
                            color={potionColor}
                            pulse={potion.isOverBudget || potion.status === "low"}
                            segments={8}
                          />

                          <p
                            className="text-[11px] font-semibold tabular-nums"
                            style={{
                              color: potion.isOverBudget
                                ? "var(--fin-expense-color, #B91C1C)"
                                : "var(--fin-text-muted, #4B5563)",
                            }}
                          >
                            {potion.isOverBudget
                              ? `Estourou ${formatBRL(Math.abs(potion.remainingCents), { hide })} acima do limite`
                              : `Disponível: ${formatBRL(potion.remainingCents, { hide })}`}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Unbudgeted Real Spending Categories */}
                {unbudgetedCategories.length > 0 ? (
                  <div
                    className="p-3 space-y-2.5"
                    style={{
                      backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                      border: "2px dashed var(--fin-border, #111827)",
                      borderRadius: "var(--fin-border-radius, 6px)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <PixelIcon name="alert" size={15} color="#D97706" />
                        <p className="text-xs font-bold">
                          Gastos reais sem limite neste mês ({unbudgetedCategories.length})
                        </p>
                      </div>
                      <span className="text-[11px]" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                        Detectado no Extrato
                      </span>
                    </div>

                    <div className="space-y-2">
                      {unbudgetedCategories.map((item) => (
                        <div
                          key={item.category.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5"
                          style={{
                            backgroundColor: "var(--fin-surface, #FFFFFF)",
                            border: "2px solid var(--fin-border, #111827)",
                            borderRadius: "var(--fin-border-radius, 6px)",
                          }}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-8 w-8 flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                                border: "2px solid var(--fin-border, #111827)",
                              }}
                            >
                              <PixelIcon
                                name={(item.category.icon as PixelIconName) ?? "tag"}
                                size={15}
                                color={item.category.color}
                              />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate">{item.category.name}</p>
                              <p className="text-[11px] tabular-nums" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                                Gasto real: {formatBRL(item.spentCents, { hide })} • Média 3m:{" "}
                                {formatBRL(item.average3mCents, { hide })}
                              </p>
                            </div>
                          </div>

                          <PixelButton
                            variant="secondary"
                            size="sm"
                            icon="plus"
                            loading={submitting}
                            onClick={() =>
                              void handleQuickCreateEnvelope(
                                item.category.id,
                                item.suggestedLimitCents
                              )
                            }
                            className="shrink-0"
                          >
                            Criar limite (média 3m)
                          </PixelButton>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </PixelCard>

          {/* 6. Caçador de Assinaturas */}
          <PixelCard padding="md" className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-9 w-9 flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                    border: "2px solid var(--fin-border, #111827)",
                    borderRadius: "var(--fin-border-radius, 6px)",
                  }}
                >
                  <PixelIcon name="refresh" size={18} color="var(--fin-accent, #7C3AED)" />
                </span>
                <div className="min-w-0">
                  <h2
                    className="text-sm sm:text-base font-bold leading-tight truncate"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    Caçador de Assinaturas
                  </h2>
                  <p className="text-[11px] sm:text-xs" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    Serviços recorrentes detectados nos últimos 6 meses
                  </p>
                </div>
              </div>
              <PixelBadge variant={subscriptionsReport.items.length > 0 ? "accent" : "muted"}>
                {subscriptionsReport.items.length}{" "}
                {subscriptionsReport.items.length === 1 ? "ativa" : "ativas"}
              </PixelBadge>
            </div>

            {subscriptionsReport.items.length === 0 ? (
              <div
                className="p-4 text-center text-xs"
                style={{
                  backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                  border: "2px dashed var(--fin-border, #111827)",
                  color: "var(--fin-text-muted, #4B5563)",
                }}
              >
                Nenhuma assinatura recorrente detectada ainda. Quando streaming, apps ou clubes
                aparecerem no seu extrato, mostramos o custo mensal e anual aqui.
              </div>
            ) : (
              <div className="space-y-3">
                {/* Monthly = Annual summary callout */}
                <div
                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  style={{
                    backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                    border: "2px solid var(--fin-border, #111827)",
                    borderRadius: "var(--fin-border-radius, 6px)",
                  }}
                >
                  <span className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    Impacto total das assinaturas
                  </span>
                  <p
                    className="text-sm sm:text-base font-bold tabular-nums"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    <span style={{ color: "var(--fin-accent, #7C3AED)" }}>
                      {formatBRL(subscriptionsReport.totalMonthlyCents, { hide })}/mês
                    </span>{" "}
                    ={" "}
                    <span style={{ color: "var(--fin-expense-color, #B91C1C)" }}>
                      {formatBRL(subscriptionsReport.totalAnnualCents, { hide })}/ano
                    </span>
                  </p>
                </div>

                {/* Detected subscriptions list */}
                <div className="space-y-2">
                  {subscriptionsReport.items.map((sub) => (
                    <div
                      key={sub.key}
                      className="flex items-center justify-between gap-2 p-2.5"
                      style={{
                        backgroundColor: "var(--fin-surface, #FFFFFF)",
                        border: "2px solid var(--fin-border, #111827)",
                        borderRadius: "var(--fin-border-radius, 6px)",
                      }}
                    >
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold truncate">{sub.name}</p>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <PixelBadge variant={sub.source === "bill" ? "default" : "accent"}>
                            {sub.source === "bill"
                              ? "Conta fixa"
                              : `Detectada (${sub.monthsDetected}m)`}
                          </PixelBadge>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className="text-xs sm:text-sm font-bold">
                          {formatBRL(sub.monthlyCents, { hide })}/mês
                        </p>
                        <p className="text-[11px] font-semibold" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                          {formatBRL(sub.annualCents, { hide })}/ano
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </PixelCard>
        </div>
      ) : null}

      {/* SUB-TAB 2: CALENDÁRIO */}
      {activeTab === "calendar" ? (
        <div className="space-y-4">
          <PixelCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PixelIcon name="calendar" size={20} color="var(--fin-primary, #EC4899)" />
                <h2
                  className="text-base font-bold capitalize"
                  style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                >
                  Calendário — {formatMonthLabel(selectedMonth)}
                </h2>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <PixelBadge variant="income" icon="coin">Pagamento</PixelBadge>
                <PixelBadge variant="warning" icon="receipt">Conta Fixa</PixelBadge>
                <PixelBadge variant="accent" icon="lock">Fechamento</PixelBadge>
                <PixelBadge variant="expense" icon="card">Venc. Cartão</PixelBadge>
              </div>
            </div>

            {/* Weekday Headers */}
            <div className="grid grid-cols-7 gap-1 text-center">
              {WEEKDAY_LABELS.map((dayName) => (
                <div
                  key={dayName}
                  className="py-1 text-[11px] font-bold uppercase"
                  style={{ color: "var(--fin-text-muted, #4B5563)" }}
                >
                  {dayName}
                </div>
              ))}
            </div>

            {/* Calendar Grid */}
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: calendarData.firstWeekday }, (_, idx) => (
                <div key={`empty-${idx}`} className="min-h-[54px]" />
              ))}

              {Array.from({ length: calendarData.daysInMonth }, (_, idx) => {
                const day = idx + 1;
                const events = calendarData.eventsByDay.get(day) ?? [];
                const isSelected = selectedCalendarDay === day;
                const isoDay = `${selectedMonth}-${String(day).padStart(2, "0")}`;
                const isToday = isoDay === todayISO;

                const hasIncome = events.some((e) => e.kind === "income");
                const hasBill = events.some((e) => e.kind === "bill");
                const hasClose = events.some((e) => e.kind === "card_closing");
                const hasDue = events.some((e) => e.kind === "card_due");

                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setSelectedCalendarDay(day)}
                    aria-label={`Dia ${day}, ${events.length} eventos`}
                    className="min-h-[54px] p-1 flex flex-col items-center justify-between cursor-pointer text-left"
                    style={{
                      backgroundColor: isSelected
                        ? "var(--fin-primary, #EC4899)"
                        : isToday
                          ? "var(--fin-secondary, #FDE68A)"
                          : events.length > 0
                            ? "var(--fin-surface-alt, #FEF3C7)"
                            : "var(--fin-surface, #FFFFFF)",
                      color: isSelected
                        ? "var(--fin-primary-text, #111827)"
                        : "var(--fin-text, #111827)",
                      border: `2px solid ${
                        isSelected || isToday
                          ? "var(--fin-border, #111827)"
                          : "color-mix(in srgb, var(--fin-border, #111827) 35%, transparent)"
                      }`,
                      borderRadius: "var(--fin-border-radius, 4px)",
                    }}
                  >
                    <span className="text-xs font-bold leading-none tabular-nums self-start">
                      {day}
                    </span>

                    <div className="flex flex-wrap items-center justify-center gap-0.5 mt-1">
                      {hasIncome ? (
                        <PixelIcon name="coin" size={11} color="var(--fin-income-color, #15803D)" />
                      ) : null}
                      {hasBill ? (
                        <PixelIcon name="receipt" size={11} color="#D97706" />
                      ) : null}
                      {hasClose ? (
                        <PixelIcon name="lock" size={11} color="var(--fin-accent, #7C3AED)" />
                      ) : null}
                      {hasDue ? (
                        <PixelIcon name="card" size={11} color="var(--fin-expense-color, #B91C1C)" />
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </PixelCard>

          {/* Selected Day Details */}
          <PixelCard padding="md" className="space-y-3">
            <h3
              className="text-sm font-bold flex items-center gap-2"
              style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
            >
              <PixelIcon name="sparkle" size={16} color="var(--fin-accent, #7C3AED)" />
              {selectedCalendarDay
                ? `Eventos do dia ${selectedCalendarDay}`
                : "Toque em um dia no calendário para ver os detalhes"}
            </h3>

            {selectedCalendarDay !== null && activeDayEvents.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                Dia tranquilo! Nenhum pagamento, conta fixa ou vencimento de cartão nesta data.
              </p>
            ) : null}

            {activeDayEvents.length > 0 ? (
              <div className="space-y-2">
                {activeDayEvents.map((ev) => {
                  const icon: PixelIconName =
                    ev.kind === "income"
                      ? "coin"
                      : ev.kind === "bill"
                        ? "receipt"
                        : ev.kind === "card_closing"
                          ? "lock"
                          : "card";
                  const color =
                    ev.kind === "income"
                      ? "var(--fin-income-color, #15803D)"
                      : ev.kind === "bill"
                        ? "#D97706"
                        : ev.kind === "card_closing"
                          ? "var(--fin-accent, #7C3AED)"
                          : "var(--fin-expense-color, #B91C1C)";

                  return (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-2 p-2.5"
                      style={{
                        backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                        border: "2px solid var(--fin-border, #111827)",
                        borderRadius: "var(--fin-border-radius, 6px)",
                      }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <PixelIcon name={icon} size={18} color={color} className="shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">{ev.title}</p>
                          {ev.meta ? (
                            <p className="text-[11px]" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                              {ev.meta}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      {typeof ev.amountCents === "number" ? (
                        <span className="text-sm font-bold tabular-nums shrink-0" style={{ color }}>
                          {formatBRL(ev.amountCents, { hide })}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </PixelCard>
        </div>
      ) : null}

      {/* SUB-TAB 3: PROJEÇÃO 6 MESES */}
      {activeTab === "projection" ? (
        <div className="space-y-4">
          <PixelCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <PixelIcon name="chart" size={20} color="var(--fin-primary, #EC4899)" />
                <div>
                  <h2
                    className="text-base font-bold leading-tight"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    Projeção dos Próximos 6 Meses
                  </h2>
                  <p className="text-xs" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    Contas fixas + faturas completas dos cartões vs. renda prevista.
                  </p>
                </div>
              </div>
            </div>

            <PixelBarChart
              data={projectionChartData}
              height={230}
              valueLabel="Fixas + Faturas"
              secondaryLabel="Renda Prevista"
              secondaryColor="var(--fin-income-color, #15803D)"
              formatValue={(val) =>
                hide ? "R$ •••••" : formatBRL(Math.round(val * 100))
              }
              emptyMessage="Adicione contas fixas ou compras no cartão para projetar os próximos meses."
            />
          </PixelCard>

          {/* Breakdown Table */}
          <PixelCard padding="md" className="space-y-3">
            <h3
              className="text-sm font-bold flex items-center gap-2"
              style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
            >
              <PixelIcon name="scroll" size={16} color="var(--fin-accent, #7C3AED)" />
              Detalhamento Mês a Mês
            </h3>

            <div className="overflow-x-auto -mx-2 px-2">
              <table className="w-full text-xs border-collapse min-w-[320px]">
                <thead>
                  <tr
                    style={{
                      borderBottom: "2px solid var(--fin-border, #111827)",
                      color: "var(--fin-text-muted, #4B5563)",
                    }}
                  >
                    <th className="py-2 pr-2 text-left font-bold">Mês</th>
                    <th className="py-2 px-1.5 text-right font-bold">Fixas</th>
                    <th className="py-2 px-1.5 text-right font-bold">Faturas</th>
                    <th className="py-2 px-1.5 text-right font-bold">Sobra Est.</th>
                    <th className="py-2 pl-1.5 text-right font-bold">Clima</th>
                  </tr>
                </thead>
                <tbody>
                  {projectionMonths.map((row) => (
                    <tr
                      key={row.monthKey}
                      style={{
                        borderBottom: "1px dashed color-mix(in srgb, var(--fin-border, #111827) 35%, transparent)",
                      }}
                    >
                      <td className="py-2.5 pr-2 font-bold capitalize whitespace-nowrap">
                        {row.shortLabel}
                      </td>
                      <td className="py-2.5 px-1.5 text-right tabular-nums whitespace-nowrap">
                        {formatBRL(row.fixedBillsCents, { hide, compact: true })}
                      </td>
                      <td className="py-2.5 px-1.5 text-right tabular-nums whitespace-nowrap">
                        {formatBRL(row.invoicesCents, { hide, compact: true })}
                      </td>
                      <td
                        className="py-2.5 px-1.5 text-right font-bold tabular-nums whitespace-nowrap"
                        style={{
                          color:
                            row.freeAfterAllCents < 0
                              ? "var(--fin-expense-color, #B91C1C)"
                              : "var(--fin-income-color, #15803D)",
                        }}
                      >
                        {formatBRL(row.freeAfterAllCents, { hide, compact: true })}
                      </td>
                      <td className="py-2.5 pl-1.5 text-right whitespace-nowrap">
                        <PixelBadge
                          variant={
                            row.status === "deficit"
                              ? "expense"
                              : row.status === "tight"
                                ? "warning"
                                : "income"
                          }
                        >
                          {row.status === "deficit"
                            ? "Déficit"
                            : row.status === "tight"
                              ? "Aperto"
                              : "Tranquilo"}
                        </PixelBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PixelCard>
        </div>
      ) : null}

      {/* MODAL: RITUAL DO PAGAMENTO / DISTRIBUIR SALÁRIO */}
      <PixelModal
        open={ritualOpen}
        onClose={() => setRitualOpen(false)}
        title={copy.paydayAction}
        subtitle={`Distribua ${formatBRL(totalIncomeCents, { hide })} em 5 passos e ganhe +30 XP!`}
        icon="sparkle"
        footer={
          <div className="flex items-center justify-between gap-2">
            <PixelButton
              variant="ghost"
              size="sm"
              disabled={ritualStep === 0}
              onClick={() => setRitualStep((s) => Math.max(0, s - 1))}
            >
              Voltar
            </PixelButton>
            {ritualStep < RITUAL_STEPS.length - 1 ? (
              <PixelButton
                variant="primary"
                size="sm"
                icon="chevron-right"
                onClick={() => setRitualStep((s) => Math.min(RITUAL_STEPS.length - 1, s + 1))}
              >
                Próximo Passo
              </PixelButton>
            ) : (
              <PixelButton
                variant="primary"
                size="sm"
                icon="chest"
                loading={submitting}
                onClick={() => void handleFinishRitual()}
              >
                Concluir Ritual (+30 XP)
              </PixelButton>
            )}
          </div>
        }
      >
        <div className="space-y-4">
          <PixelBar
            label={`Passo ${ritualStep + 1} de ${RITUAL_STEPS.length}`}
            rightLabel={`${Math.round(((ritualStep + 1) / RITUAL_STEPS.length) * 100)}%`}
            value={ritualStep + 1}
            max={RITUAL_STEPS.length}
            color="var(--fin-primary, #EC4899)"
            segments={5}
          />

          <div
            className="p-4 space-y-3"
            style={{
              backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
              border: "2px solid var(--fin-border, #111827)",
              borderRadius: "var(--fin-border-radius, 6px)",
            }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="h-10 w-10 flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: "var(--fin-primary, #EC4899)",
                  color: "var(--fin-primary-text, #111827)",
                  border: "2px solid var(--fin-border, #111827)",
                }}
              >
                <PixelIcon name={RITUAL_STEPS[ritualStep].icon} size={20} />
              </span>
              <div>
                <h3
                  className="text-base font-bold"
                  style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                >
                  {RITUAL_STEPS[ritualStep].title}
                </h3>
                <p className="text-xs" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  {ritualBuckets[ritualStep].count} {ritualBuckets[ritualStep].unit}
                </p>
              </div>
            </div>

            <p className="text-xs leading-relaxed">
              {RITUAL_STEPS[ritualStep].desc}
            </p>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <div
                className="p-2.5"
                style={{
                  backgroundColor: "var(--fin-surface, #FFFFFF)",
                  border: "2px solid var(--fin-border, #111827)",
                }}
              >
                <p className="text-[11px] font-bold" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  Reservar nesta etapa
                </p>
                <p className="text-base font-bold tabular-nums mt-0.5">
                  {formatBRL(ritualBuckets[ritualStep].amount, { hide })}
                </p>
              </div>
              <div
                className="p-2.5"
                style={{
                  backgroundColor: "var(--fin-surface, #FFFFFF)",
                  border: "2px solid var(--fin-border, #111827)",
                }}
              >
                <p className="text-[11px] font-bold" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  Saldo restante após
                </p>
                <p
                  className="text-base font-bold tabular-nums mt-0.5"
                  style={{
                    color:
                      ritualBuckets[ritualStep].remainingAfter < 0
                        ? "var(--fin-expense-color, #B91C1C)"
                        : "var(--fin-income-color, #15803D)",
                  }}
                >
                  {formatBRL(ritualBuckets[ritualStep].remainingAfter, { hide })}
                </p>
              </div>
            </div>
          </div>

          {/* Step pills summary */}
          <div className="space-y-1.5">
            {RITUAL_STEPS.map((st, idx) => (
              <button
                key={st.key}
                type="button"
                onClick={() => setRitualStep(idx)}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold cursor-pointer"
                style={{
                  backgroundColor:
                    idx === ritualStep
                      ? "var(--fin-secondary, #FDE68A)"
                      : idx < ritualStep
                        ? "color-mix(in srgb, var(--fin-income-color, #15803D) 14%, var(--fin-surface, #FFFFFF))"
                        : "var(--fin-surface, #FFFFFF)",
                  border: "2px solid var(--fin-border, #111827)",
                }}
              >
                <span className="flex items-center gap-2">
                  <PixelIcon name={idx < ritualStep ? "check" : st.icon} size={14} />
                  <span>{st.title}</span>
                </span>
                <span className="tabular-nums">
                  {formatBRL(ritualBuckets[idx].amount, { hide })}
                </span>
              </button>
            ))}
          </div>
        </div>
      </PixelModal>

      {/* MODAL: MODELOS (50/30/20 ou BASE ZERO) */}
      <PixelModal
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
        title="Modelos de Orçamento"
        subtitle="Aplique uma regra pronta baseada na sua renda do mês"
        icon="sliders"
        footer={
          <div className="flex justify-end gap-2">
            <PixelButton variant="ghost" size="sm" onClick={() => setTemplateOpen(false)}>
              Cancelar
            </PixelButton>
            <PixelButton
              variant="primary"
              size="sm"
              icon="check"
              loading={submitting}
              onClick={() => void handleApplyTemplate()}
            >
              Aplicar nos Envelopes
            </PixelButton>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  id: "50_30_20" as const,
                  title: "Regra 50 / 30 / 20",
                  desc: "50% Essenciais, 30% Desejos e Envelopes, 20% Metas e Investimentos.",
                },
                {
                  id: "zero_based" as const,
                  title: "Base Zero",
                  desc: "60% Essenciais, 20% Envelopes controlados, 20% Metas — cada real com destino.",
                },
              ]
            ).map((opt) => {
              const active = selectedTemplate === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedTemplate(opt.id)}
                  className="p-3 text-left cursor-pointer space-y-1"
                  style={{
                    backgroundColor: active
                      ? "var(--fin-secondary, #FDE68A)"
                      : "var(--fin-surface, #FFFFFF)",
                    border: "var(--fin-border-width, 3px) solid var(--fin-border, #111827)",
                    borderRadius: "var(--fin-border-radius, 6px)",
                    boxShadow: active ? "none" : "var(--fin-shadow, 4px 4px 0px #111827)",
                  }}
                >
                  <p
                    className="text-sm font-bold"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    {opt.title}
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>

          <div
            className="p-3 space-y-2"
            style={{
              backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
              border: "2px solid var(--fin-border, #111827)",
            }}
          >
            <p className="text-xs font-bold">
              Prévia para renda de {formatBRL(totalIncomeCents, { hide })}:
            </p>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div
                className="p-2"
                style={{ backgroundColor: "var(--fin-surface, #FFFFFF)", border: "2px solid var(--fin-border, #111827)" }}
              >
                <p className="text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  Essenciais
                </p>
                <p className="text-xs font-bold tabular-nums mt-0.5">
                  {formatBRL(templatePreview.essentialsCents, { hide })}
                </p>
              </div>
              <div
                className="p-2"
                style={{ backgroundColor: "var(--fin-surface, #FFFFFF)", border: "2px solid var(--fin-border, #111827)" }}
              >
                <p className="text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  Envelopes
                </p>
                <p className="text-xs font-bold tabular-nums mt-0.5" style={{ color: "var(--fin-primary, #EC4899)" }}>
                  {formatBRL(templatePreview.wantsCents, { hide })}
                </p>
              </div>
              <div
                className="p-2"
                style={{ backgroundColor: "var(--fin-surface, #FFFFFF)", border: "2px solid var(--fin-border, #111827)" }}
              >
                <p className="text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  Metas
                </p>
                <p className="text-xs font-bold tabular-nums mt-0.5" style={{ color: "var(--fin-income-color, #15803D)" }}>
                  {formatBRL(templatePreview.savingsCents, { hide })}
                </p>
              </div>
            </div>
            <p className="text-[11px]" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
              Ao confirmar, distribuiremos o valor de Envelopes automaticamente entre Mercado, Alimentação, Lazer e Transporte para {formatMonthLabel(selectedMonth)}.
            </p>
          </div>
        </div>
      </PixelModal>

      {/* MODAL: FECHAR MÊS */}
      <PixelModal
        open={closingOpen}
        onClose={() => setClosingOpen(false)}
        title={`Fechar ${formatMonthLabel(selectedMonth)}`}
        subtitle="Registre o fechamento e evolua seu Foguinho!"
        icon="flame"
        footer={
          <div className="flex justify-end gap-2">
            <PixelButton variant="ghost" size="sm" onClick={() => setClosingOpen(false)}>
              Agora não
            </PixelButton>
            <PixelButton
              variant="primary"
              size="sm"
              icon="flame"
              loading={submitting}
              onClick={() => void handleCloseMonth()}
            >
              Confirmar Fechamento
            </PixelButton>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5" style={{ backgroundColor: "var(--fin-surface-alt, #FEF3C7)", border: "2px solid var(--fin-border, #111827)" }}>
              <p className="text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted, #4B5563)" }}>Renda</p>
              <p className="text-xs font-bold tabular-nums mt-0.5" style={{ color: "var(--fin-income-color, #15803D)" }}>
                {formatBRL(totalIncomeCents, { hide })}
              </p>
            </div>
            <div className="p-2.5" style={{ backgroundColor: "var(--fin-surface-alt, #FEF3C7)", border: "2px solid var(--fin-border, #111827)" }}>
              <p className="text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted, #4B5563)" }}>Gasto Real</p>
              <p className="text-xs font-bold tabular-nums mt-0.5" style={{ color: "var(--fin-expense-color, #B91C1C)" }}>
                {formatBRL(actualSpentCents, { hide })}
              </p>
            </div>
            <div className="p-2.5" style={{ backgroundColor: "var(--fin-surface-alt, #FEF3C7)", border: "2px solid var(--fin-border, #111827)" }}>
              <p className="text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted, #4B5563)" }}>Guardado</p>
              <p className="text-xs font-bold tabular-nums mt-0.5" style={{ color: "var(--fin-mp-color, #2563EB)" }}>
                {formatBRL(actualSavedCents, { hide })}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <PixelBadge variant={closingWithinBudget ? "income" : "expense"} icon={closingWithinBudget ? "check" : "alert"}>
              {closingWithinBudget ? "Dentro do Orçamento (+80 XP)" : "Acima do Orçamento"}
            </PixelBadge>
            <PixelBadge variant={closingGoalsMet ? "income" : "warning"} icon={closingGoalsMet ? "trophy" : "shield"}>
              {closingGoalsMet ? "Metas Batidas (+100 XP)" : "Metas Parciais"}
            </PixelBadge>
          </div>

          <div
            className="p-3 flex items-center gap-3"
            style={{
              backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
              border: "2px solid var(--fin-border, #111827)",
            }}
          >
            <PixelIcon
              name="flame"
              size={28}
              color={getFlameStage(closingStreakPreview.newMonths).color}
              className="shrink-0"
            />
            <div className="text-xs space-y-0.5">
              <p className="font-bold">
                Foguinho após fechamento: {closingStreakPreview.newMonths}{" "}
                {closingStreakPreview.newMonths === 1 ? "mês" : "meses"} (
                {getFlameStage(closingStreakPreview.newMonths).label})
              </p>
              <p style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                {closingStreakPreview.shieldConsumed
                  ? "Um Escudo de Sequência será usado para proteger seu Foguinho!"
                  : closingGoalsMet
                    ? "Sua sequência vai subir +1 mês e render +60 moedas!"
                    : "Sem escudo disponível, o Foguinho recomeça do zero."}
              </p>
            </div>
          </div>
        </div>
      </PixelModal>

      {/* MODAL: NOVA RENDA */}
      <PixelModal
        open={incomeModalOpen}
        onClose={() => setIncomeModalOpen(false)}
        title="Nova Renda"
        subtitle="Salário, freela, aluguel recebido ou extra"
        icon="coin"
      >
        <form onSubmit={(e) => void handleAddIncome(e)} className="space-y-3">
          <PixelInput
            label="Nome da Renda"
            placeholder="Ex.: Salário Principal, Freela Design"
            value={incomeName}
            onChange={(e) => setIncomeName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <PixelInput
              label="Valor (R$)"
              placeholder="Ex.: 4500,00"
              inputMode="decimal"
              value={incomeAmount}
              onChange={(e) => setIncomeAmount(e.target.value)}
              required
            />
            <PixelInput
              label="Dia do Recebimento"
              type="number"
              min={1}
              max={31}
              value={incomeDay}
              onChange={(e) => setIncomeDay(e.target.value)}
              required
            />
          </div>
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer py-1">
            <input
              type="checkbox"
              checked={incomeRecurring}
              onChange={(e) => setIncomeRecurring(e.target.checked)}
              className="h-4 w-4 accent-[var(--fin-primary,#EC4899)]"
            />
            <span>Repetir todo mês automaticamente</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <PixelButton variant="ghost" size="sm" onClick={() => setIncomeModalOpen(false)}>
              Cancelar
            </PixelButton>
            <PixelButton type="submit" variant="primary" size="sm" icon="check" loading={submitting}>
              Salvar Renda
            </PixelButton>
          </div>
        </form>
      </PixelModal>

      {/* MODAL: NOVA CONTA FIXA */}
      <PixelModal
        open={billModalOpen}
        onClose={() => setBillModalOpen(false)}
        title="Nova Conta Fixa"
        subtitle="Contas recorrentes para seu checklist mensal"
        icon="receipt"
      >
        <form onSubmit={(e) => void handleAddBill(e)} className="space-y-3">
          <PixelInput
            label="Nome da Conta"
            placeholder="Ex.: Aluguel, Energia, Internet"
            value={billName}
            onChange={(e) => setBillName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <PixelInput
              label="Valor Estimado (R$)"
              placeholder="Ex.: 180,00"
              inputMode="decimal"
              value={billAmount}
              onChange={(e) => setBillAmount(e.target.value)}
              required
            />
            <PixelInput
              label="Dia de Vencimento"
              type="number"
              min={1}
              max={31}
              value={billDay}
              onChange={(e) => setBillDay(e.target.value)}
              required
            />
          </div>
          <PixelSelect
            label="Categoria"
            value={billCategoryId}
            onChange={(e) => setBillCategoryId(e.target.value)}
            options={[
              { value: "", label: "Sem categoria" },
              ...expenseCategories.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <PixelInput
            label="Palavra-chave no Extrato (opcional)"
            placeholder="Ex.: ENEL, VIVO FIBRA"
            helperText="Usada para detectar automaticamente quando o pagamento cair no extrato."
            value={billKeyword}
            onChange={(e) => setBillKeyword(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <PixelButton variant="ghost" size="sm" onClick={() => setBillModalOpen(false)}>
              Cancelar
            </PixelButton>
            <PixelButton type="submit" variant="primary" size="sm" icon="check" loading={submitting}>
              Salvar Conta
            </PixelButton>
          </div>
        </form>
      </PixelModal>

      {/* MODAL: NOVO INVESTIMENTO */}
      <PixelModal
        open={investModalOpen}
        onClose={() => setInvestModalOpen(false)}
        title="Novo Investimento Mensal"
        subtitle="Ex.: Tesouro Selic, CDB ou FIIs"
        icon="gem"
      >
        <form onSubmit={(e) => void handleAddInvestment(e)} className="space-y-3">
          <PixelInput
            label="Nome do Investimento"
            placeholder="Ex.: Tesouro Selic R$ 500/mês"
            value={investName}
            onChange={(e) => setInvestName(e.target.value)}
            required
          />
          <PixelInput
            label="Aporte Mensal (R$)"
            placeholder="Ex.: 500,00"
            inputMode="decimal"
            value={investAmount}
            onChange={(e) => setInvestAmount(e.target.value)}
            required
          />
          <div>
            <p className="text-xs font-bold uppercase mb-1.5">Ícone Pixel</p>
            <div className="grid grid-cols-6 gap-1.5">
              {INVESTMENT_SPRITES.map((sp) => {
                const active = investSprite === sp.value;
                return (
                  <button
                    key={sp.value}
                    type="button"
                    aria-label={sp.label}
                    onClick={() => setInvestSprite(sp.value)}
                    className="min-h-[44px] flex items-center justify-center cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? "var(--fin-primary, #EC4899)"
                        : "var(--fin-surface-alt, #FEF3C7)",
                      border: "2px solid var(--fin-border, #111827)",
                    }}
                  >
                    <PixelIcon name={sp.value} size={18} />
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <PixelButton variant="ghost" size="sm" onClick={() => setInvestModalOpen(false)}>
              Cancelar
            </PixelButton>
            <PixelButton type="submit" variant="primary" size="sm" icon="check" loading={submitting}>
              Salvar Plano
            </PixelButton>
          </div>
        </form>
      </PixelModal>

      {/* MODAL: PLANO INTELIGENTE (3 MESES) */}
      <PixelModal
        open={smartPlanOpen}
        onClose={() => setSmartPlanOpen(false)}
        title="Montar Plano Inteligente (3m)"
        subtitle="Detectamos sua renda, contas recorrentes e médias reais dos últimos 3 meses"
        icon="bot"
        maxWidthClass="sm:max-w-xl"
        footer={
          <div className="flex justify-end gap-2">
            <PixelButton variant="ghost" size="sm" onClick={() => setSmartPlanOpen(false)}>
              Fechar
            </PixelButton>
          </div>
        }
      >
        <div className="space-y-4">
          {/* 1. Renda Média (3m) */}
          <div
            className="p-3 space-y-2.5"
            style={{
              backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
              border: "2px solid var(--fin-border, #111827)",
              borderRadius: "var(--fin-border-radius, 6px)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <PixelIcon name="coin" size={18} color="var(--fin-income-color, #15803D)" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">1. Renda Média Detectada</h3>
                  <p className="text-[11px]" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    {averageIncome3m.monthsCount > 0
                      ? `Baseado em ${averageIncome3m.monthsCount} ${averageIncome3m.monthsCount === 1 ? "mês" : "meses"} de entradas no Extrato`
                      : "Nenhuma entrada registrada nos últimos 3 meses"}
                  </p>
                </div>
              </div>
              {averageIncome3m.averageCents > 0 ? (
                <span
                  className="text-sm font-bold tabular-nums shrink-0"
                  style={{ color: "var(--fin-income-color, #15803D)" }}
                >
                  {formatBRL(averageIncome3m.averageCents, { hide })}
                </span>
              ) : null}
            </div>

            {averageIncome3m.averageCents > 0 ? (
              <PixelButton
                variant="secondary"
                size="sm"
                icon="plus"
                fullWidth
                loading={submitting}
                onClick={() => void handleAddSmartIncome()}
              >
                Adicionar como Renda
              </PixelButton>
            ) : null}
          </div>

          {/* 2. Contas Fixas Recorrentes Detectadas */}
          <div
            className="p-3 space-y-2.5"
            style={{
              backgroundColor: "var(--fin-surface, #FFFFFF)",
              border: "2px solid var(--fin-border, #111827)",
              borderRadius: "var(--fin-border-radius, 6px)",
            }}
          >
            <div className="flex items-center gap-2">
              <PixelIcon name="receipt" size={18} color="var(--fin-primary, #EC4899)" />
              <div>
                <h3 className="text-sm font-bold">2. Contas Fixas Recorrentes</h3>
                <p className="text-[11px]" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  Cobranças que se repetiram em 2 ou mais meses no seu histórico
                </p>
              </div>
            </div>

            {recurringSuggestions.length === 0 ? (
              <p className="text-xs py-2" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                Nenhuma nova conta recorrente detectada (ou todas já estão no seu checklist!).
              </p>
            ) : (
              <div className="space-y-2">
                {recurringSuggestions.map((sug) => {
                  const isAdded = Boolean(addedSmartBills[sug.key]);
                  return (
                    <div
                      key={sug.key}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5"
                      style={{
                        backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                        border: "2px solid var(--fin-border, #111827)",
                        borderRadius: "var(--fin-border-radius, 6px)",
                      }}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{sug.name}</p>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <PixelBadge variant="muted" icon="calendar">
                            Dia {sug.typicalDueDay}
                          </PixelBadge>
                          <PixelBadge variant="accent">
                            {sug.monthsDetected} meses
                          </PixelBadge>
                          <span className="text-xs font-bold tabular-nums">
                            {formatBRL(sug.averageAmountCents, { hide })}
                          </span>
                        </div>
                      </div>
                      <PixelButton
                        variant={isAdded ? "ghost" : "secondary"}
                        size="sm"
                        icon={isAdded ? "check" : "plus"}
                        disabled={isAdded}
                        loading={submitting}
                        onClick={() => void handleAddSmartBill(sug)}
                        className="shrink-0"
                      >
                        {isAdded ? "Adicionada" : "Adicionar conta fixa"}
                      </PixelButton>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Envelopes Sugeridos (Média 3 meses) */}
          <div
            className="p-3 space-y-2.5"
            style={{
              backgroundColor: "var(--fin-surface, #FFFFFF)",
              border: "2px solid var(--fin-border, #111827)",
              borderRadius: "var(--fin-border-radius, 6px)",
            }}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PixelIcon name="potion" size={18} color="var(--fin-primary, #EC4899)" />
                <div>
                  <h3 className="text-sm font-bold">3. Envelopes Sugeridos (Média 3m)</h3>
                  <p className="text-[11px]" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                    Limites realistas baseados no seu gasto real por categoria
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={smartChallenge10}
                onClick={() => setSmartChallenge10((v) => !v)}
                className="min-h-[38px] px-2.5 py-1.5 inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer self-start sm:self-auto"
                style={{
                  backgroundColor: smartChallenge10
                    ? "var(--fin-income-color, #15803D)"
                    : "var(--fin-surface-alt, #FEF3C7)",
                  color: smartChallenge10 ? "#FFFFFF" : "var(--fin-text, #111827)",
                  border: "2px solid var(--fin-border, #111827)",
                  borderRadius: "var(--fin-border-radius, 6px)",
                }}
              >
                <PixelIcon
                  name={smartChallenge10 ? "check" : "sparkle"}
                  size={13}
                  color={smartChallenge10 ? "#FFFFFF" : "var(--fin-primary, #EC4899)"}
                />
                <span>-10% Desafio Economia</span>
              </button>
            </div>

            {envelopeSuggestions3m.length === 0 ? (
              <p className="text-xs py-2" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                Categorize algumas despesas no Extrato para receber sugestões automáticas de envelopes.
              </p>
            ) : (
              <>
                <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                  {envelopeSuggestions3m.map((sug) => {
                    const adjustedLimit = getAdjustedSmartLimit(sug.suggestedLimitCents);
                    return (
                      <div
                        key={sug.categoryId}
                        className="flex items-center justify-between gap-2 px-2.5 py-2"
                        style={{
                          backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                          border: "2px solid var(--fin-border, #111827)",
                          borderRadius: "var(--fin-border-radius, 6px)",
                        }}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">{sug.categoryName}</p>
                          <p className="text-[11px] tabular-nums" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                            Média real: {formatBRL(sug.averageMonthlyCents, { hide })}/mês ({sug.monthsActive}m)
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className="text-xs font-bold tabular-nums"
                            style={{ color: "var(--fin-primary, #EC4899)" }}
                          >
                            {formatBRL(adjustedLimit, { hide })}
                          </p>
                          {smartChallenge10 ? (
                            <p className="text-[10px] font-bold" style={{ color: "var(--fin-income-color, #15803D)" }}>
                              -10% aplicado
                            </p>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <PixelButton
                  variant="primary"
                  size="sm"
                  icon="chest"
                  fullWidth
                  loading={submitting}
                  onClick={() => void handleApplyAllSmartEnvelopes()}
                >
                  Aplicar todos os envelopes ({envelopeSuggestions3m.length})
                </PixelButton>
              </>
            )}
          </div>
        </div>
      </PixelModal>

      {/* MODAL: CONFIGURAR ENVELOPE */}
      <PixelModal
        open={envelopeModalOpen}
        onClose={() => setEnvelopeModalOpen(false)}
        title="Configurar Envelope"
        subtitle={`Limite de gastos para ${formatMonthLabel(selectedMonth)}`}
        icon="potion"
      >
        <form onSubmit={(e) => void handleSaveEnvelope(e)} className="space-y-3">
          <PixelSelect
            label="Categoria"
            value={envCategoryId}
            onChange={(e) => setEnvCategoryId(e.target.value)}
            options={expenseCategories.map((c) => ({ value: c.id, label: c.name }))}
            required
          />
          <PixelInput
            label="Limite do Mês (R$)"
            placeholder="Ex.: 600,00"
            inputMode="decimal"
            value={envLimit}
            onChange={(e) => setEnvLimit(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <PixelButton variant="ghost" size="sm" onClick={() => setEnvelopeModalOpen(false)}>
              Cancelar
            </PixelButton>
            <PixelButton type="submit" variant="primary" size="sm" icon="check" loading={submitting}>
              Salvar Envelope
            </PixelButton>
          </div>
        </form>
      </PixelModal>
    </div>
  );
}
