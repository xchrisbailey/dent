import { Context, Effect, Layer } from "effect";
import type {
  Account,
  ConfirmTransferInput,
  CreateAccountInput,
  CreateTransactionInput,
  SpendingSummary,
  Transaction,
  TransactionKind,
  TransferCandidate,
  TransferPairResult,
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
  readonly listTransferCandidates: () => Effect.Effect<
    ReadonlyArray<TransferCandidate>,
    Error
  >;
  readonly confirmTransfer: (
    input: ConfirmTransferInput,
  ) => Effect.Effect<TransferPairResult, Error>;
  readonly unlinkTransfer: (
    transactionId: string,
  ) => Effect.Effect<TransferPairResult, Error>;
  readonly updateTransactionKind: (
    transactionId: string,
    kind: TransactionKind,
  ) => Effect.Effect<Transaction, Error>;
  readonly getSpendingSummary: (
    month?: string,
  ) => Effect.Effect<SpendingSummary, Error>;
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
    listTransferCandidates: () =>
      requestJson<ReadonlyArray<TransferCandidate>>("/api/transfers/candidates"),
    confirmTransfer: (input) =>
      requestJson<TransferPairResult>("/api/transfers/confirm", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    unlinkTransfer: (transactionId) =>
      requestJson<TransferPairResult>(
        `/api/transactions/${encodeURIComponent(transactionId)}/unlink-transfer`,
        { method: "POST" },
      ),
    updateTransactionKind: (transactionId, kind) =>
      requestJson<Transaction>(
        `/api/transactions/${encodeURIComponent(transactionId)}/kind`,
        {
          method: "PATCH",
          body: JSON.stringify({ kind }),
        },
      ),
    getSpendingSummary: (month) => {
      const qs =
        month && month.trim().length > 0
          ? `?month=${encodeURIComponent(month.trim())}`
          : "";
      return requestJson<SpendingSummary>(`/api/transactions/summary${qs}`);
    },
  });
}
