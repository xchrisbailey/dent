import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { makeApiLayer } from "../api/app.ts";
import { makeDatabaseLayer } from "../db/layer.ts";
import { runMigrations } from "../db/migrations.ts";
import {
  BackupService,
  makeBackupSchedulerLayer,
} from "../services/BackupService.ts";
import { AppConfig, SettingsService } from "../services/SettingsService.ts";
import { buildClientAssets, makeStaticRoutesLayer } from "./staticRoutes.ts";

const AssetsLayer = Layer.unwrap(
  Effect.promise(() => buildClientAssets()).pipe(
    Effect.map(makeStaticRoutesLayer),
  ),
);

const port = Number(process.env.PORT ?? "3000");
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error(`Invalid PORT: ${process.env.PORT}`);
}

const hostname = process.env.HOST ?? "127.0.0.1";
const dbPath = process.env.DENT_DB_PATH ?? "./data/dent.sqlite";
if (dbPath !== ":memory:") {
  mkdirSync(dirname(resolve(dbPath)), { recursive: true });
}

const DbLive = makeDatabaseLayer(dbPath);
const MigrationsLive = Layer.effectDiscard(runMigrations).pipe(
  Layer.provideMerge(DbLive),
);

const BackupSchedulerLive = makeBackupSchedulerLayer().pipe(
  Layer.provide(
    BackupService.layer.pipe(
      Layer.provide(SettingsService.layer.pipe(Layer.provide(AppConfig.fromEnv))),
    ),
  ),
  Layer.provide(MigrationsLive),
);

const AppRoutesLive = Layer.mergeAll(makeApiLayer(), AssetsLayer).pipe(
  Layer.provideMerge(MigrationsLive),
);

const ServerLive = Layer.mergeAll(
  HttpRouter.serve(AppRoutesLive).pipe(
    Layer.provide(BunHttpServer.layer({ hostname, port })),
  ),
  BackupSchedulerLive,
);

BunRuntime.runMain(Layer.launch(ServerLive));
