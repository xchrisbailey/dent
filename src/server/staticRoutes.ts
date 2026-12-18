import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Layer } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

export const SHELL_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>dent: Budgeting &amp; Debt Payoff</title>
    <meta name="theme-color" content="#1c1c1c" />
    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='4' fill='%231c1c1c'/%3E%3Cpath fill='%238fa68e' d='M4.5 19.5V12a7.5 7.5 0 0 1 15 0v7.5h-4.7V12a2.8 2.8 0 0 0-5.6 0v7.5z'/%3E%3C/svg%3E" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400..600&family=JetBrains+Mono:wght@400..500&display=swap" rel="stylesheet" />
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
