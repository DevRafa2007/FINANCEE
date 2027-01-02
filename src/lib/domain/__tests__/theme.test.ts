import { describe, expect, it } from "vitest";
import {
  PRESET_THEMES,
  ThemeTokensSchema,
  checkThemeContrast,
  decodeThemeCode,
  encodeThemeCode,
  getContrastRatio,
  hexToRgb,
  relativeLuminance,
  suggestAccessibleColor,
  tokensToCssVariables,
} from "../theme";

describe("theme domain engine", () => {
  describe("PRESET_THEMES & schema validation", () => {
    it("provides 15 distinct presets that all pass Zod validation and WCAG 2.1 AA contrast", () => {
      expect(PRESET_THEMES).toHaveLength(15);

      const ids = PRESET_THEMES.map((p) => p.id);
      expect(new Set(ids).size).toBe(15);
      expect(ids.slice(0, 5)).toEqual([
        "brutal-pastel",
        "arcade-noturno",
        "game-boy",
        "vaporwave",
        "papel-tinta",
      ]);

      for (const preset of PRESET_THEMES) {
        const parsed = ThemeTokensSchema.safeParse(preset.tokens);
        expect(parsed.success, `Preset ${preset.id} failed Zod`).toBe(true);

        const issues = checkThemeContrast(preset.tokens);
        expect(
          issues,
          `Preset ${preset.id} has contrast issues: ${JSON.stringify(issues)}`
        ).toEqual([]);
      }
    });

    it("rejects unsafe javascript: image URLs and malformed colors", () => {
      const base = PRESET_THEMES[0].tokens;
      expect(
        ThemeTokensSchema.safeParse({
          ...base,
          bgImageUrl: "javascript:alert(1)",
        }).success
      ).toBe(false);

      expect(
        ThemeTokensSchema.safeParse({
          ...base,
          bg: "red",
        }).success
      ).toBe(false);
    });
  });

  describe("WCAG 2.1 contrast utilities", () => {
    it("computes RGB, relative luminance, and contrast ratios accurately", () => {
      expect(hexToRgb("#FFFFFF")).toEqual({ r: 255, g: 255, b: 255 });
      expect(hexToRgb("#000000")).toEqual({ r: 0, g: 0, b: 0 });
      expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 5);
      expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
      expect(getContrastRatio("#000000", "#FFFFFF")).toBe(21);
      expect(getContrastRatio("#FFFFFF", "#FFFFFF")).toBe(1);
    });

    it("flags low-contrast theme pairs and suggests accessible alternatives >= 4.5:1", () => {
      const badTheme = {
        ...PRESET_THEMES[0].tokens,
        text: "#CCCCCC",
        bg: "#FFFFFF",
        primary: "#FACC15",
        primaryText: "#FFFFFF",
      };

      const issues = checkThemeContrast(badTheme);
      expect(issues.length).toBeGreaterThanOrEqual(2);

      for (const issue of issues) {
        expect(issue.ratio).toBeLessThan(4.5);
        expect(
          getContrastRatio(issue.suggestedForeground, issue.background)
        ).toBeGreaterThanOrEqual(4.5);
      }

      const suggested = suggestAccessibleColor("#999999", "#FFFFFF");
      expect(getContrastRatio(suggested, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);

      const alreadyGood = suggestAccessibleColor("#000000", "#FFFFFF");
      expect(alreadyGood).toBe("#000000");
    });
  });

  describe("tokensToCssVariables & portable theme codes", () => {
    it("maps theme tokens into CSS custom properties", () => {
      const vars = tokensToCssVariables(PRESET_THEMES[0].tokens);
      expect(vars["--fin-bg"]).toBe("#FFF9F0");
      expect(vars["--fin-border-width"]).toBe("3px");
      expect(vars["--fin-shadow"]).toBe("4px 4px 0px #111827");
      expect(vars["--fin-border-radius"]).toBe("6px");
    });

    it("round-trips encodeThemeCode and decodeThemeCode safely", () => {
      const original = PRESET_THEMES[1].tokens;
      const code = encodeThemeCode(original);
      expect(code.startsWith("FIN1:")).toBe(true);

      const decoded = decodeThemeCode(code);
      expect(decoded).toEqual(original);
    });

    it("returns null for tampered or invalid theme codes", () => {
      expect(decodeThemeCode("")).toBeNull();
      expect(decodeThemeCode("FIN1:not-valid-json!!!")).toBeNull();
      expect(decodeThemeCode("FIN1:e30")).toBeNull(); // "{}" fails Zod schema
    });
  });
});
