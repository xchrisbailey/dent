import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  AccountNotFoundError,
  type CreateTransactionInput,
  type Transaction,
  type ValidationError,
} from "../domain/schemas.ts";
import {
  validateCents,
  validateIsoDate,
  validateNonEmptyText,
} from "../domain/validation.ts";

interface TransactionRow {
  readonly id: string;
  readonly account_id: string;
  readonly date: string;
  readonly merchant: string;
  readonly amount_cents: number;
  readonly created_at: string;
}

function rowToTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    accountId: row.account_id,
    date: row.date,
    merchant: row.merchant,
    amountCents: row.amount_cents,
    createdAt: row.created_at,
  };
}

export class TransactionService extends Context.Service<
  TransactionService,
  {
    readonly listByAccount: (
      accountId: string,
    ) => Effect.Effect<
      ReadonlyArray<Transaction>,
      AccountNotFoundError | SqlError
    >;
    readonly create: (
      accountId: string,
      input: CreateTransactionInput,
    ) => Effect.Effect<
      Transaction,
      AccountNotFoundError | ValidationError | SqlError
    >;
  }
>()("TransactionService") {
  static readonly layer = Layer.effect(
    TransactionService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;

      const ensureAccountExists = (accountId: string) =>
        Effect.gen(function* () {
          const rows = yield* sql<{ readonly id: string }>`
            SELECT id FROM accounts WHERE id = ${accountId}
          `;
          if (!rows[0]) {
            return yield* new AccountNotFoundError({ accountId });
          }
        });

      const listByAccount = (accountId: string) =>
        Effect.gen(function* () {
          yield* ensureAccountExists(accountId);
          const rows = yield* sql<TransactionRow>`
            SELECT id, account_id, date, merchant, amount_cents, created_at
            FROM transactions
            WHERE account_id = ${accountId}
            ORDER BY date DESC, created_at DESC, rowid DESC
          `;
          return rows.map(rowToTransaction);
        });

      const create = (accountId: string, input: CreateTransactionInput) =>
        Effect.gen(function* () {
          const date = yield* validateIsoDate(input.date);
          const merchant = yield* validateNonEmptyText(
            input.merchant,
            "Merchant",
          );
          const amountCents = yield* validateCents(
            input.amountCents,
            "amountCents",
          );
          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();
          const id = crypto.randomUUID();

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* ensureAccountExists(accountId);
              const rows = yield* sql<TransactionRow>`
                INSERT INTO transactions (id, account_id, date, merchant, amount_cents, created_at)
                VALUES (${id}, ${accountId}, ${date}, ${merchant}, ${amountCents}, ${nowIso})
                RETURNING id, account_id, date, merchant, amount_cents, created_at
              `;
              yield* sql`
                UPDATE accounts
                SET balance_cents = balance_cents + ${amountCents},
                    updated_at = ${nowIso}
                WHERE id = ${accountId}
              `;
              return rowToTransaction(rows[0]!);
            }),
          );
        });

      return TransactionService.of({ listByAccount, create });
    }),
  );
}
