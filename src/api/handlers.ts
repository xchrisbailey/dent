import { Duration, Effect } from "effect";
import { HttpEffect, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import type { SqlError } from "effect/sql/SqlError";
import { AccountService } from "../services/AccountService.ts";
import {
  AuthService,
  resolveRelyingParty,
  SESSION_COOKIE_NAME,
} from "../services/AuthService.ts";
import { BackupService } from "../services/BackupService.ts";
import { SettingsService } from "../services/SettingsService.ts";
import { TransactionService } from "../services/TransactionService.ts";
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

export const TransactionsHandlersLive = HttpApiBuilder.group(
  DentApi,
  "transactions",
  (handlers) =>
    handlers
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
      ),
);

const getRelyingPartyFromRequest = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const settings = yield* SettingsService;
  const overrides = yield* settings.getWebAuthnOverrides();
  return resolveRelyingParty(request.headers, request.protocol, overrides);
});

export const AuthHandlersLive = HttpApiBuilder.group(
  DentApi,
  "auth",
  (handlers) =>
    handlers
      .handle("status", () =>
        Effect.gen(function* () {
          const auth = yield* AuthService;
          const request = yield* HttpServerRequest.HttpServerRequest;
          return yield* orDieOnSqlError(
            auth.getStatus(request.headers["cookie"]),
          );
        }),
      )
      .handle("registerOptions", () =>
        Effect.gen(function* () {
          const auth = yield* AuthService;
          const rp = yield* getRelyingPartyFromRequest;
          return yield* orDieOnSqlError(auth.startRegistration(rp));
        }),
      )
      .handle("registerVerify", ({ payload }) =>
        Effect.gen(function* () {
          const auth = yield* AuthService;
          const rp = yield* getRelyingPartyFromRequest;
          return yield* orDieOnSqlError(auth.finishRegistration(payload, rp));
        }),
      )
      .handle("loginOptions", () =>
        Effect.gen(function* () {
          const auth = yield* AuthService;
          const rp = yield* getRelyingPartyFromRequest;
          return yield* orDieOnSqlError(auth.startAuthentication(rp));
        }),
      )
      .handle("loginVerify", ({ payload }) =>
        Effect.gen(function* () {
          const auth = yield* AuthService;
          const rp = yield* getRelyingPartyFromRequest;
          const { result, sessionToken, maxAgeSeconds } = yield* orDieOnSqlError(
            auth.finishAuthentication(payload, rp),
          );
          yield* HttpEffect.appendPreResponseHandler((_req, response) =>
            Effect.orDie(
              HttpServerResponse.setCookie(
                response,
                SESSION_COOKIE_NAME,
                sessionToken,
                {
                  httpOnly: true,
                  sameSite: "lax",
                  path: "/",
                  secure: rp.isSecure,
                  maxAge: Duration.seconds(maxAgeSeconds),
                },
              ),
            ),
          );
          return result;
        }),
      )
      .handle("logout", () =>
        Effect.gen(function* () {
          const rp = yield* getRelyingPartyFromRequest;
          yield* HttpEffect.appendPreResponseHandler((_req, response) =>
            Effect.orDie(
              HttpServerResponse.setCookie(response, SESSION_COOKIE_NAME, "", {
                httpOnly: true,
                sameSite: "lax",
                path: "/",
                secure: rp.isSecure,
                maxAge: Duration.zero,
              }),
            ),
          );
          return { authenticated: false };
        }),
      ),
);

export const SettingsHandlersLive = HttpApiBuilder.group(
  DentApi,
  "settings",
  (handlers) =>
    handlers.handle("updateAuth", ({ payload }) =>
      Effect.gen(function* () {
        const auth = yield* AuthService;
        const request = yield* HttpServerRequest.HttpServerRequest;
        return yield* orDieOnSqlError(
          auth.setPasskeyAuthEnabled(
            payload.passkeyAuthEnabled,
            request.headers["cookie"],
          ),
        );
      }),
    ),
);

export const BackupsHandlersLive = HttpApiBuilder.group(
  DentApi,
  "backups",
  (handlers) =>
    handlers
      .handle("status", () =>
        Effect.gen(function* () {
          const backups = yield* BackupService;
          return yield* orDieOnSqlError(backups.getStatus());
        }),
      )
      .handle("run", () =>
        Effect.gen(function* () {
          const backups = yield* BackupService;
          return yield* orDieOnSqlError(backups.runBackup());
        }),
      ),
);
