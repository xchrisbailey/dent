import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";
import { ApiClient } from "../ui/ApiClient.ts";
import { DentApp, DentCommandsLive } from "../ui/DentApp.ts";
import { PasskeyBrowser } from "../ui/PasskeyBrowser.ts";

const container = document.getElementById("app");
if (!container) {
  throw new Error("Missing #app mount container");
}

const CommandsLive = DentCommandsLive.pipe(
  Layer.provide(ApiClient.live),
  Layer.provide(PasskeyBrowser.live),
);
const AppLive = BrowserHost.mount(DentApp, {}, container).pipe(
  Layer.provide(CommandsLive),
);

Effect.runFork(Layer.launch(AppLive));
