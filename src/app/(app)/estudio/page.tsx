"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { useFinance } from "@/lib/store/FinanceContext";
import { NAV_TAB_META } from "@/components/shell/AppShell";
import {
  PRESET_THEMES,
  checkThemeContrast,
  decodeThemeCode,
  encodeThemeCode,
  getContrastRatio,
  relativeLuminance,
  suggestAccessibleColor,
  type PresetTheme,
  type ThemeTokens,
} from "@/lib/domain/theme";
import { playRetroSfx } from "@/lib/audio/retro-sfx";
import { PixelCard } from "@/components/pixel/PixelCard";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";
import { PixelMascot } from "@/components/pixel/PixelMascot";
import { PixelInput, PixelTextarea } from "@/components/pixel/PixelInput";
import type { NavTabKey, WidgetKey } from "@/types/finance";

type StudioTab =
  | "temas"
  | "cores"
  | "estilo"
  | "fundo"
  | "layout"
  | "compartilhar";

const STUDIO_TABS: ReadonlyArray<{
  key: StudioTab;
  label: string;
  icon: PixelIconName;
}> = [
  { key: "temas", label: "Temas", icon: "palette" },
  { key: "cores", label: "Cores", icon: "sparkle" },
  { key: "estilo", label: "Estilo & Botões", icon: "sliders" },
  { key: "fundo", label: "Fundo & Mascote", icon: "star" },
  { key: "layout", label: "Layout", icon: "home" },
  { key: "compartilhar", label: "Compartilhar", icon: "share" },
];

const THEME_COSTS: Partial<Record<PresetTheme["id"], number>> = {
  "game-boy": 80,
  vaporwave: 120,
};

const MASCOT_CATALOG: ReadonlyArray<{
  key: ThemeTokens["mascot"];
  name: string;
  subtitle: string;
  cost: number;
}> = [
  { key: "frog", name: "Sapo Pixel", subtitle: "Guardião original", cost: 0 },
  { key: "cat", name: "Gato Dourado", subtitle: "Caçador de ofertas", cost: 0 },
  { key: "slime", name: "Slime Aqua", subtitle: "Companheiro leve", cost: 60 },
  { key: "kangaroo", name: "Canguru Cofre", subtitle: "Bolsa cheia de ouro", cost: 90 },
  { key: "dragon", name: "Dragão Esmeralda", subtitle: "Senhor do tesouro", cost: 100 },
];

type ColorTokenKey =
  | "bg"
  | "surface"
  | "surfaceAlt"
  | "text"
  | "textMuted"
  | "border"
  | "primary"
  | "primaryText"
  | "secondary"
  | "secondaryText"
  | "accent"
  | "heroStart"
  | "heroEnd"
  | "hpColor"
  | "mpColor"
  | "incomeColor"
  | "expenseColor";

const COLOR_GROUPS: ReadonlyArray<{
  title: string;
  items: ReadonlyArray<{ key: ColorTokenKey; label: string }>;
}> = [
  {
    title: "Fundo & Superfícies",
    items: [
      { key: "bg", label: "Fundo da tela" },
      { key: "surface", label: "Card principal" },
      { key: "surfaceAlt", label: "Card secundário" },
      { key: "border", label: "Bordas & sombra" },
    ],
  },
  {
    title: "Textos",
    items: [
      { key: "text", label: "Texto principal" },
      { key: "textMuted", label: "Texto suave" },
    ],
  },
  {
    title: "Botões & Destaques",
    items: [
      { key: "primary", label: "Botão primário" },
      { key: "primaryText", label: "Texto primário" },
      { key: "secondary", label: "Botão secundário" },
      { key: "secondaryText", label: "Texto secundário" },
      { key: "accent", label: "Cor de destaque" },
    ],
  },
  {
    title: "Hero & Barras RPG",
    items: [
      { key: "heroStart", label: "Hero início" },
      { key: "heroEnd", label: "Hero fim" },
      { key: "hpColor", label: "Barra HP" },
      { key: "mpColor", label: "Barra MP" },
      { key: "incomeColor", label: "Entradas (+)" },
      { key: "expenseColor", label: "Saídas (-)" },
    ],
  },
];

const BUTTON_ICONS: ReadonlyArray<{
  key: ThemeTokens["buttonIcon"];
  label: string;
}> = [
  { key: "coin", label: "Moeda" },
  { key: "sword", label: "Espada" },
  { key: "potion", label: "Poção" },
  { key: "chest", label: "Baú" },
  { key: "sparkle", label: "Brilho" },
  { key: "arrow", label: "Seta" },
  { key: "flame", label: "Chama" },
  { key: "gem", label: "Gema" },
];

const BG_PATTERNS: ReadonlyArray<{
  key: ThemeTokens["bgPattern"];
  label: string;
}> = [
  { key: "none", label: "Liso" },
  { key: "dots", label: "Pontos" },
  { key: "grid", label: "Grade" },
  { key: "checker", label: "Xadrez" },
  { key: "stars", label: "Estrelas" },
  { key: "coins", label: "Moedas" },
];

const WIDGET_META: Record<WidgetKey, { label: string; description: string; icon: PixelIconName }> = {
  treasury: { label: "Tesouro Total", description: "Saldo consolidado das contas", icon: "chest" },
  spending_profile: { label: "Raio-X de Gastos", description: "Perfil de gasto por categoria (1m, 3m e 6m)", icon: "chart" },
  hp_month: { label: "HP do Mês", description: "Quanto ainda pode gastar livre", icon: "heart" },
  streak: { label: "Foguinho Ativo", description: "Sua ofensiva mensal e escudo", icon: "flame" },
  separate_month: { label: "Separar no Mês", description: "Compromissos fixos e reservas", icon: "calendar" },
  upcoming_bills: { label: "Próximas Contas", description: "Boletos vencendo em breve", icon: "receipt" },
  cards_summary: { label: "Resumo Cartões", description: "Fatura atual e parcelas", icon: "card" },
  active_goals: { label: "Metas em Andamento", description: "Progresso dos objetivos e chefões", icon: "target" },
  mascot_tip: { label: "Dica do Mascote", description: "Sugestões rápidas no início", icon: "sparkle" },
};

