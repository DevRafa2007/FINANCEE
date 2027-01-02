/**
 * Theme customization engine: Zod schema, 5 high-contrast presets,
 * WCAG 2.1 contrast auditing & auto-suggestion, CSS variable mapping,
 * and portable Base64 theme codes.
 */

import { z } from "zod";

const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

const HexColorSchema = z
  .string()
  .regex(HEX_COLOR_REGEX, "Cor deve estar no formato hexadecimal #RRGGBB")
  .transform((val) => val.toUpperCase());

const SafeImageUrlSchema = z
  .string()
  .refine(
    (val) =>
      val === "" ||
      val.startsWith("https://") ||
      val.startsWith("http://") ||
      val.startsWith("/"),
    "URL de imagem deve usar https://, http:// ou caminho relativo"
  )
  .optional();

export const ThemeTokensSchema = z.object({
  // Colors
  bg: HexColorSchema,
  surface: HexColorSchema,
  surfaceAlt: HexColorSchema,
  text: HexColorSchema,
  textMuted: HexColorSchema,
  border: HexColorSchema,
  primary: HexColorSchema,
  primaryText: HexColorSchema,
  secondary: HexColorSchema,
  secondaryText: HexColorSchema,
  accent: HexColorSchema,
  heroStart: HexColorSchema,
  heroEnd: HexColorSchema,
  hpColor: HexColorSchema,
  mpColor: HexColorSchema,
  incomeColor: HexColorSchema,
  expenseColor: HexColorSchema,

  // Background style
  bgPattern: z.enum(["none", "grid", "dots", "stars", "coins", "checker"]),
  bgGradient: z.boolean(),
  bgImageUrl: SafeImageUrlSchema,

  // Geometry
  borderStyle: z.enum(["pixel", "brutal", "rounded"]),
  borderWidth: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  shadowOffset: z.union([z.literal(0), z.literal(2), z.literal(4), z.literal(6)]),
  pixelScale: z.union([z.literal(1), z.literal(2), z.literal(3)]),

  // Buttons
  buttonStyle: z.enum(["icon-text", "icon-only", "pill"]),
  buttonIcon: z.enum([
    "coin",
    "sword",
    "potion",
    "chest",
    "sparkle",
    "arrow",
    "flame",
    "gem",
  ]),

  // Typography
  headingFont: z.enum([
    "Press Start 2P",
    "Silkscreen",
    "Pixelify Sans",
    "Space Grotesk",
  ]),
  bodyFont: z.enum(["Space Grotesk", "VT323", "Inter"]),

  // Mascot & Icon pack
  mascot: z.enum(["frog", "cat", "dragon", "kangaroo", "slime"]),
  iconPack: z.enum(["rpg", "minimal", "brutal"]),

  // Effects
  soundEnabled: z.boolean(),
  motionMode: z.enum(["normal", "reduced", "off"]),
  density: z.enum(["compact", "comfortable"]),
  languageMode: z.enum(["direct", "rpg"]).optional(),
  menuButtonStyle: z.enum(["menu", "mascot"]).optional(),
});

export type ThemeTokens = z.infer<typeof ThemeTokensSchema>;

