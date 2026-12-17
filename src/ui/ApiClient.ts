import { Context, Effect, Layer } from "effect";
import type {
  Account,
  AuthActionResult,
  AuthenticationOptionsResponse,
  AuthenticationVerifyInput,
  AuthStatus,
  BackupRun,
  BackupStatus,
  CreateAccountInput,
  CreateTransactionInput,
  PasskeyCredentialInfo,
  RegistrationOptionsResponse,
  RegistrationVerifyInput,
  Transaction,
  UpdateAccountInput,
  UpdateAuthSettingsInput,
} from "../domain/schemas.ts";

export interface ApiClientShape {
  readonly listAccounts: () => Effect.Effect<ReadonlyArray<Account>, Error>;
  readonly createAccount: (
    input: CreateAccountInput,
  ) => Effect.Effect<Account, Error>;
  readonly updateAccount: (
    id: string,
    input: UpdateAccountInput,
  ) => Effect.Effect<Account, Error>;
  readonly listTransactions: (
    accountId: string,
  ) => Effect.Effect<ReadonlyArray<Transaction>, Error>;
  readonly createTransaction: (
    accountId: string,
    input: CreateTransactionInput,
  ) => Effect.Effect<Transaction, Error>;

  readonly getAuthStatus: () => Effect.Effect<AuthStatus, Error>;
  readonly startPasskeyRegistration: () => Effect.Effect<
    RegistrationOptionsResponse,
    Error
  >;
  readonly finishPasskeyRegistration: (
    input: RegistrationVerifyInput,
  ) => Effect.Effect<PasskeyCredentialInfo, Error>;
  readonly startPasskeyAuthentication: () => Effect.Effect<
    AuthenticationOptionsResponse,
    Error
  >;
  readonly finishPasskeyAuthentication: (
    input: AuthenticationVerifyInput,
  ) => Effect.Effect<AuthActionResult, Error>;
  readonly logout: () => Effect.Effect<AuthActionResult, Error>;
  readonly updateAuthSettings: (
    input: UpdateAuthSettingsInput,
  ) => Effect.Effect<AuthStatus, Error>;
  readonly getBackupStatus: () => Effect.Effect<BackupStatus, Error>;
  readonly runBackup: () => Effect.Effect<BackupRun, Error>;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const text = await response.text();
  const body = text.length > 0 ? JSON.parse(text) : null;
  if (!response.ok) {
    const detail =
      body && typeof body === "object" && "message" in body
        ? String(body.message)
        : `Request failed (${response.status})`;
    throw new Error(detail);
  }
  return body as T;
}

function requestJson<T>(
  url: string,
  init?: RequestInit,
): Effect.Effect<T, Error> {
  return Effect.tryPromise({
    try: () => fetchJson<T>(url, init),
    catch: (err) => (err instanceof Error ? err : new Error(String(err))),
  });
}

export class ApiClient extends Context.Service<ApiClient, ApiClientShape>()(
  "ApiClient",
) {
  static readonly live = Layer.succeed(ApiClient, {
    listAccounts: () => requestJson<ReadonlyArray<Account>>("/api/accounts"),
    createAccount: (input) =>
      requestJson<Account>("/api/accounts", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    updateAccount: (id, input) =>
      requestJson<Account>(`/api/accounts/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    listTransactions: (accountId) =>
      requestJson<ReadonlyArray<Transaction>>(
        `/api/accounts/${encodeURIComponent(accountId)}/transactions`,
      ),
    createTransaction: (accountId, input) =>
      requestJson<Transaction>(
        `/api/accounts/${encodeURIComponent(accountId)}/transactions`,
        {
          method: "POST",
          body: JSON.stringify(input),
        },
      ),
    getAuthStatus: () => requestJson<AuthStatus>("/api/auth/status"),
    startPasskeyRegistration: () =>
      requestJson<RegistrationOptionsResponse>("/api/auth/register/options", {
        method: "POST",
      }),
    finishPasskeyRegistration: (input) =>
      requestJson<PasskeyCredentialInfo>("/api/auth/register/verify", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    startPasskeyAuthentication: () =>
      requestJson<AuthenticationOptionsResponse>("/api/auth/login/options", {
        method: "POST",
      }),
    finishPasskeyAuthentication: (input) =>
      requestJson<AuthActionResult>("/api/auth/login/verify", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    logout: () =>
      requestJson<AuthActionResult>("/api/auth/logout", { method: "POST" }),
    updateAuthSettings: (input) =>
      requestJson<AuthStatus>("/api/settings/auth", {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    getBackupStatus: () => requestJson<BackupStatus>("/api/backups/status"),
    runBackup: () =>
      requestJson<BackupRun>("/api/backups/run", { method: "POST" }),
  });
}
