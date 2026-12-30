/**
 * Goal planning (simple & compound yield), schedule pacing, Debt Boss battles,
 * and milestone chest unlocks.
 */

import { getCurrentDateISO, monthsBetween } from "./money";

export interface GoalPlanInput {
  targetCents: number;
  currentCents: number;
  deadlineISO: string;
  monthlyYieldRate?: number;
  todayISO?: string;
}

export interface GoalPlanResult {
  remainingCents: number;
  monthsRemaining: number;
  simpleMonthlyCents: number;
  compoundMonthlyCents: number;
  yieldSavingsCents: number;
  progressPercent: number;
  isCompleted: boolean;
}

export interface GoalScheduleInput {
  targetCents: number;
  currentCents: number;
  createdAtISO: string;
  deadlineISO: string;
  todayISO?: string;
}

export interface GoalScheduleResult {
  status: "ahead" | "on_track" | "behind";
  monthsDelta: number;
  label: string;
}

export interface DebtBossInput {
  targetCents: number;
  paidCents: number;
}

export interface DebtBossStatus {
  hpRemainingCents: number;
  hpPercent: number;
  defeated: boolean;
  phase: "full" | "enraged" | "critical" | "defeated";
}

export const GOAL_MILESTONES: readonly number[] = [25, 50, 75, 100];

const BOSS_CRITICAL_THRESHOLD = 25;
const BOSS_ENRAGED_THRESHOLD = 60;

/**
 * Computes monthly contribution requirements (simple and compound yield),
 * yield savings, and completion progress for a financial goal.
 */
export function calculateGoalPlan(input: GoalPlanInput): GoalPlanResult {
  const safeTarget = Math.max(0, Math.round(input.targetCents));
  const safeCurrent = Math.max(0, Math.round(input.currentCents));
  const remainingCents = Math.max(0, safeTarget - safeCurrent);
  const isCompleted = safeTarget === 0 || safeCurrent >= safeTarget;
  const progressPercent =
    safeTarget > 0
      ? Math.min(100, Math.max(0, Math.round((safeCurrent / safeTarget) * 100)))
      : 100;

  const todayISO = input.todayISO ?? getCurrentDateISO();
  const monthsRemaining = monthsBetween(todayISO, input.deadlineISO);

  if (isCompleted) {
    return {
      remainingCents: 0,
      monthsRemaining,
      simpleMonthlyCents: 0,
      compoundMonthlyCents: 0,
      yieldSavingsCents: 0,
      progressPercent: 100,
      isCompleted: true,
    };
  }

  if (monthsRemaining === 0) {
    return {
      remainingCents,
      monthsRemaining: 0,
      simpleMonthlyCents: remainingCents,
      compoundMonthlyCents: remainingCents,
      yieldSavingsCents: 0,
      progressPercent,
      isCompleted: false,
    };
  }

  const simpleMonthlyCents = Math.ceil(remainingCents / monthsRemaining);
  const rate = input.monthlyYieldRate ?? 0;

  let compoundMonthlyCents = simpleMonthlyCents;
  if (rate > 0) {
    const growthFactor = Math.pow(1 + rate, monthsRemaining);
    const numerator = (safeTarget - safeCurrent * growthFactor) * rate;
    const denominator = growthFactor - 1;
    const rawMonthly = numerator / denominator;
    compoundMonthlyCents = Math.max(0, Math.ceil(rawMonthly));
  }

  const yieldSavingsCents = Math.max(
    0,
    (simpleMonthlyCents - compoundMonthlyCents) * monthsRemaining
  );

  return {
    remainingCents,
    monthsRemaining,
    simpleMonthlyCents,
    compoundMonthlyCents,
    yieldSavingsCents,
    progressPercent,
    isCompleted: false,
  };
}

/**
 * Evaluates whether a goal is ahead of, on track with, or behind its target schedule.
 */
export function calculateGoalScheduleStatus(
  input: GoalScheduleInput
): GoalScheduleResult {
  const todayISO = input.todayISO ?? getCurrentDateISO();
  const safeTarget = Math.max(0, Math.round(input.targetCents));
  const safeCurrent = Math.max(0, Math.round(input.currentCents));

  const totalMonths = Math.max(
    1,
    monthsBetween(input.createdAtISO, input.deadlineISO)
  );
  const elapsedMonths = Math.min(
    totalMonths,
    monthsBetween(input.createdAtISO, todayISO)
  );
  const remainingMonths = monthsBetween(todayISO, input.deadlineISO);

  if (safeTarget === 0 || safeCurrent >= safeTarget) {
    const delta = remainingMonths;
    return {
      status: delta > 0 ? "ahead" : "on_track",
      monthsDelta: delta,
      label:
        delta > 0
          ? `Concluída com ${delta} ${delta === 1 ? "mês" : "meses"} de antecedência`
          : "Meta concluída!",
    };
  }

  const actualFraction = Math.min(1, safeCurrent / safeTarget);
  const equivalentMonths = actualFraction * totalMonths;
  const monthsDelta = Math.round(equivalentMonths - elapsedMonths);

  if (monthsDelta >= 1) {
    return {
      status: "ahead",
      monthsDelta,
      label:
        monthsDelta === 1
          ? "1 mês adiantado"
          : `${monthsDelta} meses adiantado`,
    };
  }

  if (monthsDelta <= -1) {
    const absDelta = Math.abs(monthsDelta);
    return {
      status: "behind",
      monthsDelta,
      label:
        absDelta === 1 ? "1 mês atrasado" : `${absDelta} meses atrasado`,
    };
  }

  return {
    status: "on_track",
    monthsDelta: 0,
    label: "No ritmo ideal",
  };
}

/**
 * Calculates the RPG "Debt Boss" HP bar and battle phase from total debt and paid amount.
 */
export function calculateDebtBossStatus(input: DebtBossInput): DebtBossStatus {
  const safeTarget = Math.max(0, Math.round(input.targetCents));
  const safePaid = Math.max(0, Math.round(input.paidCents));
  const hpRemainingCents = Math.max(0, safeTarget - safePaid);
  const defeated = hpRemainingCents === 0;

  if (defeated) {
    return {
      hpRemainingCents: 0,
      hpPercent: 0,
      defeated: true,
      phase: "defeated",
    };
  }

  const hpPercent = Math.min(
    100,
    Math.max(1, Math.round((hpRemainingCents / safeTarget) * 100))
  );

  let phase: DebtBossStatus["phase"] = "full";
  if (hpPercent <= BOSS_CRITICAL_THRESHOLD) {
    phase = "critical";
  } else if (hpPercent <= BOSS_ENRAGED_THRESHOLD) {
    phase = "enraged";
  }

  return {
    hpRemainingCents,
    hpPercent,
    defeated: false,
    phase,
  };
}

/**
 * Returns newly unlocked milestone chests among [25, 50, 75, 100] that have not been claimed yet.
 */
export function checkMilestoneChests(
  progressPercent: number,
  alreadyClaimed: ReadonlyArray<number>
): number[] {
  const claimedSet = new Set(alreadyClaimed);
  return GOAL_MILESTONES.filter(
    (milestone) => progressPercent >= milestone && !claimedSet.has(milestone)
  );
}