export interface PresetTheme {
  id:
    | "brutal-pastel"
    | "arcade-noturno"
    | "game-boy"
    | "vaporwave"
    | "papel-tinta"
    | "sakura-pixel"
    | "cyber-matrix"
    | "caverna-dragao"
    | "oceano-16bit"
    | "cafe-relogio"
    | "floresta-elfica"
    | "manga-preto-branco"
    | "sunset-miami"
    | "gelo-artico"
    | "ouro-real";
  name: string;
  description: string;
  tokens: ThemeTokens;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface ContrastIssue {
  pair: string;
  foreground: string;
  background: string;
  ratio: number;
  minimum: number;
  suggestedForeground: string;
}

const WCAG_AA_NORMAL_RATIO = 4.5;
const THEME_CODE_PREFIX = "FIN1:";

export const PRESET_THEMES: readonly PresetTheme[] = [
  {
    id: "brutal-pastel",
    name: "Brutal Pastel",
    description:
      "Creme aconchegante, bordas pretas marcantes, gradiente rosa-pêssego e sombras rígidas.",
    tokens: {
      bg: "#FFF9F0",
      surface: "#FFFFFF",
      surfaceAlt: "#FEF3C7",
      text: "#111827",
      textMuted: "#4B5563",
      border: "#111827",
      primary: "#EC4899",
      primaryText: "#111827",
      secondary: "#FDE68A",
      secondaryText: "#111827",
      accent: "#7C3AED",
      heroStart: "#F4B8D4",
      heroEnd: "#FDE68A",
      hpColor: "#DC2626",
      mpColor: "#2563EB",
      incomeColor: "#15803D",
      expenseColor: "#B91C1C",
      bgPattern: "dots",
      bgGradient: true,
      borderStyle: "brutal",
      borderWidth: 3,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "icon-text",
      buttonIcon: "coin",
      headingFont: "Pixelify Sans",
      bodyFont: "Space Grotesk",
      mascot: "frog",
      iconPack: "brutal",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
  {
    id: "arcade-noturno",
    name: "Arcade Noturno",
    description:
      "Azul marinho profundo com painéis RPG, ouro brilhante, HP carmesim e mana neon.",
    tokens: {
      bg: "#0F172A",
      surface: "#1B2541",
      surfaceAlt: "#243254",
      text: "#F8FAFC",
      textMuted: "#CBD5E1",
      border: "#38BDF8",
      primary: "#FACC15",
      primaryText: "#0F172A",
      secondary: "#38BDF8",
      secondaryText: "#0F172A",
      accent: "#A855F7",
      heroStart: "#1B2541",
      heroEnd: "#312E81",
      hpColor: "#EF4444",
      mpColor: "#38BDF8",
      incomeColor: "#4ADE80",
      expenseColor: "#F87171",
      bgPattern: "stars",
      bgGradient: true,
      borderStyle: "pixel",
      borderWidth: 3,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "icon-text",
      buttonIcon: "sword",
      headingFont: "Press Start 2P",
      bodyFont: "Space Grotesk",
      mascot: "dragon",
      iconPack: "rpg",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
  {
    id: "game-boy",
    name: "Game Boy Clássico",
    description:
      "Paleta autêntica DMG-01 em tons verde-oliva retrô com grade de pixels.",
    tokens: {
      bg: "#E0F8D0",
      surface: "#C8E6B0",
      surfaceAlt: "#A8D490",
      text: "#081820",
      textMuted: "#1E4234",
      border: "#081820",
      primary: "#346856",
      primaryText: "#E0F8D0",
      secondary: "#88C070",
      secondaryText: "#081820",
      accent: "#081820",
      heroStart: "#E0F8D0",
      heroEnd: "#88C070",
      hpColor: "#081820",
      mpColor: "#346856",
      incomeColor: "#1E4234",
      expenseColor: "#081820",
      bgPattern: "grid",
      bgGradient: false,
      borderStyle: "pixel",
      borderWidth: 3,
      shadowOffset: 2,
      pixelScale: 3,
      buttonStyle: "icon-text",
      buttonIcon: "chest",
      headingFont: "Silkscreen",
      bodyFont: "VT323",
      mascot: "slime",
      iconPack: "rpg",
      soundEnabled: true,
      motionMode: "reduced",
      density: "compact",
    },
  },
  {
    id: "vaporwave",
    name: "Vaporwave 95",
    description:
      "Violeta cibernético com rosa neon e ciano elétrico direto dos anos 90.",
    tokens: {
      bg: "#13091F",
      surface: "#221038",
      surfaceAlt: "#2E174A",
      text: "#FDF4FF",
      textMuted: "#E9D5FF",
      border: "#00F0FF",
      primary: "#FF2A85",
      primaryText: "#13091F",
      secondary: "#00F0FF",
      secondaryText: "#13091F",
      accent: "#FFE600",
      heroStart: "#221038",
      heroEnd: "#581C87",
      hpColor: "#FF2A85",
      mpColor: "#00F0FF",
      incomeColor: "#4ADE80",
      expenseColor: "#FB7185",
      bgPattern: "checker",
      bgGradient: true,
      borderStyle: "pixel",
      borderWidth: 2,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "pill",
      buttonIcon: "sparkle",
      headingFont: "Silkscreen",
      bodyFont: "Space Grotesk",
      mascot: "cat",
      iconPack: "rpg",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
  {
    id: "papel-tinta",
    name: "Papel & Tinta",
    description:
      "Minimalismo claro e limpo com tinta escura de alto contraste e detalhes esmeralda.",
    tokens: {
      bg: "#F8FAFC",
      surface: "#FFFFFF",
      surfaceAlt: "#F1F5F9",
      text: "#0F172A",
      textMuted: "#475569",
      border: "#0F172A",
      primary: "#047857",
      primaryText: "#FFFFFF",
      secondary: "#E2E8F0",
      secondaryText: "#0F172A",
      accent: "#10B981",
      heroStart: "#F8FAFC",
      heroEnd: "#ECFDF5",
      hpColor: "#DC2626",
      mpColor: "#0369A1",
      incomeColor: "#047857",
      expenseColor: "#B91C1C",
      bgPattern: "none",
      bgGradient: false,
      borderStyle: "rounded",
      borderWidth: 2,
      shadowOffset: 2,
      pixelScale: 1,
      buttonStyle: "icon-text",
      buttonIcon: "gem",
      headingFont: "Space Grotesk",
      bodyFont: "Inter",
      mascot: "kangaroo",
      iconPack: "minimal",
      soundEnabled: false,
      motionMode: "reduced",
      density: "comfortable",
    },
  },
  {
    id: "sakura-pixel",
    name: "Sakura Pixel",
    description:
      "Flores de cerejeira em rosa suave, tinta ameixa profunda e detalhes verde matcha.",
    tokens: {
      bg: "#FFF5F7",
      surface: "#FFFFFF",
      surfaceAlt: "#FCE7F3",
      text: "#2D142C",
      textMuted: "#6B3A5B",
      border: "#2D142C",
      primary: "#BE185D",
      primaryText: "#FFFFFF",
      secondary: "#FBCFE8",
      secondaryText: "#2D142C",
      accent: "#0F766E",
      heroStart: "#FBCFE8",
      heroEnd: "#FEF3C7",
      hpColor: "#BE123C",
      mpColor: "#0F766E",
      incomeColor: "#15803D",
      expenseColor: "#BE123C",
      bgPattern: "dots",
      bgGradient: true,
      borderStyle: "rounded",
      borderWidth: 3,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "pill",
      buttonIcon: "sparkle",
      headingFont: "Pixelify Sans",
      bodyFont: "Space Grotesk",
      mascot: "cat",
      iconPack: "rpg",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
  {
    id: "cyber-matrix",
    name: "Cyber Matrix",
    description:
      "Terminal hacker retrô em preto profundo, fósforo verde neon e grade digital.",
    tokens: {
      bg: "#050B07",
      surface: "#0B1910",
      surfaceAlt: "#112819",
      text: "#DCFCE7",
      textMuted: "#86EFAC",
      border: "#22C55E",
      primary: "#22C55E",
      primaryText: "#050B07",
      secondary: "#14532D",
      secondaryText: "#DCFCE7",
      accent: "#4ADE80",
      heroStart: "#0B1910",
      heroEnd: "#14532D",
      hpColor: "#EF4444",
      mpColor: "#22C55E",
      incomeColor: "#4ADE80",
      expenseColor: "#F87171",
      bgPattern: "grid",
      bgGradient: true,
      borderStyle: "pixel",
      borderWidth: 2,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "icon-text",
      buttonIcon: "gem",
      headingFont: "Press Start 2P",
      bodyFont: "VT323",
      mascot: "slime",
      iconPack: "rpg",
      soundEnabled: true,
      motionMode: "normal",
      density: "compact",
    },
  },
  {
    id: "caverna-dragao",
    name: "Masmorra de Lava",
    description:
      "Obsidiana vulcânica com brasas laranja, ouro fundido e visual de chefão RPG.",
    tokens: {
      bg: "#160B0B",
      surface: "#241212",
      surfaceAlt: "#331A1A",
      text: "#FEF2F2",
      textMuted: "#FECACA",
      border: "#F97316",
      primary: "#F97316",
      primaryText: "#160B0B",
      secondary: "#FACC15",
      secondaryText: "#160B0B",
      accent: "#EF4444",
      heroStart: "#241212",
      heroEnd: "#7C2D12",
      hpColor: "#EF4444",
      mpColor: "#FACC15",
      incomeColor: "#4ADE80",
      expenseColor: "#FCA5A5",
      bgPattern: "stars",
      bgGradient: true,
      borderStyle: "pixel",
      borderWidth: 3,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "icon-text",
      buttonIcon: "flame",
      headingFont: "Silkscreen",
      bodyFont: "Space Grotesk",
      mascot: "dragon",
      iconPack: "rpg",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
  {
    id: "oceano-16bit",
    name: "Oceano 16-Bit",
    description:
      "Mar profundo azul-abissal com turquesa cristalino e coral vibrante de aventura.",
    tokens: {
      bg: "#071A2B",
      surface: "#0F2942",
      surfaceAlt: "#173A5C",
      text: "#F0FDFA",
      textMuted: "#99F6E4",
      border: "#2DD4BF",
      primary: "#2DD4BF",
      primaryText: "#071A2B",
      secondary: "#FF8A80",
      secondaryText: "#071A2B",
      accent: "#38BDF8",
      heroStart: "#0F2942",
      heroEnd: "#115E59",
      hpColor: "#FB7185",
      mpColor: "#38BDF8",
      incomeColor: "#4ADE80",
      expenseColor: "#FDA4AF",
      bgPattern: "dots",
      bgGradient: true,
      borderStyle: "brutal",
      borderWidth: 3,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "icon-text",
      buttonIcon: "potion",
      headingFont: "Pixelify Sans",
      bodyFont: "Space Grotesk",
      mascot: "slime",
      iconPack: "rpg",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
  {
    id: "cafe-relogio",
    name: "Café & Pergaminho",
    description:
      "Pergaminho quente vintage, tinta café espresso e acabamento acolhedor de taverna.",
    tokens: {
      bg: "#F5EDE0",
      surface: "#FFFBF2",
      surfaceAlt: "#EADBC8",
      text: "#2C1810",
      textMuted: "#5C4033",
      border: "#2C1810",
      primary: "#9A3412",
      primaryText: "#FFFBF2",
      secondary: "#D6B892",
      secondaryText: "#2C1810",
      accent: "#B45309",
      heroStart: "#EADBC8",
      heroEnd: "#FDE68A",
      hpColor: "#B91C1C",
      mpColor: "#1D4ED8",
      incomeColor: "#166534",
      expenseColor: "#B91C1C",
      bgPattern: "coins",
      bgGradient: true,
      borderStyle: "brutal",
      borderWidth: 3,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "icon-text",
      buttonIcon: "chest",
      headingFont: "Pixelify Sans",
      bodyFont: "Space Grotesk",
      mascot: "frog",
      iconPack: "brutal",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
  {
    id: "floresta-elfica",
    name: "Floresta Élfica",
    description:
      "Verde musgo encantado, folhas esmeralda brilhantes e moedas de ouro na floresta.",
    tokens: {
      bg: "#091B14",
      surface: "#112E22",
      surfaceAlt: "#194030",
      text: "#ECFDF5",
      textMuted: "#A7F3D0",
      border: "#34D399",
      primary: "#34D399",
      primaryText: "#091B14",
      secondary: "#FBBF24",
      secondaryText: "#091B14",
      accent: "#A7F3D0",
      heroStart: "#112E22",
      heroEnd: "#065F46",
      hpColor: "#F87171",
      mpColor: "#38BDF8",
      incomeColor: "#6EE7B7",
      expenseColor: "#FCA5A5",
      bgPattern: "stars",
      bgGradient: true,
      borderStyle: "pixel",
      borderWidth: 3,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "icon-text",
      buttonIcon: "coin",
      headingFont: "Pixelify Sans",
      bodyFont: "Space Grotesk",
      mascot: "frog",
      iconPack: "rpg",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
  {
    id: "manga-preto-branco",
    name: "Mangá P&B",
    description:
      "Alto contraste absoluto em papel branco puro, nanquim preto e bordas grossas de quadrinho.",
    tokens: {
      bg: "#FFFFFF",
      surface: "#FFFFFF",
      surfaceAlt: "#F3F4F6",
      text: "#000000",
      textMuted: "#374151",
      border: "#000000",
      primary: "#000000",
      primaryText: "#FFFFFF",
      secondary: "#E5E7EB",
      secondaryText: "#000000",
      accent: "#111827",
      heroStart: "#FFFFFF",
      heroEnd: "#E5E7EB",
      hpColor: "#B91C1C",
      mpColor: "#1D4ED8",
      incomeColor: "#15803D",
      expenseColor: "#B91C1C",
      bgPattern: "checker",
      bgGradient: false,
      borderStyle: "brutal",
      borderWidth: 4,
      shadowOffset: 6,
      pixelScale: 2,
      buttonStyle: "icon-text",
      buttonIcon: "arrow",
      headingFont: "Silkscreen",
      bodyFont: "Space Grotesk",
      mascot: "cat",
      iconPack: "brutal",
      soundEnabled: false,
      motionMode: "reduced",
      density: "comfortable",
    },
  },
  {
    id: "sunset-miami",
    name: "Pôr do Sol Retrô",
    description:
      "Crepúsculo roxo-ameixa com tangerina vibrante, amarelo solar e energia synthwave.",
    tokens: {
      bg: "#1B0F26",
      surface: "#2A163D",
      surfaceAlt: "#3B1E54",
      text: "#FFF7ED",
      textMuted: "#FED7AA",
      border: "#FB923C",
      primary: "#FB923C",
      primaryText: "#1B0F26",
      secondary: "#FDE047",
      secondaryText: "#1B0F26",
      accent: "#F472B6",
      heroStart: "#3B1E54",
      heroEnd: "#9D174D",
      hpColor: "#FB7185",
      mpColor: "#38BDF8",
      incomeColor: "#4ADE80",
      expenseColor: "#FDA4AF",
      bgPattern: "grid",
      bgGradient: true,
      borderStyle: "pixel",
      borderWidth: 3,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "pill",
      buttonIcon: "flame",
      headingFont: "Silkscreen",
      bodyFont: "Space Grotesk",
      mascot: "kangaroo",
      iconPack: "rpg",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
  {
    id: "gelo-artico",
    name: "Reino de Gelo",
    description:
      "Azul glacial cristalino, neve limpa e contraste nítido para quem prefere tema claro frio.",
    tokens: {
      bg: "#EFF6FF",
      surface: "#FFFFFF",
      surfaceAlt: "#DBEAFE",
      text: "#0F172A",
      textMuted: "#334155",
      border: "#1E3A8A",
      primary: "#0369A1",
      primaryText: "#FFFFFF",
      secondary: "#BAE6FD",
      secondaryText: "#0F172A",
      accent: "#0D9488",
      heroStart: "#DBEAFE",
      heroEnd: "#CCFBF1",
      hpColor: "#DC2626",
      mpColor: "#0284C7",
      incomeColor: "#0F766E",
      expenseColor: "#B91C1C",
      bgPattern: "dots",
      bgGradient: true,
      borderStyle: "rounded",
      borderWidth: 2,
      shadowOffset: 4,
      pixelScale: 1,
      buttonStyle: "icon-text",
      buttonIcon: "gem",
      headingFont: "Pixelify Sans",
      bodyFont: "Inter",
      mascot: "slime",
      iconPack: "minimal",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
  {
    id: "ouro-real",
    name: "Cofre Dourado",
    description:
      "Preto grafite luxuoso com ouro real 24k e detalhes ametista para verdadeiros barões.",
    tokens: {
      bg: "#101012",
      surface: "#1B1B1F",
      surfaceAlt: "#27272D",
      text: "#FEF9C3",
      textMuted: "#E5D5A3",
      border: "#EAB308",
      primary: "#EAB308",
      primaryText: "#101012",
      secondary: "#FDE047",
      secondaryText: "#101012",
      accent: "#C084FC",
      heroStart: "#1B1B1F",
      heroEnd: "#422006",
      hpColor: "#F87171",
      mpColor: "#60A5FA",
      incomeColor: "#4ADE80",
      expenseColor: "#FCA5A5",
      bgPattern: "coins",
      bgGradient: true,
      borderStyle: "pixel",
      borderWidth: 3,
      shadowOffset: 4,
      pixelScale: 2,
      buttonStyle: "icon-text",
      buttonIcon: "chest",
      headingFont: "Press Start 2P",
      bodyFont: "Space Grotesk",
      mascot: "dragon",
      iconPack: "rpg",
      soundEnabled: true,
      motionMode: "normal",
      density: "comfortable",
    },
  },
];

/**
 * Converts a 6-digit hex color (e.g. `#FF2A85`) to RGB channels (0-255).
 */
export function hexToRgb(hex: string): RgbColor {
  const cleaned = hex.trim().replace(/^#/, "");
  if (!/^[0-9A-Fa-f]{6}$/.test(cleaned)) {
    throw new Error(`Invalid hex color "${hex}"`);
  }

  return {
    r: Number.parseInt(cleaned.slice(0, 2), 16),
    g: Number.parseInt(cleaned.slice(2, 4), 16),
    b: Number.parseInt(cleaned.slice(4, 6), 16),
  };
}

function rgbToHex(rgb: RgbColor): string {
  const toPart = (channel: number) =>
    Math.min(255, Math.max(0, Math.round(channel)))
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `#${toPart(rgb.r)}${toPart(rgb.g)}${toPart(rgb.b)}`;
}

function linearizeChannel(channel255: number): number {
  const srgb = channel255 / 255;
  return srgb <= 0.04045
    ? srgb / 12.92
    : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

/**
 * Computes WCAG 2.1 relative luminance in the range [0, 1].
 */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (
    0.2126 * linearizeChannel(r) +
    0.7152 * linearizeChannel(g) +
    0.0722 * linearizeChannel(b)
  );
}

/**
 * Computes the WCAG 2.1 contrast ratio between two hex colors (1.0 to 21.0).
 */
export function getContrastRatio(hex1: string, hex2: string): number {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  const ratio = (lighter + 0.05) / (darker + 0.05);
  return Math.round(ratio * 100) / 100;
}

function mixRgb(a: RgbColor, b: RgbColor, factor: number): RgbColor {
  return {
    r: a.r + (b.r - a.r) * factor,
    g: a.g + (b.g - a.g) * factor,
    b: a.b + (b.b - a.b) * factor,
  };
}

/**
 * Suggests the closest accessible foreground hex color to `fg` that achieves
 * at least `minRatio` (default 4.5) contrast against `bg`.
 */
export function suggestAccessibleColor(
  fg: string,
  bg: string,
  minRatio = WCAG_AA_NORMAL_RATIO
): string {
  const normalizedFg = rgbToHex(hexToRgb(fg));
  if (getContrastRatio(normalizedFg, bg) >= minRatio) {
    return normalizedFg;
  }

  const fgRgb = hexToRgb(normalizedFg);
  const whiteRatio = getContrastRatio("#FFFFFF", bg);
  const blackRatio = getContrastRatio("#000000", bg);
  const targetRgb: RgbColor =
    whiteRatio >= blackRatio
      ? { r: 255, g: 255, b: 255 }
      : { r: 0, g: 0, b: 0 };

  const steps = 40;
  for (let step = 1; step <= steps; step += 1) {
    const candidate = rgbToHex(mixRgb(fgRgb, targetRgb, step / steps));
    if (getContrastRatio(candidate, bg) >= minRatio) {
      return candidate;
    }
  }

  return rgbToHex(targetRgb);
}

/**
 * Checks all critical foreground/background color pairs in a theme against
 * WCAG 2.1 AA (4.5:1) and returns any failing pairs with accessible suggestions.
 */
export function checkThemeContrast(tokens: ThemeTokens): ContrastIssue[] {
  const pairs: ReadonlyArray<{
    pair: string;
    fg: string;
    bg: string;
  }> = [
    { pair: "text/bg", fg: tokens.text, bg: tokens.bg },
    { pair: "text/surface", fg: tokens.text, bg: tokens.surface },
    { pair: "text/surfaceAlt", fg: tokens.text, bg: tokens.surfaceAlt },
    { pair: "textMuted/surface", fg: tokens.textMuted, bg: tokens.surface },
    { pair: "primaryText/primary", fg: tokens.primaryText, bg: tokens.primary },
    {
      pair: "secondaryText/secondary",
      fg: tokens.secondaryText,
      bg: tokens.secondary,
    },
  ];

  const issues: ContrastIssue[] = [];

  for (const entry of pairs) {
    const ratio = getContrastRatio(entry.fg, entry.bg);
    if (ratio < WCAG_AA_NORMAL_RATIO) {
      issues.push({
        pair: entry.pair,
        foreground: entry.fg,
        background: entry.bg,
        ratio,
        minimum: WCAG_AA_NORMAL_RATIO,
        suggestedForeground: suggestAccessibleColor(
          entry.fg,
          entry.bg,
          WCAG_AA_NORMAL_RATIO
        ),
      });
    }
  }

  return issues;
}

/**
 * Maps validated `ThemeTokens` into `--fin-*` CSS custom properties.
 */
export function tokensToCssVariables(
  tokens: ThemeTokens
): Record<string, string> {
  const borderRadius =
    tokens.borderStyle === "rounded"
      ? "16px"
      : tokens.borderStyle === "brutal"
        ? "6px"
        : "0px";

  const shadow =
    tokens.shadowOffset === 0
      ? "none"
      : `${tokens.shadowOffset}px ${tokens.shadowOffset}px 0px ${tokens.border}`;

  return {
    "--fin-bg": tokens.bg,
    "--fin-surface": tokens.surface,
    "--fin-surface-alt": tokens.surfaceAlt,
    "--fin-text": tokens.text,
    "--fin-text-muted": tokens.textMuted,
    "--fin-border": tokens.border,
    "--fin-primary": tokens.primary,
    "--fin-primary-text": tokens.primaryText,
    "--fin-secondary": tokens.secondary,
    "--fin-secondary-text": tokens.secondaryText,
    "--fin-accent": tokens.accent,
    "--fin-hero-start": tokens.heroStart,
    "--fin-hero-end": tokens.heroEnd,
    "--fin-hp-color": tokens.hpColor,
    "--fin-mp-color": tokens.mpColor,
    "--fin-income-color": tokens.incomeColor,
    "--fin-expense-color": tokens.expenseColor,
    "--fin-border-width": `${tokens.borderWidth}px`,
    "--fin-border-radius": borderRadius,
    "--fin-shadow-offset": `${tokens.shadowOffset}px`,
    "--fin-shadow": shadow,
    "--fin-pixel-scale": String(tokens.pixelScale),
    "--fin-font-heading": `"${tokens.headingFont}", monospace`,
    "--fin-font-body": `"${tokens.bodyFont}", sans-serif`,
    "--fin-bg-pattern": tokens.bgPattern,
    "--fin-density": tokens.density,
  };
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const base64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(bytes).toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(encoded: string): string {
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  if (typeof atob === "function") {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(padded, "base64").toString("utf8");
}

/**
 * Encodes validated theme tokens into a portable shareable code.
 */
export function encodeThemeCode(tokens: ThemeTokens): string {
  const validated = ThemeTokensSchema.parse(tokens);
  const json = JSON.stringify(validated);
  return `${THEME_CODE_PREFIX}${toBase64Url(json)}`;
}

/**
 * Decodes and validates a shareable theme code, returning `null` if malformed or invalid.
 */
export function decodeThemeCode(code: string): ThemeTokens | null {
  try {
    const trimmed = code.trim();
    if (!trimmed) return null;

    const payload = trimmed.startsWith(THEME_CODE_PREFIX)
      ? trimmed.slice(THEME_CODE_PREFIX.length)
      : trimmed;

    if (!/^[A-Za-z0-9_-]+$/.test(payload)) {
      return null;
    }

    const decodedJson = fromBase64Url(payload);
    const parsed: unknown = JSON.parse(decodedJson);
    const result = ThemeTokensSchema.safeParse(parsed);

    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
