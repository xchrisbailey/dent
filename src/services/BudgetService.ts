import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import { calculateMonthlyBudget } from "../domain/budget.ts";
import {
  type BudgetTemplate,
  type BudgetTemplateCategory,
  CategoryNotFoundError,
  type MonthlyBudget,
  type UpdateBudgetMonthOverrideInput,
  type UpdateBudgetTemplateInput,
  ValidationError,
} from "../domain/schemas.ts";
import { validateCents, validateIsoMonth } from "../domain/validation.ts";
import { CategoryService } from "./CategoryService.ts";
import { rowToTransaction, type TransactionRow } from "./transactionRow.ts";

interface BudgetTemplateRow {
  readonly expected_income_cents: number;
  readonly updated_at: string;
}

interface BudgetTemplateCategoryRow {
  readonly category_id: string;
  readonly limit_cents: number;
  readonly is_buffer: number;
}

interface BudgetMonthOverrideRow {
  readonly expected_income_cents: number | null;
}

interface BudgetMonthCategoryOverrideRow {
  readonly category_id: string;
  readonly limit_cents: number;
}

function validateNonNegativeCents(
  value: number,
  label: string,
): Effect.Effect<number, ValidationError> {
  return Effect.gen(function* () {
    const cents = yield* validateCents(value, label);
    if (cents < 0) {
      return yield* new ValidationError({
        message: `${label} cannot be negative`,
      });
    }
    return cents;
  });
}

function validateBudgetUpdateInputs(
  expectedIncomeCents: number | null | undefined,
  categoryItems: ReadonlyArray<{
    readonly categoryId: string;
    readonly limitCents: number | null;
  }>,
): Effect.Effect<void, ValidationError> {
  return Effect.gen(function* () {
    if (expectedIncomeCents !== undefined && expectedIncomeCents !== null) {
      yield* validateNonNegativeCents(expectedIncomeCents, "Expected income");
    }
    const seen = new Set<string>();
    for (const item of categoryItems) {
      if (seen.has(item.categoryId)) {
        return yield* new ValidationError({
          message: `Duplicate Category ID in budget update: ${item.categoryId}`,
        });
      }
      seen.add(item.categoryId);
      if (item.limitCents !== null) {
        yield* validateNonNegativeCents(item.limitCents, "Category limit");
      }
    }
  });
}

export class BudgetService extends Context.Service<
  BudgetService,
  {
    readonly getTemplate: () => Effect.Effect<BudgetTemplate, SqlError>;
    readonly updateTemplate: (
      input: UpdateBudgetTemplateInput,
    ) => Effect.Effect<
      BudgetTemplate,
      CategoryNotFoundError | ValidationError | SqlError
    >;
    readonly getMonthlyBudget: (
      month?: string,
    ) => Effect.Effect<MonthlyBudget, ValidationError | SqlError>;
    readonly updateMonthOverride: (
      month: string,
      input: UpdateBudgetMonthOverrideInput,
    ) => Effect.Effect<
      MonthlyBudget,
      CategoryNotFoundError | ValidationError | SqlError
    >;
  }
