import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import type { SqlError } from "effect/sql/SqlError";
import { AccountService } from "../services/AccountService.ts";
import { CategoryService } from "../services/CategoryService.ts";
import { RuleService } from "../services/RuleService.ts";
import { TransactionService } from "../services/TransactionService.ts";
import { TransferService } from "../services/TransferService.ts";
import { DentApi } from "./DentApi.ts";

const orDieOnSqlError = <A, E, R>(
  effect: Effect.Effect<A, E | SqlError, R>,
): Effect.Effect<A, Exclude<E, SqlError>, R> =>
  effect.pipe(
    Effect.catchIf(
      (err): err is SqlError =>
        typeof err === "object" &&
        err !== null &&
        "_tag" in err &&
        err._tag === "SqlError",
      (err) => Effect.die(err),
    ),
  ) as Effect.Effect<A, Exclude<E, SqlError>, R>;

export const SystemHandlersLive = HttpApiBuilder.group(
  DentApi,
  "system",
  (handlers) =>
    handlers.handle("health", () =>
      Effect.succeed({ status: "ok" as const }),
    ),
);

export const AccountsHandlersLive = HttpApiBuilder.group(
  DentApi,
  "accounts",
  (handlers) =>
    handlers
      .handle("list", () =>
        Effect.gen(function* () {
          const accounts = yield* AccountService;
          return yield* orDieOnSqlError(accounts.list());
        }),
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          const accounts = yield* AccountService;
          return yield* orDieOnSqlError(accounts.create(payload));
        }),
      )
      .handle("get", ({ params }) =>
        Effect.gen(function* () {
          const accounts = yield* AccountService;
          return yield* orDieOnSqlError(accounts.get(params.id));
        }),
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const accounts = yield* AccountService;
          return yield* orDieOnSqlError(accounts.update(params.id, payload));
        }),
      ),
);

export const CategoriesHandlersLive = HttpApiBuilder.group(
  DentApi,
  "categories",
  (handlers) =>
    handlers
      .handle("list", ({ query }) =>
        Effect.gen(function* () {
          const categories = yield* CategoryService;
          return yield* orDieOnSqlError(
            categories.list({ includeArchived: query.includeArchived }),
          );
        }),
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          const categories = yield* CategoryService;
          return yield* orDieOnSqlError(categories.create(payload));
        }),
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const categories = yield* CategoryService;
          return yield* orDieOnSqlError(categories.update(params.id, payload));
        }),
      ),
);

export const RulesHandlersLive = HttpApiBuilder.group(
  DentApi,
  "rules",
  (handlers) =>
    handlers
      .handle("list", () =>
        Effect.gen(function* () {
          const rules = yield* RuleService;
          return yield* orDieOnSqlError(rules.list());
        }),
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          const rules = yield* RuleService;
          return yield* orDieOnSqlError(rules.create(payload));
        }),
      )
      .handle("reorder", ({ payload }) =>
        Effect.gen(function* () {
          const rules = yield* RuleService;
          return yield* orDieOnSqlError(rules.reorder(payload.ruleIds));
        }),
      )
      .handle("apply", () =>
        Effect.gen(function* () {
          const rules = yield* RuleService;
          return yield* orDieOnSqlError(rules.applyRules());
        }),
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const rules = yield* RuleService;
          return yield* orDieOnSqlError(rules.update(params.id, payload));
        }),
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const rules = yield* RuleService;
          return yield* orDieOnSqlError(rules.remove(params.id));
        }),
      ),
);

export const TransactionsHandlersLive = HttpApiBuilder.group(
  DentApi,
  "transactions",
  (handlers) =>
    handlers
      .handle("listAll", ({ query }) =>
        Effect.gen(function* () {
          const transactions = yield* TransactionService;
          return yield* orDieOnSqlError(transactions.listAll(query));
        }),
      )
      .handle("summary", ({ query }) =>
        Effect.gen(function* () {
          const transfers = yield* TransferService;
          return yield* orDieOnSqlError(
            transfers.getSpendingSummary(query.month),
          );
        }),
      )
      .handle("listByAccount", ({ params }) =>
        Effect.gen(function* () {
          const transactions = yield* TransactionService;
          return yield* orDieOnSqlError(transactions.listByAccount(params.id));
        }),
      )
      .handle("create", ({ params, payload }) =>
        Effect.gen(function* () {
          const transactions = yield* TransactionService;
          return yield* orDieOnSqlError(
            transactions.create(params.id, payload),
          );
        }),
      )
      .handle("recategorize", ({ params, payload }) =>
        Effect.gen(function* () {
          const transactions = yield* TransactionService;
          return yield* orDieOnSqlError(
            transactions.recategorize(params.id, payload.categoryId),
          );
        }),
      )
      .handle("updateKind", ({ params, payload }) =>
        Effect.gen(function* () {
          const transfers = yield* TransferService;
          return yield* orDieOnSqlError(
            transfers.updateKind(params.id, payload.kind),
          );
        }),
      )
      .handle("unlinkTransfer", ({ params }) =>
        Effect.gen(function* () {
          const transfers = yield* TransferService;
          return yield* orDieOnSqlError(transfers.unlinkTransfer(params.id));
        }),
      ),
);

export const TransfersHandlersLive = HttpApiBuilder.group(
  DentApi,
  "transfers",
  (handlers) =>
    handlers
      .handle("listCandidates", () =>
        Effect.gen(function* () {
          const transfers = yield* TransferService;
          return yield* orDieOnSqlError(transfers.listCandidates());
        }),
      )
      .handle("confirm", ({ payload }) =>
        Effect.gen(function* () {
          const transfers = yield* TransferService;
          return yield* orDieOnSqlError(
            transfers.confirmTransfer(
              payload.transactionId,
              payload.counterpartId,
            ),
          );
        }),
      )
      .handle("detect", () =>
        Effect.gen(function* () {
          const transfers = yield* TransferService;
          return yield* orDieOnSqlError(transfers.detectCandidates());
        }),
      ),
);
