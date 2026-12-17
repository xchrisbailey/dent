import { Effect } from "effect";
import type { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import type { AccountType } from "../domain/schemas.ts";

export function isLiabilityAccountType(type: AccountType): boolean {
  return type === "credit_card" || type === "loan";
}

export function deriveOwedPrincipalCents(accountBalanceCents: number): number {
  return accountBalanceCents < 0 ? -accountBalanceCents : 0;
}

export function hasLinkedDebtWithSql(
  sql: SqlClient.SqlClient,
  accountId: string,
): Effect.Effect<boolean, SqlError> {
  return sql<{ readonly id: string }>`
    SELECT id FROM debts WHERE account_id = ${accountId} LIMIT 1
  `.pipe(Effect.map((rows) => rows.length > 0));
}

export function syncLinkedDebtBalanceWithSql(
  sql: SqlClient.SqlClient,
  accountId: string,
  accountBalanceCents: number,
  nowIso: string,
): Effect.Effect<void, SqlError> {
  const owedCents = deriveOwedPrincipalCents(accountBalanceCents);
  return sql`
    UPDATE debts
    SET balance_cents = ${owedCents},
        updated_at = ${nowIso}
    WHERE account_id = ${accountId}
      AND balance_cents != ${owedCents}
  `.pipe(Effect.asVoid);
}

export function syncLinkedDebtFromAccountSql(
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
