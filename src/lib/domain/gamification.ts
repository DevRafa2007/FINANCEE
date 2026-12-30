/**
 * RPG Gamification engine: XP progression, Brazilian Portuguese hero titles,
 * streak flame stages, streak shields, and achievement evaluation.
 */

export const XP_REWARDS = {
  LABEL_TX: 2,
  CLEAR_UNLABELED_STACK: 20,
  PAY_BILL_ON_TIME: 5,
  PAYDAY_RITUAL: 30,
  MET_ALL_GOALS_MONTH: 100,
  MONTH_WITHIN_BUDGET: 80,
  GOAL_MILESTONE: 40,
  DEFEAT_DEBT_BOSS: 150,
} as const;

export type XpRewardKey = keyof typeof XP_REWARDS;

export interface LevelProgress {
  level: number;
  title: string;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPercent: number;
}

export type FlameStageKey =
  | "apagado"
  | "faisca"
  | "chama"
  | "fogueira"
  | "dragao";

export interface FlameStageInfo {
  stage: FlameStageKey;
  label: string;
  color: string;
}

export interface StreakTransitionResult {
  newMonths: number;
  newShields: number;
  shieldConsumed: boolean;
  preserved: boolean;
}

export interface AchievementStats {
  labeledTransactionsCount: number;
  clearedUnlabeledStackCount: number;
  streakMonths: number;
  goalsCompletedCount: number;
  debtBossesDefeatedCount: number;
  paydayRitualsCompleted: number;
  monthsWithinBudget: number;
  themesCustomizedCount: number;
  importFilesCount: number;
  level: number;
  billsPaidOnTimeCount: number;
}

export interface AchievementDefinition {
  key: string;
  name: string;
  description: string;
  xpReward: number;
  coinReward: number;
  icon: string;
  predicate: (stats: AchievementStats) => boolean;
}

export type PublicAchievement = Omit<AchievementDefinition, "predicate">;

const XP_PER_LEVEL_STEP = 100;

function getTitleForLevel(level: number): string {
  if (level >= 20) return "Lenda do Tesouro";
  if (level >= 15) return "Barão";
  if (level >= 10) return "Alquimista";
  if (level >= 6) return "Mercador";
  if (level >= 3) return "Escudeiro";
  return "Aprendiz";
}

/**
 * Calculates RPG hero level, Brazilian Portuguese title, and progress bar
 * from cumulative XP. Each level `L` requires `L * 100` XP to advance.
 */
export function calculateLevelFromXp(xp: number): LevelProgress {
  const safeXp = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;

  let level = 1;
  let remainingXp = safeXp;
  let nextLevelXp = level * XP_PER_LEVEL_STEP;

  while (remainingXp >= nextLevelXp) {
    remainingXp -= nextLevelXp;
    level += 1;
    nextLevelXp = level * XP_PER_LEVEL_STEP;
  }

  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round((remainingXp / nextLevelXp) * 100))
  );

  return {
    level,
    title: getTitleForLevel(level),
    currentLevelXp: remainingXp,
    nextLevelXp,
    progressPercent,
  };
}

/**
 * Maps a monthly streak count to its pixel-art flame stage, label, and hex color.
 */
export function getFlameStage(streakMonths: number): FlameStageInfo {
  const safeMonths = Number.isFinite(streakMonths)
    ? Math.max(0, Math.floor(streakMonths))
    : 0;

  if (safeMonths === 0) {
    return {
      stage: "apagado",
      label: "Chama Apagada",
      color: "#94A3B8",
    };
  }

  if (safeMonths <= 2) {
    return {
      stage: "faisca",
      label: "Faísca Inicial",
      color: "#FACC15",
    };
  }

  if (safeMonths <= 5) {
    return {
      stage: "chama",
      label: "Chama Firme",
      color: "#FB923C",
    };
  }

  if (safeMonths <= 11) {
    return {
      stage: "fogueira",
      label: "Fogueira Épica",
      color: "#F97316",
    };
  }

  return {
    stage: "dragao",
    label: "Fogo de Dragão",
    color: "#EF4444",
  };
}

/**
 * Evaluates end-of-month streak progression, optionally consuming a streak shield
 * to protect an active streak when goals were missed.
 */
export function evaluateStreakTransition(
  currentMonths: number,
  shieldsAvailable: number,
  goalsMetThisMonth: boolean,
  useShield = false
): StreakTransitionResult {
  const safeMonths = Math.max(0, Math.floor(currentMonths));
  const safeShields = Math.max(0, Math.floor(shieldsAvailable));

  if (goalsMetThisMonth) {
    return {
      newMonths: safeMonths + 1,
      newShields: safeShields,
      shieldConsumed: false,
      preserved: true,
    };
  }

  if (useShield && safeShields > 0 && safeMonths > 0) {
    return {
      newMonths: safeMonths,
      newShields: safeShields - 1,
      shieldConsumed: true,
      preserved: true,
    };
  }

  return {
    newMonths: 0,
    newShields: safeShields,
    shieldConsumed: false,
    preserved: false,
  };
}

