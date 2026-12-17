import { Effect, Layer } from "effect";
import {
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { AccountService } from "../services/AccountService.ts";
import {
  AuthService,
  SimpleWebAuthnVerifierLive,
  WebAuthnVerifier,
} from "../services/AuthService.ts";
import { BackupService } from "../services/BackupService.ts";
import type { BankSyncProvider } from "../services/BankSyncProvider.ts";
import { BankSyncService } from "../services/BankSyncService.ts";
import { BudgetService } from "../services/BudgetService.ts";
import { CategoryService } from "../services/CategoryService.ts";
import { DebtService } from "../services/DebtService.ts";
import { ImportService } from "../services/ImportService.ts";
import { RuleService } from "../services/RuleService.ts";
import {
  AppConfig,
  type AppConfigValues,
  SettingsService,
} from "../services/SettingsService.ts";
import { TellerBankSyncProviderLive } from "../services/TellerBankSyncProvider.ts";
import { TransactionService } from "../services/TransactionService.ts";
import { TransferService } from "../services/TransferService.ts";
import { DentApi } from "./DentApi.ts";
import {
  AccountsHandlersLive,
  AuthHandlersLive,
  BackupsHandlersLive,
  BudgetsHandlersLive,
  CategoriesHandlersLive,
  DebtsHandlersLive,
  ImportsHandlersLive,
  RulesHandlersLive,
  SettingsHandlersLive,
  SyncHandlersLive,
  SystemHandlersLive,
  TransactionsHandlersLive,
  TransfersHandlersLive,
} from "./handlers.ts";

export interface ApiLayerOptions {
  readonly config?: AppConfigValues;
  readonly webAuthnVerifier?: Layer.Layer<WebAuthnVerifier>;
  readonly bankSyncProvider?: Layer.Layer<BankSyncProvider>;
  readonly bankSyncService?: Layer.Layer<BankSyncService>;
}

const PUBLIC_ASSET_AND_LOGIN_PATHS = new Set([
  "/login",
  "/app.js",
  "/styles.css",
]);

const PUBLIC_AUTH_API_PATHS = new Set([
  "/api/health",
  "/api/auth/status",
  "/api/auth/login/options",
  "/api/auth/login/verify",
  "/api/auth/logout",
]);

function extractPathname(url: string): string {
  try {
    return new URL(url, "http://localhost").pathname;
  } catch {
    return url.split("?")[0] ?? "/";
  }
}

const AuthGateMiddlewareLive = HttpRouter.middleware(
  Effect.gen(function* () {
    const auth = yield* AuthService;
    const settings = yield* SettingsService;

    return (httpEffect) =>
      Effect.gen(function* () {
        const enabled = yield* settings.isPasskeyAuthEnabled().pipe(
          Effect.orDie,
        );
        if (!enabled) {
          return yield* httpEffect;
        }

        const request = yield* HttpServerRequest.HttpServerRequest;
        const pathname = extractPathname(request.url);
        if (
          PUBLIC_ASSET_AND_LOGIN_PATHS.has(pathname) ||
          PUBLIC_AUTH_API_PATHS.has(pathname)
        ) {
          return yield* httpEffect;
        }

        const authenticated = yield* auth
          .verifySession(request.headers["cookie"])
          .pipe(Effect.orDie);
        if (authenticated) {
          return yield* httpEffect;
        }

        if (pathname === "/api" || pathname.startsWith("/api/")) {
          return yield* HttpServerResponse.json(
            {
              _tag: "UnauthorizedError",
              message: "Authentication required",
            },
            { status: 401 },
          ).pipe(Effect.orDie);
        }

        return HttpServerResponse.redirect("/login", { status: 302 });
      });
  }),
  { global: true },
);

export function makeApiLayer(options?: ApiLayerOptions) {
  const ConfigLive = options?.config
    ? AppConfig.make(options.config)
    : AppConfig.fromEnv;
  const VerifierLive = options?.webAuthnVerifier ?? SimpleWebAuthnVerifierLive;
  const SettingsLive = SettingsService.layer.pipe(Layer.provide(ConfigLive));
  const AuthLive = AuthService.layer.pipe(
    Layer.provideMerge(SettingsLive),
    Layer.provide(VerifierLive),
  );
  const BackupLive = BackupService.layer.pipe(Layer.provideMerge(SettingsLive));

  const AccountLive = AccountService.layer;
  const CategoryLive = CategoryService.layer;
  const RuleLive = RuleService.layer.pipe(Layer.provideMerge(CategoryLive));
  const BudgetLive = BudgetService.layer.pipe(Layer.provideMerge(CategoryLive));
  const DebtLive = DebtService.layer.pipe(
    Layer.provideMerge(AccountLive),
    Layer.provideMerge(BudgetLive),
  );
  const TransactionLive = TransactionService.layer.pipe(
    Layer.provideMerge(RuleLive),
  );
  const ImportLive = ImportService.layer.pipe(
    Layer.provideMerge(RuleLive),
  );
  const ProviderLive = (
    options?.bankSyncProvider ?? TellerBankSyncProviderLive
  ).pipe(Layer.provide(ConfigLive));
  const BankSyncLive =
    options?.bankSyncService ??
    BankSyncService.layer.pipe(
      Layer.provideMerge(ProviderLive),
      Layer.provideMerge(RuleLive),
      Layer.provideMerge(SettingsLive),
    );
  const ServicesLive = Layer.mergeAll(
    AccountLive,
    TransactionLive,
    ImportLive,
    TransferService.layer,
    BudgetLive,
    DebtLive,
    SettingsLive,
    AuthLive,
    BackupLive,
    BankSyncLive,
  );
  const HandlersLive = Layer.mergeAll(
    SystemHandlersLive,
    AccountsHandlersLive,
    CategoriesHandlersLive,
    RulesHandlersLive,
    TransactionsHandlersLive,
    TransfersHandlersLive,
    AuthHandlersLive,
    SettingsHandlersLive,
    BackupsHandlersLive,
    ImportsHandlersLive,
    BudgetsHandlersLive,
    DebtsHandlersLive,
    SyncHandlersLive,
  );

  const ApiRoutesLive = HttpApiBuilder.layer(DentApi).pipe(
    Layer.provide(HandlersLive),
    HttpRouter.provideRequest(ServicesLive),
  );

  const MiddlewareLive = AuthGateMiddlewareLive.pipe(
    Layer.provide(ServicesLive),
  );

  return Layer.mergeAll(ApiRoutesLive, MiddlewareLive);
}
