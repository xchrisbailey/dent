import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  AccountNotFoundError,
  type CategoryNotFoundError,
  type CreateTransactionInput,
  type Transaction,
  type TransactionFilters,
  TransactionNotFoundError,
  type ValidationError,
} from "../domain/schemas.ts";
import {
  validateCents,
  validateIsoDate,
  validateIsoMonth,
  validateNonEmptyText,
} from "../domain/validation.ts";
import { CategoryService } from "./CategoryService.ts";
import { RuleService } from "./RuleService.ts";
import { rowToTransaction, type TransactionRow } from "./transactionRow.ts";
import { detectCandidatesWithSql } from "./TransferService.ts";

export class TransactionService extends Context.Service<
  TransactionService,
  {
    readonly listByAccount: (
      accountId: string,
    ) => Effect.Effect<
      ReadonlyArray<Transaction>,
      AccountNotFoundError | SqlError
    >;
    readonly listAll: (
      filters?: TransactionFilters,
    ) => Effect.Effect<ReadonlyArray<Transaction>, ValidationError | SqlError>;
    readonly create: (
      accountId: string,
      input: CreateTransactionInput,
    ) => Effect.Effect<
      Transaction,
      AccountNotFoundError | ValidationError | SqlError
    >;
    readonly recategorize: (
      transactionId: string,
      categoryId: string | null,
    ) => Effect.Effect<
      Transaction,
      | TransactionNotFoundError
      | CategoryNotFoundError
      | ValidationError
      | SqlError
    >;
  }
>()("TransactionService") {
  static readonly layer = Layer.effect(
    TransactionService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;
      const categories = yield* CategoryService;
      const rules = yield* RuleService;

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
            SELECT id, account_id, date, merchant, amount_cents, category_id, category_user_modified, kind, kind_user_modified, linked_transfer_id, transfer_candidate_id, created_at
            FROM transactions
            WHERE account_id = ${accountId}
            ORDER BY date DESC, created_at DESC, rowid DESC
          `;
          return rows.map(rowToTransaction);
        });

      const listAll = (filters?: TransactionFilters) =>
        Effect.gen(function* () {
          const rawMonth = filters?.month?.trim();
          const monthFilter =
            rawMonth && rawMonth.length > 0
              ? yield* validateIsoMonth(rawMonth)
              : null;
          const rawAccountId = filters?.accountId?.trim();
          const accountFilter =
            rawAccountId && rawAccountId.length > 0 ? rawAccountId : null;
          const rawCategoryId = filters?.categoryId?.trim();
          const categoryFilter =
            rawCategoryId && rawCategoryId.length > 0 ? rawCategoryId : null;
          const uncategorizedFlag = filters?.uncategorized ? 1 : 0;
          const rawSearch = filters?.search?.trim();
          const searchFilter =
            rawSearch && rawSearch.length > 0 ? rawSearch : null;

          const rows = yield* sql<TransactionRow>`
            SELECT id, account_id, date, merchant, amount_cents, category_id, category_user_modified, kind, kind_user_modified, linked_transfer_id, transfer_candidate_id, created_at
            FROM transactions
            WHERE (${monthFilter} IS NULL OR substr(date, 1, 7) = ${monthFilter})
              AND (${accountFilter} IS NULL OR account_id = ${accountFilter})
              AND (${uncategorizedFlag} = 0 OR category_id IS NULL)
              AND (${categoryFilter} IS NULL OR category_id = ${categoryFilter})
              AND (${searchFilter} IS NULL OR instr(lower(merchant), lower(${searchFilter})) > 0)
            ORDER BY date DESC, created_at DESC, rowid DESC
          `;
          return rows.map(rowToTransaction);
        });

      const recategorize = (
        transactionId: string,
        categoryId: string | null,
      ) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const txRows = yield* sql<{ readonly id: string }>`
              SELECT id FROM transactions WHERE id = ${transactionId}
            `;
            if (!txRows[0]) {
              return yield* new TransactionNotFoundError({ transactionId });
            }

            if (categoryId !== null) {
              yield* categories.ensureActive(categoryId);
            }

            const rows = yield* sql<TransactionRow>`
              UPDATE transactions
              SET category_id = ${categoryId},
                  category_user_modified = 1
              WHERE id = ${transactionId}
              RETURNING id, account_id, date, merchant, amount_cents, category_id, category_user_modified, kind, kind_user_modified, linked_transfer_id, transfer_candidate_id, created_at
            `;
            return rowToTransaction(rows[0]!);
          }),
        );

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
              const matchedCategoryId = yield* rules.matchCategoryId(merchant);
              const rows = yield* sql<TransactionRow>`
                INSERT INTO transactions (id, account_id, date, merchant, amount_cents, category_id, category_user_modified, kind, kind_user_modified, created_at)
                VALUES (${id}, ${accountId}, ${date}, ${merchant}, ${amountCents}, ${matchedCategoryId}, 0, 'spending', 0, ${nowIso})
                RETURNING id, account_id, date, merchant, amount_cents, category_id, category_user_modified, kind, kind_user_modified, linked_transfer_id, transfer_candidate_id, created_at
              `;
              yield* sql`
                UPDATE accounts
                SET balance_cents = balance_cents + ${amountCents},
                    updated_at = ${nowIso}
                WHERE id = ${accountId}
              `;
              yield* detectCandidatesWithSql(sql);
              const refreshedRows = yield* sql<TransactionRow>`
                SELECT id, account_id, date, merchant, amount_cents, category_id, category_user_modified, kind, kind_user_modified, linked_transfer_id, transfer_candidate_id, created_at
                FROM transactions
                WHERE id = ${id}
              `;
              return rowToTransaction(refreshedRows[0] ?? rows[0]!);
            }),
          );
        });

      return TransactionService.of({
        listByAccount,
        listAll,
        create,
        recategorize,
      });
    }),
  );
}
