import { Database } from "bun:sqlite";
import { BunHttpServer } from "@effect/platform-bun";
import { Clock, Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { makeApiLayer } from "../../src/api/app.ts";
import { makeDatabaseLayer } from "../../src/db/layer.ts";
import { runMigrations } from "../../src/db/migrations.ts";
import { makeStaticRoutesLayer } from "../../src/server/staticRoutes.ts";
import type { WebAuthnVerifier } from "../../src/services/AuthService.ts";
import type { BankSyncProvider } from "../../src/services/BankSyncProvider.ts";
import type { AppConfigValues } from "../../src/services/SettingsService.ts";

export interface TestApp {
  readonly handler: (request: Request) => Promise<Response>;
  readonly setTime: (epochMs: number) => void;
  readonly advanceTime: (deltaMs: number) => void;
  readonly dispose: () => Promise<void>;
}

export function makeControllableClock(initialEpochMs = 1_765_000_000_000) {
  let nowMs = initialEpochMs;
  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => nowMs,
    currentTimeMillis: Effect.sync(() => nowMs),
    currentTimeNanosUnsafe: () => BigInt(nowMs) * 1_000_000n,
    currentTimeNanos: Effect.sync(() => BigInt(nowMs) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => BigInt(nowMs) * 1_000_000n,
    monotonicTimeNanos: Effect.sync(() => BigInt(nowMs) * 1_000_000n),
    sleep: () => Effect.void,
  };
  return {
    clock,
    setTime: (epochMs: number) => {
      nowMs = epochMs;
    },
    advanceTime: (deltaMs: number) => {
      nowMs += deltaMs;
    },
  };
}

export async function makeTestApp(options?: {
  readonly initialTimeMs?: number;
  readonly dbFilename?: string;
  readonly backupDir?: string;
  readonly backupRetentionCount?: number;
  readonly sessionSecret?: string;
  readonly rpId?: string;
  readonly origin?: string;
  readonly webAuthnVerifier?: Layer.Layer<WebAuthnVerifier>;
  readonly encryptionKey?: string;
  readonly tellerCertPath?: string;
  readonly tellerKeyPath?: string;
  readonly tellerAppId?: string;
  readonly tellerEnv?: string;
  readonly tellerApiUrl?: string;
  readonly bankSyncProvider?: Layer.Layer<BankSyncProvider>;
}): Promise<TestApp> {
  const { clock, setTime, advanceTime } = makeControllableClock(
    options?.initialTimeMs,
  );
  const dbLayer = makeDatabaseLayer(options?.dbFilename ?? ":memory:");
  const migrationsLayer = Layer.effectDiscard(runMigrations).pipe(
    Layer.provide(dbLayer),
  );
  const config: AppConfigValues = {
    backupDir: options?.backupDir,
    backupRetentionCount: options?.backupRetentionCount,
    sessionSecret: options?.sessionSecret,
    rpId: options?.rpId,
    origin: options?.origin,
    encryptionKey: options?.encryptionKey,
    tellerCertPath: options?.tellerCertPath,
    tellerKeyPath: options?.tellerKeyPath,
    tellerAppId: options?.tellerAppId,
    tellerEnv: options?.tellerEnv,
    tellerApiUrl: options?.tellerApiUrl,
  };
  const staticRoutes = makeStaticRoutesLayer({
    clientJs: "// test app bundle",
    stylesCss: "/* test styles */",
  });
  const appLayer = Layer.mergeAll(
    makeApiLayer({
      config,
      webAuthnVerifier: options?.webAuthnVerifier,
      bankSyncProvider: options?.bankSyncProvider,
    }),
    staticRoutes,
  ).pipe(
    Layer.provideMerge(migrationsLayer),
    Layer.provideMerge(dbLayer),
    Layer.provide(Layer.succeed(Clock.Clock, clock)),
    Layer.provide(BunHttpServer.layerHttpServices),
  );

  const webApp = HttpRouter.toWebHandler(appLayer, { disableLogger: true });
  await webApp.ready();

  return {
    handler: (request) => webApp.handler(request),
    setTime,
    advanceTime,
    dispose: () => webApp.dispose(),
  };
}

export function readSqliteJournalMode(filename: string): string {
  const db = new Database(filename, { readonly: true });
  try {
    const row = db.query("PRAGMA journal_mode;").get() as {
      journal_mode: string;
    };
    return row.journal_mode;
  } finally {
    db.close();
  }
}

export async function jsonRequest(
  app: TestApp,
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<{ status: number; data: any; headers: Headers }> {
  const request = new Request(`http://localhost${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const response = await app.handler(request);
  const text = await response.text();
  const data = text.length > 0 ? JSON.parse(text) : null;
  return { status: response.status, data, headers: response.headers };
}
