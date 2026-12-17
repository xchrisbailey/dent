import { describe, expect, test } from "bun:test";
import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/bun";
import { formatCents, parseUsdToCents } from "../src/domain/money.ts";

describe("money utilities", () => {
  propTest(
    "parseUsdToCents(formatCents(cents)) round-trips for all integer cents",
    property(gen.int({ min: -1_000_000_00, max: 1_000_000_00 }), (cents, cx) => {
      cx.collect(cents < 0 ? "negative" : cents === 0 ? "zero" : "positive");
      const formatted = formatCents(cents);
      expect(parseUsdToCents(formatted)).toBe(cents);
    }),
  );

  test("formatCents formats standard USD values", () => {
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(5)).toBe("$0.05");
    expect(formatCents(12345)).toBe("$123.45");
    expect(formatCents(-500)).toBe("-$5.00");
    expect(formatCents(-105)).toBe("-$1.05");
    expect(formatCents(1000000)).toBe("$10,000.00");
  });

  test("parseUsdToCents parses valid decimal strings without floating-point drift", () => {
    expect(parseUsdToCents("0")).toBe(0);
    expect(parseUsdToCents("19.99")).toBe(1999);
    expect(parseUsdToCents("19.9")).toBe(1990);
    expect(parseUsdToCents(".50")).toBe(50);
    expect(parseUsdToCents("$1,234.56")).toBe(123456);
    expect(parseUsdToCents("-$42.10")).toBe(-4210);
    expect(parseUsdToCents("+15.00")).toBe(1500);
    expect(parseUsdToCents("  -0.01  ")).toBe(-1);
  });

  test("parseUsdToCents rejects invalid inputs and >2 decimal places", () => {
    expect(parseUsdToCents("")).toBeNull();
    expect(parseUsdToCents("   ")).toBeNull();
    expect(parseUsdToCents("abc")).toBeNull();
    expect(parseUsdToCents("12.345")).toBeNull();
    expect(parseUsdToCents("12..34")).toBeNull();
    expect(parseUsdToCents("-")).toBeNull();
    expect(parseUsdToCents("$")).toBeNull();
    expect(parseUsdToCents("12.3.4")).toBeNull();
  });
});
