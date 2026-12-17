import { Context, Effect, Layer } from "effect";
import type {
  Account,
  CreateAccountInput,
  CreateTransactionInput,
  Transaction,
  UpdateAccountInput,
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

export class ApiClient extends Context.Service<ApiClient, ApiClientShape>()(
  "ApiClient",
) {
  static readonly live = Layer.succeed(ApiClient, {
    listAccounts: () =>
      Effect.tryPromise({
        try: () => fetchJson<ReadonlyArray<Account>>("/api/accounts"),
        catch: (err) => (err instanceof Error ? err : new Error(String(err))),
      }),
    createAccount: (input) =>
      Effect.tryPromise({
        try: () =>
          fetchJson<Account>("/api/accounts", {
            method: "POST",
            body: JSON.stringify(input),
          }),
        catch: (err) => (err instanceof Error ? err : new Error(String(err))),
      }),
    updateAccount: (id, input) =>
      Effect.tryPromise({
        try: () =>
          fetchJson<Account>(`/api/accounts/${encodeURIComponent(id)}`, {
            method: "PATCH",
            body: JSON.stringify(input),
          }),
        catch: (err) => (err instanceof Error ? err : new Error(String(err))),
      }),
    listTransactions: (accountId) =>
      Effect.tryPromise({
        try: () =>
          fetchJson<ReadonlyArray<Transaction>>(
            `/api/accounts/${encodeURIComponent(accountId)}/transactions`,
          ),
        catch: (err) => (err instanceof Error ? err : new Error(String(err))),
      }),
    createTransaction: (accountId, input) =>
      Effect.tryPromise({
        try: () =>
          fetchJson<Transaction>(
            `/api/accounts/${encodeURIComponent(accountId)}/transactions`,
            {
              method: "POST",
              body: JSON.stringify(input),
            },
          ),
        catch: (err) => (err instanceof Error ? err : new Error(String(err))),
      }),
  });
}
