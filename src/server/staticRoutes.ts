import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Layer } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

export const SHELL_HTML = `<!doctype html>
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

export async function buildClientAssets(): Promise<{
  readonly clientJs: string;
  readonly stylesCss: string;
}> {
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

export function makeStaticRoutesLayer(assets: {
  readonly clientJs: string;
  readonly stylesCss: string;
}) {
  return Layer.mergeAll(
    HttpRouter.add("GET", "/", HttpServerResponse.html(SHELL_HTML)),
    HttpRouter.add("GET", "/login", HttpServerResponse.html(SHELL_HTML)),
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
