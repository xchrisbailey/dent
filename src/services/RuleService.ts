import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  type ApplyRulesResult,
  type CategorizationRule,
  type CategoryNotFoundError,
  type CreateRuleInput,
  RuleNotFoundError,
  type UpdateRuleInput,
  ValidationError,
} from "../domain/schemas.ts";
import { validateNonEmptyText } from "../domain/validation.ts";
import { CategoryService } from "./CategoryService.ts";

interface RuleRow {
  readonly id: string;
  readonly pattern: string;
  readonly category_id: string;
  readonly priority: number;
  readonly created_at: string;
  readonly updated_at: string;
}

interface ActiveRuleRow {
  readonly pattern: string;
  readonly category_id: string;
}

function rowToRule(row: RuleRow): CategorizationRule {
  return {
    id: row.id,
    pattern: row.pattern,
    categoryId: row.category_id,
    priority: row.priority,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function findMatchingCategoryId(
  merchant: string,
  activeRules: ReadonlyArray<{
    readonly lowerPattern: string;
    readonly categoryId: string;
  }>,
): string | null {
  const lowerMerchant = merchant.toLowerCase();
  for (const rule of activeRules) {
    if (lowerMerchant.includes(rule.lowerPattern)) {
      return rule.categoryId;
    }
  }
  return null;
}

export class RuleService extends Context.Service<
  RuleService,
  {
    readonly list: () => Effect.Effect<
      ReadonlyArray<CategorizationRule>,
      SqlError
    >;
    readonly create: (
      input: CreateRuleInput,
    ) => Effect.Effect<
      CategorizationRule,
      CategoryNotFoundError | ValidationError | SqlError
    >;
    readonly update: (
      id: string,
      input: UpdateRuleInput,
    ) => Effect.Effect<
      CategorizationRule,
      RuleNotFoundError | CategoryNotFoundError | ValidationError | SqlError
    >;
    readonly reorder: (
      ruleIds: ReadonlyArray<string>,
    ) => Effect.Effect<
      ReadonlyArray<CategorizationRule>,
      ValidationError | SqlError
    >;
    readonly remove: (
      id: string,
    ) => Effect.Effect<void, RuleNotFoundError | SqlError>;
    readonly matchCategoryId: (
      merchant: string,
    ) => Effect.Effect<string | null, SqlError>;
    readonly loadMatcher: () => Effect.Effect<
      (merchant: string) => string | null,
      SqlError
    >;
    readonly applyRules: () => Effect.Effect<ApplyRulesResult, SqlError>;
  }
>()("RuleService") {
  static readonly layer = Layer.effect(
    RuleService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;
      const categories = yield* CategoryService;

      const list = () =>
        sql<RuleRow>`
          SELECT id, pattern, category_id, priority, created_at, updated_at
          FROM categorization_rules
          ORDER BY priority ASC, created_at ASC, rowid ASC
        `.pipe(Effect.map((rows) => rows.map(rowToRule)));

      const listActiveRules = () =>
        sql<ActiveRuleRow>`
          SELECT r.pattern, r.category_id
          FROM categorization_rules r
          JOIN categories c ON c.id = r.category_id
          WHERE c.archived_at IS NULL
          ORDER BY r.priority ASC, r.created_at ASC, r.rowid ASC
        `.pipe(
          Effect.map((rows) =>
            rows.map((r) => ({
              lowerPattern: r.pattern.toLowerCase(),
              categoryId: r.category_id,
            })),
          ),
        );

      const getRuleRow = (id: string) =>
        Effect.gen(function* () {
          const rows = yield* sql<RuleRow>`
            SELECT id, pattern, category_id, priority, created_at, updated_at
            FROM categorization_rules
            WHERE id = ${id}
          `;
          const row = rows[0];
          if (!row) {
            return yield* new RuleNotFoundError({ ruleId: id });
          }
          return row;
        });

      const create = (input: CreateRuleInput) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const pattern = yield* validateNonEmptyText(
              input.pattern,
              "Rule pattern",
            );
            yield* categories.ensureActive(input.categoryId);
            const maxRows = yield* sql<{ readonly next_priority: number }>`
              SELECT COALESCE(MAX(priority), -1) + 1 AS next_priority
              FROM categorization_rules
            `;
            const priority = maxRows[0]!.next_priority;
            const nowIso = new Date(
              yield* clock.currentTimeMillis,
            ).toISOString();
            const id = crypto.randomUUID();
            const rows = yield* sql<RuleRow>`
              INSERT INTO categorization_rules (id, pattern, category_id, priority, created_at, updated_at)
              VALUES (${id}, ${pattern}, ${input.categoryId}, ${priority}, ${nowIso}, ${nowIso})
              RETURNING id, pattern, category_id, priority, created_at, updated_at
            `;
            return rowToRule(rows[0]!);
          }),
        );

      const update = (id: string, input: UpdateRuleInput) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const existing = yield* getRuleRow(id);
            const nextPattern =
              input.pattern !== undefined
                ? yield* validateNonEmptyText(input.pattern, "Rule pattern")
                : existing.pattern;
            const nextCategoryId = input.categoryId ?? existing.category_id;
            if (input.categoryId !== undefined) {
              yield* categories.ensureActive(nextCategoryId);
            }
            const nowIso = new Date(
              yield* clock.currentTimeMillis,
            ).toISOString();
            const rows = yield* sql<RuleRow>`
              UPDATE categorization_rules
              SET pattern = ${nextPattern},
                  category_id = ${nextCategoryId},
                  updated_at = ${nowIso}
              WHERE id = ${id}
              RETURNING id, pattern, category_id, priority, created_at, updated_at
            `;
            return rowToRule(rows[0]!);
          }),
        );

      const reorder = (ruleIds: ReadonlyArray<string>) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const existing = yield* sql<{ readonly id: string }>`
              SELECT id FROM categorization_rules
            `;
            const existingSet = new Set(existing.map((r) => r.id));
            const uniqueIncoming = new Set(ruleIds);
            if (
              ruleIds.length !== existingSet.size ||
              uniqueIncoming.size !== existingSet.size ||
              ruleIds.some((id) => !existingSet.has(id))
            ) {
              return yield* new ValidationError({
                message:
                  "ruleIds must contain the exact set of existing rule IDs",
              });
            }
            const nowIso = new Date(
              yield* clock.currentTimeMillis,
            ).toISOString();
            for (let i = 0; i < ruleIds.length; i++) {
              yield* sql`
                UPDATE categorization_rules
                SET priority = ${i}, updated_at = ${nowIso}
                WHERE id = ${ruleIds[i]!}
              `;
            }
            return yield* list();
          }),
        );

      const remove = (id: string) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const deleted = yield* sql<{ readonly id: string }>`
              DELETE FROM categorization_rules WHERE id = ${id} RETURNING id
            `;
            if (!deleted[0]) {
              return yield* new RuleNotFoundError({ ruleId: id });
            }
          }),
        );

      const matchCategoryId = (merchant: string) =>
        listActiveRules().pipe(
          Effect.map((rules) => findMatchingCategoryId(merchant, rules)),
        );

      const loadMatcher = () =>
        listActiveRules().pipe(
          Effect.map(
            (rules) => (merchant: string) =>
              findMatchingCategoryId(merchant, rules),
          ),
        );

      const applyRules = () =>
        sql.withTransaction(
          Effect.gen(function* () {
            const activeRules = yield* listActiveRules();
            if (activeRules.length === 0) {
              return { updatedCount: 0 };
            }
            const candidates = yield* sql<{
              readonly id: string;
              readonly merchant: string;
              readonly category_id: string | null;
            }>`
              SELECT id, merchant, category_id
              FROM transactions
              WHERE category_user_modified = 0
            `;
            let updatedCount = 0;
            for (const tx of candidates) {
              const matched = findMatchingCategoryId(tx.merchant, activeRules);
              if (matched !== null && matched !== tx.category_id) {
                yield* sql`
                  UPDATE transactions
                  SET category_id = ${matched}
                  WHERE id = ${tx.id} AND category_user_modified = 0
                `;
                updatedCount += 1;
              }
            }
            return { updatedCount };
          }),
        );

      return RuleService.of({
        list,
        create,
        update,
        reorder,
        remove,
        matchCategoryId,
        loadMatcher,
        applyRules,
      });
    }),
  );
}
