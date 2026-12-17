import { Context, Effect, Layer } from "effect";

export interface TellerConnectResult {
  readonly accessToken: string;
  readonly institutionName?: string;
  readonly enrollmentId?: string;
}

export interface TellerConnectOpenOptions {
  readonly applicationId: string;
  readonly environment: string;
  readonly enrollmentId?: string;
}

export interface TellerConnectBrowserShape {
  readonly openConnect: (
    options: TellerConnectOpenOptions,
  ) => Effect.Effect<TellerConnectResult, Error>;
}

interface TellerConnectGlobal {
  setup(config: {
    applicationId: string;
    environment: string;
    enrollmentId?: string;
    onSuccess: (payload: {
      accessToken: string;
      enrollment?: {
        id?: string;
        institution?: { name?: string };
      };
    }) => void;
    onExit?: () => void;
    onFailure?: (err: { message?: string }) => void;
  }): { open(): void };
}

const TELLER_CONNECT_SCRIPT_URL = "https://cdn.teller.io/connect/connect.js";

function loadTellerConnectScript(): Promise<TellerConnectGlobal> {
  const g = globalThis as unknown as { TellerConnect?: TellerConnectGlobal };
  if (g.TellerConnect) {
    return Promise.resolve(g.TellerConnect);
  }
  if (typeof document === "undefined") {
    return Promise.reject(
      new Error("Teller Connect requires a browser environment"),
    );
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${TELLER_CONNECT_SCRIPT_URL}"]`,
    );
    if (existing) {
      existing.addEventListener("load", () => {
        if (g.TellerConnect) resolve(g.TellerConnect);
        else reject(new Error("Teller Connect script loaded without global"));
      });
      existing.addEventListener("error", () =>
        reject(new Error("Failed to load Teller Connect script")),
      );
      return;
    }
    const script = document.createElement("script");
    script.src = TELLER_CONNECT_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      if (g.TellerConnect) resolve(g.TellerConnect);
      else reject(new Error("Teller Connect script loaded without global"));
    };
    script.onerror = () =>
      reject(new Error("Failed to load Teller Connect script"));
    document.head.appendChild(script);
  });
}

export const defaultTellerConnectBrowser: TellerConnectBrowserShape = {
  openConnect: (options) =>
    Effect.tryPromise({
      try: async () => {
        const tellerConnect = await loadTellerConnectScript();
        return await new Promise<TellerConnectResult>((resolve, reject) => {
          let settled = false;
          const instance = tellerConnect.setup({
            applicationId: options.applicationId,
            environment: options.environment,
            ...(options.enrollmentId
              ? { enrollmentId: options.enrollmentId }
              : {}),
            onSuccess: (payload) => {
              if (settled) return;
              settled = true;
              resolve({
                accessToken: payload.accessToken,
                institutionName: payload.enrollment?.institution?.name,
                enrollmentId:
                  options.enrollmentId ?? payload.enrollment?.id,
              });
            },
            onExit: () => {
              if (settled) return;
              settled = true;
              reject(new Error("Teller Connect cancelled before linking"));
            },
            onFailure: (err) => {
              if (settled) return;
              settled = true;
              reject(
                new Error(err.message ?? "Teller Connect failed to link bank"),
              );
            },
          });
          instance.open();
        });
      },
      catch: (err) => (err instanceof Error ? err : new Error(String(err))),
    }),
};

export class TellerConnectBrowser extends Context.Service<
  TellerConnectBrowser,
  TellerConnectBrowserShape
>()("TellerConnectBrowser") {
  static readonly live = Layer.succeed(
    TellerConnectBrowser,
    defaultTellerConnectBrowser,
  );
}
