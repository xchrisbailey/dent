import { Context, Effect, Layer } from "effect";
import type {
  Account,
  AccountSyncResult,
  ApplyRulesResult,
  AuthActionResult,
  AuthenticationOptionsResponse,
  AuthenticationVerifyInput,
  AuthStatus,
  BackupRun,
  BackupStatus,
  BudgetTemplate,
  CategorizationRule,
  Category,
  ConfirmTransferInput,
  CreateAccountInput,
  CreateCategoryInput,
  CreateDebtInput,
  CreateRuleInput,
  CreateTransactionInput,
  Debt,
  DebtDueDateItem,
  DebtDueDates,
  DebtProgress,
  EnrollTellerInput,
  EnrollTellerResult,
  ImportCsvInput,
  ImportOfxInput,
  ImportResult,
  MonthlyBudget,
  PasskeyCredentialInfo,
  PayoffPlan,
  PayoffStrategy,
  RecategorizeTransactionInput,
  RegistrationOptionsResponse,
  RegistrationVerifyInput,
  ReorderRulesInput,
  SpendingSummary,
  SyncRunResult,
  SyncStatus,
  Transaction,
  TransactionFilters,
  TransactionKind,
  TransferCandidate,
  TransferPairResult,
  UpdateAccountInput,
  UpdateAuthSettingsInput,
  UpdateBudgetMonthOverrideInput,
  UpdateBudgetTemplateInput,
  UpdateCategoryInput,
  UpdateDebtInput,
  UpdateRuleInput,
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
  readonly listAllTransactions: (
    filters?: TransactionFilters,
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
  readonly recategorizeTransaction: (
    id: string,
    input: RecategorizeTransactionInput,
  ) => Effect.Effect<Transaction, Error>;
  readonly listCategories: (
    includeArchived?: boolean,
  ) => Effect.Effect<ReadonlyArray<Category>, Error>;
  readonly createCategory: (
    input: CreateCategoryInput,
  ) => Effect.Effect<Category, Error>;
  readonly updateCategory: (
    id: string,
    input: UpdateCategoryInput,
  ) => Effect.Effect<Category, Error>;
  readonly listRules: () => Effect.Effect<
    ReadonlyArray<CategorizationRule>,
    Error
  >;
  readonly createRule: (
    input: CreateRuleInput,
  ) => Effect.Effect<CategorizationRule, Error>;
  readonly updateRule: (
    id: string,
    input: UpdateRuleInput,
  ) => Effect.Effect<CategorizationRule, Error>;
  readonly reorderRules: (
    input: ReorderRulesInput,
  ) => Effect.Effect<ReadonlyArray<CategorizationRule>, Error>;
  readonly deleteRule: (id: string) => Effect.Effect<void, Error>;
  readonly applyRules: () => Effect.Effect<ApplyRulesResult, Error>;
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
  readonly importCsv: (
    accountId: string,
    input: ImportCsvInput,
  ) => Effect.Effect<ImportResult, Error>;
  readonly importOfx: (
    accountId: string,
    input: ImportOfxInput,
  ) => Effect.Effect<ImportResult, Error>;
  readonly getBudgetTemplate: () => Effect.Effect<BudgetTemplate, Error>;
  readonly updateBudgetTemplate: (
    input: UpdateBudgetTemplateInput,
  ) => Effect.Effect<BudgetTemplate, Error>;
  readonly getMonthlyBudget: (
    month?: string,
  ) => Effect.Effect<MonthlyBudget, Error>;
  readonly updateBudgetMonthOverride: (
    month: string,
    input: UpdateBudgetMonthOverrideInput,
  ) => Effect.Effect<MonthlyBudget, Error>;
  readonly listDebts: () => Effect.Effect<ReadonlyArray<Debt>, Error>;
  readonly createDebt: (input: CreateDebtInput) => Effect.Effect<Debt, Error>;
  readonly updateDebt: (
    id: string,
    input: UpdateDebtInput,
  ) => Effect.Effect<Debt, Error>;
  readonly getPayoffPlan: (query?: {
    readonly strategy?: PayoffStrategy;
    readonly windfallCents?: number;
    readonly month?: string;
    readonly monthlySurplusCents?: number;
  }) => Effect.Effect<PayoffPlan, Error>;
  readonly getDebtProgress: () => Effect.Effect<DebtProgress, Error>;
  readonly getDebtDueDates: (
    month?: string,
  ) => Effect.Effect<DebtDueDates, Error>;
  readonly archiveDebt: (id: string) => Effect.Effect<Debt, Error>;
  readonly markDebtPaid: (
    id: string,
    month?: string,
  ) => Effect.Effect<DebtDueDateItem, Error>;
  readonly unmarkDebtPaid: (
    id: string,
    month?: string,
  ) => Effect.Effect<DebtDueDateItem, Error>;
  readonly getSyncStatus: () => Effect.Effect<SyncStatus, Error>;
  readonly enrollTeller: (
    input: EnrollTellerInput,
  ) => Effect.Effect<EnrollTellerResult, Error>;
  readonly runSyncAll: () => Effect.Effect<SyncRunResult, Error>;
  readonly syncAccount: (
    accountId: string,
  ) => Effect.Effect<AccountSyncResult, Error>;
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

function buildTransactionsUrl(filters?: TransactionFilters): string {
  if (!filters) return "/api/transactions";
  const params = new URLSearchParams();
  if (filters.month && filters.month.trim().length > 0) {
    params.set("month", filters.month.trim());
  }
  if (filters.accountId && filters.accountId.trim().length > 0) {
    params.set("accountId", filters.accountId.trim());
  }
  if (filters.uncategorized) {
    params.set("uncategorized", "true");
  } else if (filters.categoryId && filters.categoryId.trim().length > 0) {
    params.set("categoryId", filters.categoryId.trim());
  }
  if (filters.search && filters.search.trim().length > 0) {
    params.set("search", filters.search.trim());
  }
  const qs = params.toString();
  return qs.length > 0 ? `/api/transactions?${qs}` : "/api/transactions";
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
    listAllTransactions: (filters) =>
      requestJson<ReadonlyArray<Transaction>>(buildTransactionsUrl(filters)),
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
    recategorizeTransaction: (id, input) =>
      requestJson<Transaction>(
        `/api/transactions/${encodeURIComponent(id)}/category`,
        {
          method: "PATCH",
          body: JSON.stringify(input),
        },
      ),
    listCategories: (includeArchived) =>
      requestJson<ReadonlyArray<Category>>(
        includeArchived
          ? "/api/categories?includeArchived=true"
          : "/api/categories",
      ),
    createCategory: (input) =>
      requestJson<Category>("/api/categories", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    updateCategory: (id, input) =>
      requestJson<Category>(`/api/categories/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    listRules: () =>
      requestJson<ReadonlyArray<CategorizationRule>>("/api/rules"),
    createRule: (input) =>
      requestJson<CategorizationRule>("/api/rules", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    updateRule: (id, input) =>
      requestJson<CategorizationRule>(
        `/api/rules/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(input),
        },
      ),
    reorderRules: (input) =>
      requestJson<ReadonlyArray<CategorizationRule>>("/api/rules/reorder", {
        method: "PUT",
        body: JSON.stringify(input),
      }),
    deleteRule: (id) =>
      requestJson<null>(`/api/rules/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }).pipe(Effect.asVoid),
    applyRules: () =>
      requestJson<ApplyRulesResult>("/api/rules/apply", {
        method: "POST",
      }),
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
    importCsv: (accountId, input) =>
      requestJson<ImportResult>(
        `/api/accounts/${encodeURIComponent(accountId)}/import/csv`,
        {
          method: "POST",
          body: JSON.stringify(input),
        },
      ),
    importOfx: (accountId, input) =>
      requestJson<ImportResult>(
        `/api/accounts/${encodeURIComponent(accountId)}/import/ofx`,
        {
          method: "POST",
          body: JSON.stringify(input),
        },
      ),
    getBudgetTemplate: () => requestJson<BudgetTemplate>("/api/budget/template"),
    updateBudgetTemplate: (input) =>
      requestJson<BudgetTemplate>("/api/budget/template", {
        method: "PUT",
        body: JSON.stringify(input),
      }),
    getMonthlyBudget: (month) => {
      const qs =
        month && month.trim().length > 0
          ? `?month=${encodeURIComponent(month.trim())}`
          : "";
      return requestJson<MonthlyBudget>(`/api/budget/monthly${qs}`);
    },
    updateBudgetMonthOverride: (month, input) =>
      requestJson<MonthlyBudget>(
        `/api/budget/monthly/${encodeURIComponent(month)}/override`,
        {
          method: "PUT",
          body: JSON.stringify(input),
        },
      ),
    listDebts: () => requestJson<ReadonlyArray<Debt>>("/api/debts"),
    createDebt: (input) =>
      requestJson<Debt>("/api/debts", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    updateDebt: (id, input) =>
      requestJson<Debt>(`/api/debts/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    getPayoffPlan: (query) => {
      const params = new URLSearchParams();
      if (query?.strategy) params.set("strategy", query.strategy);
      if (query?.windfallCents !== undefined) {
        params.set("windfallCents", String(query.windfallCents));
      }
      if (query?.month && query.month.trim().length > 0) {
        params.set("month", query.month.trim());
      }
      if (query?.monthlySurplusCents !== undefined) {
        params.set("monthlySurplusCents", String(query.monthlySurplusCents));
      }
      const qs = params.toString();
      return requestJson<PayoffPlan>(
        qs.length > 0 ? `/api/payoff/plan?${qs}` : "/api/payoff/plan",
      );
    },
    getDebtProgress: () => requestJson<DebtProgress>("/api/debts/progress"),
    getDebtDueDates: (month) => {
      const qs =
        month && month.trim().length > 0
          ? `?month=${encodeURIComponent(month.trim())}`
          : "";
      return requestJson<DebtDueDates>(`/api/debts/due-dates${qs}`);
    },
    archiveDebt: (id) =>
      requestJson<Debt>(`/api/debts/${encodeURIComponent(id)}/archive`, {
        method: "POST",
      }),
    markDebtPaid: (id, month) =>
      requestJson<DebtDueDateItem>(
        `/api/debts/${encodeURIComponent(id)}/mark-paid`,
        {
          method: "POST",
          body: JSON.stringify(month ? { month } : {}),
        },
      ),
    unmarkDebtPaid: (id, month) => {
      const qs =
        month && month.trim().length > 0
          ? `?month=${encodeURIComponent(month.trim())}`
          : "";
      return requestJson<DebtDueDateItem>(
        `/api/debts/${encodeURIComponent(id)}/mark-paid${qs}`,
        { method: "DELETE" },
      );
    },
    getSyncStatus: () => requestJson<SyncStatus>("/api/sync/status"),
    enrollTeller: (input) =>
      requestJson<EnrollTellerResult>("/api/sync/enrollments/teller", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    runSyncAll: () =>
      requestJson<SyncRunResult>("/api/sync/run", {
        method: "POST",
      }),
    syncAccount: (accountId) =>
      requestJson<AccountSyncResult>(
        `/api/accounts/${encodeURIComponent(accountId)}/sync`,
        { method: "POST" },
      ),
  });
}
