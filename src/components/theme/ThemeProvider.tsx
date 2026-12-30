"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  PRESET_THEMES,
  ThemeTokensSchema,
  tokensToCssVariables,
  type PresetTheme,
  type ThemeTokens,
} from "@/lib/domain/theme";
import { playRetroSfx, type RetroSfxType } from "@/lib/audio/retro-sfx";

const THEME_STORAGE_KEY = "financee_theme_v1";
const DEFAULT_PRESET = PRESET_THEMES[0];

interface StoredThemePayload {
  tokens: ThemeTokens;
  themeName?: string;
}

export interface ThemeContextValue {
  tokens: ThemeTokens;
  themeName: string;
  setTokens: (
    next: ThemeTokens | ((prev: ThemeTokens) => ThemeTokens),
    customName?: string
  ) => void;
  applyPreset: (presetId: PresetTheme["id"]) => void;
  resetTheme: () => void;
  playSfx: (type: RetroSfxType) => void;
}

function findMatchingPresetName(tokens: ThemeTokens): string | null {
  const serialized = JSON.stringify(tokens);
  const match = PRESET_THEMES.find(
    (preset) => JSON.stringify(preset.tokens) === serialized
  );
  return match ? match.name : null;
}

function parseStoredTheme(raw: string | null): StoredThemePayload | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && "tokens" in parsed) {
      const record = parsed as { tokens: unknown; themeName?: unknown };
      const validated = ThemeTokensSchema.safeParse(record.tokens);
      if (validated.success) {
        return {
          tokens: validated.data,
          themeName:
            typeof record.themeName === "string" && record.themeName.trim()
              ? record.themeName
              : findMatchingPresetName(validated.data) ?? "Personalizado",
        };
      }
    }
    const direct = ThemeTokensSchema.safeParse(parsed);
    if (direct.success) {
      return {
        tokens: direct.data,
        themeName: findMatchingPresetName(direct.data) ?? "Personalizado",
      };
    }
    return null;
  } catch {
    return null;
  }
}

function applyThemeToDocument(tokens: ThemeTokens): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const cssVars = tokensToCssVariables(tokens);

  for (const [key, value] of Object.entries(cssVars)) {
    root.style.setProperty(key, value);
  }

  // Alias --fin-radius alongside --fin-border-radius for convenience
  const radius = cssVars["--fin-border-radius"] ?? "0px";
  root.style.setProperty("--fin-radius", radius);

  if (tokens.bgImageUrl) {
    root.style.setProperty("--fin-bg-image", `url("${tokens.bgImageUrl}")`);
  } else {
    root.style.removeProperty("--fin-bg-image");
  }

  root.setAttribute("data-border-style", tokens.borderStyle);
  root.setAttribute("data-bg-pattern", tokens.bgPattern);
  root.setAttribute("data-motion", tokens.motionMode);
  root.setAttribute("data-density", tokens.density);
  root.setAttribute("data-bg-gradient", tokens.bgGradient ? "on" : "off");
  root.setAttribute("data-icon-pack", tokens.iconPack);
}

const defaultContextValue: ThemeContextValue = {
  tokens: DEFAULT_PRESET.tokens,
  themeName: DEFAULT_PRESET.name,
  setTokens: () => undefined,
  applyPreset: () => undefined,
  resetTheme: () => undefined,
  playSfx: () => undefined,
};

const ThemeContext = createContext<ThemeContextValue>(defaultContextValue);

export interface ThemeProviderProps {
  children: React.ReactNode;
  initialTokens?: Partial<ThemeTokens>;
  initialThemeName?: string;
}

export function ThemeProvider({
  children,
  initialTokens,
  initialThemeName,
}: ThemeProviderProps) {
  const resolvedInitial = useMemo<StoredThemePayload>(() => {
    if (initialTokens) {
      const merged = ThemeTokensSchema.safeParse({
        ...DEFAULT_PRESET.tokens,
        ...initialTokens,
      });
      if (merged.success) {
        return {
          tokens: merged.data,
          themeName:
            initialThemeName ??
            findMatchingPresetName(merged.data) ??
            "Personalizado",
        };
      }
    }
    return {
      tokens: DEFAULT_PRESET.tokens,
      themeName: initialThemeName ?? DEFAULT_PRESET.name,
    };
  }, [initialTokens, initialThemeName]);

  const [tokens, setTokensState] = useState<ThemeTokens>(resolvedInitial.tokens);
  const [themeName, setThemeName] = useState<string>(resolvedInitial.themeName ?? DEFAULT_PRESET.name);
  const [hydrated, setHydrated] = useState(false);

  // Hydrate from localStorage on client mount unless explicit initialTokens override was passed
  useEffect(() => {
    if (!initialTokens && typeof window !== "undefined") {
      try {
        const stored = parseStoredTheme(
          window.localStorage.getItem(THEME_STORAGE_KEY)
        );
        if (stored) {
          setTokensState(stored.tokens);
          setThemeName(stored.themeName ?? "Personalizado");
        }
      } catch {
        // Ignore storage read errors in restricted environments
      }
    }
    setHydrated(true);
  }, [initialTokens]);

  // Apply CSS custom properties and data attributes whenever tokens change
  useEffect(() => {
    applyThemeToDocument(tokens);
  }, [tokens]);

  // Persist theme changes to localStorage after hydration
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    try {
      const payload: StoredThemePayload = { tokens, themeName };
      window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }, [tokens, themeName, hydrated]);

  const setTokens = useCallback(
    (
      next: ThemeTokens | ((prev: ThemeTokens) => ThemeTokens),
      customName?: string
    ) => {
      setTokensState((prev) => {
        const candidate = typeof next === "function" ? next(prev) : next;
        const validated = ThemeTokensSchema.safeParse(candidate);
        if (!validated.success) {
          return prev;
        }
        const matchedName =
          customName ?? findMatchingPresetName(validated.data) ?? "Personalizado";
        setThemeName(matchedName);
        return validated.data;
      });
    },
    []
  );

  const applyPreset = useCallback((presetId: PresetTheme["id"]) => {
    const preset = PRESET_THEMES.find((item) => item.id === presetId);
    if (!preset) return;
    setTokensState({ ...preset.tokens });
    setThemeName(preset.name);
  }, []);

  const resetTheme = useCallback(() => {
    setTokensState({ ...DEFAULT_PRESET.tokens });
    setThemeName(DEFAULT_PRESET.name);
  }, []);

  const playSfx = useCallback(
    (type: RetroSfxType) => {
      playRetroSfx(type, tokens.soundEnabled);
    },
    [tokens.soundEnabled]
  );

  const contextValue = useMemo<ThemeContextValue>(
    () => ({
      tokens,
      themeName,
      setTokens,
      applyPreset,
      resetTheme,
      playSfx,
    }),
    [tokens, themeName, setTokens, applyPreset, resetTheme, playSfx]
  );

  return (
    <ThemeContext.Provider value={contextValue}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
