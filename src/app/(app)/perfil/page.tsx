"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useFinance } from "@/lib/store/FinanceContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import {
  ACHIEVEMENTS_CATALOG,
  calculateLevelFromXp,
  getFlameStage,
  type AchievementStats,
} from "@/lib/domain/gamification";
import {
  buildWeeklyChallenges,
  type WeeklyChallenge,
} from "@/lib/domain/analytics-6m";
import { PRESET_THEMES, type PresetTheme, type ThemeTokens } from "@/lib/domain/theme";
import { PixelCard } from "@/components/pixel/PixelCard";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { PixelBar } from "@/components/pixel/PixelBar";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";
import { PixelMascot } from "@/components/pixel/PixelMascot";

const WEEKLY_CLAIMED_STORAGE_KEY = "financee_weekly_claimed_v1";

function mapChallengeIcon(icon: string): PixelIconName {
  if (icon === "piggy-bank") return "chest";
  if (icon === "shield-check") return "shield";
  if (icon === "tag") return "tag";
  return "target";
}

const SHOP_THEMES: ReadonlyArray<{
  presetId: PresetTheme["id"];
  itemKey: string;
  name: string;
  cost: number;
}> = [
  {
    presetId: "game-boy",
    itemKey: "theme:game-boy",
    name: "Game Boy Clássico",
    cost: 80,
  },
  {
    presetId: "vaporwave",
    itemKey: "theme:vaporwave",
    name: "Vaporwave 95",
    cost: 120,
  },
];

const SHOP_MASCOTS: ReadonlyArray<{
  mascot: ThemeTokens["mascot"];
  itemKey: string;
  name: string;
  description: string;
  cost: number;
}> = [
  {
    mascot: "dragon",
    itemKey: "mascot:dragon",
    name: "Dragão Esmeralda",
    description: "Guardião lendário das suas metas.",
    cost: 100,
  },
  {
    mascot: "kangaroo",
    itemKey: "mascot:kangaroo",
    name: "Canguru Cofre",
    description: "Pula alto com moedas na bolsa.",
    cost: 90,
  },
  {
    mascot: "slime",
    itemKey: "mascot:slime",
    name: "Slime Aqua",
    description: "Companheiro retrô super simpático.",
    cost: 60,
  },
];

function getAchievementProgress(
  key: string,
  stats: AchievementStats
): { current: number; target: number; label: string } {
  switch (key) {
    case "first_label":
      return { current: stats.labeledTransactionsCount, target: 1, label: "transação" };
    case "inbox_zero":
      return { current: stats.clearedUnlabeledStackCount, target: 1, label: "pilha zerada" };
    case "master_chronicler":
      return { current: stats.labeledTransactionsCount, target: 50, label: "transações" };
    case "payday_knight":
      return { current: stats.paydayRitualsCompleted, target: 1, label: "ritual" };
    case "bill_punctual":
      return { current: stats.billsPaidOnTimeCount, target: 10, label: "contas pagas" };
    case "streak_3":
      return { current: stats.streakMonths, target: 3, label: "meses" };
    case "streak_12":
      return { current: stats.streakMonths, target: 12, label: "meses" };
    case "first_goal_complete":
      return { current: stats.goalsCompletedCount, target: 1, label: "meta" };
    case "boss_slayer":
      return { current: stats.debtBossesDefeatedCount, target: 1, label: "chefão" };
    case "budget_guardian":
      return { current: stats.monthsWithinBudget, target: 3, label: "meses" };
    case "pixel_artisan":
      return { current: stats.themesCustomizedCount, target: 1, label: "tema" };
    case "archive_importer":
      return { current: stats.importFilesCount, target: 1, label: "importação" };
    case "treasure_legend":
      return { current: stats.level, target: 20, label: "nível" };
    default:
      return { current: 0, target: 1, label: "progresso" };
  }
}

