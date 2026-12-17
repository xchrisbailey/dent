import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { makeApiLayer } from "../api/app.ts";
import { makeDatabaseLayer } from "../db/layer.ts";
import { runMigrations } from "../db/migrations.ts";

const SHELL_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>dent — Budgeting &amp; Debt Payoff</title>
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/app.js"></script>
  </body>
</html>
`;

async function buildClientAssets() {
  const clientEntry = resolve(import.meta.dir, "../client/main.ts");
  const stylesPath = resolve(import.meta.dir, "../styles/app.css");

  const build = await Bun.build({
    entrypoints: [clientEntry],
    target: "browser",
    minify: false,
  });

  if (!build.success || !build.outputs[0]) {
    const details = build.logs.map((log) => log.message).join("\n");
    throw new Error(`Failed to bundle client entrypoint:\n${details}`);
  }

  const clientJs = await build.outputs[0].text();
  const stylesCss = readFileSync(stylesPath, "utf8");
  return { clientJs, stylesCss };
}

function makeStaticRoutesLayer(assets: {
  readonly clientJs: string;
  readonly stylesCss: string;
}) {
  return Layer.mergeAll(
    HttpRouter.add(
      "GET",
      "/",
      HttpServerResponse.html(SHELL_HTML),
    ),
    HttpRouter.add(
      "GET",
      "/app.js",
      HttpServerResponse.text(assets.clientJs, {
        contentType: "application/javascript; charset=utf-8",
      }),
    ),
    HttpRouter.add(
      "GET",
      "/styles.css",
      HttpServerResponse.text(assets.stylesCss, {
        contentType: "text/css; charset=utf-8",
      }),
    ),
  );
}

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

const AppRoutesLive = Layer.mergeAll(makeApiLayer(), AssetsLayer).pipe(
  Layer.provideMerge(MigrationsLive),
);

const ServerLive = HttpRouter.serve(AppRoutesLive).pipe(
  Layer.provide(BunHttpServer.layer({ hostname, port })),
);

BunRuntime.runMain(Layer.launch(ServerLive));
