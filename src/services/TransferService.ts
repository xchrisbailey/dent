import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  InvalidTransferError,
  type SpendingSummary,
  type Transaction,
  type TransactionKind,
  TransactionNotFoundError,
  type TransferCandidate,
  type TransferPairResult,
  ValidationError,
} from "../domain/schemas.ts";
import {
  rowToTransaction,
  type TransactionRow,
} from "./TransactionService.ts";

interface SummaryRow {
  readonly spending_raw: number;
  readonly income_raw: number;
  readonly transfer_count: number;
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MS_PER_DAY = 86_400_000;
const MAX_TRANSFER_DAY_GAP = 3;

export function parseIsoDateUtcDays(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!) / MS_PER_DAY;
}

export function daysBetweenIsoDates(dateA: string, dateB: string): number {
  return parseIsoDateUtcDays(dateA) - parseIsoDateUtcDays(dateB);
}

export function validateMonthFilter(
  month: string | undefined,
): Effect.Effect<string | null, ValidationError> {
  if (month === undefined || month === "") {
    return Effect.succeed(null);
  }
  const trimmed = month.trim();
  if (!MONTH_RE.test(trimmed)) {
    return Effect.fail(
      new ValidationError({ message: "Month must be in YYYY-MM format" }),
    );
  }
  return Effect.succeed(trimmed);
}

export function isEligibleForCandidateDetection(tx: Transaction): boolean {
  if (tx.amountCents === 0) return false;
  if (tx.linkedTransferId !== null) return false;
  if (tx.kindUserModified && tx.kind !== "transfer") return false;
  return true;
}

export function matchTransferCandidates(
  transactions: ReadonlyArray<Transaction>,
): ReadonlyArray<readonly [Transaction, Transaction]> {
  const eligible = transactions.filter(isEligibleForCandidateDetection);
  const outflows = eligible.filter((tx) => tx.amountCents < 0);
  const inflowsByAmount = new Map<number, Transaction[]>();

  for (const tx of eligible) {
    if (tx.amountCents <= 0) continue;
    const list = inflowsByAmount.get(tx.amountCents) ?? [];
    list.push(tx);
    inflowsByAmount.set(tx.amountCents, list);
  }

  interface ScoredPair {
    readonly outflow: Transaction;
    readonly inflow: Transaction;
    readonly dayDiff: number;
  }

  const pairs: ScoredPair[] = [];
  for (const outflow of outflows) {
    const candidates = inflowsByAmount.get(-outflow.amountCents);
    if (!candidates) continue;
    for (const inflow of candidates) {
      if (outflow.accountId === inflow.accountId) continue;
      const dayDiff = Math.abs(daysBetweenIsoDates(outflow.date, inflow.date));
      if (dayDiff <= MAX_TRANSFER_DAY_GAP) {
        pairs.push({ outflow, inflow, dayDiff });
      }
    }
  }

  pairs.sort(
    (a, b) =>
      a.dayDiff - b.dayDiff ||
      a.outflow.date.localeCompare(b.outflow.date) ||
      a.inflow.date.localeCompare(b.inflow.date) ||
      a.outflow.createdAt.localeCompare(b.outflow.createdAt) ||
      a.inflow.createdAt.localeCompare(b.inflow.createdAt) ||
      a.outflow.id.localeCompare(b.outflow.id) ||
      a.inflow.id.localeCompare(b.inflow.id),
  );

  const usedIds = new Set<string>();
  const matched: Array<readonly [Transaction, Transaction]> = [];
  for (const pair of pairs) {
    if (usedIds.has(pair.outflow.id) || usedIds.has(pair.inflow.id)) continue;
    usedIds.add(pair.outflow.id);
    usedIds.add(pair.inflow.id);
    matched.push([pair.outflow, pair.inflow]);
  }

  return matched;
}

export function detectCandidatesWithSql(
  sql: SqlClient.SqlClient,
): Effect.Effect<ReadonlyArray<TransferCandidate>, SqlError> {
  return Effect.gen(function* () {
    // Only clear unconfirmed candidate pointers on rows not locked by a manual non-transfer kind edit.
    yield* sql`
      UPDATE transactions
      SET transfer_candidate_id = NULL
      WHERE linked_transfer_id IS NULL
        AND transfer_candidate_id IS NOT NULL
        AND NOT (kind_user_modified = 1 AND kind != 'transfer')
    `;

    const rows = yield* sql<TransactionRow>`
      SELECT id, account_id, date, merchant, amount_cents, kind, kind_user_modified, linked_transfer_id, transfer_candidate_id, created_at
      FROM transactions
      WHERE linked_transfer_id IS NULL
        AND amount_cents != 0
        AND NOT (kind_user_modified = 1 AND kind != 'transfer')
    `;

    const pairs = matchTransferCandidates(rows.map(rowToTransaction));
    for (const [outflow, inflow] of pairs) {
      yield* sql`
        UPDATE transactions
        SET transfer_candidate_id = ${inflow.id}
        WHERE id = ${outflow.id}
      `;
      yield* sql`
        UPDATE transactions
        SET transfer_candidate_id = ${outflow.id}
        WHERE id = ${inflow.id}
      `;
    }

    return yield* queryCandidatesWithSql(sql);
  });
}

