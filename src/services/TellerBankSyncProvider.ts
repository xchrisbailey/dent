import { Effect, Layer } from "effect";
import { parseUsdToCents } from "../domain/money.ts";
import {
  type AccountType,
  BankSyncConfigError,
  BankSyncProviderError,
  EnrollmentExpiredError,
} from "../domain/schemas.ts";
import {
  BankSyncProvider,
  type FetchTransactionsOptions,
  type FetchTransactionsResult,
  type ProviderAccount,
  type ProviderBalance,
  type ProviderTransaction,
} from "./BankSyncProvider.ts";
import { loadMtlsCredentials, type MtlsCredentials } from "./SecretCrypto.ts";
import { AppConfig } from "./SettingsService.ts";

export interface TellerProviderOptions {
  readonly baseUrl?: string;
  readonly certPath?: string;
  readonly keyPath?: string;
  readonly pageSize?: number;
}

interface TellerAccountJson {
  readonly id?: string;
  readonly name?: string;
  readonly type?: string;
  readonly subtype?: string;
  readonly status?: string;
  readonly currency?: string;
  readonly institution?: { readonly id?: string; readonly name?: string };
}

interface TellerBalancesJson {
  readonly account_id?: string;
  readonly ledger?: string | null;
  readonly available?: string | null;
}

interface TellerTransactionJson {
  readonly id?: string;
  readonly account_id?: string;
  readonly date?: string;
  readonly description?: string;
  readonly details?: {
    readonly counterparty?: {
      readonly name?: string | null;
    } | null;
  } | null;
  readonly amount?: string;
  readonly status?: string;
}

