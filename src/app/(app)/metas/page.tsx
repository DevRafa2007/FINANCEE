"use client";

import React, { useMemo, useState } from "react";
import clsx from "clsx";
import { useFinance } from "@/lib/store/FinanceContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import { getAppCopy } from "@/lib/domain/copy-mode";
import {
  calculateCompoundProjection,
  calculateEmergencyFundTarget,
} from "@/lib/domain/analytics-6m";
import {
  calculateDebtBossStatus,
  calculateGoalPlan,
  calculateGoalScheduleStatus,
  checkMilestoneChests,
  GOAL_MILESTONES,
} from "@/lib/domain/goals";
import { getFlameStage } from "@/lib/domain/gamification";
import {
  addMonths,
  formatBRL,
  formatMonthLabel,
  getCurrentDateISO,
  getCurrentMonthKey,
  getDaysInMonth,
  parseBRLToCents,
  parseDateParts,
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
import type { Goal, GoalKind, Priority } from "@/types/finance";

type MetasTab = "savings" | "debts" | "map" | "compound";

const GOAL_SPRITE_OPTIONS: ReadonlyArray<{ value: PixelIconName; label: string }> = [
  { value: "shop", label: "Loja" },
  { value: "ship", label: "Viagem" },
  { value: "home", label: "Casa" },
  { value: "gem", label: "Reserva" },
  { value: "chest", label: "Tesouro" },
  { value: "crown", label: "Sonho" },
  { value: "heart", label: "Saúde" },
  { value: "book", label: "Estudos" },
  { value: "star", label: "Estrela" },
  { value: "dragon", label: "Dragão" },
];

const COLOR_SWATCHES = [
  "#F59E0B",
  "#EC4899",
  "#7C3AED",
  "#38BDF8",
  "#10B981",
  "#EF4444",
  "#F97316",
  "#6366F1",
] as const;

const FLAME_STAGES = [
  { key: "apagado", label: "Apagado", min: 0, color: "#94A3B8" },
  { key: "faisca", label: "Faísca", min: 1, color: "#FACC15" },
  { key: "chama", label: "Chama", min: 3, color: "#FB923C" },
  { key: "fogueira", label: "Fogueira", min: 6, color: "#F97316" },
  { key: "dragao", label: "Dragão", min: 12, color: "#EF4444" },
] as const;

function formatRatePercent(rate: number): string {
  return (rate * 100).toFixed(1).replace(".", ",");
}

function formatDatePtBr(isoDate: string): string {
  try {
    const { year, month, day } = parseDateParts(isoDate);
    return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
  } catch {
    return isoDate;
  }
}

function shiftIsoDateByMonths(isoDate: string, deltaMonths: number): string {
  try {
    const { year, month, day } = parseDateParts(isoDate);
    const baseMonth = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
    const shiftedMonth = addMonths(baseMonth, deltaMonths);
    const next = parseMonthKey(shiftedMonth);
    const clampedDay = Math.min(day, getDaysInMonth(next.year, next.month));
    return `${shiftedMonth}-${String(clampedDay).padStart(2, "0")}`;
  } catch {
    return isoDate;
  }
}

function simulateMonthsToTarget(
  targetCents: number,
  currentCents: number,
  monthlyContributionCents: number,
  monthlyYieldRate: number
): number | null {
  if (currentCents >= targetCents) return 0;
  if (monthlyContributionCents <= 0 && (monthlyYieldRate <= 0 || currentCents <= 0)) {
    return null;
  }

  let balance = currentCents;
  let months = 0;
  while (balance < targetCents && months < 600) {
    balance = Math.round(balance * (1 + Math.max(0, monthlyYieldRate))) + monthlyContributionCents;
    months += 1;
  }
  return months >= 600 && balance < targetCents ? null : months;
}

function getPriorityLabel(priority: Priority): string {
  if (priority === "high") return "Alta";
  if (priority === "medium") return "Média";
  return "Baixa";
}

function getBossPhaseInfo(phase: "full" | "enraged" | "critical" | "defeated"): {
  label: string;
  variant: "expense" | "warning" | "accent" | "income";
  color: string;
} {
  switch (phase) {
    case "defeated":
      return { label: "Derrotado", variant: "income", color: "var(--fin-income-color, #15803D)" };
    case "critical":
      return { label: "Crítico", variant: "warning", color: "#F59E0B" };
    case "enraged":
      return { label: "Furioso", variant: "expense", color: "#EA580C" };
    case "full":
    default:
      return { label: "Cheio", variant: "expense", color: "var(--fin-hp-color, #DC2626)" };
  }
}

interface WhatIfDrawerProps {
  goal: Goal;
  todayISO: string;
  currentMonthKey: string;
  hide: boolean;
}

function WhatIfDrawer({ goal, todayISO, currentMonthKey, hide }: WhatIfDrawerProps) {
  const basePlan = useMemo(
    () =>
      calculateGoalPlan({
        targetCents: goal.target_cents,
        currentCents: goal.current_cents,
        deadlineISO: goal.deadline,
        monthlyYieldRate: goal.monthly_yield_rate,
        todayISO,
      }),
    [goal.current_cents, goal.deadline, goal.monthly_yield_rate, goal.target_cents, todayISO]
  );

  const minDelta = Math.max(-18, -(Math.max(1, basePlan.monthsRemaining - 1)));
  const maxDelta = 24;
  const [deadlineDelta, setDeadlineDelta] = useState(0);

  const minContrib = 5000;
  const maxContrib = Math.max(
    50000,
    Math.min(goal.target_cents, Math.max(basePlan.simpleMonthlyCents * 3, 200000))
  );
  const defaultContrib = Math.max(
    minContrib,
    Math.min(maxContrib, basePlan.compoundMonthlyCents || 25000)
  );
  const [customMonthlyCents, setCustomMonthlyCents] = useState<number>(defaultContrib);

  const shiftedDeadlineISO = useMemo(
    () => shiftIsoDateByMonths(goal.deadline, deadlineDelta),
    [deadlineDelta, goal.deadline]
  );

  const deadlineSimulation = useMemo(
    () =>
      calculateGoalPlan({
        targetCents: goal.target_cents,
        currentCents: goal.current_cents,
        deadlineISO: shiftedDeadlineISO,
        monthlyYieldRate: goal.monthly_yield_rate,
        todayISO,
      }),
    [goal.current_cents, goal.monthly_yield_rate, goal.target_cents, shiftedDeadlineISO, todayISO]
  );

  const simulatedMonths = useMemo(
    () =>
      simulateMonthsToTarget(
        goal.target_cents,
        goal.current_cents,
        customMonthlyCents,
        goal.monthly_yield_rate
      ),
    [customMonthlyCents, goal.current_cents, goal.monthly_yield_rate, goal.target_cents]
  );

  const projectedFinishLabel =
    simulatedMonths === null
      ? "Mais de 50 anos"
      : simulatedMonths === 0
        ? "Concluída agora!"
        : formatMonthLabel(addMonths(currentMonthKey, simulatedMonths));

  return (
    <div
      className="p-3 space-y-3.5 text-xs"
      style={{
        backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
        border: "2px solid var(--fin-border, #111827)",
        borderRadius: "var(--fin-border-radius, 6px)",
      }}
    >
      <div className="flex items-center gap-1.5 font-bold">
        <PixelIcon name="sliders" size={14} color="var(--fin-accent, #7C3AED)" />
        <span>Simulador &quot;E se...?&quot; (ao vivo)</span>
      </div>

      {/* Slider 1: Adjust Deadline */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold">1. Ajustar prazo</span>
          <span className="font-bold tabular-nums" style={{ color: "var(--fin-accent, #7C3AED)" }}>
            {deadlineDelta === 0
              ? "Prazo original"
              : deadlineDelta > 0
                ? `+${deadlineDelta} ${deadlineDelta === 1 ? "mês" : "meses"}`
                : `${deadlineDelta} ${deadlineDelta === -1 ? "mês" : "meses"}`}
          </span>
        </div>
        <input
          type="range"
          min={minDelta}
          max={maxDelta}
          step={1}
          value={deadlineDelta}
          onChange={(e) => setDeadlineDelta(Number(e.target.value))}
          aria-label="Ajustar prazo em meses"
          className="w-full accent-[var(--fin-accent,#7C3AED)] cursor-pointer"
        />
        <div
          className="flex flex-wrap items-center justify-between gap-1 p-2"
          style={{
            backgroundColor: "var(--fin-surface, #FFFFFF)",
            border: "2px solid var(--fin-border, #111827)",
          }}
        >
          <span style={{ color: "var(--fin-text-muted, #4B5563)" }}>
            Novo prazo: <strong>{formatDatePtBr(shiftedDeadlineISO)}</strong> ({deadlineSimulation.monthsRemaining}m)
          </span>
          <span className="font-bold tabular-nums" style={{ color: "var(--fin-income-color, #15803D)" }}>
            {formatBRL(deadlineSimulation.compoundMonthlyCents, { hide })}/mês
          </span>
        </div>
      </div>

      {/* Slider 2: Adjust Monthly Contribution */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold">2. Ajustar aporte mensal</span>
          <span className="font-bold tabular-nums" style={{ color: "var(--fin-primary, #EC4899)" }}>
            {formatBRL(customMonthlyCents, { hide })}/mês
          </span>
        </div>
        <input
          type="range"
          min={minContrib}
          max={maxContrib}
          step={5000}
          value={customMonthlyCents}
          onChange={(e) => setCustomMonthlyCents(Number(e.target.value))}
          aria-label="Ajustar valor do aporte mensal"
          className="w-full accent-[var(--fin-primary,#EC4899)] cursor-pointer"
        />
        <div
          className="flex flex-wrap items-center justify-between gap-1 p-2"
          style={{
            backgroundColor: "var(--fin-surface, #FFFFFF)",
            border: "2px solid var(--fin-border, #111827)",
          }}
        >
          <span style={{ color: "var(--fin-text-muted, #4B5563)" }}>
            Conclusão estimada:
          </span>
          <span className="font-bold capitalize" style={{ color: "var(--fin-mp-color, #2563EB)" }}>
            {projectedFinishLabel}
            {simulatedMonths !== null && simulatedMonths > 0 ? ` (${simulatedMonths}m)` : ""}
          </span>
        </div>
      </div>
    </div>
  );
}

export default function MetasPage() {
  const {
    state: fullState,
    bankFilter,
    addGoal,
    deleteGoal,
    contributeToGoal,
    claimGoalMilestone,
    buyStreakShield,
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
  const currentMonthKey = getCurrentMonthKey();

  const [activeTab, setActiveTab] = useState<MetasTab>("savings");
  const [emergencyMonths, setEmergencyMonths] = useState<3 | 6>(6);
  const [creatingEmergency, setCreatingEmergency] = useState(false);

  // Compound Interest Simulator state
  const [simMonthlyCents, setSimMonthlyCents] = useState<number>(50000);
  const [simInitialInput, setSimInitialInput] = useState<string>("1000,00");
  const [simAnnualRate, setSimAnnualRate] = useState<number>(11);

  const [expandedWhatIfIds, setExpandedWhatIfIds] = useState<Record<string, boolean>>({});
  const [buyingShield, setBuyingShield] = useState(false);

  // Create Goal Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [kind, setKind] = useState<GoalKind>("savings");
  const [name, setName] = useState("");
  const [sprite, setSprite] = useState<PixelIconName>("shop");
  const [color, setColor] = useState<string>(COLOR_SWATCHES[0]);
  const [targetInput, setTargetInput] = useState("");
  const [currentInput, setCurrentInput] = useState("");
  const [deadline, setDeadline] = useState(() => `${addMonths(currentMonthKey, 12)}-28`);
  const [yieldRateInput, setYieldRateInput] = useState("0,8");
  const [priority, setPriority] = useState<Priority>("high");
  const [linkedAccountId, setLinkedAccountId] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Contribution / Boss Attack Modal state
  const [contribGoal, setContribGoal] = useState<Goal | null>(null);
  const [contribAmount, setContribAmount] = useState("");
  const [contribNote, setContribNote] = useState("");

  const accountMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  const flameInfo = useMemo(
    () => getFlameStage(state.streak.current_months),
    [state.streak.current_months]
  );

  const savingsGoals = useMemo(
    () => state.goals.filter((g) => g.kind === "savings"),
    [state.goals]
  );

  const debtGoals = useMemo(
    () => state.goals.filter((g) => g.kind === "debt_boss"),
    [state.goals]
  );

  const totalDebtRemainingCents = useMemo(
    () =>
      debtGoals.reduce(
        (sum, g) => sum + Math.max(0, g.target_cents - g.current_cents),
        0
      ),
    [debtGoals]
  );

  // Emergency Fund automatic calculation
  const emergencyGoal = useMemo(
    () =>
      savingsGoals.find((g) => {
        const norm = g.name
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
        return norm.includes("reserva") || norm.includes("emergenc");
      }) ?? null,
    [savingsGoals]
  );

  const savingsAndInvestmentCents = useMemo(
    () =>
      state.accounts
        .filter(
          (acc) =>
            !acc.is_archived &&
            (acc.type === "savings" || acc.type === "investment") &&
            acc.balance_cents > 0
        )
        .reduce((sum, acc) => sum + acc.balance_cents, 0),
    [state.accounts]
  );

  const emergencyCurrentCents = useMemo(() => {
    if (emergencyGoal) {
      return Math.max(emergencyGoal.current_cents, 0);
    }
    return savingsAndInvestmentCents;
  }, [emergencyGoal, savingsAndInvestmentCents]);

  const emergencyTarget = useMemo(
    () =>
      calculateEmergencyFundTarget({
        transactions: state.transactions,
        monthsCoverage: emergencyMonths,
        referenceMonth: currentMonthKey,
      }),
    [state.transactions, emergencyMonths, currentMonthKey]
  );

  const emergencyMonthsCovered = useMemo(
    () => emergencyTarget.monthsCoveredByCurrent(emergencyCurrentCents),
    [emergencyTarget, emergencyCurrentCents]
  );

  const emergencyProgressPercent = useMemo(() => {
    if (emergencyTarget.targetCents <= 0) return 0;
    return Math.min(
      100,
      Math.round((emergencyCurrentCents / emergencyTarget.targetCents) * 100)
    );
  }, [emergencyCurrentCents, emergencyTarget.targetCents]);

  // Compound Interest Simulator calculation
  const simInitialCents = useMemo(
    () => parseBRLToCents(simInitialInput),
    [simInitialInput]
  );

  const compoundProjection = useMemo(
    () =>
      calculateCompoundProjection({
        monthlyCents: simMonthlyCents,
        initialCents: simInitialCents,
        annualRatePercent: simAnnualRate,
        yearsList: [1, 3, 5, 10],
      }),
    [simMonthlyCents, simInitialCents, simAnnualRate]
  );

  const compoundChartData: PixelChartPoint[] = useMemo(
    () =>
      compoundProjection.map((pt) => ({
        label: `${pt.years} ${pt.years === 1 ? "ano" : "anos"}`,
        value: Math.round(pt.totalInvestedCents / 100),
        secondaryValue: Math.round(pt.interestEarnedCents / 100),
        meta: `Total acumulado: ${formatBRL(pt.projectedTotalCents, { hide })}`,
      })),
    [compoundProjection, hide]
  );

  const handleCreateEmergencyGoal = async () => {
    setCreatingEmergency(true);
    try {
      await addGoal({
        name: "Reserva de Emergência",
        kind: "savings",
        sprite: "gem",
        color: "#10B981",
        target_cents: emergencyTarget.targetCents,
        current_cents: savingsAndInvestmentCents,
        deadline: `${addMonths(currentMonthKey, 12)}-28`,
        monthly_yield_rate: 0.0085,
        priority: "high",
        linked_account_id: null,
      });
    } finally {
      setCreatingEmergency(false);
    }
  };

  const totalToSeparateThisMonthCents = useMemo(() => {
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

  // Live preview for New Goal Modal
  const parsedTargetCents = useMemo(() => parseBRLToCents(targetInput), [targetInput]);
  const parsedCurrentCents = useMemo(() => parseBRLToCents(currentInput), [currentInput]);
  const parsedYieldRate = useMemo(() => {
    if (kind === "debt_boss") return 0;
    const normalized = yieldRateInput.replace(",", ".").replace(/[^0-9.]/g, "");
    const numeric = Number.parseFloat(normalized);
    if (!Number.isFinite(numeric) || numeric <= 0) return 0;
    return Math.min(0.2, numeric / 100);
  }, [kind, yieldRateInput]);

  const creationPreview = useMemo(() => {
    if (parsedTargetCents <= 0 || !deadline) return null;
    return calculateGoalPlan({
      targetCents: parsedTargetCents,
      currentCents: parsedCurrentCents,
      deadlineISO: deadline,
      monthlyYieldRate: parsedYieldRate,
      todayISO,
    });
  }, [deadline, parsedCurrentCents, parsedTargetCents, parsedYieldRate, todayISO]);

  const toggleWhatIf = (goalId: string) => {
    setExpandedWhatIfIds((prev) => ({ ...prev, [goalId]: !prev[goalId] }));
  };

  const handleBuyShield = async () => {
    setBuyingShield(true);
    try {
      await buyStreakShield();
    } finally {
      setBuyingShield(false);
    }
  };

  const resetCreateForm = () => {
    setKind("savings");
    setName("");
    setSprite("shop");
    setColor(COLOR_SWATCHES[0]);
    setTargetInput("");
    setCurrentInput("");
    setDeadline(`${addMonths(currentMonthKey, 12)}-28`);
    setYieldRateInput("0,8");
    setPriority("high");
    setLinkedAccountId("");
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || parsedTargetCents <= 0 || !deadline) return;
    setSubmitting(true);
    try {
      await addGoal({
        name: name.trim(),
        kind,
        sprite,
        color,
        target_cents: parsedTargetCents,
        current_cents: parsedCurrentCents,
        deadline,
        monthly_yield_rate: parsedYieldRate,
        priority,
        linked_account_id: linkedAccountId || null,
      });
      resetCreateForm();
      setCreateOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const openContribModal = (goal: Goal) => {
    const plan = calculateGoalPlan({
      targetCents: goal.target_cents,
      currentCents: goal.current_cents,
      deadlineISO: goal.deadline,
      monthlyYieldRate: goal.monthly_yield_rate,
      todayISO,
    });
    const suggested = Math.min(plan.remainingCents, plan.compoundMonthlyCents || 10000);
    setContribGoal(goal);
    setContribAmount(
      suggested > 0 ? (suggested / 100).toFixed(2).replace(".", ",") : ""
    );
    setContribNote("");
  };

  const handleConfirmContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contribGoal) return;
    const amountCents = parseBRLToCents(contribAmount);
    if (amountCents <= 0) return;
    setSubmitting(true);
    try {
      await contributeToGoal(contribGoal.id, amountCents, contribNote.trim() || undefined);
      setContribGoal(null);
      setContribAmount("");
      setContribNote("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <BankFilterBar />
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <PixelIcon name="target" size={22} color="var(--fin-primary, #EC4899)" />
            <h1
              className="text-xl sm:text-2xl font-bold leading-tight truncate"
              style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
            >
              Metas &amp; Missões
            </h1>
          </div>
          <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
            Conquiste objetivos, abra baús de marco, derrote chefões e evolua seu Foguinho.
          </p>
        </div>

        <PixelButton
          variant="primary"
          size="sm"
          icon="plus"
          onClick={() => {
            resetCreateForm();
            setCreateOpen(true);
          }}
        >
          {copy.newGoalOrDebt}
        </PixelButton>
      </div>

      {/* Foguinho Hero Card */}
      <PixelCard variant="hero" padding="md" className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="h-14 w-14 flex items-center justify-center shrink-0 animate-float-pixel"
              style={{
                backgroundColor: "var(--fin-surface, #FFFFFF)",
                borderWidth: "var(--fin-border-width, 3px)",
                borderStyle: "solid",
                borderColor: "var(--fin-border, #111827)",
                borderRadius: "var(--fin-border-radius, 6px)",
                boxShadow: "var(--fin-shadow, 4px 4px 0px #111827)",
              }}
            >
              <PixelIcon name="flame" size={32} color={flameInfo.color} />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className="text-2xl sm:text-3xl font-bold leading-none tabular-nums"
                  style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                >
                  {state.streak.current_months}{" "}
                  {state.streak.current_months === 1 ? "mês" : "meses"}
                </span>
                <PixelBadge variant="warning" icon="flame">
                  {flameInfo.label}
                </PixelBadge>
              </div>
              <p className="text-xs font-semibold mt-1 opacity-85">
                Recorde: {state.streak.best_months}{" "}
                {state.streak.best_months === 1 ? "mês" : "meses"} •{" "}
                {state.streak.shields_available}{" "}
                {state.streak.shields_available === 1 ? "Escudo" : "Escudos"} disponível
              </p>
            </div>
          </div>

          <PixelBadge variant="default" icon="coin" size="md" className="shrink-0">
            {state.profile.coins} moedas
          </PixelBadge>
        </div>

        {/* Flame Evolution Ladder */}
        <div
          className="grid grid-cols-5 gap-1 p-2"
          style={{
            backgroundColor: "var(--fin-surface, #FFFFFF)",
            border: "2px solid var(--fin-border, #111827)",
            borderRadius: "var(--fin-border-radius, 6px)",
          }}
        >
          {FLAME_STAGES.map((stage) => {
            const reached = state.streak.current_months >= stage.min;
            const isCurrent = flameInfo.stage === stage.key;
            return (
              <div
                key={stage.key}
                className="flex flex-col items-center justify-center py-1 px-0.5 text-center"
                style={{
                  backgroundColor: isCurrent
                    ? "var(--fin-surface-alt, #FEF3C7)"
                    : "transparent",
                  border: isCurrent
                    ? "2px solid var(--fin-border, #111827)"
                    : "2px solid transparent",
                  opacity: reached ? 1 : 0.4,
                }}
              >
                <PixelIcon name="flame" size={16} color={stage.color} />
                <span className="text-[10px] font-bold leading-tight mt-0.5 truncate max-w-full">
                  {stage.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Total to separate + Shield CTA */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-stretch">
          <div
            className="px-3 py-2.5 flex items-center justify-between gap-2"
            style={{
              backgroundColor: "var(--fin-surface, #FFFFFF)",
              border: "2px solid var(--fin-border, #111827)",
              borderRadius: "var(--fin-border-radius, 6px)",
            }}
          >
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                Total para separar este mês
              </p>
              <p
                className="text-lg font-bold tabular-nums mt-0.5"
                style={{
                  fontFamily: "var(--fin-font-heading, monospace)",
                  color: "var(--fin-income-color, #15803D)",
                }}
              >
                {formatBRL(totalToSeparateThisMonthCents, { hide })}
              </p>
            </div>
            <PixelIcon name="chest" size={24} color="#D97706" className="shrink-0" />
          </div>

          <PixelButton
            variant="secondary"
            size="md"
            icon="shield"
            fullWidth
            loading={buyingShield}
            onClick={() => void handleBuyShield()}
          >
            Comprar Escudo (100 moedas)
          </PixelButton>
        </div>
      </PixelCard>

      {/* Sub-tabs: Sonhos & Reserva | Dívidas | Mapa | Juros Compostos */}
      <div
        role="tablist"
        aria-label="Seções de metas"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2"
      >
        {(
          [
            {
              id: "savings" as const,
              label: "Sonhos & Reserva",
              icon: "target" as PixelIconName,
              count: savingsGoals.length,
            },
            {
              id: "debts" as const,
              label: "Dívidas",
              icon: "dragon" as PixelIconName,
              count: debtGoals.length,
            },
            {
              id: "map" as const,
              label: "Mapa",
              icon: "crown" as PixelIconName,
              count: null,
            },
            {
              id: "compound" as const,
              label: "Juros Compostos",
              icon: "chart" as PixelIconName,
              count: null,
            },
          ]
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className="min-h-[44px] px-2.5 py-2 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer pixel-press"
              style={{
                backgroundColor: active
                  ? "var(--fin-primary, #EC4899)"
                  : "var(--fin-surface, #FFFFFF)",
                color: active
                  ? "var(--fin-primary-text, #111827)"
                  : "var(--fin-text, #111827)",
                borderWidth: "var(--fin-border-width, 3px)",
                borderStyle: "solid",
                borderColor: "var(--fin-border, #111827)",
                borderRadius: "var(--fin-border-radius, 6px)",
                boxShadow: active ? "none" : "var(--fin-shadow, 4px 4px 0px #111827)",
              }}
            >
              <PixelIcon name={tab.icon} size={15} className="shrink-0" />
              <span className="truncate">{tab.label}</span>
              {tab.count !== null && tab.count > 0 ? (
                <span
                  className="px-1.5 py-0.5 text-[10px] font-bold tabular-nums shrink-0"
                  style={{
                    backgroundColor: active
                      ? "var(--fin-surface, #FFFFFF)"
                      : "var(--fin-surface-alt, #FEF3C7)",
                    color: "var(--fin-text, #111827)",
                    border: "1.5px solid var(--fin-border, #111827)",
                  }}
                >
                  {tab.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SONHOS & RESERVA */}
      {activeTab === "savings" ? (
        <div className="space-y-4">
          {/* Automatic Emergency Fund Card */}
          <PixelCard
            padding="md"
            className="space-y-3"
            style={{
              borderColor: "var(--fin-income-color, #15803D)",
            }}
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className="h-11 w-11 flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor:
                      "color-mix(in srgb, var(--fin-income-color, #15803D) 18%, var(--fin-surface, #FFFFFF))",
                    border: "2px solid var(--fin-border, #111827)",
                    borderRadius: "var(--fin-border-radius, 6px)",
                  }}
                >
                  <PixelIcon name="shield" size={24} color="var(--fin-income-color, #15803D)" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h2
                      className="text-base font-bold leading-tight"
                      style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                    >
                      Sua Reserva de Emergência
                    </h2>
                    <PixelBadge variant="income" icon="gem">
                      {emergencyMonths} meses
                    </PixelBadge>
                  </div>
                  <p className="text-xs font-bold mt-1" style={{ color: "var(--fin-income-color, #15803D)" }}>
                    Você já tem{" "}
                    {Number.isInteger(emergencyMonthsCovered)
                      ? emergencyMonthsCovered
                      : emergencyMonthsCovered.toFixed(1).replace(".", ",")}{" "}
                    {emergencyMonthsCovered === 1 ? "mês" : "meses"} de paz
                  </p>
                </div>
              </div>

              {/* 3 meses | 6 meses Toggle */}
              <div className="grid grid-cols-2 gap-1.5 shrink-0">
                {([3, 6] as const).map((m) => {
                  const active = emergencyMonths === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setEmergencyMonths(m)}
                      className="min-h-[36px] px-2.5 py-1 text-xs font-bold cursor-pointer"
                      style={{
                        backgroundColor: active
                          ? "var(--fin-income-color, #15803D)"
                          : "var(--fin-surface, #FFFFFF)",
                        color: active ? "#FFFFFF" : "var(--fin-text, #111827)",
                        border: "2px solid var(--fin-border, #111827)",
                        borderRadius: "var(--fin-border-radius, 6px)",
                      }}
                    >
                      {m} meses
                    </button>
                  );
                })}
              </div>
            </div>

            <PixelBar
              icon="shield"
              label={`${formatBRL(emergencyCurrentCents, { hide })} / ${formatBRL(emergencyTarget.targetCents, { hide })}`}
              rightLabel={`${emergencyProgressPercent}%`}
              value={emergencyProgressPercent}
              max={100}
              color="var(--fin-income-color, #15803D)"
              segments={10}
              height={18}
            />

            <div
              className="grid grid-cols-2 gap-2 p-2.5 text-xs"
              style={{
                backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                border: "2px solid var(--fin-border, #111827)",
                borderRadius: "var(--fin-border-radius, 6px)",
              }}
            >
              <div>
                <p className="text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  Custo médio mensal
                </p>
                <p className="font-bold tabular-nums mt-0.5">
                  {formatBRL(emergencyTarget.avgMonthlyExpenseCents, { hide })}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  Alvo ({emergencyMonths}x gastos)
                </p>
                <p
                  className="font-bold tabular-nums mt-0.5"
                  style={{ color: "var(--fin-income-color, #15803D)" }}
                >
                  {formatBRL(emergencyTarget.targetCents, { hide })}
                </p>
              </div>
            </div>

            <p className="text-[11px]" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
              {emergencyGoal
                ? `Acompanhando sua meta "${emergencyGoal.name}".`
                : "Calculado automaticamente a partir do seu saldo em poupança/investimentos e média real de gastos."}
            </p>

            {!emergencyGoal ? (
              <PixelButton
                variant="primary"
                size="md"
                icon="gem"
                fullWidth
                loading={creatingEmergency}
                onClick={() => void handleCreateEmergencyGoal()}
              >
                Criar Meta de Reserva
              </PixelButton>
            ) : (
              <PixelButton
                variant="secondary"
                size="sm"
                icon="coin"
                fullWidth
                onClick={() => openContribModal(emergencyGoal)}
              >
                Reforçar Reserva de Emergência
              </PixelButton>
            )}
          </PixelCard>

          {/* Savings Goals List or Empty State */}
          {savingsGoals.length === 0 ? (
            <PixelCard padding="lg" className="text-center space-y-3">
              <div className="flex justify-center">
                <PixelIcon name="chest" size={36} color="var(--fin-primary, #EC4899)" />
              </div>
              <h2
                className="text-lg font-bold"
                style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
              >
                Nenhum sonho cadastrado ainda
              </h2>
              <p className="text-xs max-w-sm mx-auto" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                Crie sua reserva de emergência acima com 1 toque ou cadastre um novo objetivo como viagem, curso ou negócio próprio.
              </p>
              <div className="pt-1">
                <PixelButton
                  variant="primary"
                  size="md"
                  icon="plus"
                  onClick={() => {
                    resetCreateForm();
                    setKind("savings");
                    setCreateOpen(true);
                  }}
                >
                  {copy.newGoalOrDebt}
                </PixelButton>
              </div>
            </PixelCard>
          ) : (
            <div className="space-y-4">
              {savingsGoals.map((goal) => {
                const plan = calculateGoalPlan({
                  targetCents: goal.target_cents,
                  currentCents: goal.current_cents,
                  deadlineISO: goal.deadline,
                  monthlyYieldRate: goal.monthly_yield_rate,
                  todayISO,
                });
                const claimableChests = checkMilestoneChests(
                  plan.progressPercent,
                  goal.claimed_milestones
                );
                const linkedAccount = goal.linked_account_id
                  ? accountMap.get(goal.linked_account_id)
                  : undefined;
                const schedule = calculateGoalScheduleStatus({
                  targetCents: goal.target_cents,
                  currentCents: goal.current_cents,
                  createdAtISO: goal.created_at,
                  deadlineISO: goal.deadline,
                  todayISO,
                });
                const whatIfOpen = Boolean(expandedWhatIfIds[goal.id]);

                return (
                  <PixelCard key={goal.id} padding="md" className="space-y-3">
                    {/* Top Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className="h-12 w-12 flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: `color-mix(in srgb, ${goal.color} 22%, var(--fin-surface, #FFFFFF))`,
                            border: "2px solid var(--fin-border, #111827)",
                            borderRadius: "var(--fin-border-radius, 6px)",
                          }}
                        >
                          <PixelIcon
                            name={(goal.sprite as PixelIconName) || "target"}
                            size={26}
                            color={goal.color}
                          />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <PixelBadge
                              variant={
                                goal.priority === "high"
                                  ? "warning"
                                  : goal.priority === "medium"
                                    ? "accent"
                                    : "muted"
                              }
                            >
                              Prioridade {getPriorityLabel(goal.priority)}
                            </PixelBadge>
                            <PixelBadge
                              variant={
                                schedule.status === "ahead"
                                  ? "income"
                                  : schedule.status === "behind"
                                    ? "expense"
                                    : "accent"
                              }
                              icon={
                                schedule.status === "ahead"
                                  ? "sparkle"
                                  : schedule.status === "behind"
                                    ? "alert"
                                    : "check"
                              }
                            >
                              {schedule.label}
                            </PixelBadge>
                            {linkedAccount ? (
                              <PixelBadge variant="muted" icon="bank">
                                {linkedAccount.name}
                              </PixelBadge>
                            ) : null}
                          </div>

                          <h2
                            className="text-base sm:text-lg font-bold leading-tight mt-1 truncate"
                            style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                          >
                            {goal.name}
                          </h2>
                          <p className="text-xs" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                            Prazo: {formatDatePtBr(goal.deadline)} ({plan.monthsRemaining}{" "}
                            {plan.monthsRemaining === 1 ? "mês" : "meses"} restantes)
                          </p>
                        </div>
                      </div>

                      <PixelButton
                        variant="ghost"
                        size="sm"
                        icon="trash"
                        aria-label={`Remover meta ${goal.name}`}
                        onClick={() => void deleteGoal(goal.id)}
                      />
                    </div>

                    {/* Progress Bar */}
                    <PixelBar
                      icon="star"
                      label={`${formatBRL(goal.current_cents, { hide })} / ${formatBRL(goal.target_cents, { hide })}`}
                      rightLabel={`${plan.progressPercent}%`}
                      value={plan.progressPercent}
                      max={100}
                      color={goal.color}
                      segments={10}
                      height={20}
                    />

                    {/* Monthly Plan: Sem rendimento vs Com rendimento */}
                    {!plan.isCompleted ? (
                      <div
                        className="p-3 space-y-1.5 text-xs"
                        style={{
                          backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                          border: "2px solid var(--fin-border, #111827)",
                          borderRadius: "var(--fin-border-radius, 6px)",
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                            Sem rendimento:
                          </span>
                          <span className="font-bold tabular-nums">
                            {formatBRL(plan.simpleMonthlyCents, { hide })}/mês
                          </span>
                        </div>

                        {goal.monthly_yield_rate > 0 ? (
                          <div
                            className="flex flex-wrap items-center justify-between gap-1 pt-1.5"
                            style={{
                              borderTop: "1px dashed var(--fin-border, #111827)",
                            }}
                          >
                            <span className="font-bold" style={{ color: "var(--fin-income-color, #15803D)" }}>
                              Com rendimento ({formatRatePercent(goal.monthly_yield_rate)}% a.m.):
                            </span>
                            <span
                              className="font-bold tabular-nums"
                              style={{ color: "var(--fin-income-color, #15803D)" }}
                            >
                              {formatBRL(plan.compoundMonthlyCents, { hide })}/mês
                              {plan.yieldSavingsCents > 0
                                ? ` — economia de ${formatBRL(plan.yieldSavingsCents, { hide })}!`
                                : ""}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div
                        className="p-2.5 flex items-center gap-2 text-xs font-bold"
                        style={{
                          backgroundColor: "color-mix(in srgb, var(--fin-income-color, #15803D) 16%, var(--fin-surface, #FFFFFF))",
                          color: "var(--fin-income-color, #15803D)",
                          border: "2px solid var(--fin-income-color, #15803D)",
                        }}
                      >
                        <PixelIcon name="trophy" size={16} />
                        <span>Meta concluída! Parabéns pela conquista!</span>
                      </div>
                    )}

                    {/* Milestones Chest Strip + Claimable Glowing Buttons */}
                    <div className="space-y-2">
                      <div className="grid grid-cols-4 gap-1.5">
                        {GOAL_MILESTONES.map((m) => {
                          const claimed = goal.claimed_milestones.includes(m);
                          const ready = claimableChests.includes(m);
                          return (
                            <div
                              key={m}
                              className="py-1.5 px-1 flex items-center justify-center gap-1 text-[11px] font-bold"
                              style={{
                                backgroundColor: claimed
                                  ? "color-mix(in srgb, var(--fin-income-color, #15803D) 16%, var(--fin-surface, #FFFFFF))"
                                  : ready
                                    ? "var(--fin-secondary, #FDE68A)"
                                    : "var(--fin-surface, #FFFFFF)",
                                border: "2px solid var(--fin-border, #111827)",
                                opacity: claimed || ready ? 1 : 0.55,
                              }}
                            >
                              <PixelIcon
                                name={claimed ? "check" : ready ? "chest" : "lock"}
                                size={12}
                                color={
                                  claimed
                                    ? "var(--fin-income-color, #15803D)"
                                    : ready
                                      ? "#D97706"
                                      : undefined
                                }
                              />
                              <span>{m}%</span>
                            </div>
                          );
                        })}
                      </div>

                      {claimableChests.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {claimableChests.map((m) => (
                            <PixelButton
                              key={m}
                              variant="secondary"
                              size="sm"
                              icon="chest"
                              fullWidth
                              className="animate-hp-pulse"
                              onClick={() => void claimGoalMilestone(goal.id, m)}
                            >
                              Abrir Baú {m}%! (+40 XP &amp; Prêmio)
                            </PixelButton>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    {/* Interactive "E se...?" Drawer */}
                    {!plan.isCompleted ? (
                      <div>
                        <button
                          type="button"
                          onClick={() => toggleWhatIf(goal.id)}
                          aria-expanded={whatIfOpen}
                          className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between text-xs font-bold cursor-pointer"
                          style={{
                            backgroundColor: "var(--fin-surface, #FFFFFF)",
                            border: "2px dashed var(--fin-border, #111827)",
                            borderRadius: "var(--fin-border-radius, 6px)",
                          }}
                        >
                          <span className="flex items-center gap-1.5">
                            <PixelIcon name="sliders" size={14} color="var(--fin-accent, #7C3AED)" />
                            <span>E se...? (Simular prazo ou aporte)</span>
                          </span>
                          <PixelIcon
                            name="chevron-right"
                            size={14}
                            className={clsx("transition-transform", whatIfOpen && "rotate-90")}
                          />
                        </button>

                        {whatIfOpen ? (
                          <div className="mt-2">
                            <WhatIfDrawer
                              goal={goal}
                              todayISO={todayISO}
                              currentMonthKey={currentMonthKey}
                              hide={hide}
                            />
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Big Contribute CTA */}
                    <PixelButton
                      variant={plan.isCompleted ? "secondary" : "primary"}
                      size="md"
                      icon={plan.isCompleted ? "trophy" : "coin"}
                      fullWidth
                      onClick={() => openContribModal(goal)}
                    >
                      {plan.isCompleted ? "Adicionar Aporte Extra" : "Fazer Aporte"}
                    </PixelButton>
                  </PixelCard>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 2: DÍVIDAS */}
      {activeTab === "debts" ? (
        <div className="space-y-4">
          {debtGoals.length === 0 ? (
            <PixelCard padding="lg" className="text-center space-y-3">
              <div className="flex justify-center">
                <PixelIcon name="shield" size={36} color="var(--fin-income-color, #15803D)" />
              </div>
              <h2
                className="text-lg font-bold"
                style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
              >
                Nenhuma dívida ativa!
              </h2>
              <p className="text-xs max-w-sm mx-auto" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                Se quiser acompanhar e quitar um parcelamento, empréstimo ou cartão atrasado, cadastre aqui para controlar cada pagamento.
              </p>
              <div className="pt-1">
                <PixelButton
                  variant="danger"
                  size="md"
                  icon="plus"
                  onClick={() => {
                    resetCreateForm();
                    setKind("debt_boss");
                    setSprite("dragon");
                    setColor("#EF4444");
                    setCreateOpen(true);
                  }}
                >
                  Cadastrar {copy.debtBadge}
                </PixelButton>
              </div>
            </PixelCard>
          ) : (
            <>
              <PixelCard padding="sm" variant="alt">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <PixelIcon name="dragon" size={18} color="var(--fin-hp-color, #DC2626)" />
                    <span className="font-bold">Total restante em dívidas</span>
                  </div>
                  <span
                    className="text-base font-bold tabular-nums"
                    style={{
                      fontFamily: "var(--fin-font-heading, monospace)",
                      color: "var(--fin-expense-color, #B91C1C)",
                    }}
                  >
                    {formatBRL(totalDebtRemainingCents, { hide })}
                  </span>
                </div>
              </PixelCard>

              <div className="space-y-4">
                {debtGoals.map((goal) => {
                  const plan = calculateGoalPlan({
                    targetCents: goal.target_cents,
                    currentCents: goal.current_cents,
                    deadlineISO: goal.deadline,
                    monthlyYieldRate: goal.monthly_yield_rate,
                    todayISO,
                  });
                  const claimableChests = checkMilestoneChests(
                    plan.progressPercent,
                    goal.claimed_milestones
                  );
                  const boss = calculateDebtBossStatus({
                    targetCents: goal.target_cents,
                    paidCents: goal.current_cents,
                  });
                  const phaseInfo = getBossPhaseInfo(boss.phase);

                  return (
                    <PixelCard
                      key={goal.id}
                      padding="md"
                      className="space-y-3"
                      style={{
                        borderColor: boss.defeated
                          ? "var(--fin-income-color, #15803D)"
                          : "var(--fin-hp-color, #DC2626)",
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={clsx(
                              "h-12 w-12 flex items-center justify-center shrink-0",
                              !boss.defeated && "animate-float-pixel"
                            )}
                            style={{
                              backgroundColor: boss.defeated
                                ? "color-mix(in srgb, var(--fin-income-color, #15803D) 18%, var(--fin-surface, #FFFFFF))"
                                : "color-mix(in srgb, var(--fin-hp-color, #DC2626) 18%, var(--fin-surface, #FFFFFF))",
                              border: "2px solid var(--fin-border, #111827)",
                              borderRadius: "var(--fin-border-radius, 6px)",
                            }}
                          >
                            <PixelIcon
                              name={(goal.sprite as PixelIconName) || "dragon"}
                              size={26}
                              color={phaseInfo.color}
                            />
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <PixelBadge variant={phaseInfo.variant} icon="dragon">
                                {copy.debtBadge} • {phaseInfo.label}
                              </PixelBadge>
                              <PixelBadge variant="muted">
                                Prioridade {getPriorityLabel(goal.priority)}
                              </PixelBadge>
                            </div>
                            <h2
                              className="text-base sm:text-lg font-bold leading-tight mt-1 truncate"
                              style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                            >
                              {goal.name}
                            </h2>
                            <p className="text-xs" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                              Prazo: {formatDatePtBr(goal.deadline)} • Quitado:{" "}
                              {formatBRL(goal.current_cents, { hide })} de{" "}
                              {formatBRL(goal.target_cents, { hide })}
                            </p>
                          </div>
                        </div>

                        <PixelButton
                          variant="ghost"
                          size="sm"
                          icon="trash"
                          aria-label={`Remover dívida ${goal.name}`}
                          onClick={() => void deleteGoal(goal.id)}
                        />
                      </div>

                      {/* Debt Remaining Bar */}
                      <PixelBar
                        icon="heart"
                        label={boss.defeated ? `${copy.debtBadge.toUpperCase()} QUITADA!` : copy.debtBarLabel}
                        rightLabel={
                          boss.defeated
                            ? "0% restante"
                            : `${boss.hpPercent}% • Falta ${formatBRL(boss.hpRemainingCents, { hide })}`
                        }
                        value={boss.hpPercent}
                        max={100}
                        color={phaseInfo.color}
                        pulse={boss.phase === "critical" || boss.phase === "enraged"}
                        segments={12}
                        height={20}
                      />

                      {/* Monthly payment suggestion */}
                      {!boss.defeated ? (
                        <div
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                          style={{
                            backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                            border: "2px solid var(--fin-border, #111827)",
                          }}
                        >
                          <span className="font-semibold">Pagamento mensal sugerido:</span>
                          <span className="font-bold tabular-nums" style={{ color: "var(--fin-expense-color, #B91C1C)" }}>
                            {formatBRL(plan.simpleMonthlyCents, { hide })}/mês ({plan.monthsRemaining}m)
                          </span>
                        </div>
                      ) : null}

                      {/* Claimable Milestone Chests */}
                      {claimableChests.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {claimableChests.map((m) => (
                            <PixelButton
                              key={m}
                              variant="secondary"
                              size="sm"
                              icon="chest"
                              className="animate-hp-pulse"
                              onClick={() => void claimGoalMilestone(goal.id, m)}
                            >
                              Abrir Baú {m}%!
                            </PixelButton>
                          ))}
                        </div>
                      ) : null}

                      {/* Pay Debt CTA */}
                      <PixelButton
                        variant={boss.defeated ? "secondary" : "danger"}
                        size="md"
                        icon={boss.defeated ? "trophy" : "sword"}
                        fullWidth
                        disabled={boss.defeated}
                        onClick={() => openContribModal(goal)}
                      >
                        {boss.defeated ? `${copy.debtBadge} Quitado!` : copy.payDebtAction}
                      </PixelButton>
                    </PixelCard>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* TAB 3: MAPA (RPG WINDING QUEST MAP) */}
      {activeTab === "map" && state.goals.length === 0 ? (
        <PixelCard padding="lg" className="text-center space-y-3">
          <div className="flex justify-center">
            <PixelIcon name="crown" size={36} color="#D97706" />
          </div>
          <h2
            className="text-lg font-bold"
            style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
          >
            Seu mapa ainda está vazio
          </h2>
          <p className="text-xs max-w-sm mx-auto" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
            Crie sua primeira meta ou dívida para ver sua trilha até a liberdade financeira.
          </p>
          <div className="pt-1">
            <PixelButton
              variant="primary"
              size="md"
              icon="plus"
              onClick={() => {
                resetCreateForm();
                setCreateOpen(true);
              }}
            >
              {copy.newGoalOrDebt}
            </PixelButton>
          </div>
        </PixelCard>
      ) : null}
      {activeTab === "map" && state.goals.length > 0 ? (
        <PixelCard padding="md" className="space-y-4 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2
                className="text-base font-bold flex items-center gap-2"
                style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
              >
                <PixelIcon name="crown" size={18} color="#D97706" />
                Trilha do Reino Financeiro
              </h2>
              <p className="text-xs" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                Toque em qualquer fase no mapa para aportar ou atacar um chefão.
              </p>
            </div>
            <PixelBadge variant="accent" icon="star">
              {state.goals.filter((g) => g.is_completed).length}/{state.goals.length} fases
            </PixelBadge>
          </div>

          <div
            className="relative p-4 space-y-6"
            style={{
              backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
              border: "var(--fin-border-width, 3px) solid var(--fin-border, #111827)",
              borderRadius: "var(--fin-border-radius, 6px)",
            }}
          >
            {/* Finish Castle Banner at Top */}
            <div className="flex flex-col items-center text-center gap-1 pb-2">
              <div
                className="h-14 w-14 flex items-center justify-center animate-float-pixel"
                style={{
                  backgroundColor: "var(--fin-secondary, #FDE68A)",
                  border: "var(--fin-border-width, 3px) solid var(--fin-border, #111827)",
                  boxShadow: "var(--fin-shadow, 4px 4px 0px #111827)",
                }}
              >
                <PixelIcon name="crown" size={30} color="#B45309" />
              </div>
              <PixelBadge variant="warning" icon="trophy">
                Castelo da Liberdade Financeira
              </PixelBadge>
            </div>

            {/* Winding Level Nodes */}
            <div className="space-y-5">
              {state.goals.map((goal, idx) => {
                const plan = calculateGoalPlan({
                  targetCents: goal.target_cents,
                  currentCents: goal.current_cents,
                  deadlineISO: goal.deadline,
                  monthlyYieldRate: goal.monthly_yield_rate,
                  todayISO,
                });
                const isBoss = goal.kind === "debt_boss";
                const boss = isBoss
                  ? calculateDebtBossStatus({
                      targetCents: goal.target_cents,
                      paidCents: goal.current_cents,
                    })
                  : null;
                const claimable = checkMilestoneChests(
                  plan.progressPercent,
                  goal.claimed_milestones
                );

                // Zig-zag alignment: left -> center -> right -> center
                const alignMod = idx % 3;
                const alignmentClass =
                  alignMod === 0
                    ? "justify-start"
                    : alignMod === 1
                      ? "justify-center"
                      : "justify-end";

                return (
                  <div key={goal.id} className="relative">
                    {/* Pixel dotted connector line */}
                    <div
                      aria-hidden="true"
                      className="mx-auto h-5 w-1 mb-2"
                      style={{
                        backgroundImage:
                          "repeating-linear-gradient(to bottom, var(--fin-border, #111827) 0 4px, transparent 4px 8px)",
                      }}
                    />

                    <div className={clsx("flex w-full", alignmentClass)}>
                      <button
                        type="button"
                        onClick={() => openContribModal(goal)}
                        className="w-[86%] sm:w-[75%] p-3 text-left cursor-pointer pixel-press space-y-2"
                        style={{
                          backgroundColor: "var(--fin-surface, #FFFFFF)",
                          borderWidth: "var(--fin-border-width, 3px)",
                          borderStyle: "solid",
                          borderColor: isBoss
                            ? "var(--fin-hp-color, #DC2626)"
                            : "var(--fin-border, #111827)",
                          borderRadius: "var(--fin-border-radius, 6px)",
                          boxShadow: "var(--fin-shadow, 4px 4px 0px #111827)",
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-9 w-9 flex items-center justify-center shrink-0 font-bold text-xs"
                              style={{
                                backgroundColor: isBoss
                                  ? "var(--fin-hp-color, #DC2626)"
                                  : goal.color,
                                color: "#FFFFFF",
                                border: "2px solid var(--fin-border, #111827)",
                                fontFamily: "var(--fin-font-heading, monospace)",
                              }}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                                {isBoss ? `Fase ${idx + 1} • ${copy.debtBadge}` : `Fase ${idx + 1} • Meta`}
                              </p>
                              <p
                                className="text-sm font-bold truncate"
                                style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                              >
                                {goal.name}
                              </p>
                            </div>
                          </div>

                          <PixelIcon
                            name={(goal.sprite as PixelIconName) || (isBoss ? "dragon" : "target")}
                            size={22}
                            color={isBoss ? "var(--fin-hp-color, #DC2626)" : goal.color}
                            className="shrink-0"
                          />
                        </div>

                        <PixelBar
                          value={isBoss && boss ? boss.hpPercent : plan.progressPercent}
                          max={100}
                          color={isBoss ? "var(--fin-hp-color, #DC2626)" : goal.color}
                          label={isBoss ? copy.debtBarLabel : "Progresso"}
                          rightLabel={
                            isBoss && boss
                              ? `${boss.hpPercent}%`
                              : `${plan.progressPercent}%`
                          }
                          segments={8}
                          height={14}
                        />

                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="tabular-nums font-semibold" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                            {formatBRL(goal.current_cents, { hide, compact: true })} /{" "}
                            {formatBRL(goal.target_cents, { hide, compact: true })}
                          </span>
                          {claimable.length > 0 ? (
                            <PixelBadge variant="warning" icon="chest">
                              Baú {claimable[0]}% pronto!
                            </PixelBadge>
                          ) : (
                            <PixelBadge variant={plan.isCompleted ? "income" : "default"}>
                              {plan.isCompleted
                                ? "Concluída"
                                : isBoss
                                  ? copy.payDebtAction
                                  : "Aportar"}
                            </PixelBadge>
                          )}
                        </div>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Start Flag */}
            <div className="flex flex-col items-center pt-2">
              <div
                aria-hidden="true"
                className="mx-auto h-5 w-1 mb-2"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(to bottom, var(--fin-border, #111827) 0 4px, transparent 4px 8px)",
                }}
              />
              <PixelBadge variant="income" icon="sparkle" size="md">
                Início da Jornada
              </PixelBadge>
            </div>
          </div>
        </PixelCard>
      ) : null}

      {/* TAB 4: JUROS COMPOSTOS */}
      {activeTab === "compound" ? (
        <div className="space-y-4">
          <PixelCard padding="md" className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <PixelIcon name="chart" size={18} color="var(--fin-income-color, #15803D)" />
                  <h2
                    className="text-base font-bold leading-tight"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    Simulador de Juros Compostos
                  </h2>
                </div>
                <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  Veja quanto seu dinheiro pode render investindo todo mês no CDI ou renda fixa.
                </p>
              </div>
              <PixelBadge variant="income" icon="sparkle" className="shrink-0">
                {simAnnualRate.toFixed(1).replace(".", ",")}% a.a.
              </PixelBadge>
            </div>

            {/* Monthly Deposit Slider */}
            <div
              className="p-3 space-y-2"
              style={{
                backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                border: "2px solid var(--fin-border, #111827)",
                borderRadius: "var(--fin-border-radius, 6px)",
              }}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold">Aporte mensal</span>
                <span
                  className="text-sm font-bold tabular-nums"
                  style={{ color: "var(--fin-primary, #EC4899)" }}
                >
                  {formatBRL(simMonthlyCents, { hide })}/mês
                </span>
              </div>
              <input
                type="range"
                min={10000}
                max={500000}
                step={5000}
                value={simMonthlyCents}
                onChange={(e) => setSimMonthlyCents(Number(e.target.value))}
                aria-label="Valor do aporte mensal na simulação"
                className="w-full accent-[var(--fin-primary,#EC4899)] cursor-pointer"
              />
              <div className="flex items-center justify-between text-[10px] font-bold" style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                <span>R$ 100</span>
                <span>R$ 1.000</span>
                <span>R$ 2.500</span>
                <span>R$ 5.000</span>
              </div>
            </div>

            {/* Initial Amount + Annual Rate */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <PixelInput
                label="Valor inicial (R$)"
                placeholder="Ex.: 1000,00"
                inputMode="decimal"
                value={simInitialInput}
                onChange={(e) => setSimInitialInput(e.target.value)}
              />

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase">
                  <span>Taxa anual (%)</span>
                  <span className="tabular-nums" style={{ color: "var(--fin-income-color, #15803D)" }}>
                    {simAnnualRate.toFixed(1).replace(".", ",")}% a.a.
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={18}
                  step={0.5}
                  value={simAnnualRate}
                  onChange={(e) => setSimAnnualRate(Number(e.target.value))}
                  aria-label="Taxa de rendimento anual em percentual"
                  className="w-full accent-[var(--fin-income-color,#15803D)] cursor-pointer"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: "6% Poupança", rate: 6 },
                    { label: "11% CDI", rate: 11 },
                    { label: "13,5% Selic", rate: 13.5 },
                  ].map((preset) => {
                    const active = Math.abs(simAnnualRate - preset.rate) < 0.01;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setSimAnnualRate(preset.rate)}
                        className="px-2 py-1 text-[10px] font-bold cursor-pointer"
                        style={{
                          backgroundColor: active
                            ? "var(--fin-income-color, #15803D)"
                            : "var(--fin-surface, #FFFFFF)",
                          color: active ? "#FFFFFF" : "var(--fin-text, #111827)",
                          border: "2px solid var(--fin-border, #111827)",
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Chart: Total Investido vs Juros Ganhos */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold">Total investido vs. Juros ganhos</span>
                <div className="flex items-center gap-3 text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="inline-block h-2.5 w-2.5"
                      style={{
                        backgroundColor: "var(--fin-mp-color, #2563EB)",
                        border: "1px solid var(--fin-border, #111827)",
                      }}
                    />
                    Investido
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="inline-block h-2.5 w-2.5"
                      style={{
                        backgroundColor: "var(--fin-income-color, #15803D)",
                        border: "1px solid var(--fin-border, #111827)",
                      }}
                    />
                    Juros
                  </span>
                </div>
              </div>

              <PixelBarChart
                data={compoundChartData}
                height={210}
                color="var(--fin-mp-color, #2563EB)"
                secondaryColor="var(--fin-income-color, #15803D)"
                valueLabel="Total investido"
                secondaryLabel="Juros ganhos"
                formatValue={(val) => formatBRL(Math.round(val * 100), { hide })}
              />
            </div>

            {/* 1, 3, 5 e 10 anos cards */}
            <div className="grid grid-cols-2 gap-2.5">
              {compoundProjection.map((pt) => (
                <div
                  key={pt.years}
                  className="p-3 space-y-1.5"
                  style={{
                    backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                    border: "2px solid var(--fin-border, #111827)",
                    borderRadius: "var(--fin-border-radius, 6px)",
                  }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <PixelBadge variant="accent">
                      {pt.years} {pt.years === 1 ? "ano" : "anos"}
                    </PixelBadge>
                    <PixelIcon name="coin" size={14} color="#D97706" />
                  </div>
                  <p
                    className="text-sm sm:text-base font-bold tabular-nums leading-tight"
                    style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
                  >
                    {formatBRL(pt.projectedTotalCents, { hide })}
                  </p>
                  <div className="space-y-0.5 text-[11px] tabular-nums">
                    <div className="flex items-center justify-between gap-1">
                      <span style={{ color: "var(--fin-text-muted, #4B5563)" }}>Investido:</span>
                      <span className="font-semibold">
                        {formatBRL(pt.totalInvestedCents, { hide, compact: true })}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span style={{ color: "var(--fin-text-muted, #4B5563)" }}>Juros:</span>
                      <span
                        className="font-bold"
                        style={{ color: "var(--fin-income-color, #15803D)" }}
                      >
                        +{formatBRL(pt.interestEarnedCents, { hide, compact: true })}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </PixelCard>
        </div>
      ) : null}

      {/* MODAL: + NOVA META / DÍVIDA */}
      <PixelModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={copy.newGoalOrDebt}
        subtitle="Defina seu objetivo e veja quanto separar por mês"
        icon={kind === "debt_boss" ? "dragon" : "target"}
      >
        <form onSubmit={(e) => void handleCreateGoal(e)} className="space-y-3.5">
          {/* Kind Toggle */}
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "savings" as const, label: "Meta / Reserva", icon: "target" as PixelIconName },
                { id: "debt_boss" as const, label: copy.debtBadge, icon: "dragon" as PixelIconName },
              ]
            ).map((opt) => {
              const active = kind === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setKind(opt.id);
                    if (opt.id === "debt_boss") {
                      setSprite("dragon");
                      setColor("#EF4444");
                    } else if (sprite === "dragon") {
                      setSprite("shop");
                      setColor("#F59E0B");
                    }
                  }}
                  className="min-h-[44px] px-3 py-2 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer"
                  style={{
                    backgroundColor: active
                      ? opt.id === "debt_boss"
                        ? "var(--fin-hp-color, #DC2626)"
                        : "var(--fin-primary, #EC4899)"
                      : "var(--fin-surface, #FFFFFF)",
                    color: active
                      ? opt.id === "debt_boss"
                        ? "#FFFFFF"
                        : "var(--fin-primary-text, #111827)"
                      : "var(--fin-text, #111827)",
                    border: "2px solid var(--fin-border, #111827)",
                    borderRadius: "var(--fin-border-radius, 6px)",
                  }}
                >
                  <PixelIcon name={opt.icon} size={16} />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <PixelInput
            label={kind === "debt_boss" ? "Nome do Chefão (Dívida)" : "Nome da Meta"}
            placeholder={
              kind === "debt_boss"
                ? "Ex.: Financiamento Carro, Cartão Atrasado"
                : "Ex.: Abrir a loja, Viagem dos Sonhos"
            }
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />

          {/* Sprite Picker */}
          <div>
            <p className="text-xs font-bold uppercase mb-1.5">Sprite Pixel</p>
            <div className="grid grid-cols-5 gap-1.5">
              {GOAL_SPRITE_OPTIONS.map((sp) => {
                const active = sprite === sp.value;
                return (
                  <button
                    key={sp.value}
                    type="button"
                    aria-label={sp.label}
                    onClick={() => setSprite(sp.value)}
                    className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 py-1 cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? "var(--fin-secondary, #FDE68A)"
                        : "var(--fin-surface, #FFFFFF)",
                      border: `2px solid ${active ? "var(--fin-border, #111827)" : "color-mix(in srgb, var(--fin-border, #111827) 35%, transparent)"}`,
                    }}
                  >
                    <PixelIcon name={sp.value} size={18} color={active ? color : undefined} />
                    <span className="text-[10px] font-bold">{sp.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Swatches */}
          <div>
            <p className="text-xs font-bold uppercase mb-1.5">Cor</p>
            <div className="flex flex-wrap gap-2">
              {COLOR_SWATCHES.map((swatch) => {
                const active = color === swatch;
                return (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Cor ${swatch}`}
                    onClick={() => setColor(swatch)}
                    className="h-8 w-8 cursor-pointer flex items-center justify-center"
                    style={{
                      backgroundColor: swatch,
                      border: active ? "3px solid var(--fin-border, #111827)" : "2px solid var(--fin-border, #111827)",
                      boxShadow: active ? "2px 2px 0px var(--fin-border, #111827)" : "none",
                      transform: active ? "scale(1.08)" : undefined,
                    }}
                  >
                    {active ? <PixelIcon name="check" size={14} color="#FFFFFF" /> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <PixelInput
              label={kind === "debt_boss" ? "Valor Total da Dívida (R$)" : "Objetivo Total (R$)"}
              placeholder="Ex.: 30000,00"
              inputMode="decimal"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              required
            />
            <PixelInput
              label={kind === "debt_boss" ? "Já Pago (R$)" : "Já Guardado (R$)"}
              placeholder="Ex.: 2500,00"
              inputMode="decimal"
              value={currentInput}
              onChange={(e) => setCurrentInput(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <PixelInput
              label="Data Limite"
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              required
            />
            {kind === "savings" ? (
              <PixelInput
                label="Rendimento (% a.m.)"
                placeholder="Ex.: 0,8"
                helperText="Opcional (ex.: 0,8 para CDB)"
                inputMode="decimal"
                value={yieldRateInput}
                onChange={(e) => setYieldRateInput(e.target.value)}
              />
            ) : (
              <PixelSelect
                label="Prioridade"
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                options={[
                  { value: "high", label: "Alta" },
                  { value: "medium", label: "Média" },
                  { value: "low", label: "Baixa" },
                ]}
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {kind === "savings" ? (
              <PixelSelect
                label="Prioridade"
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                options={[
                  { value: "high", label: "Alta" },
                  { value: "medium", label: "Média" },
                  { value: "low", label: "Baixa" },
                ]}
              />
            ) : null}

            <PixelSelect
              label="Conta Vinculada"
              value={linkedAccountId}
              onChange={(e) => setLinkedAccountId(e.target.value)}
              options={[
                { value: "", label: "Nenhuma conta vinculada" },
                ...state.accounts.map((acc) => ({
                  value: acc.id,
                  label: `${acc.name} (${acc.institution_name})`,
                })),
              ]}
            />
          </div>

          {/* Live Calculation Preview */}
          {creationPreview ? (
            <div
              className="p-3 space-y-1 text-xs"
              style={{
                backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                border: "2px solid var(--fin-border, #111827)",
              }}
            >
              <p className="font-bold flex items-center gap-1.5">
                <PixelIcon name="sparkle" size={14} color="var(--fin-primary, #EC4899)" />
                <span>Prévia do Plano Mensal ({creationPreview.monthsRemaining} meses):</span>
              </p>
              <p className="tabular-nums">
                Sem rendimento: <strong>{formatBRL(creationPreview.simpleMonthlyCents)}/mês</strong>
              </p>
              {parsedYieldRate > 0 ? (
                <p className="tabular-nums font-bold" style={{ color: "var(--fin-income-color, #15803D)" }}>
                  Com rendimento ({formatRatePercent(parsedYieldRate)}% a.m.):{" "}
                  {formatBRL(creationPreview.compoundMonthlyCents)}/mês
                  {creationPreview.yieldSavingsCents > 0
                    ? ` (economia de ${formatBRL(creationPreview.yieldSavingsCents)}!)`
                    : ""}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <PixelButton variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>
              Cancelar
            </PixelButton>
            <PixelButton
              type="submit"
              variant={kind === "debt_boss" ? "danger" : "primary"}
              size="sm"
              icon={kind === "debt_boss" ? "dragon" : "check"}
              loading={submitting}
            >
              {kind === "debt_boss" ? "Invocar Chefão" : "Criar Missão"}
            </PixelButton>
          </div>
        </form>
      </PixelModal>

      {/* MODAL: FAZER APORTE / PAGAR DÍVIDA */}
      <PixelModal
        open={Boolean(contribGoal)}
        onClose={() => setContribGoal(null)}
        title={
          contribGoal?.kind === "debt_boss"
            ? `${copy.payDebtAction} — ${contribGoal.name}`
            : `Fazer Aporte — ${contribGoal?.name ?? ""}`
        }
        subtitle={
          contribGoal?.kind === "debt_boss"
            ? "Cada pagamento reduz o saldo devedor e rende XP!"
            : "Registre quanto você guardou nesta meta"
        }
        icon={contribGoal?.kind === "debt_boss" ? "sword" : "coin"}
      >
        {contribGoal ? (
          <form onSubmit={(e) => void handleConfirmContribution(e)} className="space-y-3">
            <div
              className="p-2.5 flex items-center justify-between text-xs"
              style={{
                backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
                border: "2px solid var(--fin-border, #111827)",
              }}
            >
              <span>
                {contribGoal.kind === "debt_boss" ? "Dívida restante:" : "Falta para concluir:"}
              </span>
              <span className="font-bold tabular-nums">
                {formatBRL(Math.max(0, contribGoal.target_cents - contribGoal.current_cents), {
                  hide,
                })}
              </span>
            </div>

            <PixelInput
              label={contribGoal.kind === "debt_boss" ? "Valor do Pagamento (R$)" : "Valor do Aporte (R$)"}
              placeholder="Ex.: 500,00"
              inputMode="decimal"
              value={contribAmount}
              onChange={(e) => setContribAmount(e.target.value)}
              required
            />

            <PixelInput
              label="Observação (opcional)"
              placeholder="Ex.: Aporte do 13º, economia da semana"
              value={contribNote}
              onChange={(e) => setContribNote(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <PixelButton variant="ghost" size="sm" onClick={() => setContribGoal(null)}>
                Cancelar
              </PixelButton>
              <PixelButton
                type="submit"
                variant={contribGoal.kind === "debt_boss" ? "danger" : "primary"}
                size="sm"
                icon={contribGoal.kind === "debt_boss" ? "sword" : "coin"}
                loading={submitting}
              >
                {contribGoal.kind === "debt_boss" ? copy.payDebtAction : "Confirmar Aporte"}
              </PixelButton>
            </div>
          </form>
        ) : null}
      </PixelModal>
    </div>
  );
}
