/**
 * Pure integer-cent USD parsing and formatting helpers (no floating-point math).
 */

const GROUPED_DOLLARS_RE = /^\d{1,3}(?:,\d{3})+$/;
const PLAIN_DIGITS_RE = /^\d+$/;

export function parseUsdToCents(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;

  let index = 0;
  let sign = 1;
  if (trimmed[index] === "-") {
    sign = -1;
    index++;
  } else if (trimmed[index] === "+") {
    index++;
  }

  let rest = trimmed.slice(index).trimStart();
  if (rest.startsWith("$")) {
    rest = rest.slice(1).trimStart();
  }
  if (rest.length === 0) return null;

  const dotIndex = rest.indexOf(".");
  if (dotIndex !== -1 && rest.indexOf(".", dotIndex + 1) !== -1) {
    return null;
  }

  const rawWhole = dotIndex === -1 ? rest : rest.slice(0, dotIndex);
  const rawFraction = dotIndex === -1 ? "" : rest.slice(dotIndex + 1);

  if (rawFraction.length > 2) return null;
  if (rawFraction.length > 0 && !PLAIN_DIGITS_RE.test(rawFraction)) return null;

  let cleanWhole = rawWhole;
  if (rawWhole.includes(",")) {
    if (!GROUPED_DOLLARS_RE.test(rawWhole)) return null;
    cleanWhole = rawWhole.replaceAll(",", "");
  } else if (rawWhole.length > 0 && !PLAIN_DIGITS_RE.test(rawWhole)) {
    return null;
  }

  if (cleanWhole.length === 0 && rawFraction.length === 0) return null;

  const wholeDollars = cleanWhole.length === 0 ? 0 : Number(cleanWhole);
  const fractionCents =
    rawFraction.length === 0
      ? 0
      : rawFraction.length === 1
        ? Number(rawFraction) * 10
        : Number(rawFraction);

  const totalCents = wholeDollars * 100 + fractionCents;
  if (!Number.isSafeInteger(totalCents)) return null;

  const signed = sign * totalCents;
  return signed === 0 ? 0 : signed;
}

function splitCents(cents: number): {
  readonly negative: boolean;
  readonly dollars: number;
  readonly centsPart: string;
} {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`Expected safe integer cents, got ${cents}`);
  }
  const negative = cents < 0;
  const abs = Math.abs(cents);
  return {
    negative,
    dollars: Math.floor(abs / 100),
    centsPart: String(abs % 100).padStart(2, "0"),
  };
}

export function formatCents(cents: number): string {
  const { negative, dollars, centsPart } = splitCents(cents);
  const groupedDollars = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}$${groupedDollars}.${centsPart}`;
}

export function formatCentsForInput(cents: number): string {
  const { negative, dollars, centsPart } = splitCents(cents);
  return `${negative ? "-" : ""}${dollars}.${centsPart}`;
}

/**
 * Parses a percentage string (e.g. "18.99" or "18.99%") into non-negative
 * integer basis points (`10000 = 100.00%`) without floating-point drift.
 */
export function parsePercentToBps(input: string): number | null {
  let trimmed = input.trim();
  if (trimmed.endsWith("%")) {
    trimmed = trimmed.slice(0, -1).trimEnd();
  }
  if (trimmed.length === 0 || trimmed.startsWith("-")) return null;
  if (trimmed.startsWith("+")) {
    trimmed = trimmed.slice(1).trimStart();
  }
  if (trimmed.length === 0) return null;

  const dotIndex = trimmed.indexOf(".");
  if (dotIndex !== -1 && trimmed.indexOf(".", dotIndex + 1) !== -1) {
    return null;
  }

  const rawWhole = dotIndex === -1 ? trimmed : trimmed.slice(0, dotIndex);
  const rawFraction = dotIndex === -1 ? "" : trimmed.slice(dotIndex + 1);
  if (rawFraction.length > 2) return null;
  if (rawWhole.length > 0 && !PLAIN_DIGITS_RE.test(rawWhole)) return null;
  if (rawFraction.length > 0 && !PLAIN_DIGITS_RE.test(rawFraction)) return null;
  if (rawWhole.length === 0 && rawFraction.length === 0) return null;

  const whole = rawWhole.length === 0 ? 0 : Number(rawWhole);
  const frac =
    rawFraction.length === 0
      ? 0
      : rawFraction.length === 1
        ? Number(rawFraction) * 10
        : Number(rawFraction);

  const bps = whole * 100 + frac;
  if (!Number.isSafeInteger(bps)) return null;
  return bps;
}

export function formatBpsForInput(bps: number): string {
  if (!Number.isSafeInteger(bps) || bps < 0) {
    throw new RangeError(`Expected non-negative safe integer bps, got ${bps}`);
  }
  const whole = Math.floor(bps / 100);
  const frac = String(bps % 100).padStart(2, "0");
  return `${whole}.${frac}`;
}

export function formatBps(bps: number): string {
  return `${formatBpsForInput(bps)}%`;
}
