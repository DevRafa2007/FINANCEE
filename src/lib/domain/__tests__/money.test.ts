import { describe, expect, it } from "vitest";
import {
  addMonths,
  formatBRL,
  formatMonthLabel,
  getCurrentDateISO,
  getCurrentMonthKey,
  getDaysInMonth,
  monthsBetween,
  parseBRLToCents,
  splitCentsEvenly,
} from "../money";

describe("money domain utilities", () => {
  describe("formatBRL", () => {
    it("formats positive, negative, and zero centavos in pt-BR", () => {
      expect(formatBRL(125000)).toBe("R$ 1.250,00");
      expect(formatBRL(125090)).toBe("R$ 1.250,90");
      expect(formatBRL(0)).toBe("R$ 0,00");
      expect(formatBRL(-0)).toBe("R$ 0,00");
      expect(formatBRL(-4520)).toBe("-R$ 45,20");
      expect(formatBRL(5)).toBe("R$ 0,05");
    });

    it("supports privacy masking with hide: true", () => {
      expect(formatBRL(125000, { hide: true })).toBe("R$ •••••");
      expect(formatBRL(-99999, { hide: true, showSign: true })).toBe(
        "R$ •••••"
      );
    });

    it("supports explicit signs with showSign: true", () => {
      expect(formatBRL(5000, { showSign: true })).toBe("+R$ 50,00");
      expect(formatBRL(-5000, { showSign: true })).toBe("-R$ 50,00");
      expect(formatBRL(0, { showSign: true })).toBe("R$ 0,00");
    });

    it("supports compact formatting", () => {
      const compactThousands = formatBRL(150000, { compact: true });
      expect(compactThousands).toContain("R$");
      expect(compactThousands).toContain("1,5");
      expect(compactThousands).toContain("mil");

      const compactSigned = formatBRL(250000000, {
        compact: true,
        showSign: true,
      });
      expect(compactSigned.startsWith("+R$")).toBe(true);
    });

    it("handles non-finite values safely as R$ 0,00", () => {
      expect(formatBRL(Number.NaN)).toBe("R$ 0,00");
      expect(formatBRL(Number.POSITIVE_INFINITY)).toBe("R$ 0,00");
    });
  });

  describe("parseBRLToCents", () => {
    it("parses Brazilian and international currency strings accurately", () => {
      expect(parseBRLToCents("150")).toBe(15000);
      expect(parseBRLToCents("150,50")).toBe(15050);
      expect(parseBRLToCents("150,5")).toBe(15050);
      expect(parseBRLToCents("R$ 1.250,90")).toBe(125090);
      expect(parseBRLToCents("-45.20")).toBe(-4520);
      expect(parseBRLToCents("R$ -1.250,90")).toBe(-125090);
      expect(parseBRLToCents("(45,20)")).toBe(-4520);
      expect(parseBRLToCents("1,250.90")).toBe(125090);
      expect(parseBRLToCents("1.000")).toBe(100000);
      expect(parseBRLToCents("19,99")).toBe(1999);
      expect(parseBRLToCents("0,01")).toBe(1);
    });

    it("rounds third decimal digit without floating-point errors", () => {
      expect(parseBRLToCents("10.125")).toBe(1012500); // 3 digits after dot = thousands separator
      expect(parseBRLToCents("10,126")).toBe(1012600); // 3 digits after comma = thousands separator
      expect(parseBRLToCents("1.234,567")).toBe(123457); // explicit decimal comma rounds 3rd digit
    });

    it("returns 0 for empty or invalid strings", () => {
      expect(parseBRLToCents("")).toBe(0);
      expect(parseBRLToCents("   ")).toBe(0);
      expect(parseBRLToCents("R$ ---")).toBe(0);
      expect(parseBRLToCents("-0,00")).toBe(0);
    });
  });

  describe("splitCentsEvenly", () => {
    it("distributes remainder centavos to earliest installments with exact sum", () => {
      const split3 = splitCentsEvenly(1000, 3);
      expect(split3).toEqual([334, 333, 333]);
      expect(split3.reduce((a, b) => a + b, 0)).toBe(1000);

      const split7 = splitCentsEvenly(10000, 7);
      expect(split7).toEqual([1429, 1429, 1429, 1429, 1428, 1428, 1428]);
      expect(split7.reduce((a, b) => a + b, 0)).toBe(10000);
    });

    it("handles exact divisions, zero, single part, and negative amounts", () => {
      expect(splitCentsEvenly(45000, 3)).toEqual([15000, 15000, 15000]);
      expect(splitCentsEvenly(0, 4)).toEqual([0, 0, 0, 0]);
      expect(splitCentsEvenly(999, 1)).toEqual([999]);
      expect(splitCentsEvenly(-1000, 3)).toEqual([-334, -333, -333]);
    });

    it("throws for invalid inputs", () => {
      expect(() => splitCentsEvenly(1000, 0)).toThrow();
      expect(() => splitCentsEvenly(1000, -2)).toThrow();
      expect(() => splitCentsEvenly(100.5, 2)).toThrow();
    });
  });

  describe("calendar utilities", () => {
    it("resolves current month key and date in America/Sao_Paulo timezone", () => {
      // 2026-07-01T01:30:00Z is still 2026-06-30 22:30 in America/Sao_Paulo (UTC-3)
      const utcBoundary = new Date("2026-07-01T01:30:00Z");
      expect(getCurrentMonthKey(utcBoundary)).toBe("2026-06");
      expect(getCurrentDateISO(utcBoundary)).toBe("2026-06-30");

      const midday = new Date("2026-12-15T15:00:00Z");
      expect(getCurrentMonthKey(midday)).toBe("2026-12");
      expect(getCurrentDateISO(midday)).toBe("2026-12-15");
    });

    it("adds and subtracts months across year boundaries", () => {
      expect(addMonths("2026-12", 1)).toBe("2027-01");
      expect(addMonths("2026-01", -1)).toBe("2025-12");
      expect(addMonths("2026-05", 14)).toBe("2027-07");
      expect(addMonths("2026-05", 0)).toBe("2026-05");
    });

    it("formats Portuguese month labels (full and short)", () => {
      expect(formatMonthLabel("2026-12")).toBe("Dezembro 2026");
      expect(formatMonthLabel("2026-12", true)).toBe("Dez/26");
      expect(formatMonthLabel("2026-03")).toBe("Março 2026");
      expect(formatMonthLabel("2026-03", true)).toBe("Mar/26");
      expect(formatMonthLabel("2027-01", true)).toBe("Jan/27");
    });

    it("handles leap year month lengths properly", () => {
      expect(getDaysInMonth(2024, 2)).toBe(29);
      expect(getDaysInMonth(2026, 2)).toBe(28);
      expect(getDaysInMonth(2026, 4)).toBe(30);
      expect(getDaysInMonth(2026, 1)).toBe(31);
    });

    it("computes monthsBetween with past = 0 and future >= 1", () => {
      expect(monthsBetween("2026-03-15", "2026-03-15")).toBe(0);
      expect(monthsBetween("2026-03-15", "2026-02-10")).toBe(0);
      expect(monthsBetween("2026-03-15", "2026-03-20")).toBe(1);
      expect(monthsBetween("2026-01-15", "2026-07-15")).toBe(6);
      expect(monthsBetween("2026-01-01", "2027-01-01")).toBe(12);
    });
  });
});
