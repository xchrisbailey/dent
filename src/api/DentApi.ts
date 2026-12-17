import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema,
} from "effect/http-api";
import {
  Account,
  AccountNotFoundError,
  AccountSyncResult,
  ApplyRulesResult,
  AuthActionResult,
  AuthenticationOptionsResponse,
  AuthenticationVerifyInput,
  AuthStatus,
  BackupRun,
  BackupStatus,
  BankSyncConfigError,
  BankSyncProviderError,
  BudgetTemplate,
  CategorizationRule,
  Category,
  CategoryNotFoundError,
  Cents,
  ConfirmTransferInput,
  CreateAccountInput,
  CreateCategoryInput,
  CreateDebtInput,
  CreateRuleInput,
  CreateTransactionInput,
  Debt,
  DebtAccountAlreadyLinkedError,
  DebtDueDateItem,
  DebtDueDates,
  DebtNotFoundError,
  DebtProgress,
  DuplicateCategoryError,
  EnrollmentExpiredError,
  EnrollmentNotFoundError,
  EnrollTellerInput,
  EnrollTellerResult,
  HealthResponse,
  ImportCsvInput,
  ImportOfxInput,
  ImportResult,
  InvalidTransferError,
  MarkDebtPaidInput,
  MonthlyBudget,
  PasskeyCredentialInfo,
  PayoffPlan,
  PayoffStrategy,
  RecategorizeTransactionInput,
  RegistrationOptionsResponse,
  RegistrationVerifyInput,
  ReorderRulesInput,
  RuleNotFoundError,
  SpendingSummary,
  SyncRunResult,
  SyncStatus,
  Transaction,
  TransactionFilters,
  TransactionNotFoundError,
  TransferCandidate,
  TransferPairResult,
  UnauthorizedError,
  UpdateAccountInput,
  UpdateAuthSettingsInput,
  UpdateBudgetMonthOverrideInput,
  UpdateBudgetTemplateInput,
  UpdateCategoryInput,
  UpdateDebtInput,
  UpdateRuleInput,
  UpdateTransactionKindInput,
  ValidationError,
} from "../domain/schemas.ts";

export const SystemGroup = HttpApiGroup.make("system").add(
  HttpApiEndpoint.get("health", "/health", {
    success: HealthResponse,
  }),
);

const ApiAccountNotFoundError = AccountNotFoundError.pipe(
  HttpApiSchema.status(404),
);
const ApiCategoryNotFoundError = CategoryNotFoundError.pipe(
  HttpApiSchema.status(404),
);
const ApiRuleNotFoundError = RuleNotFoundError.pipe(HttpApiSchema.status(404));
const ApiTransactionNotFoundError = TransactionNotFoundError.pipe(
  HttpApiSchema.status(404),
);
const ApiDuplicateCategoryError = DuplicateCategoryError.pipe(
  HttpApiSchema.status(409),
);
const ApiInvalidTransferError = InvalidTransferError.pipe(
  HttpApiSchema.status(400),
);
const ApiValidationError = ValidationError.pipe(HttpApiSchema.status(400));
const ApiUnauthorizedError = UnauthorizedError.pipe(HttpApiSchema.status(401));
const ApiDebtNotFoundError = DebtNotFoundError.pipe(HttpApiSchema.status(404));
const ApiDebtAccountAlreadyLinkedError = DebtAccountAlreadyLinkedError.pipe(
  HttpApiSchema.status(409),
);
const ApiEnrollmentNotFoundError = EnrollmentNotFoundError.pipe(
  HttpApiSchema.status(404),
);
const ApiEnrollmentExpiredError = EnrollmentExpiredError.pipe(
  HttpApiSchema.status(401),
);
const ApiBankSyncProviderError = BankSyncProviderError.pipe(
  HttpApiSchema.status(502),
);
const ApiBankSyncConfigError = BankSyncConfigError.pipe(
  HttpApiSchema.status(503),
);

