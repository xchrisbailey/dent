import { Effect } from "effect";
import type { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import { deriveOwedPrincipalCents } from "../domain/payoff.ts";

export function hasLinkedDebtWithSql(
  sql: SqlClient.SqlClient,
  accountId: string,
): Effect.Effect<boolean, SqlError> {
  return sql<{ readonly id: string }>`
    SELECT id FROM debts WHERE account_id = ${accountId} LIMIT 1
  `.pipe(Effect.map((rows) => rows.length > 0));
}

export function recordDebtSnapshotWithSql(
  sql: SqlClient.SqlClient,
  debtId: string,
  balanceCents: number,
  recordedAt: string,
): Effect.Effect<void, SqlError> {
  const id = crypto.randomUUID();
  return sql`
    INSERT INTO debt_balance_snapshots (id, debt_id, balance_cents, recorded_at)
    VALUES (${id}, ${debtId}, ${balanceCents}, ${recordedAt})
  `.pipe(Effect.asVoid);
}

export function syncLinkedDebtBalanceWithSql(
  sql: SqlClient.SqlClient,
  accountId: string,
  accountBalanceCents: number,
  nowIso: string,
): Effect.Effect<void, SqlError> {
  const owedCents = deriveOwedPrincipalCents(accountBalanceCents);
  return Effect.gen(function* () {
    const updated = yield* sql<{
      readonly id: string;
      readonly balance_cents: number;
    }>`
      UPDATE debts
      SET balance_cents = ${owedCents},
          updated_at = ${nowIso}
      WHERE account_id = ${accountId}
        AND status = 'active'
        AND balance_cents != ${owedCents}
      RETURNING id, balance_cents
    `;
    for (const row of updated) {
      yield* recordDebtSnapshotWithSql(sql, row.id, row.balance_cents, nowIso);
    }
  });
}

export function syncLinkedDebtFromAccountWithSql(
  sql: SqlClient.SqlClient,
  accountId: string,
  nowIso: string,
): Effect.Effect<void, SqlError> {
  return Effect.gen(function* () {
    const rows = yield* sql<{ readonly balance_cents: number }>`
      SELECT balance_cents FROM accounts WHERE id = ${accountId}
    `;
    const row = rows[0];
    if (!row) return;
    yield* syncLinkedDebtBalanceWithSql(sql, accountId, row.balance_cents, nowIso);
  });
}
