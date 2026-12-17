import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { AccountService } from "../services/AccountService.ts";
import { TransactionService } from "../services/TransactionService.ts";
import { DentApi } from "./DentApi.ts";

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
          return yield* accounts.list().pipe(Effect.orDie);
        }),
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          const accounts = yield* AccountService;
          return yield* accounts.create(payload).pipe(
            Effect.catchTag("SqlError", (err) => Effect.die(err)),
          );
        }),
      )
      .handle("get", ({ params }) =>
        Effect.gen(function* () {
          const accounts = yield* AccountService;
          return yield* accounts.get(params.id).pipe(
            Effect.catchTag("SqlError", (err) => Effect.die(err)),
          );
        }),
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const accounts = yield* AccountService;
          return yield* accounts.update(params.id, payload).pipe(
            Effect.catchTag("SqlError", (err) => Effect.die(err)),
          );
        }),
      ),
);

export const TransactionsHandlersLive = HttpApiBuilder.group(
  DentApi,
  "transactions",
  (handlers) =>
    handlers
      .handle("listByAccount", ({ params }) =>
        Effect.gen(function* () {
          const transactions = yield* TransactionService;
          return yield* transactions.listByAccount(params.id).pipe(
            Effect.catchTag("SqlError", (err) => Effect.die(err)),
          );
        }),
      )
      .handle("create", ({ params, payload }) =>
        Effect.gen(function* () {
          const transactions = yield* TransactionService;
          return yield* transactions.create(params.id, payload).pipe(
            Effect.catchTag("SqlError", (err) => Effect.die(err)),
          );
        }),
      ),
);
