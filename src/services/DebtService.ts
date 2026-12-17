import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  buildDebtDueDateItem,
  buildDebtProgress,
  calculatePayoffPlan,
  deriveOwedPrincipalCents,
  isLiabilityAccountType,
} from "../domain/payoff.ts";
import {
  type AccountNotFoundError,
  type CreateDebtInput,
  type Debt,
  DebtAccountAlreadyLinkedError,
  type DebtBalanceSnapshot,
  type DebtDueDateItem,
  type DebtDueDates,
  DebtNotFoundError,
  type DebtProgress,
  type DebtStatus,
  type PayoffPlan,
  type PayoffStrategy,
  type UpdateDebtInput,
  ValidationError,
} from "../domain/schemas.ts";
import {
  validateCents,
  validateDueDay,
  validateIsoMonth,
  validateNonEmptyText,
  validateNonNegativeInt,
} from "../domain/validation.ts";
import { AccountService } from "./AccountService.ts";
import { BudgetService } from "./BudgetService.ts";
import { recordDebtSnapshotWithSql } from "./debtSync.ts";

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
    readonly getProgress: () => Effect.Effect<DebtProgress, SqlError>;
    readonly archive: (
      id: string,
    ) => Effect.Effect<
      Debt,
      DebtNotFoundError | ValidationError | SqlError
    >;
    readonly getDueDates: (
      month?: string,
    ) => Effect.Effect<DebtDueDates, ValidationError | SqlError>;
    readonly markPaid: (
      id: string,
      month?: string,
    ) => Effect.Effect<
      DebtDueDateItem,
      DebtNotFoundError | ValidationError | SqlError
    >;
    readonly unmarkPaid: (
      id: string,
      month?: string,
    ) => Effect.Effect<
      DebtDueDateItem,
      DebtNotFoundError | ValidationError | SqlError
    >;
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
              yield* recordDebtSnapshotWithSql(sql, id, balanceCents, nowIso);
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
            if (nextBalanceCents !== existing.balanceCents) {
              yield* recordDebtSnapshotWithSql(sql, id, nextBalanceCents, nowIso);
            }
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

      const getProgress = () =>
        Effect.gen(function* () {
          const debts = yield* list();
          const snapshotRows = yield* sql<{
            readonly id: string;
            readonly debt_id: string;
            readonly balance_cents: number;
            readonly recorded_at: string;
          }>`
            SELECT id, debt_id, balance_cents, recorded_at
            FROM debt_balance_snapshots
            ORDER BY recorded_at ASC, rowid ASC
          `;
          const snapshots: DebtBalanceSnapshot[] = snapshotRows.map((row) => ({
            id: row.id,
            debtId: row.debt_id,
            balanceCents: row.balance_cents,
            recordedAt: row.recorded_at,
          }));
          return buildDebtProgress(debts, snapshots);
        });

      const getDebtOrFail = (id: string) =>
        Effect.gen(function* () {
          const rows = yield* sql<DebtRow>`
            SELECT id, name, account_id, balance_cents, apr_bps, minimum_payment_cents, due_day, status, paid_off_at, created_at, updated_at
            FROM debts
            WHERE id = ${id}
          `;
          const row = rows[0];
          if (!row) {
            return yield* new DebtNotFoundError({
              debtId: id,
              message: `Debt not found: ${id}`,
            });
          }
          return rowToDebt(row);
        });

      const archive = (id: string) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const existing = yield* getDebtOrFail(id);
            if (existing.balanceCents !== 0) {
              return yield* new ValidationError({
                message: "Only Debts with a $0.00 balance can be archived",
              });
            }
            const nowIso = new Date(
              yield* clock.currentTimeMillis,
            ).toISOString();
            const rows = yield* sql<DebtRow>`
              UPDATE debts
              SET status = 'paid_off',
                  paid_off_at = ${nowIso},
                  updated_at = ${nowIso}
              WHERE id = ${id}
              RETURNING id, name, account_id, balance_cents, apr_bps, minimum_payment_cents, due_day, status, paid_off_at, created_at, updated_at
            `;
            return rowToDebt(rows[0]!);
          }),
        );

      const resolveMonth = (month?: string) =>
        Effect.gen(function* () {
          const trimmed = month?.trim();
          const nowIso = new Date(
            yield* clock.currentTimeMillis,
          ).toISOString();
          const currentMonth = nowIso.slice(0, 7);
          const asOfDate = nowIso.slice(0, 10);
          const currentDay = Number(asOfDate.slice(8, 10));
          const targetMonth =
            trimmed && trimmed.length > 0
              ? yield* validateIsoMonth(trimmed)
              : currentMonth;
          return { nowIso, asOfDate, currentMonth, currentDay, targetMonth };
        });

      const loadTransferPaidByAccount = (
        targetMonth: string,
        accountId?: string,
      ) =>
        sql<{
          readonly account_id: string;
          readonly total_inflow_cents: number;
        }>`
          SELECT account_id, COALESCE(SUM(amount_cents), 0) AS total_inflow_cents
          FROM transactions
          WHERE substr(date, 1, 7) = ${targetMonth}
            AND kind = 'transfer'
            AND amount_cents > 0
            AND (${accountId ?? null} IS NULL OR account_id = ${accountId ?? null})
          GROUP BY account_id
        `.pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((r) => [r.account_id, Number(r.total_inflow_cents)]),
              ),
          ),
        );

      const getDueDates = (month?: string) =>
        Effect.gen(function* () {
          const ctx = yield* resolveMonth(month);
          const allDebts = yield* list();
          const activeDebts = allDebts.filter((d) => d.status === "active");

          const transferByAccount = yield* loadTransferPaidByAccount(
            ctx.targetMonth,
          );
          const manualRows = yield* sql<{
            readonly debt_id: string;
            readonly marked_paid_at: string;
          }>`
            SELECT debt_id, marked_paid_at
            FROM debt_monthly_payments
            WHERE month = ${ctx.targetMonth}
          `;
          const manualByDebt = new Map(
            manualRows.map((r) => [r.debt_id, r.marked_paid_at]),
          );

          const items = activeDebts
            .map((debt) =>
              buildDebtDueDateItem({
                debt,
                targetMonth: ctx.targetMonth,
                currentMonth: ctx.currentMonth,
                currentDay: ctx.currentDay,
                transferPaidCents:
                  debt.accountId !== null
                    ? (transferByAccount.get(debt.accountId) ?? 0)
                    : 0,
                markedPaidAt: manualByDebt.get(debt.id) ?? null,
              }),
            )
            .sort(
              (a, b) =>
                a.effectiveDueDay - b.effectiveDueDay ||
                a.debtName.localeCompare(b.debtName) ||
                a.debtId.localeCompare(b.debtId),
            );

          return {
            month: ctx.targetMonth,
            asOfDate: ctx.asOfDate,
            items,
          };
        });

      const updateManualPayment = (
        id: string,
        month: string | undefined,
        paid: boolean,
      ) =>
        Effect.gen(function* () {
          const ctx = yield* resolveMonth(month);
          return yield* sql.withTransaction(
            Effect.gen(function* () {
              const debt = yield* getDebtOrFail(id);
              if (debt.status !== "active") {
                return yield* new ValidationError({
                  message: "Only active Debts can be marked paid or unmarked",
                });
              }
              if (paid) {
                yield* sql`
                  INSERT INTO debt_monthly_payments (debt_id, month, marked_paid_at)
                  VALUES (${id}, ${ctx.targetMonth}, ${ctx.nowIso})
                  ON CONFLICT(debt_id, month) DO UPDATE SET
                    marked_paid_at = excluded.marked_paid_at
                `;
              } else {
                yield* sql`
                  DELETE FROM debt_monthly_payments
                  WHERE debt_id = ${id} AND month = ${ctx.targetMonth}
                `;
              }

              const transferByAccount =
                debt.accountId !== null
                  ? yield* loadTransferPaidByAccount(
                      ctx.targetMonth,
                      debt.accountId,
                    )
                  : new Map<string, number>();
              const manualRows = yield* sql<{
                readonly marked_paid_at: string;
              }>`
                SELECT marked_paid_at
                FROM debt_monthly_payments
                WHERE debt_id = ${debt.id} AND month = ${ctx.targetMonth}
              `;

              return buildDebtDueDateItem({
                debt,
                targetMonth: ctx.targetMonth,
                currentMonth: ctx.currentMonth,
                currentDay: ctx.currentDay,
                transferPaidCents:
                  debt.accountId !== null
                    ? (transferByAccount.get(debt.accountId) ?? 0)
                    : 0,
                markedPaidAt: manualRows[0]?.marked_paid_at ?? null,
              });
            }),
          );
        });

      const markPaid = (id: string, month?: string) =>
        updateManualPayment(id, month, true);

      const unmarkPaid = (id: string, month?: string) =>
        updateManualPayment(id, month, false);

      return DebtService.of({
        list,
        create,
        update,
        getPayoffPlan,
        getProgress,
        archive,
        getDueDates,
        markPaid,
        unmarkPaid,
      });
    }),
  );
}
