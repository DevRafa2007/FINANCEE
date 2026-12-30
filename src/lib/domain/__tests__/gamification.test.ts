import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENTS_CATALOG,
  XP_REWARDS,
  calculateLevelFromXp,
  evaluateStreakTransition,
  evaluateUnlockedAchievements,
  getFlameStage,
  type AchievementStats,
} from "../gamification";

describe("gamification domain engine", () => {
  describe("XP_REWARDS and calculateLevelFromXp", () => {
    it("exports all required XP reward constants", () => {
      expect(XP_REWARDS).toEqual({
        LABEL_TX: 2,
        CLEAR_UNLABELED_STACK: 20,
        PAY_BILL_ON_TIME: 5,
        PAYDAY_RITUAL: 30,
        MET_ALL_GOALS_MONTH: 100,
        MONTH_WITHIN_BUDGET: 80,
        GOAL_MILESTONE: 40,
        DEFEAT_DEBT_BOSS: 150,
      });
    });

    it("maps cumulative XP to exact levels, progress, and Portuguese RPG titles", () => {
      expect(calculateLevelFromXp(0)).toEqual({
        level: 1,
        title: "Aprendiz",
        currentLevelXp: 0,
        nextLevelXp: 100,
        progressPercent: 0,
      });

      expect(calculateLevelFromXp(150)).toEqual({
        level: 2,
        title: "Aprendiz",
        currentLevelXp: 50,
        nextLevelXp: 200,
        progressPercent: 25,
      });

      expect(calculateLevelFromXp(300).title).toBe("Escudeiro"); // Lv 3
      expect(calculateLevelFromXp(1500).title).toBe("Mercador"); // Lv 6
      expect(calculateLevelFromXp(4500).title).toBe("Alquimista"); // Lv 10
      expect(calculateLevelFromXp(10500).title).toBe("Barão"); // Lv 15
      expect(calculateLevelFromXp(19000)).toMatchObject({
        level: 20,
        title: "Lenda do Tesouro",
      });
    });

    it("handles negative XP gracefully as level 1", () => {
      expect(calculateLevelFromXp(-500).level).toBe(1);
    });
  });

  describe("getFlameStage", () => {
    it("maps streak months to all 5 flame stages", () => {
      expect(getFlameStage(0).stage).toBe("apagado");
      expect(getFlameStage(1).stage).toBe("faisca");
      expect(getFlameStage(2).stage).toBe("faisca");
      expect(getFlameStage(3).stage).toBe("chama");
      expect(getFlameStage(6).stage).toBe("fogueira");
      expect(getFlameStage(12).stage).toBe("dragao");
      expect(getFlameStage(24).stage).toBe("dragao");
    });
  });

  describe("evaluateStreakTransition", () => {
    it("increments streak when goals are met", () => {
      expect(evaluateStreakTransition(4, 1, true, false)).toEqual({
        newMonths: 5,
        newShields: 1,
        shieldConsumed: false,
        preserved: true,
      });
    });

    it("consumes a streak shield to preserve active streak when requested", () => {
      expect(evaluateStreakTransition(4, 2, false, true)).toEqual({
        newMonths: 4,
        newShields: 1,
        shieldConsumed: true,
        preserved: true,
      });
    });

    it("resets streak when goals are missed without shield or with zero shields", () => {
      expect(evaluateStreakTransition(4, 2, false, false)).toEqual({
        newMonths: 0,
        newShields: 2,
        shieldConsumed: false,
        preserved: false,
      });

      expect(evaluateStreakTransition(4, 0, false, true)).toEqual({
        newMonths: 0,
        newShields: 0,
        shieldConsumed: false,
        preserved: false,
      });
    });
  });

  describe("ACHIEVEMENTS_CATALOG & evaluateUnlockedAchievements", () => {
    it("contains at least 10 unique achievements", () => {
      expect(ACHIEVEMENTS_CATALOG.length).toBeGreaterThanOrEqual(10);
      const uniqueKeys = new Set(ACHIEVEMENTS_CATALOG.map((a) => a.key));
      expect(uniqueKeys.size).toBe(ACHIEVEMENTS_CATALOG.length);
    });

    it("returns only newly unlocked achievements without mutating inputs", () => {
      const stats: AchievementStats = {
        labeledTransactionsCount: 55,
        clearedUnlabeledStackCount: 1,
        streakMonths: 3,
        goalsCompletedCount: 1,
        debtBossesDefeatedCount: 1,
        paydayRitualsCompleted: 1,
        monthsWithinBudget: 1,
        themesCustomizedCount: 1,
        importFilesCount: 1,
        level: 6,
        billsPaidOnTimeCount: 5,
      };
      const alreadyUnlocked = ["first_label", "inbox_zero"];
      const snapshot = [...alreadyUnlocked];

      const unlocked = evaluateUnlockedAchievements(stats, alreadyUnlocked);
      expect(alreadyUnlocked).toEqual(snapshot);

      const unlockedKeys = unlocked.map((a) => a.key);
      expect(unlockedKeys).not.toContain("first_label");
      expect(unlockedKeys).not.toContain("inbox_zero");
      expect(unlockedKeys).toContain("master_chronicler");
      expect(unlockedKeys).toContain("streak_3");
      expect(unlockedKeys).toContain("boss_slayer");
      expect(unlockedKeys).not.toContain("treasure_legend");
    });
  });
});
