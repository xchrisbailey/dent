import { Effect } from "effect";
import type { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  AccountNotFoundError,
  type Transaction,
  type TransactionKind,
} from "../domain/schemas.ts";

export interface TransactionRow {
  readonly id: string;
  readonly account_id: string;
  readonly date: string;
  readonly merchant: string;
  readonly amount_cents: number;
  readonly category_id: string | null;
  readonly category_user_modified: number;
  readonly kind: TransactionKind;
  readonly kind_user_modified: number;
  readonly linked_transfer_id: string | null;
  readonly transfer_candidate_id: string | null;
  readonly pending?: number;
  readonly created_at: string;
}

export function ensureAccountExistsWithSql(
  sql: SqlClient.SqlClient,
  accountId: string,
): Effect.Effect<void, AccountNotFoundError | SqlError> {
  return Effect.gen(function* () {
    const rows = yield* sql<{ readonly id: string }>`
      SELECT id FROM accounts WHERE id = ${accountId}
    `;
    if (!rows[0]) {
      return yield* new AccountNotFoundError({ accountId });
    }
  });
}

export function rowToTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    accountId: row.account_id,
    date: row.date,
    merchant: row.merchant,
    amountCents: row.amount_cents,
    categoryId: row.category_id,
    categoryUserModified: row.category_user_modified !== 0,
    kind: row.kind,
    kindUserModified: row.kind_user_modified !== 0,
    linkedTransferId: row.linked_transfer_id,
    transferCandidateId: row.transfer_candidate_id,
    pending: (row.pending ?? 0) !== 0,
    createdAt: row.created_at,
  };
}
