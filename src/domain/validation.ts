import { Effect } from "effect";
import { ValidationError } from "./schemas.ts";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function validateNonEmptyText(
  raw: string,
  label: string,
): Effect.Effect<string, ValidationError> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return Effect.fail(
      new ValidationError({ message: `${label} cannot be empty` }),
    );
  }
  return Effect.succeed(trimmed);
}

export function validateCents(
  value: number,
  label: string,
): Effect.Effect<number, ValidationError> {
  if (!Number.isSafeInteger(value)) {
    return Effect.fail(
      new ValidationError({
        message: `${label} must be an integer number of cents`,
      }),
    );
  }
  return Effect.succeed(value);
}

export function validateNonNegativeInt(
  value: number,
  label: string,
): Effect.Effect<number, ValidationError> {
  if (!Number.isSafeInteger(value) || value < 0) {
    return Effect.fail(
      new ValidationError({
        message: `${label} must be a non-negative integer`,
      }),
    );
  }
  return Effect.succeed(value);
}

export function validateDueDay(
  value: number,
): Effect.Effect<number, ValidationError> {
  if (!Number.isSafeInteger(value) || value < 1 || value > 31) {
    return Effect.fail(
      new ValidationError({
        message: "Due day must be an integer between 1 and 31",
      }),
    );
  }
  return Effect.succeed(value);
}

/** Returns true when (year, month, day) represents a valid Gregorian calendar date. */
export function isValidCalendarDate(
  year: number,
  month: number,
  day: number,
): boolean {
  if (
    year < 1000 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() + 1 === month &&
    check.getUTCDate() === day
  );
}

export function validateIsoDate(
  raw: string,
): Effect.Effect<string, ValidationError> {
  const trimmed = raw.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) {
    return Effect.fail(
      new ValidationError({ message: "Date must be in YYYY-MM-DD format" }),
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) {
    return Effect.fail(
      new ValidationError({ message: "Date is not a valid calendar date" }),
    );
  }
  return Effect.succeed(trimmed);
}

export function isValidIsoMonth(raw: string): boolean {
  return ISO_MONTH_RE.test(raw.trim());
}

export function validateIsoMonth(
  raw: string,
): Effect.Effect<string, ValidationError> {
  const trimmed = raw.trim();
  if (!isValidIsoMonth(trimmed)) {
    return Effect.fail(
      new ValidationError({ message: "Month must be in YYYY-MM format" }),
    );
  }
  return Effect.succeed(trimmed);
}