interface TellerErrorJson {
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

const DEFAULT_TELLER_API_URL = "https://api.teller.io";
const DEFAULT_PAGE_SIZE = 500;
const MAX_PAGINATION_PAGES = 50;

function mapTellerAccountType(
  type: string | undefined,
  subtype: string | undefined,
): AccountType {
  const normType = (type ?? "").toLowerCase();
  const normSub = (subtype ?? "").toLowerCase();
  if (normType === "credit" || normSub === "credit_card") {
    return "credit_card";
  }
  if (normType === "loan" || normSub.includes("loan")) {
    return "loan";
  }
  if (
    normSub === "savings" ||
    normSub === "money_market" ||
    normSub === "certificate_of_deposit"
  ) {
    return "savings";
  }
  return "checking";
}

function parseTellerCents(
  raw: string | null | undefined,
  label: string,
): Effect.Effect<number, BankSyncProviderError> {
  if (!raw || raw.trim().length === 0) {
    return Effect.fail(
      new BankSyncProviderError({
        message: `Teller response missing ${label} amount`,
      }),
    );
  }
  const cents = parseUsdToCents(raw);
  if (cents === null) {
    return Effect.fail(
      new BankSyncProviderError({
        message: `Teller returned invalid USD amount for ${label}: ${raw}`,
      }),
    );
  }
  return Effect.succeed(cents);
}

function isLiabilityType(type: AccountType): boolean {
  return type === "credit_card" || type === "loan";
}

function mapTellerHttpError(
  status: number,
  bodyText: string,
): EnrollmentExpiredError | BankSyncProviderError {
  let code = "";
  let message = `Teller API returned HTTP ${status}`;
  try {
    const parsed = JSON.parse(bodyText) as TellerErrorJson;
    if (parsed.error?.code) {
      code = parsed.error.code;
    }
    if (parsed.error?.message) {
      message = parsed.error.message;
    }
  } catch {
    if (bodyText.trim().length > 0) {
      message = bodyText.trim().slice(0, 240);
    }
  }

  const lowerCode = code.toLowerCase();
  if (
    status === 401 ||
    status === 403 ||
    status === 410 ||
    lowerCode === "disconnected" ||
    lowerCode.startsWith("enrollment.disconnected") ||
    lowerCode === "unauthorized" ||
    lowerCode === "invalid_token"
  ) {
    return new EnrollmentExpiredError({
      message: message || "Teller enrollment disconnected; re-link required",
    });
  }

  return new BankSyncProviderError({
    message,
    statusCode: status,
  });
}

function makeTellerService(options: TellerProviderOptions) {
  const baseUrl = (options.baseUrl ?? DEFAULT_TELLER_API_URL).replace(
    /\/+$/,
    "",
  );
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const accountTypeCache = new Map<string, AccountType>();

  const resolveMtls = (): Effect.Effect<
    MtlsCredentials | null,
    BankSyncConfigError
  > => {
    const hasCert = Boolean(options.certPath?.trim());
    const hasKey = Boolean(options.keyPath?.trim());
    if (baseUrl.startsWith("https://") || hasCert || hasKey) {
      return loadMtlsCredentials(options.certPath, options.keyPath);
    }
    return Effect.succeed(null);
  };

  const requestJson = <T>(
    accessToken: string,
    path: string,
  ): Effect.Effect<
    T,
    EnrollmentExpiredError | BankSyncProviderError | BankSyncConfigError
  > =>
    Effect.gen(function* () {
      if (accessToken.trim().length === 0) {
        return yield* new EnrollmentExpiredError({
          message: "Missing Teller access token; re-link required",
        });
      }
      const mtls = yield* resolveMtls();
      const auth = Buffer.from(`${accessToken}:`, "utf8").toString("base64");
      const url = `${baseUrl}${path}`;

      const response = yield* Effect.tryPromise({
        try: () =>
          fetch(url, {
            method: "GET",
            headers: {
              accept: "application/json",
              authorization: `Basic ${auth}`,
            },
            ...(mtls ? { tls: { cert: mtls.cert, key: mtls.key } } : {}),
          }),
        catch: (err) =>
          new BankSyncProviderError({
            message:
              err instanceof Error
                ? `Teller request failed: ${err.message}`
                : `Teller request failed: ${String(err)}`,
          }),
      });

      const text = yield* Effect.tryPromise({
        try: () => response.text(),
        catch: (err) =>
          new BankSyncProviderError({
            message:
              err instanceof Error
                ? `Failed reading Teller response: ${err.message}`
                : String(err),
          }),
      });

      if (!response.ok) {
        return yield* mapTellerHttpError(response.status, text);
      }

      return yield* Effect.try({
        try: () => JSON.parse(text) as T,
        catch: () =>
          new BankSyncProviderError({
            message: `Invalid JSON response from Teller (${path})`,
            statusCode: response.status,
          }),
      });
    });

  const listAccounts = (accessToken: string) =>
    Effect.gen(function* () {
      const raw = yield* requestJson<ReadonlyArray<TellerAccountJson>>(
        accessToken,
        "/accounts",
      );
      const mapped: ProviderAccount[] = [];
      for (const item of raw) {
        if (!item.id) continue;
        const type = mapTellerAccountType(item.type, item.subtype);
        accountTypeCache.set(item.id, type);
        mapped.push({
          providerAccountId: item.id,
          name: (item.name ?? "Synced Account").trim() || "Synced Account",
          type,
          institutionName:
            (item.institution?.name ?? "Connected Bank").trim() ||
            "Connected Bank",
          balanceCents: 0,
          currency: (item.currency ?? "USD").toUpperCase(),
          status: item.status === "closed" ? "closed" : "open",
        });
      }
      return mapped;
    });

  const resolveAccountType = (
    accessToken: string,
    providerAccountId: string,
  ): Effect.Effect<
    AccountType,
    EnrollmentExpiredError | BankSyncProviderError | BankSyncConfigError
  > =>
    Effect.gen(function* () {
      const cached = accountTypeCache.get(providerAccountId);
      if (cached) return cached;
      const raw = yield* requestJson<TellerAccountJson>(
        accessToken,
        `/accounts/${encodeURIComponent(providerAccountId)}`,
      );
      const type = mapTellerAccountType(raw.type, raw.subtype);
      accountTypeCache.set(providerAccountId, type);
      return type;
    });

  const fetchBalance = (accessToken: string, providerAccountId: string) =>
    Effect.gen(function* () {
      const accountType = yield* resolveAccountType(
        accessToken,
        providerAccountId,
      );
      const raw = yield* requestJson<TellerBalancesJson>(
        accessToken,
        `/accounts/${encodeURIComponent(providerAccountId)}/balances`,
      );
      const rawAmount = raw.ledger ?? raw.available;
      const parsedCents = yield* parseTellerCents(rawAmount, "balance");
      const balanceCents = isLiabilityType(accountType)
        ? parsedCents === 0
          ? 0
          : -parsedCents
        : parsedCents;
      return {
        providerAccountId,
        balanceCents,
        asOf: null,
      } satisfies ProviderBalance;
    });

  const fetchTransactions = (
    accessToken: string,
    providerAccountId: string,
    options: FetchTransactionsOptions,
  ) =>
    Effect.gen(function* () {
      const collected: ProviderTransaction[] = [];
      const seenIds = new Set<string>();
      let fromId = options.cursor ?? undefined;

      for (let page = 0; page < MAX_PAGINATION_PAGES; page++) {
        const params = new URLSearchParams();
        params.set("count", String(pageSize));
        if (options.fromDate) {
          params.set("start_date", options.fromDate);
        }
        if (fromId) {
          params.set("from_id", fromId);
        }
        const rawPage = yield* requestJson<
          ReadonlyArray<TellerTransactionJson>
        >(
          accessToken,
          `/accounts/${encodeURIComponent(providerAccountId)}/transactions?${params.toString()}`,
        );

        if (rawPage.length === 0) {
          break;
        }

        let newInPage = 0;
        for (const item of rawPage) {
          if (!item.id || seenIds.has(item.id)) continue;
          seenIds.add(item.id);
          newInPage += 1;
          const amountCents = yield* parseTellerCents(
            item.amount,
            `transaction ${item.id}`,
          );
          const merchant = (
            item.details?.counterparty?.name?.trim() ||
            item.description?.trim() ||
            "Unknown Merchant"
          );
          collected.push({
            providerTxId: item.id,
            providerAccountId,
            date: (item.date ?? "").slice(0, 10),
            merchant,
            amountCents,
            pending: item.status === "pending",
          });
        }

        if (rawPage.length < pageSize || newInPage === 0) {
          break;
        }
        fromId = rawPage[rawPage.length - 1]!.id;
        if (!fromId) break;
      }

      const nextCursor =
        collected.find((tx) => !tx.pending)?.providerTxId ??
        collected[0]?.providerTxId ??
        null;

      return {
        transactions: collected,
        nextCursor,
        hasMore: false,
      } satisfies FetchTransactionsResult;
    });

  return BankSyncProvider.of({
    providerName: "teller",
    listAccounts,
    fetchBalance,
    fetchTransactions,
  });
}

export function makeTellerBankSyncProviderLayer(
  options: TellerProviderOptions,
) {
  return Layer.sync(BankSyncProvider, () => makeTellerService(options));
}

export const TellerBankSyncProviderLive = Layer.effect(
  BankSyncProvider,
  Effect.gen(function* () {
    const config = yield* AppConfig;
    return makeTellerService({
      baseUrl: config.tellerApiUrl,
      certPath: config.tellerCertPath,
      keyPath: config.tellerKeyPath,
    });
  }),
);