export const AccountsGroup = HttpApiGroup.make("accounts")
  .add(
    HttpApiEndpoint.get("list", "/accounts", {
      success: Schema.Array(Account),
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/accounts", {
      payload: CreateAccountInput,
      success: Account.pipe(HttpApiSchema.status(201)),
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.get("get", "/accounts/:id", {
      params: { id: Schema.String },
      success: Account,
      error: ApiAccountNotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.patch("update", "/accounts/:id", {
      params: { id: Schema.String },
      payload: UpdateAccountInput,
      success: Account,
      error: [ApiAccountNotFoundError, ApiValidationError],
    }),
  );

export const CategoriesGroup = HttpApiGroup.make("categories")
  .add(
    HttpApiEndpoint.get("list", "/categories", {
      query: {
        includeArchived: Schema.optional(Schema.Boolean),
      },
      success: Schema.Array(Category),
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/categories", {
      payload: CreateCategoryInput,
      success: Category.pipe(HttpApiSchema.status(201)),
      error: [ApiDuplicateCategoryError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.patch("update", "/categories/:id", {
      params: { id: Schema.String },
      payload: UpdateCategoryInput,
      success: Category,
      error: [
        ApiCategoryNotFoundError,
        ApiDuplicateCategoryError,
        ApiValidationError,
      ],
    }),
  );

export const RulesGroup = HttpApiGroup.make("rules")
  .add(
    HttpApiEndpoint.get("list", "/rules", {
      success: Schema.Array(CategorizationRule),
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/rules", {
      payload: CreateRuleInput,
      success: CategorizationRule.pipe(HttpApiSchema.status(201)),
      error: [ApiCategoryNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.put("reorder", "/rules/reorder", {
      payload: ReorderRulesInput,
      success: Schema.Array(CategorizationRule),
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.post("apply", "/rules/apply", {
      success: ApplyRulesResult,
    }),
  )
  .add(
    HttpApiEndpoint.patch("update", "/rules/:id", {
      params: { id: Schema.String },
      payload: UpdateRuleInput,
      success: CategorizationRule,
      error: [ApiRuleNotFoundError, ApiCategoryNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.delete("remove", "/rules/:id", {
      params: { id: Schema.String },
      success: HttpApiSchema.NoContent,
      error: ApiRuleNotFoundError,
    }),
  );

export const TransactionsGroup = HttpApiGroup.make("transactions")
  .add(
    HttpApiEndpoint.get("listAll", "/transactions", {
      query: TransactionFilters.fields,
      success: Schema.Array(Transaction),
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.get("summary", "/transactions/summary", {
      query: { month: Schema.optional(Schema.String) },
      success: SpendingSummary,
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.get("listByAccount", "/accounts/:id/transactions", {
      params: { id: Schema.String },
      success: Schema.Array(Transaction),
      error: ApiAccountNotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/accounts/:id/transactions", {
      params: { id: Schema.String },
      payload: CreateTransactionInput,
      success: Transaction.pipe(HttpApiSchema.status(201)),
      error: [ApiAccountNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.patch("recategorize", "/transactions/:id/category", {
      params: { id: Schema.String },
      payload: RecategorizeTransactionInput,
      success: Transaction,
      error: [
        ApiTransactionNotFoundError,
        ApiCategoryNotFoundError,
        ApiValidationError,
      ],
    }),
  )
  .add(
    HttpApiEndpoint.patch("updateKind", "/transactions/:id/kind", {
      params: { id: Schema.String },
      payload: UpdateTransactionKindInput,
      success: Transaction,
      error: ApiTransactionNotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.post("unlinkTransfer", "/transactions/:id/unlink-transfer", {
      params: { id: Schema.String },
      success: TransferPairResult,
      error: [ApiTransactionNotFoundError, ApiInvalidTransferError],
    }),
  );

export const TransfersGroup = HttpApiGroup.make("transfers")
  .add(
    HttpApiEndpoint.get("listCandidates", "/transfers/candidates", {
      success: Schema.Array(TransferCandidate),
    }),
  )
  .add(
    HttpApiEndpoint.post("confirm", "/transfers/confirm", {
      payload: ConfirmTransferInput,
      success: TransferPairResult,
      error: [ApiTransactionNotFoundError, ApiInvalidTransferError],
    }),
  )
  .add(
    HttpApiEndpoint.post("detect", "/transfers/detect", {
      success: Schema.Array(TransferCandidate),
    }),
  );

export const AuthGroup = HttpApiGroup.make("auth")
  .add(
    HttpApiEndpoint.get("status", "/auth/status", {
      success: AuthStatus,
    }),
  )
  .add(
    HttpApiEndpoint.post("registerOptions", "/auth/register/options", {
      success: RegistrationOptionsResponse,
      error: [ApiUnauthorizedError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.post("registerVerify", "/auth/register/verify", {
      payload: RegistrationVerifyInput,
      success: PasskeyCredentialInfo.pipe(HttpApiSchema.status(201)),
      error: [ApiUnauthorizedError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.post("loginOptions", "/auth/login/options", {
      success: AuthenticationOptionsResponse,
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.post("loginVerify", "/auth/login/verify", {
      payload: AuthenticationVerifyInput,
      success: AuthActionResult,
      error: [ApiUnauthorizedError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.post("logout", "/auth/logout", {
      success: AuthActionResult,
    }),
  );

export const SettingsGroup = HttpApiGroup.make("settings").add(
  HttpApiEndpoint.patch("updateAuth", "/settings/auth", {
    payload: UpdateAuthSettingsInput,
    success: AuthStatus,
    error: [ApiUnauthorizedError, ApiValidationError],
  }),
);

export const BackupsGroup = HttpApiGroup.make("backups")
  .add(
    HttpApiEndpoint.get("status", "/backups/status", {
      success: BackupStatus,
    }),
  )
  .add(
    HttpApiEndpoint.post("run", "/backups/run", {
      success: BackupRun,
    }),
  );

export const ImportsGroup = HttpApiGroup.make("imports")
  .add(
    HttpApiEndpoint.post("importCsv", "/accounts/:accountId/import/csv", {
      params: { accountId: Schema.String },
      payload: ImportCsvInput,
      success: ImportResult,
      error: [ApiAccountNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.post("importOfx", "/accounts/:accountId/import/ofx", {
      params: { accountId: Schema.String },
      payload: ImportOfxInput,
      success: ImportResult,
      error: [ApiAccountNotFoundError, ApiValidationError],
    }),
  );

export const BudgetsGroup = HttpApiGroup.make("budgets")
  .add(
    HttpApiEndpoint.get("getTemplate", "/budget/template", {
      success: BudgetTemplate,
    }),
  )
  .add(
    HttpApiEndpoint.put("updateTemplate", "/budget/template", {
      payload: UpdateBudgetTemplateInput,
      success: BudgetTemplate,
      error: [ApiCategoryNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.get("getMonthly", "/budget/monthly", {
      query: { month: Schema.optional(Schema.String) },
      success: MonthlyBudget,
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.put("updateOverride", "/budget/monthly/:month/override", {
      params: { month: Schema.String },
      payload: UpdateBudgetMonthOverrideInput,
      success: MonthlyBudget,
      error: [ApiCategoryNotFoundError, ApiValidationError],
    }),
  );

export const DebtsGroup = HttpApiGroup.make("debts")
  .add(
    HttpApiEndpoint.get("list", "/debts", {
      success: Schema.Array(Debt),
    }),
  )
  .add(
    HttpApiEndpoint.get("progress", "/debts/progress", {
      success: DebtProgress,
    }),
  )
  .add(
    HttpApiEndpoint.get("dueDates", "/debts/due-dates", {
      query: { month: Schema.optional(Schema.String) },
      success: DebtDueDates,
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/debts", {
      payload: CreateDebtInput,
      success: Debt.pipe(HttpApiSchema.status(201)),
      error: [
        ApiAccountNotFoundError,
        ApiDebtAccountAlreadyLinkedError,
        ApiValidationError,
      ],
    }),
  )
  .add(
    HttpApiEndpoint.patch("update", "/debts/:id", {
      params: { id: Schema.String },
      payload: UpdateDebtInput,
      success: Debt,
      error: [
        ApiDebtNotFoundError,
        ApiAccountNotFoundError,
        ApiDebtAccountAlreadyLinkedError,
        ApiValidationError,
      ],
    }),
  )
  .add(
    HttpApiEndpoint.post("archive", "/debts/:id/archive", {
      params: { id: Schema.String },
      success: Debt,
      error: [ApiDebtNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.post("markPaid", "/debts/:id/mark-paid", {
      params: { id: Schema.String },
      query: { month: Schema.optional(Schema.String) },
      payload: [MarkDebtPaidInput, Schema.Null],
      success: DebtDueDateItem,
      error: [ApiDebtNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.delete("unmarkPaid", "/debts/:id/mark-paid", {
      params: { id: Schema.String },
      query: { month: Schema.optional(Schema.String) },
      payload: [MarkDebtPaidInput, Schema.Null],
      success: DebtDueDateItem,
      error: [ApiDebtNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.get("payoffPlan", "/payoff/plan", {
      query: {
        strategy: Schema.optional(PayoffStrategy),
        windfallCents: Schema.optional(Cents),
        month: Schema.optional(Schema.String),
        monthlySurplusCents: Schema.optional(Cents),
      },
      success: PayoffPlan,
      error: ApiValidationError,
    }),
  );

export const SyncGroup = HttpApiGroup.make("sync")
  .add(
    HttpApiEndpoint.get("status", "/sync/status", {
      success: SyncStatus,
    }),
  )
  .add(
    HttpApiEndpoint.post("enrollTeller", "/sync/enrollments/teller", {
      payload: EnrollTellerInput,
      success: EnrollTellerResult.pipe(HttpApiSchema.status(201)),
      error: [
        ApiAccountNotFoundError,
        ApiEnrollmentNotFoundError,
        ApiEnrollmentExpiredError,
        ApiBankSyncProviderError,
        ApiBankSyncConfigError,
        ApiValidationError,
      ],
    }),
  )
  .add(
    HttpApiEndpoint.post("runAll", "/sync/run", {
      success: SyncRunResult,
    }),
  )
  .add(
    HttpApiEndpoint.post("syncAccount", "/accounts/:accountId/sync", {
      params: { accountId: Schema.String },
      success: AccountSyncResult,
      error: [
        ApiAccountNotFoundError,
        ApiEnrollmentExpiredError,
        ApiBankSyncProviderError,
        ApiBankSyncConfigError,
        ApiValidationError,
      ],
    }),
  );

export const DentApi = HttpApi.make("DentApi")
  .add(
    SystemGroup,
    AccountsGroup,
    CategoriesGroup,
    RulesGroup,
    TransactionsGroup,
    TransfersGroup,
    AuthGroup,
    SettingsGroup,
    BackupsGroup,
    ImportsGroup,
    BudgetsGroup,
    DebtsGroup,
    SyncGroup,
  )
  .prefix("/api");
