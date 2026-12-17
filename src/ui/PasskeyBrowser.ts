import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { Context, Effect, Layer } from "effect";

export interface PasskeyBrowserShape {
  readonly startRegistration: (
    optionsJSON: unknown,
  ) => Effect.Effect<unknown, Error>;
  readonly startAuthentication: (
    optionsJSON: unknown,
  ) => Effect.Effect<unknown, Error>;
  readonly currentPath: () => Effect.Effect<string>;
  readonly navigate: (path: string) => Effect.Effect<void>;
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

export const defaultPasskeyBrowser: PasskeyBrowserShape = {
  startRegistration: (optionsJSON) =>
    Effect.tryPromise({
      try: () =>
        startRegistration({
          optionsJSON: optionsJSON as PublicKeyCredentialCreationOptionsJSON,
        }),
      catch: toError,
    }),
  startAuthentication: (optionsJSON) =>
    Effect.tryPromise({
      try: () =>
        startAuthentication({
          optionsJSON: optionsJSON as PublicKeyCredentialRequestOptionsJSON,
        }),
      catch: toError,
    }),
  currentPath: () =>
    Effect.sync(() =>
      typeof window !== "undefined" ? window.location.pathname : "/",
    ),
  navigate: (path) =>
    Effect.sync(() => {
      if (typeof window !== "undefined" && window.location.pathname !== path) {
        window.history.replaceState({}, "", path);
      }
    }),
};

export class PasskeyBrowser extends Context.Service<
  PasskeyBrowser,
  PasskeyBrowserShape
>()("PasskeyBrowser") {
  static readonly live = Layer.succeed(PasskeyBrowser, defaultPasskeyBrowser);
}
