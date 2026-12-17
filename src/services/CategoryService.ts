import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  type Category,
  CategoryNotFoundError,
  type CreateCategoryInput,
  DuplicateCategoryError,
  type UpdateCategoryInput,
  ValidationError,
} from "../domain/schemas.ts";
import { validateNonEmptyText } from "../domain/validation.ts";

interface CategoryRow {
  readonly id: string;
  readonly name: string;
  readonly archived_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

function rowToCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class CategoryService extends Context.Service<
  CategoryService,
  {
    readonly list: (options?: {
      readonly includeArchived?: boolean;
    }) => Effect.Effect<ReadonlyArray<Category>, SqlError>;
    readonly get: (
      id: string,
    ) => Effect.Effect<Category, CategoryNotFoundError | SqlError>;
    readonly ensureActive: (
      id: string,
    ) => Effect.Effect<
      Category,
      CategoryNotFoundError | ValidationError | SqlError
    >;
    readonly create: (
      input: CreateCategoryInput,
    ) => Effect.Effect<
      Category,
      DuplicateCategoryError | ValidationError | SqlError
    >;
    readonly update: (
      id: string,
      input: UpdateCategoryInput,
    ) => Effect.Effect<
      Category,
      | CategoryNotFoundError
      | DuplicateCategoryError
      | ValidationError
      | SqlError
    >;
  }
>()("CategoryService") {
  static readonly layer = Layer.effect(
    CategoryService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;

      const list = (options?: { readonly includeArchived?: boolean }) => {
        const includeArchived = options?.includeArchived ?? false;
        const query = includeArchived
          ? sql<CategoryRow>`
              SELECT id, name, archived_at, created_at, updated_at
              FROM categories
              ORDER BY (archived_at IS NOT NULL) ASC, name COLLATE NOCASE ASC, rowid ASC
            `
          : sql<CategoryRow>`
              SELECT id, name, archived_at, created_at, updated_at
              FROM categories
              WHERE archived_at IS NULL
              ORDER BY name COLLATE NOCASE ASC, rowid ASC
            `;
        return query.pipe(Effect.map((rows) => rows.map(rowToCategory)));
      };

      const get = (id: string) =>
        Effect.gen(function* () {
          const rows = yield* sql<CategoryRow>`
            SELECT id, name, archived_at, created_at, updated_at
            FROM categories
            WHERE id = ${id}
          `;
          const row = rows[0];
          if (!row) {
            return yield* new CategoryNotFoundError({ categoryId: id });
          }
          return rowToCategory(row);
        });

      const ensureActive = (id: string) =>
        Effect.gen(function* () {
          const category = yield* get(id);
          if (category.archivedAt !== null) {
            return yield* new ValidationError({
              message: "Cannot use an archived Category",
            });
          }
          return category;
        });

      const ensureUniqueName = (name: string, excludeId?: string) =>
        Effect.gen(function* () {
          const existing = excludeId
            ? yield* sql<{ readonly id: string }>`
                SELECT id FROM categories WHERE name = ${name} COLLATE NOCASE AND id != ${excludeId}
              `
            : yield* sql<{ readonly id: string }>`
                SELECT id FROM categories WHERE name = ${name} COLLATE NOCASE
              `;
          if (existing.length > 0) {
            return yield* new DuplicateCategoryError({ name });
          }
        });

      const create = (input: CreateCategoryInput) =>
        Effect.gen(function* () {
          const name = yield* validateNonEmptyText(input.name, "Category name");
          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();
          const id = crypto.randomUUID();

          return yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* ensureUniqueName(name);
              const rows = yield* sql<CategoryRow>`
                INSERT INTO categories (id, name, archived_at, created_at, updated_at)
                VALUES (${id}, ${name}, NULL, ${nowIso}, ${nowIso})
                RETURNING id, name, archived_at, created_at, updated_at
              `;
              return rowToCategory(rows[0]!);
            }),
          );
        });

      const update = (id: string, input: UpdateCategoryInput) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const existing = yield* get(id);
            const nextName =
              input.name !== undefined
                ? yield* validateNonEmptyText(input.name, "Category name")
                : existing.name;
            if (input.name !== undefined) {
              yield* ensureUniqueName(nextName, id);
            }
            const nowIso = new Date(
              yield* clock.currentTimeMillis,
            ).toISOString();
            const nextArchivedAt =
              input.archived === undefined
                ? existing.archivedAt
                : input.archived
                  ? (existing.archivedAt ?? nowIso)
                  : null;

            const rows = yield* sql<CategoryRow>`
              UPDATE categories
              SET name = ${nextName},
                  archived_at = ${nextArchivedAt},
                  updated_at = ${nowIso}
              WHERE id = ${id}
              RETURNING id, name, archived_at, created_at, updated_at
            `;
            return rowToCategory(rows[0]!);
          }),
        );

      return CategoryService.of({ list, get, ensureActive, create, update });
    }),
  );
}
