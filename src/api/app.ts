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
import {
  AppConfig,
  type AppConfigValues,
  SettingsService,
} from "../services/SettingsService.ts";
import { TransactionService } from "../services/TransactionService.ts";
import { DentApi } from "./DentApi.ts";
import {
  AccountsHandlersLive,
  AuthHandlersLive,
  BackupsHandlersLive,
  SettingsHandlersLive,
  SystemHandlersLive,
  TransactionsHandlersLive,
} from "./handlers.ts";

export interface ApiLayerOptions {
  readonly config?: AppConfigValues;
  readonly webAuthnVerifier?: Layer.Layer<WebAuthnVerifier>;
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

  const ServicesLive = Layer.mergeAll(
    AccountService.layer,
    TransactionService.layer,
    SettingsLive,
    AuthLive,
    BackupLive,
  );
  const HandlersLive = Layer.mergeAll(
    SystemHandlersLive,
    AccountsHandlersLive,
    TransactionsHandlersLive,
    AuthHandlersLive,
    SettingsHandlersLive,
    BackupsHandlersLive,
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