const ALL_WIDGET_KEYS: readonly WidgetKey[] = [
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

const ALL_NAV_KEYS: readonly NavTabKey[] = [
  "inicio",
  "extrato",
  "cartoes",
  "plano",
  "metas",
  "bancos",
  "estudio",
  "relatorios",
  "perfil",
  "config",
];

const CONTRAST_PAIR_LABELS: Record<string, string> = {
  "text/bg": "Texto / Fundo",
  "text/surface": "Texto / Card",
  "text/surfaceAlt": "Texto / Card Secundário",
  "textMuted/surface": "Texto Suave / Card",
  "primaryText/primary": "Texto / Botão Primário",
  "secondaryText/secondary": "Texto / Botão Secundário",
};

function buildPatternStyle(tokens: ThemeTokens): React.CSSProperties {
  if (tokens.bgImageUrl) {
    return {
      backgroundImage: `url("${tokens.bgImageUrl}")`,
      backgroundSize: "cover",
      backgroundPosition: "center",
    };
  }
  const c = tokens.border;
  switch (tokens.bgPattern) {
    case "dots":
      return {
        backgroundImage: `radial-gradient(${c}26 1.5px, transparent 1.5px)`,
        backgroundSize: "12px 12px",
      };
    case "grid":
      return {
        backgroundImage: `linear-gradient(to right, ${c}20 1px, transparent 1px), linear-gradient(to bottom, ${c}20 1px, transparent 1px)`,
        backgroundSize: "14px 14px",
      };
    case "checker":
      return {
        backgroundImage: `linear-gradient(45deg, ${c}14 25%, transparent 25%), linear-gradient(-45deg, ${c}14 25%, transparent 25%), linear-gradient(45deg, transparent 75%, ${c}14 75%), linear-gradient(-45deg, transparent 75%, ${c}14 75%)`,
        backgroundSize: "16px 16px",
        backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
      };
    case "stars":
      return {
        backgroundImage: `radial-gradient(${tokens.accent}55 1.5px, transparent 1.5px), radial-gradient(${tokens.primary}44 1px, transparent 1px)`,
        backgroundSize: "24px 24px, 16px 16px",
        backgroundPosition: "0 0, 8px 10px",
      };
    case "coins":
      return {
        backgroundImage: `radial-gradient(circle, ${tokens.secondary}66 2.5px, transparent 2.5px)`,
        backgroundSize: "22px 22px",
      };
    default:
      return {};
  }
}

function fixAllContrastIssues(tokens: ThemeTokens): ThemeTokens {
  let next: ThemeTokens = { ...tokens };

  // Fix primaryText against primary
  if (getContrastRatio(next.primaryText, next.primary) < 4.5) {
    next = {
      ...next,
      primaryText: suggestAccessibleColor(next.primaryText, next.primary, 4.5),
    };
  }

  // Fix secondaryText against secondary
  if (getContrastRatio(next.secondaryText, next.secondary) < 4.5) {
    next = {
      ...next,
      secondaryText: suggestAccessibleColor(next.secondaryText, next.secondary, 4.5),
    };
  }

  // Fix textMuted against surface
  if (getContrastRatio(next.textMuted, next.surface) < 4.5) {
    next = {
      ...next,
      textMuted: suggestAccessibleColor(next.textMuted, next.surface, 4.5),
    };
  }

  // Fix text against bg, surface, and surfaceAlt simultaneously
  const surfaces = [next.bg, next.surface, next.surfaceAlt];
  const minTextRatio = Math.min(...surfaces.map((bg) => getContrastRatio(next.text, bg)));
  if (minTextRatio < 4.5) {
    const candidateFromSurface = suggestAccessibleColor(next.text, next.surface, 4.5);
    const minCandidate = Math.min(
      ...surfaces.map((bg) => getContrastRatio(candidateFromSurface, bg))
    );
    if (minCandidate >= 4.5) {
      next = { ...next, text: candidateFromSurface };
    } else {
      const whiteMin = Math.min(...surfaces.map((bg) => getContrastRatio("#FFFFFF", bg)));
      const blackMin = Math.min(...surfaces.map((bg) => getContrastRatio("#000000", bg)));
      next = { ...next, text: whiteMin >= blackMin ? "#FFFFFF" : "#000000" };
    }
  }

  return next;
}

function MiniPhonePreview({
  tokens,
  themeName,
  collapsed,
  onToggleCollapse,
}: {
  tokens: ThemeTokens;
  themeName: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
}) {
  const radius =
    tokens.borderStyle === "rounded"
      ? "12px"
      : tokens.borderStyle === "brutal"
        ? "6px"
        : "0px";
  const btnRadius = tokens.buttonStyle === "pill" ? "9999px" : radius;
  const shadow =
    tokens.shadowOffset === 0
      ? "none"
      : `${Math.min(tokens.shadowOffset, 4)}px ${Math.min(tokens.shadowOffset, 4)}px 0px ${tokens.border}`;

  const heroBg = tokens.bgGradient
    ? `linear-gradient(135deg, ${tokens.heroStart} 0%, ${tokens.heroEnd} 100%)`
    : tokens.heroStart;

  return (
    <div
      className="sticky top-[62px] z-20"
      style={{
        backgroundColor: "var(--fin-surface)",
        borderWidth: "var(--fin-border-width)",
        borderStyle: "solid",
        borderColor: "var(--fin-border)",
        borderRadius: "var(--fin-border-radius)",
        boxShadow: "var(--fin-shadow)",
      }}
    >
      <div
        className="flex items-center justify-between px-3 py-2"
        style={{
          backgroundColor: "var(--fin-surface-alt)",
          borderBottom: collapsed ? "none" : "2px solid var(--fin-border)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <PixelIcon name="palette" size={14} />
          <span
            className="text-xs font-bold truncate"
            style={{ fontFamily: "var(--fin-font-heading)" }}
          >
            Preview ao Vivo • {themeName}
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="text-[11px] font-bold px-2 py-1 cursor-pointer"
          style={{
            backgroundColor: "var(--fin-surface)",
            color: "var(--fin-text)",
            border: "2px solid var(--fin-border)",
            borderRadius: "var(--fin-border-radius)",
          }}
        >
          {collapsed ? "Mostrar" : "Recolher"}
        </button>
      </div>

      {!collapsed ? (
        <div
          className="p-3 transition-colors"
          style={{
            backgroundColor: tokens.bg,
            color: tokens.text,
            fontFamily: `"${tokens.bodyFont}", sans-serif`,
            ...buildPatternStyle(tokens),
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
            {/* Mini Hero Card */}
            <div
              className="p-2.5 flex items-center justify-between gap-2"
              style={{
                background: heroBg,
                border: `${tokens.borderWidth}px solid ${tokens.border}`,
                borderRadius: radius,
                boxShadow: shadow,
              }}
            >
              <div className="min-w-0">
                <p
                  className="text-[11px] font-bold truncate m-0"
                  style={{
                    fontFamily: `"${tokens.headingFont}", monospace`,
                    color: tokens.text,
                  }}
                >
                  FINANCEE
                </p>
                <p className="text-sm font-extrabold m-0 tabular-nums" style={{ color: tokens.text }}>
                  R$ 4.280,00
                </p>
                <div className="flex items-center gap-2 text-[10px] font-bold mt-0.5 tabular-nums">
                  <span style={{ color: tokens.incomeColor }}>+R$ 6,5k</span>
                  <span style={{ color: tokens.expenseColor }}>-R$ 2,1k</span>
                </div>
              </div>
              <PixelMascot mascot={tokens.mascot} size={40} />
            </div>

            {/* Mini HP/MP + Buttons Preview */}
            <div
              className="p-2.5 space-y-2"
              style={{
                backgroundColor: tokens.surface,
                border: `${tokens.borderWidth}px solid ${tokens.border}`,
                borderRadius: radius,
                boxShadow: shadow,
              }}
            >
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex justify-between text-[9px] font-bold mb-0.5">
                    <span>HP</span>
                    <span style={{ color: tokens.textMuted }}>72%</span>
                  </div>
                  <div
                    className="h-2.5 w-full overflow-hidden"
                    style={{
                      backgroundColor: tokens.surfaceAlt,
                      border: `2px solid ${tokens.border}`,
                    }}
                  >
                    <div className="h-full" style={{ width: "72%", backgroundColor: tokens.hpColor }} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-[9px] font-bold mb-0.5">
                    <span>MP</span>
                    <span style={{ color: tokens.textMuted }}>85%</span>
                  </div>
                  <div
                    className="h-2.5 w-full overflow-hidden"
                    style={{
                      backgroundColor: tokens.surfaceAlt,
                      border: `2px solid ${tokens.border}`,
                    }}
                  >
                    <div className="h-full" style={{ width: "85%", backgroundColor: tokens.mpColor }} />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[10px] font-bold flex-1"
                  style={{
                    backgroundColor: tokens.primary,
                    color: tokens.primaryText,
                    border: `2px solid ${tokens.border}`,
                    borderRadius: btnRadius,
                    boxShadow: tokens.shadowOffset > 0 ? `2px 2px 0px ${tokens.border}` : "none",
                  }}
                >
                  <PixelIcon name={tokens.buttonIcon} size={12} />
                  {tokens.buttonStyle !== "icon-only" ? <span>Ação</span> : null}
                </span>
                <span
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[10px] font-bold flex-1"
                  style={{
                    backgroundColor: tokens.secondary,
                    color: tokens.secondaryText,
                    border: `2px solid ${tokens.border}`,
                    borderRadius: btnRadius,
                    boxShadow: tokens.shadowOffset > 0 ? `2px 2px 0px ${tokens.border}` : "none",
                  }}
                >
                  <PixelIcon name={tokens.buttonIcon} size={12} />
                  {tokens.buttonStyle !== "icon-only" ? <span>Meta</span> : null}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function EstudioPage() {
  const { tokens, themeName, setTokens, applyPreset, resetTheme, playSfx } = useTheme();
  const {
    state,
    saveThemeToCloud,
    buyCosmeticItem,
    updateProfile,
    updateLayout,
    pushToast,
  } = useFinance();

  const [activeTab, setActiveTab] = useState<StudioTab>("temas");
  const [themeFilter, setThemeFilter] = useState<"all" | "light" | "dark" | "retro">("all");
  const [previewCollapsed, setPreviewCollapsed] = useState(false);
  const [customThemeName, setCustomThemeName] = useState(themeName);
  const [savingCloud, setSavingCloud] = useState(false);
  const [bgUrlDraft, setBgUrlDraft] = useState(tokens.bgImageUrl ?? "");
  const [bgUrlError, setBgUrlError] = useState("");
  const [importCode, setImportCode] = useState("");
  const [importError, setImportError] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setCustomThemeName(themeName);
  }, [themeName]);

  const contrastIssues = useMemo(() => checkThemeContrast(tokens), [tokens]);
  const shareCode = useMemo(() => {
    try {
      return encodeThemeCode(tokens);
    } catch {
      return "";
    }
  }, [tokens]);

  const ownedKeys = useMemo(
    () => new Set(state.inventory.map((item) => item.item_key)),
    [state.inventory]
  );

  const filteredPresets = useMemo(() => {
    return PRESET_THEMES.filter((preset) => {
      if (themeFilter === "dark") {
        return relativeLuminance(preset.tokens.bg) < 0.25;
      }
      if (themeFilter === "light") {
        return relativeLuminance(preset.tokens.bg) >= 0.25;
      }
      if (themeFilter === "retro") {
        return preset.tokens.borderStyle === "pixel";
      }
      return true;
    });
  }, [themeFilter]);

  const handleSurpriseTheme = () => {
    const unlocked = PRESET_THEMES.filter((preset) => {
      const cost = THEME_COSTS[preset.id] ?? 0;
      return cost === 0 || ownedKeys.has(`theme:${preset.id}`);
    });
    if (unlocked.length === 0) return;
    const candidates = unlocked.filter((p) => p.name !== themeName);
    const pool = candidates.length > 0 ? candidates : unlocked;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    applyPreset(chosen.id);
    setCustomThemeName(chosen.name);
    setBgUrlDraft(chosen.tokens.bgImageUrl ?? "");
    playSfx("levelup");
    pushToast({ message: `Tema surpresa "${chosen.name}" aplicado!`, variant: "chest" });
  };

  const currentLanguageMode = tokens.languageMode ?? "direct";

  const handleSelectLanguageMode = (mode: "direct" | "rpg") => {
    updateToken("languageMode", mode);
    playSfx("click");
    pushToast({
      message:
        mode === "direct"
          ? "Linguagem alterada para Português Direto!"
          : "Modo RPG Clássico ativado!",
      variant: "success",
    });
  };

  const updateToken = <K extends keyof ThemeTokens>(key: K, value: ThemeTokens[K]) => {
    setTokens((prev) => ({ ...prev, [key]: value }), customThemeName || "Personalizado");
  };

  const handleAutoFixContrast = () => {
    const fixed = fixAllContrastIssues(tokens);
    setTokens(fixed, customThemeName || themeName);
    playSfx("coin");
    pushToast({ message: "Contraste corrigido para WCAG 4.5:1!", variant: "success" });
  };

  const handleSelectPreset = async (preset: PresetTheme) => {
    const cost = THEME_COSTS[preset.id] ?? 0;
    const itemKey = `theme:${preset.id}`;
    const isUnlocked = cost === 0 || ownedKeys.has(itemKey);

    if (!isUnlocked) {
      const ok = await buyCosmeticItem(itemKey, "theme", cost);
      if (!ok) return;
    }

    applyPreset(preset.id);
    setCustomThemeName(preset.name);
    setBgUrlDraft(preset.tokens.bgImageUrl ?? "");
    playSfx("coin");
    pushToast({ message: `Tema "${preset.name}" aplicado!`, variant: "success" });
  };

  const handleSelectMascot = async (
    mascot: ThemeTokens["mascot"],
    cost: number,
    name: string
  ) => {
    const itemKey = `mascot:${mascot}`;
    const isUnlocked = cost === 0 || ownedKeys.has(itemKey);
    if (!isUnlocked) {
      const ok = await buyCosmeticItem(itemKey, "mascot", cost);
      if (!ok) return;
    }
    updateToken("mascot", mascot);
    await updateProfile({ avatar_sprite: mascot });
    playSfx("coin");
    pushToast({ message: `Mascote ${name} equipado!`, variant: "success" });
  };

  const handleApplyBgUrl = () => {
    const trimmed = bgUrlDraft.trim();
    if (
      trimmed !== "" &&
      !trimmed.startsWith("https://") &&
      !trimmed.startsWith("http://") &&
      !trimmed.startsWith("/")
    ) {
      setBgUrlError("Use uma URL válida começando com https://, http:// ou /");
      return;
    }
    setBgUrlError("");
    updateToken("bgImageUrl", trimmed || undefined);
    pushToast({
      message: trimmed ? "Imagem de fundo aplicada!" : "Imagem de fundo removida.",
      variant: "info",
    });
  };

  const handleSaveCloud = async () => {
    setSavingCloud(true);
    try {
      const finalName = customThemeName.trim() || themeName || "Meu Tema";
      await saveThemeToCloud(finalName, tokens);
      playSfx("chest");
      pushToast({ message: `Tema "${finalName}" salvo na nuvem!`, variant: "chest" });
    } finally {
      setSavingCloud(false);
    }
  };

  const handleResetDefault = () => {
    resetTheme();
    setCustomThemeName(PRESET_THEMES[0].name);
    setBgUrlDraft("");
    setBgUrlError("");
    playSfx("click");
    pushToast({ message: "Visual restaurado para Brutal Pastel.", variant: "info" });
  };

  const handleCopyCode = async () => {
    if (!shareCode) return;
    try {
      await navigator.clipboard.writeText(shareCode);
      setCopiedCode(true);
      playSfx("coin");
      pushToast({ message: "Código do tema copiado!", variant: "success" });
      setTimeout(() => setCopiedCode(false), 2400);
    } catch {
      pushToast({ message: "Copie o código manualmente na caixa acima.", variant: "warning" });
    }
  };

  const handleApplyImportedCode = () => {
    const decoded = decodeThemeCode(importCode);
    if (!decoded) {
      setImportError("Código inválido ou corrompido. Confira se copiou tudo (começa com FIN1:).");
      playSfx("error");
      return;
    }
    setImportError("");
    setTokens(decoded, "Tema Compartilhado");
    setCustomThemeName("Tema Compartilhado");
    setBgUrlDraft(decoded.bgImageUrl ?? "");
    setImportCode("");
    playSfx("levelup");
    pushToast({ message: "Tema importado com sucesso!", variant: "chest" });
  };

  // Layout customization helpers
  const activeNav = state.layout.bottom_nav.slice(0, 5);
  const activeWidgets = state.layout.widgets;

  const moveNavTab = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= activeNav.length) return;
    const next = [...activeNav];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    void updateLayout({ bottom_nav: next });
    playSfx("click");
  };

  const replaceNavSlot = (slotIndex: number, newKey: NavTabKey) => {
    const existingIndex = activeNav.indexOf(newKey);
    const next = [...activeNav];
    if (existingIndex !== -1) {
      // Swap slots if already present
      const prevKey = next[slotIndex];
      next[slotIndex] = newKey;
      next[existingIndex] = prevKey;
    } else {
      next[slotIndex] = newKey;
    }
    void updateLayout({ bottom_nav: next });
    playSfx("click");
  };

  const toggleWidget = (widgetKey: WidgetKey) => {
    const exists = activeWidgets.includes(widgetKey);
    if (exists && activeWidgets.length <= 1) {
      pushToast({ message: "Mantenha pelo menos 1 widget na tela inicial.", variant: "warning" });
      return;
    }
    const next = exists
      ? activeWidgets.filter((w) => w !== widgetKey)
      : [...activeWidgets, widgetKey];
    void updateLayout({ widgets: next });
    playSfx("click");
  };

  const moveWidget = (widgetKey: WidgetKey, direction: -1 | 1) => {
    const index = activeWidgets.indexOf(widgetKey);
    const target = index + direction;
    if (index === -1 || target < 0 || target >= activeWidgets.length) return;
    const next = [...activeWidgets];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    void updateLayout({ widgets: next });
    playSfx("click");
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="font-pixel-heading text-xl sm:text-2xl font-bold leading-tight">
            Estúdio de Personalização
          </h1>
          <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
            Monte o seu próprio app dentro do FINANCEE: cores, fontes, botões, mascote e barra inferior.
          </p>
        </div>
        <PixelBadge variant="warning" icon="coin" size="md">
          {state.profile.coins}
        </PixelBadge>
      </div>

      {/* Sticky Live Mini-Phone Preview */}
      <MiniPhonePreview
        tokens={tokens}
        themeName={customThemeName || themeName}
        collapsed={previewCollapsed}
        onToggleCollapse={() => {
          playSfx("click");
          setPreviewCollapsed((prev) => !prev);
        }}
      />

      {/* WCAG 4.5:1 Contrast Guard Banner */}
      {contrastIssues.length > 0 ? (
        <PixelCard
          padding="sm"
          style={{
            backgroundColor:
              "color-mix(in srgb, var(--fin-expense-color) 14%, var(--fin-surface))",
            borderColor: "var(--fin-expense-color)",
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-xs">
                <PixelIcon name="alert" size={16} color="var(--fin-expense-color)" />
                <span>
                  Alerta de Contraste WCAG 4.5:1 ({contrastIssues.length}{" "}
                  {contrastIssues.length === 1 ? "par" : "pares"})
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {contrastIssues.map((issue) => (
                  <PixelBadge key={issue.pair} variant="expense" size="sm">
                    {CONTRAST_PAIR_LABELS[issue.pair] ?? issue.pair} ({issue.ratio}:1)
                  </PixelBadge>
                ))}
              </div>
            </div>
            <PixelButton
              variant="primary"
              size="sm"
              icon="sparkle"
              onClick={handleAutoFixContrast}
              className="shrink-0"
            >
              Corrigir contraste automaticamente
            </PixelButton>
          </div>
        </PixelCard>
      ) : (
        <div
          className="px-3 py-2 flex items-center justify-between text-xs font-bold"
          style={{
            backgroundColor:
              "color-mix(in srgb, var(--fin-income-color) 14%, var(--fin-surface))",
            border: "2px solid var(--fin-income-color)",
            borderRadius: "var(--fin-border-radius)",
            color: "var(--fin-income-color)",
          }}
        >
          <span className="inline-flex items-center gap-1.5">
            <PixelIcon name="check" size={14} />
            Contraste WCAG AA (4.5:1+) aprovado em todos os textos e botões!
          </span>
          <PixelBadge variant="income">OK</PixelBadge>
        </div>
      )}

      {/* Studio Tabs */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {STUDIO_TABS.map((tab) => {
          const isSelected = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                playSfx("click");
                setActiveTab(tab.key);
              }}
              className="shrink-0 min-h-[40px] px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer pixel-press"
              style={{
                backgroundColor: isSelected ? "var(--fin-primary)" : "var(--fin-surface)",
                color: isSelected ? "var(--fin-primary-text)" : "var(--fin-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
                boxShadow: isSelected ? "2px 2px 0px var(--fin-border)" : "none",
              }}
            >
              <PixelIcon name={tab.icon} size={14} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: TEMAS */}
      {activeTab === "temas" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium" style={{ color: "var(--fin-text-muted)" }}>
              Escolha um tema pronto ou personalize qualquer cor gratuitamente na aba Cores.
            </p>
            <PixelButton
              size="sm"
              variant="accent"
              icon="sparkle"
              onClick={handleSurpriseTheme}
            >
              Surpreenda-me
            </PixelButton>
          </div>

          {/* Quick Theme Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: `Todos (${PRESET_THEMES.length})` },
                { key: "light", label: "Claros" },
                { key: "dark", label: "Escuros" },
                { key: "retro", label: "Retrô" },
              ] as const
            ).map((pill) => {
              const active = themeFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => {
                    playSfx("click");
                    setThemeFilter(pill.key);
                  }}
                  className="min-h-[36px] px-3 py-1 text-xs font-bold cursor-pointer pixel-press"
                  style={{
                    backgroundColor: active ? "var(--fin-primary)" : "var(--fin-surface)",
                    color: active ? "var(--fin-primary-text)" : "var(--fin-text)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                    boxShadow: active ? "2px 2px 0px var(--fin-border)" : "none",
                  }}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filteredPresets.map((preset) => {
              const cost = THEME_COSTS[preset.id] ?? 0;
              const isOwned = cost === 0 || ownedKeys.has(`theme:${preset.id}`);
              const isActive = themeName === preset.name;
              const swatches = [
                preset.tokens.bg,
                preset.tokens.surface,
                preset.tokens.primary,
                preset.tokens.secondary,
                preset.tokens.accent,
                preset.tokens.border,
              ];

              return (
                <PixelCard key={preset.id} padding="sm" variant={isActive ? "alt" : "surface"}>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="font-pixel-heading text-sm font-bold">{preset.name}</h3>
                        {isActive ? <PixelBadge variant="income" icon="check">Ativo</PixelBadge> : null}
                      </div>
                      <p className="text-[11px] mt-1 leading-snug" style={{ color: "var(--fin-text-muted)" }}>
                        {preset.description}
                      </p>
                    </div>
                  </div>

                  {/* Mini Swatches */}
                  <div className="flex items-center gap-1.5 mb-3">
                    {swatches.map((hex, i) => (
                      <span
                        key={`${preset.id}-${i}`}
                        className="w-6 h-6 block"
                        style={{
                          backgroundColor: hex,
                          border: "2px solid var(--fin-border)",
                          borderRadius: "3px",
                        }}
                        title={hex}
                      />
                    ))}
                  </div>

                  <PixelButton
                    fullWidth
                    size="sm"
                    variant={isActive ? "secondary" : isOwned ? "primary" : "accent"}
                    icon={isOwned ? "check" : "coin"}
                    onClick={() => void handleSelectPreset(preset)}
                  >
                    {isActive
                      ? "Tema Aplicado"
                      : isOwned
                        ? "Aplicar Tema"
                        : `Desbloquear (${cost} moedas)`}
                  </PixelButton>
                </PixelCard>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* TAB 2: CORES */}
      {activeTab === "cores" ? (
        <div className="space-y-3">
          {COLOR_GROUPS.map((group) => (
            <PixelCard key={group.title} padding="sm">
              <h3 className="font-pixel-heading text-sm font-bold mb-2.5">{group.title}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {group.items.map((item) => {
                  const currentHex = tokens[item.key];
                  return (
                    <label
                      key={item.key}
                      className="flex items-center justify-between gap-2 p-2 cursor-pointer"
                      style={{
                        backgroundColor: "var(--fin-surface-alt)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{item.label}</div>
                        <div
                          className="text-[11px] font-mono uppercase"
                          style={{ color: "var(--fin-text-muted)" }}
                        >
                          {currentHex}
                        </div>
                      </div>
                      <input
                        type="color"
                        value={currentHex}
                        aria-label={`Cor de ${item.label}`}
                        onChange={(e) => updateToken(item.key, e.target.value.toUpperCase())}
                        className="w-10 h-9 cursor-pointer shrink-0 bg-transparent border-0 p-0"
                      />
                    </label>
                  );
                })}
              </div>
            </PixelCard>
          ))}
        </div>
      ) : null}

      {/* TAB 3: ESTILO & BOTÕES */}
      {activeTab === "estilo" ? (
        <div className="space-y-3">
          {/* Modo de Linguagem */}
          <PixelCard padding="sm" className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <PixelIcon name="scroll" size={16} />
                <h3 className="font-pixel-heading text-sm font-bold">Modo de Linguagem</h3>
              </div>
              <PixelBadge variant="accent">
                {currentLanguageMode === "direct" ? "Português Direto" : "RPG Clássico"}
              </PixelBadge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleSelectLanguageMode("direct")}
                className="p-3 text-left space-y-1 cursor-pointer pixel-press"
                style={{
                  backgroundColor:
                    currentLanguageMode === "direct"
                      ? "var(--fin-primary)"
                      : "var(--fin-surface-alt)",
                  color:
                    currentLanguageMode === "direct"
                      ? "var(--fin-primary-text)"
                      : "var(--fin-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                  boxShadow:
                    currentLanguageMode === "direct"
                      ? "2px 2px 0px var(--fin-border)"
                      : "none",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">Português Direto (Recomendado)</span>
                  {currentLanguageMode === "direct" ? (
                    <PixelIcon name="check" size={14} />
                  ) : null}
                </div>
                <p className="text-[11px] leading-snug opacity-90 m-0">
                  Termos claros de finanças mantendo 100% do pixel art.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectLanguageMode("rpg")}
                className="p-3 text-left space-y-1 cursor-pointer pixel-press"
                style={{
                  backgroundColor:
                    currentLanguageMode === "rpg"
                      ? "var(--fin-primary)"
                      : "var(--fin-surface-alt)",
                  color:
                    currentLanguageMode === "rpg"
                      ? "var(--fin-primary-text)"
                      : "var(--fin-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                  boxShadow:
                    currentLanguageMode === "rpg"
                      ? "2px 2px 0px var(--fin-border)"
                      : "none",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">Modo RPG Clássico</span>
                  {currentLanguageMode === "rpg" ? (
                    <PixelIcon name="check" size={14} />
                  ) : null}
                </div>
                <p className="text-[11px] leading-snug opacity-90 m-0">
                  Ativa Tesouro, HP/MP, Chefão, Poções e Mochila.
                </p>
              </button>
            </div>
          </PixelCard>

          {/* Geometria */}
          <PixelCard padding="sm" className="space-y-3">
            <h3 className="font-pixel-heading text-sm font-bold">Bordas, Sombra & Escala Pixel</h3>

            <div>
              <span className="block text-xs font-bold mb-1.5">Estilo das Bordas</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: "pixel", label: "Pixel 8-bit" },
                    { key: "brutal", label: "Neo-Brutal" },
                    { key: "rounded", label: "Arredondado" },
                  ] as const
                ).map((opt) => (
                  <PixelButton
                    key={opt.key}
                    size="sm"
                    variant={tokens.borderStyle === opt.key ? "primary" : "secondary"}
                    onClick={() => updateToken("borderStyle", opt.key)}
                  >
                    {opt.label}
                  </PixelButton>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <span className="block text-xs font-bold mb-1.5">Espessura Borda</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {([2, 3, 4] as const).map((w) => (
                    <PixelButton
                      key={w}
                      size="sm"
                      variant={tokens.borderWidth === w ? "primary" : "secondary"}
                      onClick={() => updateToken("borderWidth", w)}
                    >
                      {w}px
                    </PixelButton>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold mb-1.5">Sombra Rígida</span>
                <div className="grid grid-cols-4 gap-1">
                  {([0, 2, 4, 6] as const).map((s) => (
                    <PixelButton
                      key={s}
                      size="sm"
                      variant={tokens.shadowOffset === s ? "primary" : "secondary"}
                      onClick={() => updateToken("shadowOffset", s)}
                    >
                      {s}
                    </PixelButton>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold mb-1.5">Escala Pixel</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {([1, 2, 3] as const).map((p) => (
                    <PixelButton
                      key={p}
                      size="sm"
                      variant={tokens.pixelScale === p ? "primary" : "secondary"}
                      onClick={() => updateToken("pixelScale", p)}
                    >
                      {p}x
                    </PixelButton>
                  ))}
                </div>
              </div>
            </div>
          </PixelCard>

          {/* Estilo e Elemento dos Botões */}
          <PixelCard padding="sm" className="space-y-3">
            <h3 className="font-pixel-heading text-sm font-bold">Botões & Elemento dos Botões</h3>

            <div>
              <span className="block text-xs font-bold mb-1.5">Formato dos Botões</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: "icon-text", label: "Ícone + Texto" },
                    { key: "icon-only", label: "Compacto" },
                    { key: "pill", label: "Pílula" },
                  ] as const
                ).map((opt) => (
                  <PixelButton
                    key={opt.key}
                    size="sm"
                    variant={tokens.buttonStyle === opt.key ? "primary" : "secondary"}
                    onClick={() => updateToken("buttonStyle", opt.key)}
                  >
                    {opt.label}
                  </PixelButton>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-bold mb-1.5">
                Elemento / Ícone Padrão dos Botões
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {BUTTON_ICONS.map((item) => (
                  <PixelButton
                    key={item.key}
                    size="sm"
                    icon={item.key}
                    variant={tokens.buttonIcon === item.key ? "primary" : "secondary"}
                    onClick={() => updateToken("buttonIcon", item.key)}
                  >
                    {item.label}
                  </PixelButton>
                ))}
              </div>
            </div>
          </PixelCard>

          {/* Tipografia */}
          <PixelCard padding="sm" className="space-y-3">
            <h3 className="font-pixel-heading text-sm font-bold">Tipografia</h3>

            <div>
              <span className="block text-xs font-bold mb-1.5">Fonte dos Títulos</span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    "Press Start 2P",
                    "Silkscreen",
                    "Pixelify Sans",
                    "Space Grotesk",
                  ] as const
                ).map((font) => (
                  <button
                    key={font}
                    type="button"
                    onClick={() => {
                      playSfx("click");
                      updateToken("headingFont", font);
                    }}
                    className="p-2.5 text-left cursor-pointer pixel-press"
                    style={{
                      backgroundColor:
                        tokens.headingFont === font
                          ? "var(--fin-primary)"
                          : "var(--fin-surface-alt)",
                      color:
                        tokens.headingFont === font
                          ? "var(--fin-primary-text)"
                          : "var(--fin-text)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                      fontFamily: `"${font}", monospace`,
                    }}
                  >
                    <div className="text-xs font-bold truncate">{font}</div>
                    <div className="text-[10px] opacity-80 mt-0.5">FINANCEE 123</div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-bold mb-1.5">Fonte do Corpo</span>
              <div className="grid grid-cols-3 gap-2">
                {(["Space Grotesk", "VT323", "Inter"] as const).map((font) => (
                  <button
                    key={font}
                    type="button"
                    onClick={() => {
                      playSfx("click");
                      updateToken("bodyFont", font);
                    }}
                    className="p-2.5 text-center cursor-pointer pixel-press"
                    style={{
                      backgroundColor:
                        tokens.bodyFont === font
                          ? "var(--fin-primary)"
                          : "var(--fin-surface-alt)",
                      color:
                        tokens.bodyFont === font
                          ? "var(--fin-primary-text)"
                          : "var(--fin-text)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                      fontFamily: `"${font}", sans-serif`,
                    }}
                  >
                    <div className="text-xs font-bold">{font}</div>
                    <div className="text-[11px] opacity-80">R$ 1.250,00</div>
                  </button>
                ))}
              </div>
            </div>
          </PixelCard>

          {/* Efeitos, Som & Densidade */}
          <PixelCard padding="sm" className="space-y-3">
            <h3 className="font-pixel-heading text-sm font-bold">Sons 8-bit, Movimento & Densidade</h3>

            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <div>
                <div className="text-xs font-bold">Efeitos Sonoros 8-bit</div>
                <div className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
                  Moedas, baús, level-up e cliques retrô
                </div>
              </div>
              <div className="flex items-center gap-2">
                <PixelButton
                  size="sm"
                  variant={tokens.soundEnabled ? "primary" : "secondary"}
                  onClick={() => updateToken("soundEnabled", !tokens.soundEnabled)}
                >
                  {tokens.soundEnabled ? "Ligado" : "Mudo"}
                </PixelButton>
                <PixelButton
                  size="sm"
                  variant="accent"
                  icon="sparkle"
                  onClick={() => playRetroSfx("levelup", true)}
                >
                  Testar som
                </PixelButton>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="block text-xs font-bold mb-1.5">Animações</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { key: "normal", label: "Normal" },
                      { key: "reduced", label: "Reduzido" },
                      { key: "off", label: "Desligado" },
                    ] as const
                  ).map((opt) => (
                    <PixelButton
                      key={opt.key}
                      size="sm"
                      variant={tokens.motionMode === opt.key ? "primary" : "secondary"}
                      onClick={() => updateToken("motionMode", opt.key)}
                    >
                      {opt.label}
                    </PixelButton>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold mb-1.5">Densidade dos Cards</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { key: "comfortable", label: "Confortável" },
                      { key: "compact", label: "Compacta" },
                    ] as const
                  ).map((opt) => (
                    <PixelButton
                      key={opt.key}
                      size="sm"
                      variant={tokens.density === opt.key ? "primary" : "secondary"}
                      onClick={() => updateToken("density", opt.key)}
                    >
                      {opt.label}
                    </PixelButton>
                  ))}
                </div>
              </div>
            </div>
          </PixelCard>

          {/* Botão do Menu no Topo (Modular: Ícone de Menu vs Mascote) */}
          <PixelCard padding="sm" className="space-y-3">
            <div>
              <h3 className="font-pixel-heading text-sm font-bold">Botão do Menu no Topo</h3>
              <p className="text-[11px] mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                Escolha se o botão do canto superior esquerdo mostra o ícone de menu ou o seu mascote.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    key: "menu" as const,
                    label: "Ícone de Menu",
                    desc: "Padrão (mais fácil de achar)",
                  },
                  {
                    key: "mascot" as const,
                    label: "Meu Mascote",
                    desc: "Mostra o mascote escolhido",
                  },
                ] as const
              ).map((opt) => {
                const isSelected = (tokens.menuButtonStyle ?? "menu") === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      playSfx("click");
                      updateToken("menuButtonStyle", opt.key);
                    }}
                    className="p-2.5 flex flex-col items-center text-center gap-1.5 cursor-pointer pixel-press"
                    style={{
                      backgroundColor: isSelected
                        ? "var(--fin-primary)"
                        : "var(--fin-surface-alt)",
                      color: isSelected ? "var(--fin-primary-text)" : "var(--fin-text)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <div
                      className="w-10 h-10 flex items-center justify-center overflow-hidden"
                      style={{
                        backgroundColor: "var(--fin-surface)",
                        color: "var(--fin-text)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      {opt.key === "mascot" ? (
                        <PixelMascot mascot={tokens.mascot} size={32} />
                      ) : (
                        <PixelIcon name="menu" size={20} />
                      )}
                    </div>
                    <span className="text-xs font-bold leading-tight">{opt.label}</span>
                    <span className="text-[10px] opacity-80 leading-tight">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </PixelCard>
        </div>
      ) : null}

      {/* TAB 4: FUNDO & MASCOTE */}
      {activeTab === "fundo" ? (
        <div className="space-y-3">
          {/* Padrões de Fundo */}
          <PixelCard padding="sm" className="space-y-3">
            <h3 className="font-pixel-heading text-sm font-bold">Textura de Fundo & Hero</h3>
            <div className="grid grid-cols-3 gap-2">
              {BG_PATTERNS.map((pat) => (
                <button
                  key={pat.key}
                  type="button"
                  onClick={() => {
                    playSfx("click");
                    updateToken("bgPattern", pat.key);
                  }}
                  className="p-2.5 flex flex-col items-center gap-1.5 cursor-pointer pixel-press"
                  style={{
                    backgroundColor:
                      tokens.bgPattern === pat.key
                        ? "var(--fin-primary)"
                        : "var(--fin-surface-alt)",
                    color:
                      tokens.bgPattern === pat.key
                        ? "var(--fin-primary-text)"
                        : "var(--fin-text)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <div
                    className="w-full h-8"
                    style={{
                      backgroundColor: tokens.bg,
                      border: "1.5px solid var(--fin-border)",
                      ...buildPatternStyle({ ...tokens, bgPattern: pat.key, bgImageUrl: undefined }),
                    }}
                  />
                  <span className="text-xs font-bold">{pat.label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between p-2.5"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <div>
                <div className="text-xs font-bold">Gradiente no Cartão Hero</div>
                <div className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
                  Mistura as cores Hero Início e Hero Fim
                </div>
              </div>
              <PixelButton
                size="sm"
                variant={tokens.bgGradient ? "primary" : "secondary"}
                onClick={() => updateToken("bgGradient", !tokens.bgGradient)}
              >
                {tokens.bgGradient ? "Ativo" : "Cor Sólida"}
              </PixelButton>
            </div>

            <div className="space-y-2">
              <PixelInput
                label="Imagem de Fundo Personalizada (URL opcional)"
                placeholder="https://exemplo.com/pixel-bg.png"
                value={bgUrlDraft}
                onChange={(e) => setBgUrlDraft(e.target.value)}
                error={bgUrlError || undefined}
                helperText="Aceita https://, http:// ou caminho local /sprites/..."
              />
              <div className="flex gap-2">
                <PixelButton size="sm" variant="primary" icon="check" onClick={handleApplyBgUrl}>
                  Aplicar imagem
                </PixelButton>
                {tokens.bgImageUrl ? (
                  <PixelButton
                    size="sm"
                    variant="secondary"
                    icon="x"
                    onClick={() => {
                      setBgUrlDraft("");
                      setBgUrlError("");
                      updateToken("bgImageUrl", undefined);
                    }}
                  >
                    Remover
                  </PixelButton>
                ) : null}
              </div>
            </div>
          </PixelCard>

          {/* Mascote */}
          <PixelCard padding="sm" className="space-y-3">
            <h3 className="font-pixel-heading text-sm font-bold">Mascote Companheiro</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {MASCOT_CATALOG.map((item) => {
                const isOwned = item.cost === 0 || ownedKeys.has(`mascot:${item.key}`);
                const isSelected = tokens.mascot === item.key;
                return (
                  <div
                    key={item.key}
                    className="p-2.5 flex items-center justify-between gap-2.5"
                    style={{
                      backgroundColor: isSelected
                        ? "var(--fin-surface-alt)"
                        : "var(--fin-surface)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PixelMascot mascot={item.key} size={46} />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{item.name}</div>
                        <div className="text-[11px] truncate" style={{ color: "var(--fin-text-muted)" }}>
                          {item.subtitle}
                        </div>
                      </div>
                    </div>
                    <PixelButton
                      size="sm"
                      variant={isSelected ? "secondary" : isOwned ? "primary" : "accent"}
                      icon={isSelected ? "check" : isOwned ? "star" : "coin"}
                      onClick={() => void handleSelectMascot(item.key, item.cost, item.name)}
                    >
                      {isSelected ? "Ativo" : isOwned ? "Usar" : `${item.cost}`}
                    </PixelButton>
                  </div>
                );
              })}
            </div>
          </PixelCard>

          {/* Pacote de Ícones */}
          <PixelCard padding="sm" className="space-y-2.5">
            <h3 className="font-pixel-heading text-sm font-bold">Pacote de Ícones</h3>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { key: "rpg", label: "RPG 16-bit", icon: "sword" as PixelIconName },
                  { key: "brutal", label: "Neo-Brutal", icon: "coin" as PixelIconName },
                  { key: "minimal", label: "Minimal", icon: "gem" as PixelIconName },
                ] as const
              ).map((pack) => (
                <PixelButton
                  key={pack.key}
                  size="sm"
                  icon={pack.icon}
                  variant={tokens.iconPack === pack.key ? "primary" : "secondary"}
                  onClick={() => updateToken("iconPack", pack.key)}
                >
                  {pack.label}
                </PixelButton>
              ))}
            </div>
          </PixelCard>
        </div>
      ) : null}

      {/* TAB 5: LAYOUT */}
      {activeTab === "layout" ? (
        <div className="space-y-3">
          {/* Bottom Nav 5 Slots */}
          <PixelCard padding="sm" className="space-y-3">
            <div>
              <h3 className="font-pixel-heading text-sm font-bold">
                Barra Inferior (5 Abas Personalizáveis)
              </h3>
              <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                Escolha quais 5 atalhos ficam sempre ao alcance do seu polegar e reordene como preferir.
              </p>
            </div>

            <div className="space-y-2">
              {activeNav.map((navKey, index) => {
                const meta = NAV_TAB_META[navKey];
                return (
                  <div
                    key={`${navKey}-${index}`}
                    className="p-2 flex items-center justify-between gap-2"
                    style={{
                      backgroundColor: "var(--fin-surface-alt)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <PixelBadge variant="accent">#{index + 1}</PixelBadge>
                      <PixelIcon name={meta.icon} size={16} className="shrink-0" />
                      <select
                        aria-label={`Escolher aba da posição ${index + 1}`}
                        value={navKey}
                        onChange={(e) => replaceNavSlot(index, e.target.value as NavTabKey)}
                        className="flex-1 min-w-0 text-xs font-bold px-2 py-1.5 cursor-pointer"
                        style={{
                          backgroundColor: "var(--fin-surface)",
                          color: "var(--fin-text)",
                          border: "2px solid var(--fin-border)",
                          borderRadius: "var(--fin-border-radius)",
                        }}
                      >
                        {ALL_NAV_KEYS.map((optionKey) => (
                          <option key={optionKey} value={optionKey}>
                            {NAV_TAB_META[optionKey].label} — {NAV_TAB_META[optionKey].description}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => moveNavTab(index, -1)}
                        aria-label="Mover aba para esquerda"
                        className="w-8 h-8 flex items-center justify-center cursor-pointer disabled:opacity-40"
                        style={{
                          backgroundColor: "var(--fin-surface)",
                          border: "2px solid var(--fin-border)",
                          borderRadius: "var(--fin-border-radius)",
                        }}
                      >
                        <PixelIcon name="chevron-left" size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={index === activeNav.length - 1}
                        onClick={() => moveNavTab(index, 1)}
                        aria-label="Mover aba para direita"
                        className="w-8 h-8 flex items-center justify-center cursor-pointer disabled:opacity-40"
                        style={{
                          backgroundColor: "var(--fin-surface)",
                          border: "2px solid var(--fin-border)",
                          borderRadius: "var(--fin-border-radius)",
                        }}
                      >
                        <PixelIcon name="chevron-right" size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </PixelCard>

          {/* Home Widgets */}
          <PixelCard padding="sm" className="space-y-3">
            <div>
              <h3 className="font-pixel-heading text-sm font-bold">Widgets da Tela Inicial</h3>
              <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                Ative, desative e reordene os blocos exibidos na sua tela Início.
              </p>
            </div>

            <div className="space-y-2">
              {activeWidgets.map((wKey, index) => {
                const info = WIDGET_META[wKey];
                return (
                  <div
                    key={wKey}
                    className="p-2.5 flex items-center justify-between gap-2"
                    style={{
                      backgroundColor: "var(--fin-surface-alt)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <PixelIcon name={info.icon} size={16} className="shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{info.label}</div>
                        <div className="text-[11px] truncate" style={{ color: "var(--fin-text-muted)" }}>
                          {info.description}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => moveWidget(wKey, -1)}
                        aria-label={`Subir ${info.label}`}
                        className="w-8 h-8 flex items-center justify-center cursor-pointer disabled:opacity-40 -rotate-90"
                        style={{
                          backgroundColor: "var(--fin-surface)",
                          border: "2px solid var(--fin-border)",
                          borderRadius: "var(--fin-border-radius)",
                        }}
                      >
                        <PixelIcon name="chevron-right" size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={index === activeWidgets.length - 1}
                        onClick={() => moveWidget(wKey, 1)}
                        aria-label={`Descer ${info.label}`}
                        className="w-8 h-8 flex items-center justify-center cursor-pointer disabled:opacity-40 rotate-90"
                        style={{
                          backgroundColor: "var(--fin-surface)",
                          border: "2px solid var(--fin-border)",
                          borderRadius: "var(--fin-border-radius)",
                        }}
                      >
                        <PixelIcon name="chevron-right" size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleWidget(wKey)}
                        aria-label={`Ocultar ${info.label}`}
                        className="h-8 px-2 text-[11px] font-bold cursor-pointer"
                        style={{
                          backgroundColor: "var(--fin-surface)",
                          color: "var(--fin-expense-color)",
                          border: "2px solid var(--fin-border)",
                          borderRadius: "var(--fin-border-radius)",
                        }}
                      >
                        Ocultar
                      </button>
                    </div>
                  </div>
                );
              })}

              {ALL_WIDGET_KEYS.filter((k) => !activeWidgets.includes(k)).map((wKey) => {
                const info = WIDGET_META[wKey];
                return (
                  <div
                    key={wKey}
                    className="p-2.5 flex items-center justify-between gap-2 opacity-75"
                    style={{
                      backgroundColor: "var(--fin-surface)",
                      border: "2px dashed var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <PixelIcon name={info.icon} size={16} className="shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{info.label}</div>
                        <div className="text-[11px] truncate" style={{ color: "var(--fin-text-muted)" }}>
                          Oculto na tela inicial
                        </div>
                      </div>
                    </div>
                    <PixelButton
                      size="sm"
                      variant="secondary"
                      icon="plus"
                      onClick={() => toggleWidget(wKey)}
                    >
                      Mostrar
                    </PixelButton>
                  </div>
                );
              })}
            </div>
          </PixelCard>
        </div>
      ) : null}

      {/* TAB 6: COMPARTILHAR */}
      {activeTab === "compartilhar" ? (
        <div className="space-y-3">
          <PixelCard padding="sm" className="space-y-3">
            <div>
              <h3 className="font-pixel-heading text-sm font-bold">Exportar Seu Tema</h3>
              <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                Envie este código para amigos aplicarem exatamente o mesmo visual que você criou.
              </p>
            </div>

            <div
              className="p-2.5 font-mono text-[11px] break-all max-h-28 overflow-y-auto select-all"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              {shareCode}
            </div>

            <PixelButton
              fullWidth
              variant="primary"
              icon={copiedCode ? "check" : "share"}
              onClick={() => void handleCopyCode()}
            >
              {copiedCode ? "Código copiado!" : "Copiar código do tema"}
            </PixelButton>
          </PixelCard>

          <PixelCard padding="sm" className="space-y-3">
            <div>
              <h3 className="font-pixel-heading text-sm font-bold">Importar Tema de um Amigo</h3>
              <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                Cole um código começando com FIN1: para transformar seu app instantaneamente.
              </p>
            </div>

            <PixelTextarea
              label="Código recebido"
              placeholder="FIN1:eyJiZyI6IiNGRkY5RjAi..."
              value={importCode}
              onChange={(e) => {
                setImportCode(e.target.value);
                if (importError) setImportError("");
              }}
              error={importError || undefined}
              rows={3}
            />

            <PixelButton
              fullWidth
              variant="accent"
              icon="upload"
              disabled={!importCode.trim()}
              onClick={handleApplyImportedCode}
            >
              Aplicar código recebido
            </PixelButton>
          </PixelCard>
        </div>
      ) : null}

      {/* Global Save & Reset Footer Card */}
      <PixelCard variant="alt" padding="sm" className="space-y-3">
        <PixelInput
          label="Nome do Seu Tema"
          placeholder="Ex: Meu App Retrô"
          value={customThemeName}
          onChange={(e) => setCustomThemeName(e.target.value)}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <PixelButton
            fullWidth
            variant="primary"
            icon="check"
            loading={savingCloud}
            onClick={() => void handleSaveCloud()}
          >
            Salvar Tema na Nuvem
          </PixelButton>
          <PixelButton
            fullWidth
            variant="secondary"
            icon="refresh"
            onClick={handleResetDefault}
          >
            Restaurar Padrão
          </PixelButton>
        </div>
      </PixelCard>
    </div>
  );
}