>()("BudgetService") {
  static readonly layer = Layer.effect(
    BudgetService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;
      const categoryService = yield* CategoryService;

      const ensureCategoriesExist = (categoryIds: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          if (categoryIds.length === 0) return;
          const all = yield* categoryService.list({ includeArchived: true });
          const existing = new Set(all.map((c) => c.id));
          for (const id of categoryIds) {
            if (!existing.has(id)) {
              return yield* new CategoryNotFoundError({ categoryId: id });
            }
          }
        });

      const loadCategoriesAndTemplate = () =>
        Effect.gen(function* () {
          const categories = yield* categoryService.list({
            includeArchived: true,
          });
          const templateRows = yield* sql<BudgetTemplateRow>`
            SELECT expected_income_cents, updated_at
            FROM budget_templates
            WHERE id = 1
          `;
          const templateCatRows = yield* sql<BudgetTemplateCategoryRow>`
            SELECT category_id, limit_cents, is_buffer
            FROM budget_template_categories
          `;

          return {
            categories,
            expectedIncomeCents: templateRows[0]?.expected_income_cents ?? 0,
            updatedAt: templateRows[0]?.updated_at ?? null,
            templateCategories: templateCatRows.map((r) => ({
              categoryId: r.category_id,
              limitCents: r.limit_cents,
              isBuffer: r.is_buffer !== 0,
            })),
          };
        });

      const buildTemplateResponse = (): Effect.Effect<
        BudgetTemplate,
        SqlError
      > =>
        Effect.gen(function* () {
          const {
            categories,
            expectedIncomeCents,
            updatedAt,
            templateCategories,
          } = yield* loadCategoriesAndTemplate();
          const byCatId = new Map(
            templateCategories.map((tc) => [tc.categoryId, tc]),
          );
          const rows: BudgetTemplateCategory[] = [];
          for (const cat of categories) {
            const templateCat = byCatId.get(cat.id);
            if (cat.archivedAt !== null && !templateCat) continue;
            rows.push({
              categoryId: cat.id,
              categoryName: cat.name,
              archivedAt: cat.archivedAt,
              limitCents: templateCat?.limitCents ?? 0,
              isBuffer: templateCat?.isBuffer ?? false,
            });
          }
          return {
            expectedIncomeCents,
            categories: rows,
            updatedAt,
          };
        });

      const getTemplate = () => buildTemplateResponse();

      const updateTemplate = (input: UpdateBudgetTemplateInput) =>
        Effect.gen(function* () {
          yield* validateBudgetUpdateInputs(
            input.expectedIncomeCents,
            input.categories,
          );
          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* ensureCategoriesExist(
                input.categories.map((c) => c.categoryId),
              );

              yield* sql`
                INSERT INTO budget_templates (id, expected_income_cents, updated_at)
                VALUES (1, ${input.expectedIncomeCents}, ${nowIso})
                ON CONFLICT(id) DO UPDATE SET
                  expected_income_cents = excluded.expected_income_cents,
                  updated_at = excluded.updated_at
              `;

              yield* sql`DELETE FROM budget_template_categories`;

              for (const item of input.categories) {
                if (item.limitCents === 0 && !item.isBuffer) continue;
                yield* sql`
                  INSERT INTO budget_template_categories (category_id, limit_cents, is_buffer, updated_at)
                  VALUES (${item.categoryId}, ${item.limitCents}, ${item.isBuffer ? 1 : 0}, ${nowIso})
                `;
              }

              return yield* buildTemplateResponse();
            }),
          );
        });

      const buildMonthlyBudget = (validMonth: string) =>
        Effect.gen(function* () {
          const {
            categories,
            expectedIncomeCents,
            templateCategories,
          } = yield* loadCategoriesAndTemplate();

          const monthOverrideRows = yield* sql<BudgetMonthOverrideRow>`
            SELECT expected_income_cents
            FROM budget_month_overrides
            WHERE month = ${validMonth}
          `;
          const catOverrideRows = yield* sql<BudgetMonthCategoryOverrideRow>`
            SELECT category_id, limit_cents
            FROM budget_month_category_overrides
            WHERE month = ${validMonth}
          `;
          const txRows = yield* sql<TransactionRow>`
            SELECT id, account_id, date, merchant, amount_cents, category_id, category_user_modified, kind, kind_user_modified, linked_transfer_id, transfer_candidate_id, pending, created_at
            FROM transactions
            WHERE substr(date, 1, 7) = ${validMonth}
            ORDER BY date DESC, created_at DESC, rowid DESC
          `;
          const debtMinRows = yield* sql<{
            readonly total_minimum_cents: number;
          }>`
            SELECT COALESCE(SUM(minimum_payment_cents), 0) AS total_minimum_cents
            FROM debts
            WHERE status = 'active' AND balance_cents > 0
          `;
          const minimumDebtPaymentsCents = Number(
            debtMinRows[0]?.total_minimum_cents ?? 0,
          );

          return calculateMonthlyBudget({
            month: validMonth,
            defaultExpectedIncomeCents: expectedIncomeCents,
            overrideExpectedIncomeCents:
              monthOverrideRows[0]?.expected_income_cents ?? null,
            categories,
            templateCategories,
            categoryOverrides: catOverrideRows.map((r) => ({
              categoryId: r.category_id,
              limitCents: r.limit_cents,
            })),
            transactions: txRows.map(rowToTransaction),
            minimumDebtPaymentsCents,
          });
        });

      const getMonthlyBudget = (month?: string) =>
        Effect.gen(function* () {
          const trimmed = month?.trim();
          const validMonth =
            trimmed && trimmed.length > 0
              ? yield* validateIsoMonth(trimmed)
              : new Date(yield* clock.currentTimeMillis)
                  .toISOString()
                  .slice(0, 7);
          return yield* buildMonthlyBudget(validMonth);
        });

      const updateMonthOverride = (
        month: string,
        input: UpdateBudgetMonthOverrideInput,
      ) =>
        Effect.gen(function* () {
          const validMonth = yield* validateIsoMonth(month);
          const categoryOverrides = input.categoryOverrides ?? [];
          yield* validateBudgetUpdateInputs(
            input.expectedIncomeCents,
            categoryOverrides,
          );
          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* ensureCategoriesExist(
                categoryOverrides.map((c) => c.categoryId),
              );

              if (input.expectedIncomeCents !== undefined) {
                if (input.expectedIncomeCents === null) {
                  yield* sql`
                    DELETE FROM budget_month_overrides
                    WHERE month = ${validMonth}
                  `;
                } else {
                  yield* sql`
                    INSERT INTO budget_month_overrides (month, expected_income_cents, updated_at)
                    VALUES (${validMonth}, ${input.expectedIncomeCents}, ${nowIso})
                    ON CONFLICT(month) DO UPDATE SET
                      expected_income_cents = excluded.expected_income_cents,
                      updated_at = excluded.updated_at
                  `;
                }
              }

              for (const item of categoryOverrides) {
                if (item.limitCents === null) {
                  yield* sql`
                    DELETE FROM budget_month_category_overrides
                    WHERE month = ${validMonth} AND category_id = ${item.categoryId}
                  `;
                } else {
                  yield* sql`
                    INSERT INTO budget_month_category_overrides (month, category_id, limit_cents, updated_at)
                    VALUES (${validMonth}, ${item.categoryId}, ${item.limitCents}, ${nowIso})
                    ON CONFLICT(month, category_id) DO UPDATE SET
                      limit_cents = excluded.limit_cents,
                      updated_at = excluded.updated_at
                  `;
                }
              }

              return yield* buildMonthlyBudget(validMonth);
            }),
          );
        });

      return BudgetService.of({
        getTemplate,
        updateTemplate,
        getMonthlyBudget,
        updateMonthOverride,
      });
    }),
  );
}
