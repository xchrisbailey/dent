import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  computeImportFingerprint,
  type ParsedImportBatch,
  parseCsvTransactions,
  parseOfxTransactions,
} from "../domain/importParsers.ts";
import {
  AccountNotFoundError,
  type ImportCsvInput,
  type ImportFormat,
  type ImportOfxInput,
  type ImportResult,
  type Transaction,
  ValidationError,
} from "../domain/schemas.ts";
import { RuleService } from "./RuleService.ts";
import { rowToTransaction, type TransactionRow } from "./transactionRow.ts";
import { detectCandidatesWithSql } from "./TransferService.ts";

interface PreparedImportRow {
  readonly date: string;
  readonly merchant: string;
  readonly amountCents: number;
  readonly providerTxId: string | null;
  readonly importFingerprint: string | null;
}

function validateCsvMapping(input: ImportCsvInput): Effect.Effect<void, ValidationError> {
  if (input.content.trim().length === 0) {
    return Effect.fail(
      new ValidationError({ message: "Import content cannot be empty" }),
    );
  }
  if (input.mapping.dateColumn.trim().length === 0) {
    return Effect.fail(
      new ValidationError({ message: "Date column mapping is required" }),
    );
  }
  if (input.mapping.merchantColumn.trim().length === 0) {
    return Effect.fail(
      new ValidationError({ message: "Merchant column mapping is required" }),
    );
  }
  const hasAmount =
    input.mapping.amountColumn !== undefined &&
    input.mapping.amountColumn.trim().length > 0;
  const hasDebit =
    input.mapping.debitColumn !== undefined &&
    input.mapping.debitColumn.trim().length > 0;
  const hasCredit =
    input.mapping.creditColumn !== undefined &&
    input.mapping.creditColumn.trim().length > 0;
  if (!hasAmount && !hasDebit && !hasCredit) {
    return Effect.fail(
      new ValidationError({
        message: "Specify an Amount column or Debit/Credit columns",
      }),
    );
  }
  return Effect.void;
}

export class ImportService extends Context.Service<
  ImportService,
  {
    readonly importCsv: (
      accountId: string,
      input: ImportCsvInput,
    ) => Effect.Effect<
      ImportResult,
      AccountNotFoundError | ValidationError | SqlError
    >;
    readonly importOfx: (
      accountId: string,
      input: ImportOfxInput,
    ) => Effect.Effect<
      ImportResult,
      AccountNotFoundError | ValidationError | SqlError
    >;
  }
>()("ImportService") {
  static readonly layer = Layer.effect(
    ImportService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;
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

      const persistParsedBatch = (
        accountId: string,
        format: ImportFormat,
        parsed: ParsedImportBatch,
      ): Effect.Effect<
        ImportResult,
        AccountNotFoundError | SqlError
      > =>
        Effect.gen(function* () {
          yield* ensureAccountExists(accountId);

          const prepared: PreparedImportRow[] = yield* Effect.promise(() =>
            Promise.all(
              parsed.transactions.map(async (tx) => ({
                date: tx.date,
                merchant: tx.merchant,
                amountCents: tx.amountCents,
                providerTxId: tx.providerTxId,
                importFingerprint:
                  tx.providerTxId === null
                    ? await computeImportFingerprint(
                        accountId,
                        tx.date,
                        tx.amountCents,
                        tx.merchant,
                      )
                    : null,
              })),
            ),
          );

          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* ensureAccountExists(accountId);

              const insertedIds: string[] = [];
              let skippedCount = 0;
              let addedCents = 0;

              for (const row of prepared) {
                const matchedCategoryId = yield* rules.matchCategoryId(
                  row.merchant,
                );
                const id = crypto.randomUUID();
                const inserted = yield* sql<{ readonly id: string }>`
                  INSERT INTO transactions (
                    id,
                    account_id,
                    date,
                    merchant,
                    amount_cents,
                    category_id,
                    category_user_modified,
                    kind,
                    kind_user_modified,
                    provider_tx_id,
                    import_fingerprint,
                    created_at
                  )
                  VALUES (
                    ${id},
                    ${accountId},
                    ${row.date},
                    ${row.merchant},
                    ${row.amountCents},
                    ${matchedCategoryId},
                    0,
                    'spending',
                    0,
                    ${row.providerTxId},
                    ${row.importFingerprint},
                    ${nowIso}
                  )
                  ON CONFLICT DO NOTHING
                  RETURNING id
                `;

                if (inserted.length === 0) {
                  skippedCount += 1;
                } else {
                  insertedIds.push(id);
                  addedCents += row.amountCents;
                }
              }

              let addedTransactions: ReadonlyArray<Transaction> = [];
              if (insertedIds.length > 0) {
                yield* sql`
                  UPDATE accounts
                  SET balance_cents = balance_cents + ${addedCents},
                      updated_at = ${nowIso}
                  WHERE id = ${accountId}
                `;
                yield* detectCandidatesWithSql(sql);

                const insertedSet = new Set(insertedIds);
                const accountRows = yield* sql<TransactionRow>`
                  SELECT id, account_id, date, merchant, amount_cents, category_id, category_user_modified, kind, kind_user_modified, linked_transfer_id, transfer_candidate_id, created_at
                  FROM transactions
                  WHERE account_id = ${accountId}
                  ORDER BY date DESC, created_at DESC, rowid DESC
                `;
                addedTransactions = accountRows
                  .filter((r) => insertedSet.has(r.id))
                  .map(rowToTransaction);
              }

              return {
                accountId,
                format,
                addedCount: addedTransactions.length,
                skippedCount,
                errorCount: parsed.errors.length,
                errors: parsed.errors,
                addedTransactions,
              };
            }),
          );
        });

      const importCsv = (accountId: string, input: ImportCsvInput) =>
        Effect.gen(function* () {
          yield* validateCsvMapping(input);
          const parsed = parseCsvTransactions(input.content, input.mapping);
          return yield* persistParsedBatch(accountId, "csv", parsed);
        });

      const importOfx = (accountId: string, input: ImportOfxInput) =>
        Effect.gen(function* () {
          if (input.content.trim().length === 0) {
            return yield* new ValidationError({
              message: "Import content cannot be empty",
            });
          }
          const parsed = parseOfxTransactions(input.content);
          return yield* persistParsedBatch(accountId, "ofx", parsed);
        });

      return ImportService.of({
        importCsv,
        importOfx,
      });
    }),
  );
}