export const ACHIEVEMENTS_CATALOG: readonly AchievementDefinition[] = [
  {
    key: "first_label",
    name: "Escriba Iniciante",
    description: "Nomeou sua primeira transação bancária.",
    xpReward: 25,
    coinReward: 10,
    icon: "sparkle",
    predicate: (stats) => stats.labeledTransactionsCount >= 1,
  },
  {
    key: "inbox_zero",
    name: "Pilha Zerada",
    description: "Zerou a fila de transações sem rótulo pela primeira vez.",
    xpReward: 50,
    coinReward: 25,
    icon: "chest",
    predicate: (stats) => stats.clearedUnlabeledStackCount >= 1,
  },
  {
    key: "master_chronicler",
    name: "Cronista do Reino",
    description: "Nomeou 50 transações no diário financeiro.",
    xpReward: 100,
    coinReward: 50,
    icon: "coin",
    predicate: (stats) => stats.labeledTransactionsCount >= 50,
  },
  {
    key: "payday_knight",
    name: "Ritual do Pagamento",
    description: "Concluiu seu primeiro Ritual do Dia do Pagamento.",
    xpReward: 60,
    coinReward: 30,
    icon: "potion",
    predicate: (stats) => stats.paydayRitualsCompleted >= 1,
  },
  {
    key: "bill_punctual",
    name: "Pontualidade Real",
    description: "Pagou 10 contas fixas em dia sem atraso.",
    xpReward: 75,
    coinReward: 40,
    icon: "coin",
    predicate: (stats) => stats.billsPaidOnTimeCount >= 10,
  },
  {
    key: "streak_3",
    name: "Guardião da Chama",
    description: "Manteve a ofensiva financeira por 3 meses seguidos.",
    xpReward: 120,
    coinReward: 60,
    icon: "flame",
    predicate: (stats) => stats.streakMonths >= 3,
  },
  {
    key: "streak_12",
    name: "Senhor do Fogo de Dragão",
    description: "Alcançou 12 meses consecutivos de ofensiva!",
    xpReward: 300,
    coinReward: 200,
    icon: "flame",
    predicate: (stats) => stats.streakMonths >= 12,
  },
  {
    key: "first_goal_complete",
    name: "Caçador de Tesouros",
    description: "Concluiu 100% de uma meta financeira.",
    xpReward: 150,
    coinReward: 80,
    icon: "chest",
    predicate: (stats) => stats.goalsCompletedCount >= 1,
  },
  {
    key: "boss_slayer",
    name: "Matador de Dívidas",
    description: "Derrotou seu primeiro Chefe de Dívida.",
    xpReward: 200,
    coinReward: 120,
    icon: "sword",
    predicate: (stats) => stats.debtBossesDefeatedCount >= 1,
  },
  {
    key: "budget_guardian",
    name: "Escudo do Orçamento",
    description: "Fechou 3 meses dentro do orçamento planejado.",
    xpReward: 150,
    coinReward: 75,
    icon: "potion",
    predicate: (stats) => stats.monthsWithinBudget >= 3,
  },
  {
    key: "pixel_artisan",
    name: "Artesão de Pixels",
    description: "Personalizou a aparência do seu FINANCEE.",
    xpReward: 40,
    coinReward: 20,
    icon: "gem",
    predicate: (stats) => stats.themesCustomizedCount >= 1,
  },
  {
    key: "archive_importer",
    name: "Alquimista de Extratos",
    description: "Importou seu primeiro extrato OFX ou CSV.",
    xpReward: 50,
    coinReward: 25,
    icon: "arrow",
    predicate: (stats) => stats.importFilesCount >= 1,
  },
  {
    key: "treasure_legend",
    name: "Lenda do Tesouro",
    description: "Atingiu o nível 20 na jornada financeira.",
    xpReward: 500,
    coinReward: 300,
    icon: "gem",
    predicate: (stats) => stats.level >= 20,
  },
];

/**
 * Evaluates which achievements are newly unlocked given the player's current stats
 * and the list of achievement keys already unlocked.
 */
export function evaluateUnlockedAchievements(
  stats: AchievementStats,
  alreadyUnlockedKeys: ReadonlyArray<string>
): PublicAchievement[] {
  const unlockedSet = new Set(alreadyUnlockedKeys);

  return ACHIEVEMENTS_CATALOG.filter(
    (achievement) =>
      !unlockedSet.has(achievement.key) && achievement.predicate(stats)
  ).map(({ predicate: _predicate, ...publicData }) => publicData);
}
