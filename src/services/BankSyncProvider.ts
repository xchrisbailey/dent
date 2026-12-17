import { Context, type Effect } from "effect";
import type {
  AccountType,
  BankSyncConfigError,
  BankSyncProviderError,
  EnrollmentExpiredError,
} from "../domain/schemas.ts";

export interface ProviderAccount {
  readonly providerAccountId: string;
  readonly name: string;
  readonly type: AccountType;
  readonly institutionName: string;
  /** Signed balance in dent Account convention (+ assets, - owed liabilities). */
  readonly balanceCents: number;
  readonly currency: string;
  readonly status: "open" | "closed";
}

export interface ProviderBalance {
  readonly providerAccountId: string;
  /** Signed balance in dent Account convention (+ assets, - owed liabilities). */
  readonly balanceCents: number;
  readonly asOf: string | null;
}

export interface ProviderTransaction {
  readonly providerTxId: string;
  readonly providerAccountId: string;
  readonly date: string;
  readonly merchant: string;
  /** Signed cents (- outflow, + inflow). */
  readonly amountCents: number;
  readonly pending: boolean;
}

export interface FetchTransactionsOptions {
  readonly fromDate?: string | null;
  readonly cursor?: string | null;
}

export interface FetchTransactionsResult {
  readonly transactions: ReadonlyArray<ProviderTransaction>;
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}

export type BankSyncProviderCallError =
  | EnrollmentExpiredError
  | BankSyncProviderError
  | BankSyncConfigError;

export class BankSyncProvider extends Context.Service<
  BankSyncProvider,
  {
    readonly providerName: string;
    readonly listAccounts: (
      accessToken: string,
    ) => Effect.Effect<ReadonlyArray<ProviderAccount>, BankSyncProviderCallError>;
    readonly fetchBalance: (
      accessToken: string,
      providerAccountId: string,
    ) => Effect.Effect<ProviderBalance, BankSyncProviderCallError>;
    readonly fetchTransactions: (
      accessToken: string,
      providerAccountId: string,
      options: FetchTransactionsOptions,
    ) => Effect.Effect<FetchTransactionsResult, BankSyncProviderCallError>;
  }
>()("BankSyncProvider") {}
