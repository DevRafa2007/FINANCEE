import { describe, expect, it } from "vitest";
import {
  calculateDebtBossStatus,
  calculateGoalPlan,
  calculateGoalScheduleStatus,
  checkMilestoneChests,
} from "../goals";

describe("goals domain engine", () => {
  describe("calculateGoalPlan", () => {
    it("calculates simple and compound monthly contributions accurately", () => {
      const plan = calculateGoalPlan({
        targetCents: 1200000, // R$ 12.000,00
        currentCents: 200000, // R$ 2.000,00
        deadlineISO: "2027-01-01",
        monthlyYieldRate: 0.01, // 1% a.m.
        todayISO: "2026-01-01",
      });

      expect(plan.remainingCents).toBe(1000000);
      expect(plan.monthsRemaining).toBe(12);
      expect(plan.simpleMonthlyCents).toBe(83334);
      // Compound contribution must be strictly less than simple contribution
      expect(plan.compoundMonthlyCents).toBeLessThan(plan.simpleMonthlyCents);
      expect(plan.compoundMonthlyCents).toBeGreaterThan(0);
      expect(plan.yieldSavingsCents).toBe(
        (plan.simpleMonthlyCents - plan.compoundMonthlyCents) * 12
      );
      expect(plan.progressPercent).toBe(17);
      expect(plan.isCompleted).toBe(false);
    });

    it("clamps compound contribution to 0 when existing balance yields enough to hit target", () => {
      const plan = calculateGoalPlan({
        targetCents: 105000,
        currentCents: 100000,
        deadlineISO: "2027-01-01",
        monthlyYieldRate: 0.01, // 100k * 1.01^12 = 112.68k > 105k
        todayISO: "2026-01-01",
      });

      expect(plan.compoundMonthlyCents).toBe(0);
      expect(plan.yieldSavingsCents).toBeGreaterThan(0);
    });

    it("handles completed goals and past deadlines cleanly", () => {
      const completed = calculateGoalPlan({
        targetCents: 500000,
        currentCents: 550000,
        deadlineISO: "2026-12-01",
        todayISO: "2026-06-01",
      });
      expect(completed.isCompleted).toBe(true);
      expect(completed.remainingCents).toBe(0);
      expect(completed.simpleMonthlyCents).toBe(0);
      expect(completed.compoundMonthlyCents).toBe(0);
      expect(completed.progressPercent).toBe(100);

      const overdue = calculateGoalPlan({
        targetCents: 500000,
        currentCents: 200000,
        deadlineISO: "2026-01-01",
        todayISO: "2026-06-01",
      });
      expect(overdue.monthsRemaining).toBe(0);
      expect(overdue.simpleMonthlyCents).toBe(300000);
      expect(overdue.compoundMonthlyCents).toBe(300000);
    });
  });

  describe("calculateGoalScheduleStatus", () => {
    it("identifies ahead, on_track, and behind schedules", () => {
      const ahead = calculateGoalScheduleStatus({
        targetCents: 1200000,
        currentCents: 600000, // 50% done = 6 months progress
        createdAtISO: "2026-01-01",
        deadlineISO: "2027-01-01",
        todayISO: "2026-04-01", // 3 months elapsed
      });
      expect(ahead.status).toBe("ahead");
      expect(ahead.monthsDelta).toBe(3);
      expect(ahead.label).toBe("3 meses adiantado");

      const onTrack = calculateGoalScheduleStatus({
        targetCents: 1200000,
        currentCents: 300000,
        createdAtISO: "2026-01-01",
        deadlineISO: "2027-01-01",
        todayISO: "2026-04-01",
      });
      expect(onTrack.status).toBe("on_track");
      expect(onTrack.monthsDelta).toBe(0);

      const behind = calculateGoalScheduleStatus({
        targetCents: 1200000,
        currentCents: 100000,
        createdAtISO: "2026-01-01",
        deadlineISO: "2027-01-01",
        todayISO: "2026-04-01",
      });
      expect(behind.status).toBe("behind");
      expect(behind.monthsDelta).toBe(-2);
      expect(behind.label).toBe("2 meses atrasado");
    });
  });

  describe("calculateDebtBossStatus", () => {
    it("transitions across full, enraged, critical, and defeated phases", () => {
      expect(
        calculateDebtBossStatus({ targetCents: 100000, paidCents: 10000 })
      ).toEqual({
        hpRemainingCents: 90000,
        hpPercent: 90,
        defeated: false,
        phase: "full",
      });

      expect(
        calculateDebtBossStatus({ targetCents: 100000, paidCents: 50000 })
      ).toEqual({
        hpRemainingCents: 50000,
        hpPercent: 50,
        defeated: false,
        phase: "enraged",
      });

      expect(
        calculateDebtBossStatus({ targetCents: 100000, paidCents: 80000 })
      ).toEqual({
        hpRemainingCents: 20000,
        hpPercent: 20,
        defeated: false,
        phase: "critical",
      });

      expect(
        calculateDebtBossStatus({ targetCents: 100000, paidCents: 120000 })
      ).toEqual({
        hpRemainingCents: 0,
        hpPercent: 0,
        defeated: true,
        phase: "defeated",
      });
    });
  });

  describe("checkMilestoneChests", () => {
    it("returns newly unlocked chests without mutating alreadyClaimed", () => {
      const claimed = [25];
      const newlyUnlocked = checkMilestoneChests(78, claimed);
      expect(newlyUnlocked).toEqual([50, 75]);
      expect(claimed).toEqual([25]);

      expect(checkMilestoneChests(100, [25, 50, 75])).toEqual([100]);
      expect(checkMilestoneChests(10, [])).toEqual([]);
      expect(checkMilestoneChests(100, [25, 50, 75, 100])).toEqual([]);
    });
  });
});
