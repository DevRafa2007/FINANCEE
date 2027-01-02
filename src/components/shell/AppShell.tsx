"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFinance } from "@/lib/store/FinanceContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";
import { PixelMascot } from "@/components/pixel/PixelMascot";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { PixelModal } from "@/components/pixel/PixelModal";
import { QuickAddModal } from "./QuickAddModal";
import { getFlameStage } from "@/lib/domain/gamification";
import { getAppCopy } from "@/lib/domain/copy-mode";
import type { NavTabKey } from "@/types/finance";

export const NAV_TAB_META: Record<
  NavTabKey,
  { label: string; href: string; icon: PixelIconName; description: string }
> = {
  inicio: { label: "Início", href: "/", icon: "home", description: "Resumo do mês e widgets" },
  extrato: { label: "Extrato", href: "/extrato", icon: "receipt", description: "Movimentações e legendas" },
  cartoes: { label: "Cartões", href: "/cartoes", icon: "card", description: "Faturas e parcelas futuras" },
  plano: { label: "Plano", href: "/plano", icon: "calendar", description: "Orçamento e contas fixas" },
  metas: { label: "Metas", href: "/metas", icon: "target", description: "Objetivos, foguinho e chefões" },
  bancos: { label: "Bancos", href: "/bancos", icon: "bank", description: "Open Finance e OFX/CSV" },
  estudio: { label: "Estúdio", href: "/estudio", icon: "palette", description: "Personalize todo o app" },
  relatorios: { label: "Relatórios", href: "/relatorios", icon: "chart", description: "Gráficos e retrospectiva" },
  perfil: { label: "Conquistas", href: "/perfil", icon: "trophy", description: "Nível, XP e loja de moedas" },
  config: { label: "Ajustes", href: "/config", icon: "settings", description: "Conta, LGPD e IA futura" },
};