export default function PerfilPage() {
  const {
    state,
    buyStreakShield,
    buyCosmeticItem,
    claimWeeklyChallenge,
    updateProfile,
    pushToast,
  } = useFinance();
  const { tokens, themeName, applyPreset, setTokens, playSfx } = useTheme();

  const [achFilter, setAchFilter] = useState<"all" | "unlocked" | "locked">("all");
  const [buyingKey, setBuyingKey] = useState<string | null>(null);
  const [claimedWeeklyKeys, setClaimedWeeklyKeys] = useState<string[]>([]);
  const [claimingChallengeKey, setClaimingChallengeKey] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(WEEKLY_CLAIMED_STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setClaimedWeeklyKeys(parsed.filter((v): v is string => typeof v === "string"));
      }
    } catch {
      // ignore
    }
  }, []);

  const weeklyChallenges = useMemo(
    () =>
      buildWeeklyChallenges({
        transactions: state.transactions,
        goals: state.goals,
        streak: state.streak,
        claimedKeys: claimedWeeklyKeys,
      }),
    [claimedWeeklyKeys, state.goals, state.streak, state.transactions]
  );

  const completedWeeklyCount = weeklyChallenges.filter((c) => c.completed).length;

  const handleClaimChallenge = async (challenge: WeeklyChallenge) => {
    if (!challenge.completed || challenge.claimed) return;
    setClaimingChallengeKey(challenge.key);
    try {
      await claimWeeklyChallenge(challenge.key, challenge.coinReward, challenge.xpReward);
      setClaimedWeeklyKeys((prev) => {
        if (prev.includes(challenge.key)) return prev;
        const next = [...prev, challenge.key];
        try {
          window.localStorage.setItem(WEEKLY_CLAIMED_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    } finally {
      setClaimingChallengeKey(null);
    }
  };

  const levelInfo = useMemo(
    () => calculateLevelFromXp(state.profile.xp),
    [state.profile.xp]
  );
  const flame = useMemo(
    () => getFlameStage(state.streak.current_months),
    [state.streak.current_months]
  );

  const ownedKeys = useMemo(
    () => new Set(state.inventory.map((i) => i.item_key)),
    [state.inventory]
  );

  const recordedAchievementKeys = useMemo(
    () => new Set(state.achievements.map((a) => a.achievement_key)),
    [state.achievements]
  );

  const liveStats: AchievementStats = useMemo(() => {
    const labeledCount = state.transactions.filter((t) => t.is_labeled).length;
    const unlabeledCount = state.transactions.filter((t) => !t.is_labeled).length;
    const paidBillsCount = state.billPayments.filter((bp) => bp.status === "paid").length;
    const completedGoals = state.goals.filter((g) => g.is_completed && g.kind === "savings").length;
    const defeatedBosses = state.goals.filter((g) => g.is_completed && g.kind === "debt_boss").length;
    const monthsWithinBudget = state.monthClosings.filter((m) => m.within_budget).length;
    const importedCount = state.transactions.some((t) => t.source === "ofx_csv") ? 1 : 0;

    return {
      labeledTransactionsCount: labeledCount,
      clearedUnlabeledStackCount: labeledCount > 0 && unlabeledCount === 0 ? 1 : 0,
      streakMonths: Math.max(state.streak.current_months, state.streak.best_months),
      goalsCompletedCount: completedGoals,
      debtBossesDefeatedCount: defeatedBosses,
      paydayRitualsCompleted: state.monthClosings.length > 0 ? 1 : 0,
      monthsWithinBudget,
      themesCustomizedCount: themeName !== PRESET_THEMES[0].name ? 1 : 0,
      importFilesCount: importedCount,
      level: levelInfo.level,
      billsPaidOnTimeCount: paidBillsCount,
    };
  }, [
    levelInfo.level,
    state.billPayments,
    state.goals,
    state.monthClosings,
    state.streak.best_months,
    state.streak.current_months,
    state.transactions,
    themeName,
  ]);

  const achievementsWithStatus = useMemo(
    () =>
      ACHIEVEMENTS_CATALOG.map((ach) => {
        const unlocked =
          recordedAchievementKeys.has(ach.key) || ach.predicate(liveStats);
        const progress = getAchievementProgress(ach.key, liveStats);
        return { ach, unlocked, progress };
      }),
    [liveStats, recordedAchievementKeys]
  );

  const unlockedCount = achievementsWithStatus.filter((item) => item.unlocked).length;

  const filteredAchievements = useMemo(() => {
    if (achFilter === "unlocked") {
      return achievementsWithStatus.filter((item) => item.unlocked);
    }
    if (achFilter === "locked") {
      return achievementsWithStatus.filter((item) => !item.unlocked);
    }
    return achievementsWithStatus;
  }, [achFilter, achievementsWithStatus]);

  const handleBuyShield = async () => {
    setBuyingKey("shield");
    try {
      await buyStreakShield();
    } finally {
      setBuyingKey(null);
    }
  };

  const handleThemeAction = async (item: (typeof SHOP_THEMES)[number]) => {
    const isOwned = ownedKeys.has(item.itemKey);
    if (!isOwned) {
      setBuyingKey(item.itemKey);
      try {
        const ok = await buyCosmeticItem(item.itemKey, "theme", item.cost);
        if (!ok) return;
      } finally {
        setBuyingKey(null);
      }
    }
    applyPreset(item.presetId);
    playSfx("coin");
    pushToast({ message: `Tema "${item.name}" equipado!`, variant: "success" });
  };

  const handleMascotAction = async (item: (typeof SHOP_MASCOTS)[number]) => {
    const isOwned = ownedKeys.has(item.itemKey);
    if (!isOwned) {
      setBuyingKey(item.itemKey);
      try {
        const ok = await buyCosmeticItem(item.itemKey, "mascot", item.cost);
        if (!ok) return;
      } finally {
        setBuyingKey(null);
      }
    }
    setTokens((prev) => ({ ...prev, mascot: item.mascot }), themeName);
    await updateProfile({ avatar_sprite: item.mascot });
    playSfx("coin");
    pushToast({ message: `Mascote "${item.name}" equipado!`, variant: "success" });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="font-pixel-heading text-xl sm:text-2xl font-bold leading-tight">
            Perfil, Conquistas & Loja
          </h1>
          <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
            Sua ficha de herói financeiro, medalhas e loja de cosméticos com moedas do jogo.
          </p>
        </div>
        <Link href="/estudio">
          <PixelButton size="sm" variant="secondary" icon="palette">
            Estúdio
          </PixelButton>
        </Link>
      </div>

      {/* Hero RPG Character Sheet */}
      <PixelCard variant="hero" padding="md" className="space-y-4">
        <div className="flex items-center gap-3.5">
          <PixelMascot mascot={tokens.mascot} size={74} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="font-pixel-heading text-lg sm:text-xl font-bold truncate">
                {state.profile.display_name}
              </h2>
              <PixelBadge variant="warning" icon="crown">
                Nv. {levelInfo.level}
              </PixelBadge>
            </div>
            <p className="text-xs font-bold mt-0.5">
              Título: {levelInfo.title}
            </p>
            <p className="text-[11px] mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
              XP Total: {state.profile.xp} • Faltam {levelInfo.nextLevelXp - levelInfo.currentLevelXp} XP para o Nível {levelInfo.level + 1}
            </p>
          </div>
        </div>

        <PixelBar
          value={levelInfo.currentLevelXp}
          max={levelInfo.nextLevelXp}
          color="var(--fin-mp-color)"
          icon="star"
          label={`Progresso Nível ${levelInfo.level}`}
          rightLabel={`${levelInfo.currentLevelXp} / ${levelInfo.nextLevelXp} XP (${levelInfo.progressPercent}%)`}
          segments={12}
          height={20}
        />

        {/* RPG Stats Grid */}
        <div className="grid grid-cols-3 gap-2">
          <div
            className="p-2.5 text-center"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="inline-flex items-center justify-center gap-1 text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
              <PixelIcon name="coin" size={12} color="#EAB308" />
              <span>Moedas</span>
            </div>
            <div className="font-pixel-heading text-base font-bold mt-0.5 tabular-nums">
              {state.profile.coins}
            </div>
          </div>

          <div
            className="p-2.5 text-center"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="inline-flex items-center justify-center gap-1 text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
              <PixelIcon name="flame" size={12} color={flame.color} />
              <span>Foguinho</span>
            </div>
            <div className="font-pixel-heading text-base font-bold mt-0.5 tabular-nums">
              {state.streak.current_months}m
            </div>
            <div className="text-[10px]" style={{ color: "var(--fin-text-muted)" }}>
              Recorde: {state.streak.best_months}m
            </div>
          </div>

          <div
            className="p-2.5 text-center"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="inline-flex items-center justify-center gap-1 text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
              <PixelIcon name="shield" size={12} />
              <span>Escudos</span>
            </div>
            <div className="font-pixel-heading text-base font-bold mt-0.5 tabular-nums">
              {state.streak.shields_available}
            </div>
            <div className="text-[10px]" style={{ color: "var(--fin-text-muted)" }}>
              Ativos
            </div>
          </div>
        </div>
      </PixelCard>

      {/* Desafios da Semana */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <PixelIcon name="target" size={18} />
            <div>
              <h2 className="font-pixel-heading text-base font-bold leading-tight">
                Desafios da Semana
              </h2>
              <p className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
                Missões rápidas para ganhar moedas e XP extras mantendo sua vida financeira em dia.
              </p>
            </div>
          </div>
          <PixelBadge variant="accent" icon="star" size="md">
            {completedWeeklyCount} / {weeklyChallenges.length}
          </PixelBadge>
        </div>

        <div className="space-y-2.5">
          {weeklyChallenges.map((challenge) => (
            <div
              key={challenge.key}
              className="p-3 space-y-2.5"
              style={{
                backgroundColor: challenge.claimed
                  ? "var(--fin-surface-alt)"
                  : "var(--fin-surface)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className="w-9 h-9 flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: challenge.completed
                        ? "var(--fin-secondary)"
                        : "var(--fin-surface-alt)",
                      color: challenge.completed
                        ? "var(--fin-secondary-text)"
                        : "var(--fin-text-muted)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <PixelIcon
                      name={challenge.claimed ? "check" : mapChallengeIcon(challenge.icon)}
                      size={18}
                    />
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-xs sm:text-sm leading-tight">
                      {challenge.title}
                    </div>
                    <p
                      className="text-[11px] mt-0.5 leading-snug"
                      style={{ color: "var(--fin-text-muted)" }}
                    >
                      {challenge.description}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <PixelBadge variant="accent">+{challenge.xpReward} XP</PixelBadge>
                </div>
              </div>

              <PixelBar
                value={challenge.current}
                max={challenge.target}
                color={
                  challenge.completed
                    ? "var(--fin-income-color)"
                    : "var(--fin-accent)"
                }
                rightLabel={`${challenge.current}/${challenge.target}`}
                height={12}
                segments={challenge.target >= 5 ? 5 : 4}
              />

              <div className="flex items-center justify-between gap-2 flex-wrap">
                {challenge.claimed ? (
                  <PixelBadge variant="income" icon="check">
                    Recompensa resgatada
                  </PixelBadge>
                ) : challenge.completed ? (
                  <PixelBadge variant="income" icon="sparkle">
                    Desafio concluído!
                  </PixelBadge>
                ) : (
                  <PixelBadge variant="muted">Em progresso</PixelBadge>
                )}

                {challenge.completed && !challenge.claimed ? (
                  <PixelButton
                    size="sm"
                    variant="primary"
                    icon="coin"
                    loading={claimingChallengeKey === challenge.key}
                    onClick={() => void handleClaimChallenge(challenge)}
                  >
                    Resgatar +{challenge.coinReward} moedas
                  </PixelButton>
                ) : !challenge.claimed ? (
                  <PixelBadge variant="warning" icon="coin">
                    +{challenge.coinReward} moedas
                  </PixelBadge>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </PixelCard>

      {/* Loja de Moedas */}
      <PixelCard padding="md" className="space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <PixelIcon name="shop" size={18} />
            <div>
              <h2 className="font-pixel-heading text-base font-bold leading-tight">
                Loja de Moedas
              </h2>
              <p className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
                Gaste apenas moedas ganhas organizando suas finanças — nunca dinheiro real.
              </p>
            </div>
          </div>
          <PixelBadge variant="warning" icon="coin" size="md">
            {state.profile.coins} moedas
          </PixelBadge>
        </div>

        {/* Item Especial: Escudo de Foguinho */}
        <div
          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{
            backgroundColor: "var(--fin-surface-alt)",
            border: "2px solid var(--fin-border)",
            borderRadius: "var(--fin-border-radius)",
          }}
        >
          <div className="flex items-center gap-3">
            <span
              className="w-12 h-12 flex items-center justify-center shrink-0"
              style={{
                backgroundColor: "var(--fin-secondary)",
                color: "var(--fin-secondary-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <PixelIcon name="shield" size={24} />
            </span>
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold text-sm">Escudo de Foguinho</span>
                <PixelBadge variant="accent">Você tem {state.streak.shields_available}</PixelBadge>
              </div>
              <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                Protege sua ofensiva mensal caso algum imprevisto impeça de bater a meta do mês.
              </p>
            </div>
          </div>
          <PixelButton
            size="sm"
            variant="primary"
            icon="coin"
            loading={buyingKey === "shield"}
            disabled={state.profile.coins < 100}
            onClick={() => void handleBuyShield()}
            className="shrink-0"
          >
            100 moedas
          </PixelButton>
        </div>

        {/* Temas Desbloqueáveis */}
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--fin-text-muted)" }}>
            Temas Especiais
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SHOP_THEMES.map((item) => {
              const preset = PRESET_THEMES.find((p) => p.id === item.presetId);
              const isOwned = ownedKeys.has(item.itemKey);
              const isActive = themeName === item.name;
              return (
                <div
                  key={item.itemKey}
                  className="p-3 space-y-2.5"
                  style={{
                    backgroundColor: "var(--fin-surface)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm">{item.name}</span>
                    {isOwned ? (
                      <PixelBadge variant="income" icon="check">
                        Desbloqueado
                      </PixelBadge>
                    ) : (
                      <PixelBadge variant="warning" icon="coin">
                        {item.cost}
                      </PixelBadge>
                    )}
                  </div>
                  {preset ? (
                    <div className="flex items-center gap-1.5">
                      {[
                        preset.tokens.bg,
                        preset.tokens.surface,
                        preset.tokens.primary,
                        preset.tokens.secondary,
                        preset.tokens.accent,
                      ].map((hex, i) => (
                        <span
                          key={`${item.itemKey}-${i}`}
                          className="w-5 h-5 block"
                          style={{
                            backgroundColor: hex,
                            border: "2px solid var(--fin-border)",
                            borderRadius: "2px",
                          }}
                        />
                      ))}
                    </div>
                  ) : null}
                  <PixelButton
                    fullWidth
                    size="sm"
                    variant={isActive ? "secondary" : isOwned ? "primary" : "accent"}
                    icon={isActive ? "check" : isOwned ? "palette" : "coin"}
                    loading={buyingKey === item.itemKey}
                    disabled={!isOwned && state.profile.coins < item.cost}
                    onClick={() => void handleThemeAction(item)}
                  >
                    {isActive
                      ? "Tema Ativo"
                      : isOwned
                        ? "Equipar Tema"
                        : `Comprar (${item.cost} moedas)`}
                  </PixelButton>
                </div>
              );
            })}
          </div>
        </div>

        {/* Mascotes Extras */}
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--fin-text-muted)" }}>
            Mascotes Extras
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {SHOP_MASCOTS.map((item) => {
              const isOwned = ownedKeys.has(item.itemKey);
              const isActive = tokens.mascot === item.mascot;
              return (
                <div
                  key={item.itemKey}
                  className="p-3 flex flex-col items-center text-center gap-2"
                  style={{
                    backgroundColor: "var(--fin-surface)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <PixelMascot mascot={item.mascot} size={52} />
                  <div>
                    <div className="font-bold text-xs">{item.name}</div>
                    <p className="text-[11px] mt-0.5 leading-snug" style={{ color: "var(--fin-text-muted)" }}>
                      {item.description}
                    </p>
                  </div>
                  <PixelButton
                    fullWidth
                    size="sm"
                    variant={isActive ? "secondary" : isOwned ? "primary" : "accent"}
                    icon={isActive ? "check" : isOwned ? "star" : "coin"}
                    loading={buyingKey === item.itemKey}
                    disabled={!isOwned && state.profile.coins < item.cost}
                    onClick={() => void handleMascotAction(item)}
                  >
                    {isActive
                      ? "Equipado"
                      : isOwned
                        ? "Usar Mascote"
                        : `${item.cost} moedas`}
                  </PixelButton>
                </div>
              );
            })}
          </div>
        </div>
      </PixelCard>

      {/* Galeria de Conquistas */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <PixelIcon name="trophy" size={18} />
            <h2 className="font-pixel-heading text-base font-bold">
              Galeria de Conquistas
            </h2>
          </div>
          <PixelBadge variant="accent" icon="star" size="md">
            {unlockedCount} / {ACHIEVEMENTS_CATALOG.length}
          </PixelBadge>
        </div>

        <div className="flex gap-1.5">
          {(
            [
              { key: "all", label: `Todas (${ACHIEVEMENTS_CATALOG.length})` },
              { key: "unlocked", label: `Desbloqueadas (${unlockedCount})` },
              {
                key: "locked",
                label: `Em progresso (${ACHIEVEMENTS_CATALOG.length - unlockedCount})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                playSfx("click");
                setAchFilter(tab.key);
              }}
              className="min-h-[38px] px-3 py-1 text-xs font-bold cursor-pointer"
              style={{
                backgroundColor:
                  achFilter === tab.key ? "var(--fin-primary)" : "var(--fin-surface-alt)",
                color:
                  achFilter === tab.key ? "var(--fin-primary-text)" : "var(--fin-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {filteredAchievements.map(({ ach, unlocked, progress }) => {
            const clampedCurrent = Math.min(progress.current, progress.target);
            return (
              <div
                key={ach.key}
                className="p-3 space-y-2"
                style={{
                  backgroundColor: unlocked
                    ? "var(--fin-surface-alt)"
                    : "var(--fin-surface)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                  opacity: unlocked ? 1 : 0.86,
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className="w-9 h-9 flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: unlocked
                          ? "var(--fin-secondary)"
                          : "var(--fin-surface-alt)",
                        color: unlocked
                          ? "var(--fin-secondary-text)"
                          : "var(--fin-text-muted)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <PixelIcon name={unlocked ? ach.icon : "lock"} size={18} />
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-xs leading-tight">{ach.name}</div>
                      <p
                        className="text-[11px] mt-0.5 leading-snug"
                        style={{ color: "var(--fin-text-muted)" }}
                      >
                        {ach.description}
                      </p>
                    </div>
                  </div>
                </div>

                {!unlocked ? (
                  <PixelBar
                    value={clampedCurrent}
                    max={progress.target}
                    color="var(--fin-accent)"
                    rightLabel={`${clampedCurrent}/${progress.target} ${progress.label}`}
                    height={10}
                    segments={8}
                  />
                ) : null}

                <div className="flex items-center justify-between gap-1.5 flex-wrap pt-0.5">
                  {unlocked ? (
                    <PixelBadge variant="income" icon="check">
                      Desbloqueada
                    </PixelBadge>
                  ) : (
                    <PixelBadge variant="muted" icon="lock">
                      Bloqueada
                    </PixelBadge>
                  )}
                  <div className="flex items-center gap-1">
                    <PixelBadge variant="accent">+{ach.xpReward} XP</PixelBadge>
                    <PixelBadge variant="warning" icon="coin">
                      +{ach.coinReward}
                    </PixelBadge>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </PixelCard>
    </div>
  );
}
