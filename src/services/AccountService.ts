import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import { isLiabilityAccountType } from "../domain/payoff.ts";
import {
  type Account,
  AccountNotFoundError,
  type AccountSource,
  type AccountType,
  type CreateAccountInput,
  type UpdateAccountInput,
  ValidationError,
} from "../domain/schemas.ts";
import {
  validateCents,
  validateNonEmptyText,
} from "../domain/validation.ts";
import {
  hasLinkedDebtWithSql,
  syncLinkedDebtBalanceWithSql,
} from "./debtSync.ts";

interface AccountRow {
  readonly id: string;
  readonly name: string;
  readonly type: AccountType;
  readonly source: AccountSource;
  readonly balance_cents: number;
  readonly created_at: string;
  readonly updated_at: string;
}

function rowToAccount(row: AccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    source: row.source,
    balanceCents: row.balance_cents,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class AccountService extends Context.Service<
  AccountService,
  {
    readonly list: () => Effect.Effect<ReadonlyArray<Account>, SqlError>;
    readonly get: (
      id: string,
    ) => Effect.Effect<Account, AccountNotFoundError | SqlError>;
    readonly create: (
      input: CreateAccountInput,
    ) => Effect.Effect<Account, ValidationError | SqlError>;
    readonly update: (
      id: string,
      input: UpdateAccountInput,
    ) => Effect.Effect<Account, AccountNotFoundError | ValidationError | SqlError>;
  }
>()("AccountService") {
  static readonly layer = Layer.effect(
    AccountService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;

      const list = () =>
        sql<AccountRow>`
          SELECT id, name, type, source, balance_cents, created_at, updated_at
          FROM accounts
          ORDER BY created_at ASC, rowid ASC
        `.pipe(Effect.map((rows) => rows.map(rowToAccount)));

      const get = (id: string) =>
        Effect.gen(function* () {
          const rows = yield* sql<AccountRow>`
            SELECT id, name, type, source, balance_cents, created_at, updated_at
            FROM accounts
            WHERE id = ${id}
          `;
          const row = rows[0];
          if (!row) {
            return yield* new AccountNotFoundError({ accountId: id });
          }
          return rowToAccount(row);
        });

      const create = (input: CreateAccountInput) =>
        Effect.gen(function* () {
          const name = yield* validateNonEmptyText(input.name, "Account name");
          const balanceCents = yield* validateCents(
            input.initialBalanceCents,
            "initialBalanceCents",
          );
          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();
          const id = crypto.randomUUID();
          const rows = yield* sql<AccountRow>`
            INSERT INTO accounts (id, name, type, source, balance_cents, created_at, updated_at)
            VALUES (${id}, ${name}, ${input.type}, 'manual', ${balanceCents}, ${nowIso}, ${nowIso})
            RETURNING id, name, type, source, balance_cents, created_at, updated_at
          `;
          return rowToAccount(rows[0]!);
        });

      const update = (id: string, input: UpdateAccountInput) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const existing = yield* get(id);
            const nextName =
              input.name !== undefined
                ? yield* validateNonEmptyText(input.name, "Account name")
                : existing.name;
            const nextType = input.type ?? existing.type;
            if (!isLiabilityAccountType(nextType)) {
              const linked = yield* hasLinkedDebtWithSql(sql, id);
              if (linked) {
                return yield* new ValidationError({
                  message:
                    "Cannot change Account type to non-liability while linked to a Debt",
                });
              }
            }
            const nextBalanceCents =
              input.balanceCents !== undefined
                ? yield* validateCents(input.balanceCents, "balanceCents")
                : existing.balanceCents;
            const nowIso = new Date(
              yield* clock.currentTimeMillis,
            ).toISOString();

            const rows = yield* sql<AccountRow>`
              UPDATE accounts
              SET name = ${nextName},
                  type = ${nextType},
                  balance_cents = ${nextBalanceCents},
                  updated_at = ${nowIso}
              WHERE id = ${id}
              RETURNING id, name, type, source, balance_cents, created_at, updated_at
            `;
            yield* syncLinkedDebtBalanceWithSql(
              sql,
              id,
              nextBalanceCents,
              nowIso,
            );
            return rowToAccount(rows[0]!);
          }),
        );

      return AccountService.of({ list, get, create, update });
    }),
  );
}