function queryCandidatesWithSql(
  sql: SqlClient.SqlClient,
): Effect.Effect<ReadonlyArray<TransferCandidate>, SqlError> {
  return Effect.gen(function* () {
    const rows = yield* sql<TransactionRow>`
      SELECT id, account_id, date, merchant, amount_cents, kind, kind_user_modified, linked_transfer_id, transfer_candidate_id, created_at
      FROM transactions
      WHERE transfer_candidate_id IS NOT NULL
        AND linked_transfer_id IS NULL
      ORDER BY date DESC, created_at DESC, rowid DESC
    `;
    const transactions = rows.map(rowToTransaction);
    const byId = new Map(transactions.map((t) => [t.id, t]));
    const seenPairs = new Set<string>();
    const candidates: TransferCandidate[] = [];

    for (const tx of transactions) {
      if (tx.transferCandidateId === null) continue;
      const counterpart = byId.get(tx.transferCandidateId);
      if (!counterpart || counterpart.transferCandidateId !== tx.id) continue;

      const pairKey =
        tx.id < counterpart.id
          ? `${tx.id}:${counterpart.id}`
          : `${counterpart.id}:${tx.id}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      if (tx.amountCents <= 0) {
        candidates.push({ transaction: tx, counterpart });
      } else {
        candidates.push({ transaction: counterpart, counterpart: tx });
      }
    }

    return candidates;
  });
}

function getTransactionOrFail(
  sql: SqlClient.SqlClient,
  transactionId: string,
): Effect.Effect<Transaction, TransactionNotFoundError | SqlError> {
  return Effect.gen(function* () {
    const rows = yield* sql<TransactionRow>`
      SELECT id, account_id, date, merchant, amount_cents, kind, kind_user_modified, linked_transfer_id, transfer_candidate_id, created_at
      FROM transactions
      WHERE id = ${transactionId}
    `;
    if (!rows[0]) {
      return yield* new TransactionNotFoundError({ transactionId });
    }
    return rowToTransaction(rows[0]);
  });
}

function validateTransferPair(
  tx: Transaction,
  counterpart: Transaction,
): Effect.Effect<void, InvalidTransferError> {
  if (tx.id === counterpart.id) {
    return Effect.fail(
      new InvalidTransferError({
        message: "Cannot link a Transaction to itself",
      }),
    );
  }
  if (tx.accountId === counterpart.accountId) {
    return Effect.fail(
      new InvalidTransferError({
        message: "Transfer pairs must belong to two distinct Accounts",
      }),
    );
  }
  if (tx.amountCents === 0 || tx.amountCents !== -counterpart.amountCents) {
    return Effect.fail(
      new InvalidTransferError({
        message:
          "Transfer pairs must have opposite-sign, equal non-zero amounts",
      }),
    );
  }
  if (tx.linkedTransferId !== null || counterpart.linkedTransferId !== null) {
    return Effect.fail(
      new InvalidTransferError({
        message: "One or both Transactions are already linked as Transfers",
      }),
    );
  }
  return Effect.void;
}

export class TransferService extends Context.Service<
  TransferService,
  {
    readonly detectCandidates: () => Effect.Effect<
      ReadonlyArray<TransferCandidate>,
      SqlError
    >;
    readonly listCandidates: () => Effect.Effect<
      ReadonlyArray<TransferCandidate>,
      SqlError
    >;
    readonly confirmTransfer: (
      transactionId: string,
      counterpartId: string,
    ) => Effect.Effect<
      TransferPairResult,
      TransactionNotFoundError | InvalidTransferError | SqlError
    >;
    readonly unlinkTransfer: (
      transactionId: string,
    ) => Effect.Effect<
      TransferPairResult,
      TransactionNotFoundError | InvalidTransferError | SqlError
    >;
    readonly updateKind: (
      transactionId: string,
      kind: TransactionKind,
    ) => Effect.Effect<Transaction, TransactionNotFoundError | SqlError>;
    readonly getSpendingSummary: (
      month?: string,
    ) => Effect.Effect<SpendingSummary, ValidationError | SqlError>;
  }
>()("TransferService") {
  static readonly layer = Layer.effect(
    TransferService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      const detectCandidates = () =>
        sql.withTransaction(detectCandidatesWithSql(sql));

      const listCandidates = () => queryCandidatesWithSql(sql);

      const confirmTransfer = (
        transactionId: string,
        counterpartId: string,
      ) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const tx = yield* getTransactionOrFail(sql, transactionId);
            const counterpart = yield* getTransactionOrFail(sql, counterpartId);
            yield* validateTransferPair(tx, counterpart);

            // Clear any dangling candidate pointers referencing either transaction before linking.
            yield* sql`
              UPDATE transactions
              SET transfer_candidate_id = NULL
              WHERE transfer_candidate_id IN (${transactionId}, ${counterpartId})
            `;

            yield* sql`
              UPDATE transactions
              SET kind = 'transfer',
                  kind_user_modified = 1,
                  linked_transfer_id = ${counterpartId},
                  transfer_candidate_id = NULL
              WHERE id = ${transactionId}
            `;
            yield* sql`
              UPDATE transactions
              SET kind = 'transfer',
                  kind_user_modified = 1,
                  linked_transfer_id = ${transactionId},
                  transfer_candidate_id = NULL
              WHERE id = ${counterpartId}
            `;

            yield* detectCandidatesWithSql(sql);

            const updatedTx = yield* getTransactionOrFail(sql, transactionId);
            const updatedCounterpart = yield* getTransactionOrFail(
              sql,
              counterpartId,
            );
            return {
              transaction: updatedTx,
              counterpart: updatedCounterpart,
            };
          }),
        );

      const unlinkTransfer = (transactionId: string) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const tx = yield* getTransactionOrFail(sql, transactionId);
            if (tx.linkedTransferId === null) {
              return yield* new InvalidTransferError({
                message: "Transaction is not linked to a Transfer",
              });
            }
            const counterpartId = tx.linkedTransferId;
            const counterpart = yield* getTransactionOrFail(sql, counterpartId);

            yield* sql`
              UPDATE transactions
              SET kind = 'spending',
                  kind_user_modified = 1,
                  linked_transfer_id = NULL,
                  transfer_candidate_id = NULL
              WHERE id IN (${transactionId}, ${counterpartId})
            `;

            const updatedTx = yield* getTransactionOrFail(sql, transactionId);
            const updatedCounterpart = yield* getTransactionOrFail(
              sql,
              counterpart.id,
            );
            return {
              transaction: updatedTx,
              counterpart: updatedCounterpart,
            };
          }),
        );

      const updateKind = (transactionId: string, kind: TransactionKind) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const tx = yield* getTransactionOrFail(sql, transactionId);

            // Clear candidate pointers referencing this transaction so its former partner is never left dangling.
            yield* sql`
              UPDATE transactions
              SET transfer_candidate_id = NULL
              WHERE transfer_candidate_id = ${transactionId}
            `;

            if (tx.linkedTransferId !== null && kind !== "transfer") {
              yield* sql`
                UPDATE transactions
                SET kind = 'spending',
                    kind_user_modified = 1,
                    linked_transfer_id = NULL,
                    transfer_candidate_id = NULL
                WHERE id = ${tx.linkedTransferId}
              `;
            }

            const nextLinkedId =
              kind === "transfer" ? tx.linkedTransferId : null;

            yield* sql`
              UPDATE transactions
              SET kind = ${kind},
                  kind_user_modified = 1,
                  linked_transfer_id = ${nextLinkedId},
                  transfer_candidate_id = NULL
              WHERE id = ${transactionId}
            `;

            yield* detectCandidatesWithSql(sql);
            return yield* getTransactionOrFail(sql, transactionId);
          }),
        );

      const getSpendingSummary = (month?: string) =>
        Effect.gen(function* () {
          const validMonth = yield* validateMonthFilter(month);
          const rows =
            validMonth === null
              ? yield* sql<SummaryRow>`
                  SELECT
                    COALESCE(SUM(CASE WHEN kind = 'spending' THEN amount_cents ELSE 0 END), 0) AS spending_raw,
                    COALESCE(SUM(CASE WHEN kind = 'income' THEN amount_cents ELSE 0 END), 0) AS income_raw,
                    COALESCE(SUM(CASE WHEN kind = 'transfer' THEN 1 ELSE 0 END), 0) AS transfer_count
                  FROM transactions
                `
              : yield* sql<SummaryRow>`
                  SELECT
                    COALESCE(SUM(CASE WHEN kind = 'spending' THEN amount_cents ELSE 0 END), 0) AS spending_raw,
                    COALESCE(SUM(CASE WHEN kind = 'income' THEN amount_cents ELSE 0 END), 0) AS income_raw,
                    COALESCE(SUM(CASE WHEN kind = 'transfer' THEN 1 ELSE 0 END), 0) AS transfer_count
                  FROM transactions
                  WHERE substr(date, 1, 7) = ${validMonth}
                `;

          const row = rows[0] ?? {
            spending_raw: 0,
            income_raw: 0,
            transfer_count: 0,
          };
          // Outflows are stored as negative cents, so negate the sum to report net spending as positive cents.
          const spendingCents = row.spending_raw === 0 ? 0 : -row.spending_raw;
          return {
            month: validMonth,
            spendingCents,
            incomeCents: row.income_raw,
            transferCount: row.transfer_count,
          };
        });

      return TransferService.of({
        detectCandidates,
        listCandidates,
        confirmTransfer,
        unlinkTransfer,
        updateKind,
        getSpendingSummary,
      });
    }),
  );
}
