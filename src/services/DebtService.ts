import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import { calculatePayoffPlan } from "../domain/payoff.ts";
import {
  type AccountNotFoundError,
  type CreateDebtInput,
  type Debt,
  DebtAccountAlreadyLinkedError,
  DebtNotFoundError,
  type DebtStatus,
  type PayoffPlan,
  type PayoffStrategy,
  type UpdateDebtInput,
  ValidationError,
} from "../domain/schemas.ts";
import {
  validateCents,
  validateIsoMonth,
  validateNonEmptyText,
} from "../domain/validation.ts";
import { AccountService } from "./AccountService.ts";
import { BudgetService } from "./BudgetService.ts";
import {
  deriveOwedPrincipalCents,
  isLiabilityAccountType,
} from "./debtSync.ts";

interface DebtRow {
  readonly id: string;
  readonly name: string;
  readonly account_id: string | null;
  readonly balance_cents: number;
  readonly apr_bps: number;
  readonly minimum_payment_cents: number;
  readonly due_day: number;
  readonly status: DebtStatus;
  readonly paid_off_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface PayoffPlanQuery {
  readonly strategy?: PayoffStrategy;
  readonly windfallCents?: number;
  readonly month?: string;
  readonly monthlySurplusCents?: number;
}

function rowToDebt(row: DebtRow): Debt {
  return {
    id: row.id,
    name: row.name,
    accountId: row.account_id,
    balanceCents: row.balance_cents,
    aprBps: row.apr_bps,
    minimumPaymentCents: row.minimum_payment_cents,
    dueDay: row.due_day,
    status: row.status,
    paidOffAt: row.paid_off_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateNonNegativeInt(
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

function validateDueDay(value: number): Effect.Effect<number, ValidationError> {
  if (!Number.isSafeInteger(value) || value < 1 || value > 31) {
    return Effect.fail(
      new ValidationError({
        message: "Due day must be an integer between 1 and 31",
      }),
    );
  }
  return Effect.succeed(value);
}

function normalizeAccountId(
  accountId: string | null | undefined,
): string | null {
  if (accountId === undefined || accountId === null) return null;
  const trimmed = accountId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export class DebtService extends Context.Service<
  DebtService,
  {
    readonly list: () => Effect.Effect<ReadonlyArray<Debt>, SqlError>;
    readonly create: (
      input: CreateDebtInput,
    ) => Effect.Effect<
      Debt,
      | AccountNotFoundError
      | DebtAccountAlreadyLinkedError
      | ValidationError
      | SqlError
    >;
    readonly update: (
      id: string,
      input: UpdateDebtInput,
    ) => Effect.Effect<
      Debt,
      | DebtNotFoundError
      | AccountNotFoundError
      | DebtAccountAlreadyLinkedError
      | ValidationError
      | SqlError
    >;
    readonly getPayoffPlan: (
      query?: PayoffPlanQuery,
    ) => Effect.Effect<PayoffPlan, ValidationError | SqlError>;
  }
>()("DebtService") {
  static readonly layer = Layer.effect(
    DebtService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;
      const accountService = yield* AccountService;
      const budgetService = yield* BudgetService;

      const list = () =>
        sql<DebtRow>`
          SELECT id, name, account_id, balance_cents, apr_bps, minimum_payment_cents, due_day, status, paid_off_at, created_at, updated_at
          FROM debts
          ORDER BY created_at ASC, rowid ASC
        `.pipe(Effect.map((rows) => rows.map(rowToDebt)));

      const resolveLinkedAccountBalance = (
        accountId: string,
        excludeDebtId: string | null,
      ) =>
        Effect.gen(function* () {
          const account = yield* accountService.get(accountId);
          if (!isLiabilityAccountType(account.type)) {
            return yield* new ValidationError({
              message:
                "Only credit_card or loan Accounts can link 1:1 to a Debt",
            });
          }
          const existingLinks = yield* sql<{ readonly id: string }>`
            SELECT id FROM debts WHERE account_id = ${accountId}
          `;
          const conflict = existingLinks.find((r) => r.id !== excludeDebtId);
          if (conflict) {
            return yield* new DebtAccountAlreadyLinkedError({
              accountId,
              message: "This liability Account is already linked to another Debt",
            });
          }
          return deriveOwedPrincipalCents(account.balanceCents);
        });

      const create = (input: CreateDebtInput) =>
        Effect.gen(function* () {
          const name = yield* validateNonEmptyText(input.name, "Debt name");
          const aprBps = yield* validateNonNegativeInt(input.aprBps, "APR");
          const minimumPaymentCents = yield* validateNonNegativeInt(
            input.minimumPaymentCents,
            "Minimum payment",
          );
          const dueDay = yield* validateDueDay(input.dueDay);
          const accountId = normalizeAccountId(input.accountId);
          const standaloneBalance =
            accountId === null
              ? input.balanceCents === undefined
                ? yield* Effect.fail(
                    new ValidationError({
                      message:
                        "Principal balance is required for standalone Debts",
                    }),
                  )
                : yield* validateNonNegativeInt(
                    input.balanceCents,
                    "Principal balance",
                  )
              : 0;

          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();
          const id = crypto.randomUUID();

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const balanceCents =
                accountId !== null
                  ? yield* resolveLinkedAccountBalance(accountId, null)
                  : standaloneBalance;

              const rows = yield* sql<DebtRow>`
                INSERT INTO debts (
                  id,
                  name,
                  account_id,
                  balance_cents,
                  apr_bps,
                  minimum_payment_cents,
                  due_day,
                  status,
                  paid_off_at,
                  created_at,
                  updated_at
                )
                VALUES (
                  ${id},
                  ${name},
                  ${accountId},
                  ${balanceCents},
                  ${aprBps},
                  ${minimumPaymentCents},
                  ${dueDay},
                  'active',
                  NULL,
                  ${nowIso},
                  ${nowIso}
                )
                RETURNING id, name, account_id, balance_cents, apr_bps, minimum_payment_cents, due_day, status, paid_off_at, created_at, updated_at
              `;
              return rowToDebt(rows[0]!);
            }),
          );
        });

      const update = (id: string, input: UpdateDebtInput) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const existingRows = yield* sql<DebtRow>`
              SELECT id, name, account_id, balance_cents, apr_bps, minimum_payment_cents, due_day, status, paid_off_at, created_at, updated_at
              FROM debts
              WHERE id = ${id}
            `;
            const existingRow = existingRows[0];
            if (!existingRow) {
              return yield* new DebtNotFoundError({
                debtId: id,
                message: `Debt not found: ${id}`,
              });
            }
            const existing = rowToDebt(existingRow);

            const nextName =
              input.name !== undefined
                ? yield* validateNonEmptyText(input.name, "Debt name")
                : existing.name;
            const nextAprBps =
              input.aprBps !== undefined
                ? yield* validateNonNegativeInt(input.aprBps, "APR")
                : existing.aprBps;
            const nextMinPayment =
              input.minimumPaymentCents !== undefined
                ? yield* validateNonNegativeInt(
                    input.minimumPaymentCents,
                    "Minimum payment",
                  )
                : existing.minimumPaymentCents;
            const nextDueDay =
              input.dueDay !== undefined
                ? yield* validateDueDay(input.dueDay)
                : existing.dueDay;

            const nextAccountId =
              input.accountId === undefined
                ? existing.accountId
                : normalizeAccountId(input.accountId);

            const nextBalanceCents =
              nextAccountId !== null
                ? yield* resolveLinkedAccountBalance(nextAccountId, id)
                : input.balanceCents !== undefined
                  ? yield* validateNonNegativeInt(
                      input.balanceCents,
                      "Principal balance",
                    )
                  : existing.balanceCents;

            const nowIso = new Date(
              yield* clock.currentTimeMillis,
            ).toISOString();

            const nextStatus: DebtStatus = input.status ?? existing.status;
            const nextPaidOffAt =
              nextStatus === "paid_off"
                ? (existing.paidOffAt ?? nowIso)
                : null;

            const rows = yield* sql<DebtRow>`
              UPDATE debts
              SET name = ${nextName},
                  account_id = ${nextAccountId},
                  balance_cents = ${nextBalanceCents},
                  apr_bps = ${nextAprBps},
                  minimum_payment_cents = ${nextMinPayment},
                  due_day = ${nextDueDay},
                  status = ${nextStatus},
                  paid_off_at = ${nextPaidOffAt},
                  updated_at = ${nowIso}
              WHERE id = ${id}
              RETURNING id, name, account_id, balance_cents, apr_bps, minimum_payment_cents, due_day, status, paid_off_at, created_at, updated_at
            `;
            return rowToDebt(rows[0]!);
          }),
        );

      const getPayoffPlan = (query?: PayoffPlanQuery) =>
        Effect.gen(function* () {
          const trimmedMonth = query?.month?.trim();
          const validMonth =
            trimmedMonth && trimmedMonth.length > 0
              ? yield* validateIsoMonth(trimmedMonth)
              : new Date(yield* clock.currentTimeMillis)
                  .toISOString()
                  .slice(0, 7);

          const windfallCents =
            query?.windfallCents !== undefined
              ? yield* validateNonNegativeInt(
                  query.windfallCents,
                  "Windfall",
                )
              : 0;

          const monthlySurplusCents =
            query?.monthlySurplusCents !== undefined
              ? yield* validateCents(
                  query.monthlySurplusCents,
                  "monthlySurplusCents",
                )
              : (yield* budgetService.getMonthlyBudget(validMonth))
                  .plannedSurplusCents;

          const debts = yield* list();

          return calculatePayoffPlan({
            debts,
            strategy: query?.strategy ?? "avalanche",
            month: validMonth,
            monthlySurplusCents,
            windfallCents,
          });
        });

      return DebtService.of({
        list,
        create,
        update,
        getPayoffPlan,
      });
    }),
  );
}
