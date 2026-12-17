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
import { BankSyncService } from "../services/BankSyncService.ts";
import { BudgetService } from "../services/BudgetService.ts";
import { CategoryService } from "../services/CategoryService.ts";
import { DebtService } from "../services/DebtService.ts";
import { ImportService } from "../services/ImportService.ts";
import { RuleService } from "../services/RuleService.ts";
import { SettingsService } from "../services/SettingsService.ts";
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

const getRelyingPartyFromRequest = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const settings = yield* SettingsService;
  const overrides = yield* settings.getWebAuthnOverrides();
  return resolveRelyingParty(request.headers, request.protocol, overrides);
});

function setSessionCookie(
  value: string,
  maxAge: Duration.Duration,
  secure: boolean,
) {
  return HttpEffect.appendPreResponseHandler((_req, response) =>
    Effect.orDie(
      HttpServerResponse.setCookie(response, SESSION_COOKIE_NAME, value, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure,
        maxAge,
      }),
    ),
  );
}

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
          yield* setSessionCookie(
            sessionToken,
            Duration.seconds(maxAgeSeconds),
            rp.isSecure,
          );
          return result;
        }),
      )
      .handle("logout", () =>
        Effect.gen(function* () {
          const rp = yield* getRelyingPartyFromRequest;
          yield* setSessionCookie("", Duration.zero, rp.isSecure);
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

export const ImportsHandlersLive = HttpApiBuilder.group(
  DentApi,
  "imports",
  (handlers) =>
    handlers
      .handle("importCsv", ({ params, payload }) =>
        Effect.gen(function* () {
          const imports = yield* ImportService;
          return yield* orDieOnSqlError(
            imports.importCsv(params.accountId, payload),
          );
        }),
      )
      .handle("importOfx", ({ params, payload }) =>
        Effect.gen(function* () {
          const imports = yield* ImportService;
          return yield* orDieOnSqlError(
            imports.importOfx(params.accountId, payload),
          );
        }),
      ),
);

export const BudgetsHandlersLive = HttpApiBuilder.group(
  DentApi,
  "budgets",
  (handlers) =>
    handlers
      .handle("getTemplate", () =>
        Effect.gen(function* () {
          const budgets = yield* BudgetService;
          return yield* orDieOnSqlError(budgets.getTemplate());
        }),
      )
      .handle("updateTemplate", ({ payload }) =>
        Effect.gen(function* () {
          const budgets = yield* BudgetService;
          return yield* orDieOnSqlError(budgets.updateTemplate(payload));
        }),
      )
      .handle("getMonthly", ({ query }) =>
        Effect.gen(function* () {
          const budgets = yield* BudgetService;
          return yield* orDieOnSqlError(budgets.getMonthlyBudget(query.month));
        }),
      )
      .handle("updateOverride", ({ params, payload }) =>
        Effect.gen(function* () {
          const budgets = yield* BudgetService;
          return yield* orDieOnSqlError(
            budgets.updateMonthOverride(params.month, payload),
          );
        }),
      ),
);

export const DebtsHandlersLive = HttpApiBuilder.group(
  DentApi,
  "debts",
  (handlers) =>
    handlers
      .handle("list", () =>
        Effect.gen(function* () {
          const debts = yield* DebtService;
          return yield* orDieOnSqlError(debts.list());
        }),
      )
      .handle("progress", () =>
        Effect.gen(function* () {
          const debts = yield* DebtService;
          return yield* orDieOnSqlError(debts.getProgress());
        }),
      )
      .handle("dueDates", ({ query }) =>
        Effect.gen(function* () {
          const debts = yield* DebtService;
          return yield* orDieOnSqlError(debts.getDueDates(query.month));
        }),
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          const debts = yield* DebtService;
          return yield* orDieOnSqlError(debts.create(payload));
        }),
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const debts = yield* DebtService;
          return yield* orDieOnSqlError(debts.update(params.id, payload));
        }),
      )
      .handle("archive", ({ params }) =>
        Effect.gen(function* () {
          const debts = yield* DebtService;
          return yield* orDieOnSqlError(debts.archive(params.id));
        }),
      )
      .handle("markPaid", ({ params, query, payload }) =>
        Effect.gen(function* () {
          const debts = yield* DebtService;
          return yield* orDieOnSqlError(
            debts.markPaid(params.id, payload?.month ?? query.month),
          );
        }),
      )
      .handle("unmarkPaid", ({ params, query, payload }) =>
        Effect.gen(function* () {
          const debts = yield* DebtService;
          return yield* orDieOnSqlError(
            debts.unmarkPaid(params.id, payload?.month ?? query.month),
          );
        }),
      )
      .handle("payoffPlan", ({ query }) =>
        Effect.gen(function* () {
          const debts = yield* DebtService;
          return yield* orDieOnSqlError(debts.getPayoffPlan(query));
        }),
      ),
);

export const SyncHandlersLive = HttpApiBuilder.group(
  DentApi,
  "sync",
  (handlers) =>
    handlers
      .handle("status", () =>
        Effect.gen(function* () {
          const sync = yield* BankSyncService;
          return yield* orDieOnSqlError(sync.getStatus());
        }),
      )
      .handle("enrollTeller", ({ payload }) =>
        Effect.gen(function* () {
          const sync = yield* BankSyncService;
          return yield* orDieOnSqlError(sync.enrollTeller(payload));
        }),
      )
      .handle("runAll", () =>
        Effect.gen(function* () {
          const sync = yield* BankSyncService;
          return yield* orDieOnSqlError(sync.syncAll());
        }),
      )
      .handle("syncAccount", ({ params }) =>
        Effect.gen(function* () {
          const sync = yield* BankSyncService;
          return yield* orDieOnSqlError(sync.syncAccount(params.accountId));
        }),
      ),
);