const MOCHILA_ITEMS: NavTabKey[] = ["bancos", "estudio", "relatorios", "perfil", "config"];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    state,
    toasts,
    dismissToast,
    togglePrivacyMode,
    syncAllBankConnections,
  } = useFinance();
  const { tokens, playSfx } = useTheme();
  const [mochilaOpen, setMochilaOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [syncingBanks, setSyncingBanks] = useState(false);

  const copy = getAppCopy(tokens.languageMode ?? "direct");

  async function handleSyncBanks() {
    if (syncingBanks) return;
    playSfx("click");
    setSyncingBanks(true);
    try {
      await syncAllBankConnections();
    } finally {
      setSyncingBanks(false);
    }
  }

  const bottomTabs = (
    state.layout.bottom_nav?.length === 5
      ? state.layout.bottom_nav
      : (["inicio", "extrato", "cartoes", "plano", "metas"] as NavTabKey[])
  ).slice(0, 5);

  const flame = getFlameStage(state.streak.current_months);

  return (
    <div className="min-h-dvh flex flex-col items-center">
      {/* Responsive Mobile-First Container (expands cleanly on tablets/desktop) */}
      <div className="w-full max-w-[460px] md:max-w-[760px] lg:max-w-[960px] min-h-dvh flex flex-col relative">
        {/* Top RPG Header */}
        <header
          className="sticky top-0 z-30 pt-safe px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2"
          style={{
            backgroundColor: "var(--fin-surface)",
            borderBottom: "var(--fin-border-width) solid var(--fin-border)",
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                playSfx("click");
                setMochilaOpen(true);
              }}
              aria-label={copy.menuAriaLabel}
              title={copy.menuTitle}
              className="w-10 h-10 flex items-center justify-center shrink-0 cursor-pointer pixel-press overflow-hidden"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                color: "var(--fin-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
                boxShadow: "2px 2px 0px var(--fin-border)",
              }}
            >
              {(tokens.menuButtonStyle ?? "menu") === "mascot" ? (
                <PixelMascot mascot={tokens.mascot} size={34} />
              ) : (
                <PixelIcon name="menu" size={20} />
              )}
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <Link
                  href="/"
                  className="font-pixel-heading font-bold tracking-tight whitespace-nowrap"
                  style={{
                    color: "var(--fin-text)",
                    fontSize: tokens.headingFont === "Press Start 2P" ? "11px" : "16px",
                  }}
                >
                  FINANCEE
                </Link>
                {state.isDemo && (
                  <span
                    className="text-[8px] font-bold uppercase px-1 py-0.5 shrink-0"
                    style={{
                      backgroundColor: "var(--fin-secondary)",
                      color: "var(--fin-secondary-text)",
                      border: "1.5px solid var(--fin-border)",
                    }}
                  >
                    DEMO
                  </span>
                )}
              </div>
              <p className="text-[10px] font-semibold truncate" style={{ color: "var(--fin-text-muted)" }}>
                Nv.{state.profile.level} {state.profile.title}
              </p>
            </div>
          </div>

          {/* Top HUD: Flame + Coins + Sync + Privacy + Studio shortcut */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <Link
              href="/metas"
              aria-label={`Foguinho de ${state.streak.current_months} meses`}
              className="h-9 px-1.5 sm:px-2 flex items-center gap-1 text-xs font-bold"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
                color: "var(--fin-text)",
              }}
            >
              <PixelIcon name="flame" size={14} color={flame.color} />
              <span>{state.streak.current_months}</span>
            </Link>

            <Link
              href="/perfil"
              aria-label={`${state.profile.coins} moedas`}
              className="h-9 px-1.5 sm:px-2 flex items-center gap-1 text-xs font-bold"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
                color: "var(--fin-text)",
              }}
            >
              <PixelIcon name="coin" size={14} color="#EAB308" />
              <span>{state.profile.coins}</span>
            </Link>

            {state.bankConnections.length > 0 && (
              <button
                type="button"
                onClick={() => void handleSyncBanks()}
                disabled={syncingBanks}
                aria-label="Sincronizar bancos conectados"
                title="Sincronizar bancos"
                className="w-8 h-9 sm:w-9 flex items-center justify-center cursor-pointer disabled:opacity-60 pixel-press"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  color: "var(--fin-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon
                  name="refresh"
                  size={15}
                  className={syncingBanks ? "animate-spin" : undefined}
                />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                playSfx("click");
                void togglePrivacyMode();
              }}
              aria-label={state.profile.privacy_mode ? "Mostrar valores" : "Esconder valores"}
              className="w-8 h-9 sm:w-9 flex items-center justify-center cursor-pointer"
              style={{
                backgroundColor: state.profile.privacy_mode
                  ? "var(--fin-primary)"
                  : "var(--fin-surface-alt)",
                color: state.profile.privacy_mode
                  ? "var(--fin-primary-text)"
                  : "var(--fin-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <PixelIcon name={state.profile.privacy_mode ? "eye-off" : "eye"} size={15} />
            </button>

            <Link
              href="/estudio"
              aria-label="Abrir Estúdio de Personalização"
              className="w-8 h-9 sm:w-9 flex items-center justify-center"
              style={{
                backgroundColor: "var(--fin-secondary)",
                color: "var(--fin-secondary-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <PixelIcon name="palette" size={15} />
            </Link>
          </div>
        </header>

        {/* Main Scrollable Content */}
        <main className="flex-1 px-3 sm:px-4 pt-4 pb-28 space-y-4 overflow-x-hidden">
          {children}
        </main>

        {/* Floating Quick Action Button */}
        <button
          type="button"
          onClick={() => {
            playSfx("click");
            setQuickAddOpen(true);
          }}
          aria-label="Lançamento rápido"
          className="fixed bottom-20 right-4 sm:right-6 z-30 w-14 h-14 flex items-center justify-center cursor-pointer pixel-press"
          style={{
            backgroundColor: "var(--fin-primary)",
            color: "var(--fin-primary-text)",
            border: "var(--fin-border-width) solid var(--fin-border)",
            borderRadius: tokens.borderStyle === "rounded" ? "9999px" : "var(--fin-border-radius)",
            boxShadow: "var(--fin-shadow)",
          }}
        >
          <PixelIcon name="plus" size={24} />
        </button>

        {/* Bottom Navigation (5 Customizable Tabs) */}
        <nav
          aria-label="Navegação principal"
          className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[460px] md:max-w-[760px] lg:max-w-[960px] z-30 pb-safe px-2 pt-1.5"
          style={{
            backgroundColor: "var(--fin-surface)",
            borderTop: "var(--fin-border-width) solid var(--fin-border)",
          }}
        >
          <div className="grid grid-cols-5 gap-1">
            {bottomTabs.map((key) => {
              const tab = NAV_TAB_META[key];
              const isActive =
                tab.href === "/" ? pathname === "/" : pathname.startsWith(tab.href);
              return (
                <Link
                  key={key}
                  href={tab.href}
                  onClick={() => playSfx("click")}
                  className="min-h-[52px] flex flex-col items-center justify-center gap-0.5 px-1 py-1 transition-colors"
                  style={{
                    backgroundColor: isActive ? "var(--fin-primary)" : "transparent",
                    color: isActive ? "var(--fin-primary-text)" : "var(--fin-text-muted)",
                    border: isActive ? "2px solid var(--fin-border)" : "2px solid transparent",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <PixelIcon name={tab.icon} size={18} />
                  <span className="text-[10px] font-bold leading-tight truncate max-w-full">
                    {tab.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* RPG Toast Stack */}
        {toasts.length > 0 && (
          <div
            aria-live="polite"
            className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-24px)] max-w-sm space-y-2 pointer-events-none"
          >
            {toasts.map((t) => (
              <div
                key={t.id}
                onClick={() => dismissToast(t.id)}
                className="pointer-events-auto cursor-pointer p-3 flex items-center justify-between gap-2 text-xs font-bold"
                style={{
                  backgroundColor:
                    t.variant === "chest"
                      ? "var(--fin-secondary)"
                      : t.variant === "warning"
                        ? "var(--fin-expense-color)"
                        : "var(--fin-surface)",
                  color: t.variant === "warning" ? "#FFFFFF" : "var(--fin-text)",
                  border: "var(--fin-border-width) solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                  boxShadow: "var(--fin-shadow)",
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <PixelIcon
                    name={t.variant === "chest" ? "chest" : t.variant === "warning" ? "alert" : "sparkle"}
                    size={16}
                    className="shrink-0"
                  />
                  <span className="truncate">{t.message}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {t.xpDelta ? <PixelBadge variant="accent">+{t.xpDelta} XP</PixelBadge> : null}
                  {t.coinDelta ? <PixelBadge variant="warning">+{t.coinDelta}</PixelBadge> : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Menu Modal */}
      <PixelModal
        open={mochilaOpen}
        onClose={() => setMochilaOpen(false)}
        title={copy.menuTitle}
        subtitle={`${state.profile.display_name} • Nível ${state.profile.level} (${state.profile.title})`}
        icon="menu"
      >
        <div className="space-y-3">
          {/* Mascot Profile Header */}
          <div
            className="flex items-center gap-3 p-3"
            style={{
              backgroundColor: "var(--fin-surface-alt)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div
              className="w-14 h-14 shrink-0 flex items-center justify-center"
              style={{
                backgroundColor: "var(--fin-surface)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
                boxShadow: "2px 2px 0px var(--fin-border)",
              }}
            >
              <PixelMascot mascot={tokens.mascot} size={46} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-pixel-heading text-sm font-bold truncate">
                {state.profile.display_name}
              </p>
              <p
                className="text-xs font-semibold truncate mt-0.5"
                style={{ color: "var(--fin-text-muted)" }}
              >
                Nível {state.profile.level} • {state.profile.title}
              </p>
              <div className="flex items-center gap-2 mt-1">
                <PixelBadge variant="warning" icon="coin">
                  {state.profile.coins} moedas
                </PixelBadge>
                <PixelBadge variant="accent" icon="flame">
                  {state.streak.current_months}m
                </PixelBadge>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {MOCHILA_ITEMS.map((key) => {
              const item = NAV_TAB_META[key];
              return (
                <Link
                  key={key}
                  href={item.href}
                  onClick={() => {
                    playSfx("click");
                    setMochilaOpen(false);
                  }}
                  className="flex items-center justify-between p-3 pixel-press"
                  style={{
                    backgroundColor: "var(--fin-surface-alt)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                    color: "var(--fin-text)",
                  }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-10 h-10 flex items-center justify-center"
                      style={{
                        backgroundColor: "var(--fin-surface)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <PixelIcon name={item.icon} size={20} />
                    </div>
                    <div>
                      <div className="font-bold text-sm">{item.label}</div>
                      <div className="text-xs" style={{ color: "var(--fin-text-muted)" }}>
                        {item.description}
                      </div>
                    </div>
                  </div>
                  <PixelIcon name="chevron-right" size={16} />
                </Link>
              );
            })}
          </div>
        </div>
      </PixelModal>

      {/* Floating Quick Add Modal */}
      <QuickAddModal open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />
    </div>
  );
}
