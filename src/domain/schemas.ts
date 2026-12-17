import { Schema } from "effect";

export const AccountType = Schema.Literals([
  "checking",
  "savings",
  "credit_card",
  "loan",
]);
export type AccountType = typeof AccountType.Type;

export const AccountSource = Schema.Literals(["manual", "teller"]);
export type AccountSource = typeof AccountSource.Type;

export const Cents = Schema.Int;
export type Cents = typeof Cents.Type;

export const IsoDate = Schema.String;
export type IsoDate = typeof IsoDate.Type;

export const Account = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: AccountType,
  source: AccountSource,
  balanceCents: Cents,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type Account = typeof Account.Type;

export const CreateAccountInput = Schema.Struct({
  name: Schema.String,
  type: AccountType,
  initialBalanceCents: Cents,
});
export type CreateAccountInput = typeof CreateAccountInput.Type;

export const UpdateAccountInput = Schema.Struct({
  name: Schema.optional(Schema.String),
  type: Schema.optional(AccountType),
  balanceCents: Schema.optional(Cents),
});
export type UpdateAccountInput = typeof UpdateAccountInput.Type;

export const TransactionKind = Schema.Literals([
  "spending",
  "income",
  "transfer",
]);
export type TransactionKind = typeof TransactionKind.Type;

export const Transaction = Schema.Struct({
  id: Schema.String,
  accountId: Schema.String,
  date: IsoDate,
  merchant: Schema.String,
  amountCents: Cents,
  categoryId: Schema.NullOr(Schema.String),
  categoryUserModified: Schema.Boolean,
  kind: TransactionKind,
  kindUserModified: Schema.Boolean,
  linkedTransferId: Schema.NullOr(Schema.String),
  transferCandidateId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
});
export type Transaction = typeof Transaction.Type;

export const CreateTransactionInput = Schema.Struct({
  date: IsoDate,
  merchant: Schema.String,
  amountCents: Cents,
});
export type CreateTransactionInput = typeof CreateTransactionInput.Type;

export const RecategorizeTransactionInput = Schema.Struct({
  categoryId: Schema.NullOr(Schema.String),
});
export type RecategorizeTransactionInput =
  typeof RecategorizeTransactionInput.Type;

export const TransactionFilters = Schema.Struct({
  month: Schema.optional(Schema.String),
  accountId: Schema.optional(Schema.String),
  categoryId: Schema.optional(Schema.String),
  uncategorized: Schema.optional(Schema.Boolean),
  search: Schema.optional(Schema.String),
});
export type TransactionFilters = typeof TransactionFilters.Type;

export const UpdateTransactionKindInput = Schema.Struct({
  kind: TransactionKind,
});
export type UpdateTransactionKindInput = typeof UpdateTransactionKindInput.Type;

export const ConfirmTransferInput = Schema.Struct({
  transactionId: Schema.String,
  counterpartId: Schema.String,
});
export type ConfirmTransferInput = typeof ConfirmTransferInput.Type;

export const TransferCandidate = Schema.Struct({
  transaction: Transaction,
  counterpart: Transaction,
});
export type TransferCandidate = typeof TransferCandidate.Type;

export const TransferPairResult = TransferCandidate;
export type TransferPairResult = TransferCandidate;

export const SpendingSummary = Schema.Struct({
  month: Schema.NullOr(Schema.String),
  spendingCents: Cents,
  incomeCents: Cents,
  transferCount: Schema.Int,
});
export type SpendingSummary = typeof SpendingSummary.Type;

export const Category = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  archivedAt: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type Category = typeof Category.Type;

export const CreateCategoryInput = Schema.Struct({
  name: Schema.String,
});
export type CreateCategoryInput = typeof CreateCategoryInput.Type;

export const UpdateCategoryInput = Schema.Struct({
  name: Schema.optional(Schema.String),
  archived: Schema.optional(Schema.Boolean),
});
export type UpdateCategoryInput = typeof UpdateCategoryInput.Type;

export const CategorizationRule = Schema.Struct({
  id: Schema.String,
  pattern: Schema.String,
  categoryId: Schema.String,
  priority: Schema.Int,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type CategorizationRule = typeof CategorizationRule.Type;

export const CreateRuleInput = Schema.Struct({
  pattern: Schema.String,
  categoryId: Schema.String,
});
export type CreateRuleInput = typeof CreateRuleInput.Type;

export const UpdateRuleInput = Schema.Struct({
  pattern: Schema.optional(Schema.String),
  categoryId: Schema.optional(Schema.String),
});
export type UpdateRuleInput = typeof UpdateRuleInput.Type;

export const ReorderRulesInput = Schema.Struct({
  ruleIds: Schema.Array(Schema.String),
});
export type ReorderRulesInput = typeof ReorderRulesInput.Type;

export const ApplyRulesResult = Schema.Struct({
  updatedCount: Schema.Int,
});
export type ApplyRulesResult = typeof ApplyRulesResult.Type;

export const ImportFormat = Schema.Literals(["csv", "ofx"]);
export type ImportFormat = typeof ImportFormat.Type;

export const CsvColumnMapping = Schema.Struct({
  dateColumn: Schema.String,
  merchantColumn: Schema.String,
  amountColumn: Schema.optional(Schema.String),
  debitColumn: Schema.optional(Schema.String),
  creditColumn: Schema.optional(Schema.String),
  idColumn: Schema.optional(Schema.String),
  invertSign: Schema.optional(Schema.Boolean),
});
export type CsvColumnMapping = typeof CsvColumnMapping.Type;

export const ImportCsvInput = Schema.Struct({
  content: Schema.String,
  mapping: CsvColumnMapping,
});
export type ImportCsvInput = typeof ImportCsvInput.Type;

export const ImportOfxInput = Schema.Struct({
  content: Schema.String,
});
export type ImportOfxInput = typeof ImportOfxInput.Type;

export const ImportRowError = Schema.Struct({
  rowNumber: Schema.Int,
  message: Schema.String,
});
export type ImportRowError = typeof ImportRowError.Type;

export const ImportResult = Schema.Struct({
  accountId: Schema.String,
  format: ImportFormat,
  addedCount: Schema.Int,
  skippedCount: Schema.Int,
  errorCount: Schema.Int,
  errors: Schema.Array(ImportRowError),
  addedTransactions: Schema.Array(Transaction),
});
export type ImportResult = typeof ImportResult.Type;

export const HealthResponse = Schema.Struct({
  status: Schema.Literal("ok"),
});
export type HealthResponse = typeof HealthResponse.Type;

export class AccountNotFoundError extends Schema.TaggedError<AccountNotFoundError>()(
  "AccountNotFoundError",
  { accountId: Schema.String },
) {}

export class CategoryNotFoundError extends Schema.TaggedError<CategoryNotFoundError>()(
  "CategoryNotFoundError",
  { categoryId: Schema.String },
) {}

export class RuleNotFoundError extends Schema.TaggedError<RuleNotFoundError>()(
  "RuleNotFoundError",
  { ruleId: Schema.String },
) {}

export class TransactionNotFoundError extends Schema.TaggedError<TransactionNotFoundError>()(
  "TransactionNotFoundError",
  { transactionId: Schema.String },
) {}

export class DuplicateCategoryError extends Schema.TaggedError<DuplicateCategoryError>()(
  "DuplicateCategoryError",
  { name: Schema.String },
) {}

export class InvalidTransferError extends Schema.TaggedError<InvalidTransferError>()(
  "InvalidTransferError",
  { message: Schema.String },
) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()(
  "ValidationError",
  { message: Schema.String },
) {}

export class UnauthorizedError extends Schema.TaggedError<UnauthorizedError>()(
  "UnauthorizedError",
  { message: Schema.String },
) {}

export const PasskeyCredentialInfo = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  createdAt: Schema.String,
  lastUsedAt: Schema.NullOr(Schema.String),
});
export type PasskeyCredentialInfo = typeof PasskeyCredentialInfo.Type;

export const AuthStatus = Schema.Struct({
  passkeyAuthEnabled: Schema.Boolean,
  authenticated: Schema.Boolean,
  hasPasskeys: Schema.Boolean,
  passkeys: Schema.Array(PasskeyCredentialInfo),
});
export type AuthStatus = typeof AuthStatus.Type;

export const RegistrationOptionsResponse = Schema.Struct({
  challengeId: Schema.String,
  options: Schema.Unknown,
});
export type RegistrationOptionsResponse = typeof RegistrationOptionsResponse.Type;

export const RegistrationVerifyInput = Schema.Struct({
  challengeId: Schema.String,
  name: Schema.optional(Schema.String),
  response: Schema.Unknown,
});
export type RegistrationVerifyInput = typeof RegistrationVerifyInput.Type;

export const AuthenticationOptionsResponse = Schema.Struct({
  challengeId: Schema.String,
  options: Schema.Unknown,
});
export type AuthenticationOptionsResponse =
  typeof AuthenticationOptionsResponse.Type;

export const AuthenticationVerifyInput = Schema.Struct({
  challengeId: Schema.String,
  response: Schema.Unknown,
});
export type AuthenticationVerifyInput = typeof AuthenticationVerifyInput.Type;

export const AuthActionResult = Schema.Struct({
  authenticated: Schema.Boolean,
});
export type AuthActionResult = typeof AuthActionResult.Type;

export const UpdateAuthSettingsInput = Schema.Struct({
  passkeyAuthEnabled: Schema.Boolean,
});
export type UpdateAuthSettingsInput = typeof UpdateAuthSettingsInput.Type;

export const BackupRunStatus = Schema.Literals(["ok", "error"]);
export type BackupRunStatus = typeof BackupRunStatus.Type;

export const BackupRun = Schema.Struct({
  id: Schema.String,
  filename: Schema.String,
  sizeBytes: Schema.Int,
  status: BackupRunStatus,
  errorMessage: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
});
export type BackupRun = typeof BackupRun.Type;

export const BackupStatus = Schema.Struct({
  backupDir: Schema.String,
  retentionCount: Schema.Int,
  lastBackup: Schema.NullOr(BackupRun),
  recentBackups: Schema.Array(BackupRun),
});
export type BackupStatus = typeof BackupStatus.Type;

export const BudgetTemplateCategoryInput = Schema.Struct({
  categoryId: Schema.String,
  limitCents: Cents,
  isBuffer: Schema.Boolean,
});
export type BudgetTemplateCategoryInput =
  typeof BudgetTemplateCategoryInput.Type;

export const UpdateBudgetTemplateInput = Schema.Struct({
  expectedIncomeCents: Cents,
  categories: Schema.Array(BudgetTemplateCategoryInput),
});
export type UpdateBudgetTemplateInput = typeof UpdateBudgetTemplateInput.Type;

export const BudgetTemplateCategory = Schema.Struct({
  categoryId: Schema.String,
  categoryName: Schema.String,
  archivedAt: Schema.NullOr(Schema.String),
  limitCents: Cents,
  isBuffer: Schema.Boolean,
});
export type BudgetTemplateCategory = typeof BudgetTemplateCategory.Type;

export const BudgetTemplate = Schema.Struct({
  expectedIncomeCents: Cents,
  categories: Schema.Array(BudgetTemplateCategory),
  updatedAt: Schema.NullOr(Schema.String),
});
export type BudgetTemplate = typeof BudgetTemplate.Type;

export const BudgetMonthCategoryOverrideInput = Schema.Struct({
  categoryId: Schema.String,
  limitCents: Schema.NullOr(Cents),
});
export type BudgetMonthCategoryOverrideInput =
  typeof BudgetMonthCategoryOverrideInput.Type;

export const UpdateBudgetMonthOverrideInput = Schema.Struct({
  expectedIncomeCents: Schema.optional(Schema.NullOr(Cents)),
  categoryOverrides: Schema.optional(
    Schema.Array(BudgetMonthCategoryOverrideInput),
  ),
});
export type UpdateBudgetMonthOverrideInput =
  typeof UpdateBudgetMonthOverrideInput.Type;

export const MonthlyBudgetCategory = Schema.Struct({
  categoryId: Schema.String,
  categoryName: Schema.String,
  archivedAt: Schema.NullOr(Schema.String),
  defaultLimitCents: Cents,
  overrideLimitCents: Schema.NullOr(Cents),
  effectiveLimitCents: Cents,
  isOverridden: Schema.Boolean,
  isBuffer: Schema.Boolean,
  actualSpentCents: Cents,
  remainingCents: Cents,
  overspentCents: Cents,
  effectiveHoldbackCents: Cents,
  transactionCount: Schema.Int,
});
export type MonthlyBudgetCategory = typeof MonthlyBudgetCategory.Type;

export const BudgetUnusualTransaction = Schema.Struct({
  id: Schema.String,
  date: IsoDate,
  merchant: Schema.String,
  amountCents: Cents,
  kind: TransactionKind,
});
export type BudgetUnusualTransaction = typeof BudgetUnusualTransaction.Type;

export const BudgetAnomalies = Schema.Struct({
  uncategorizedSpendingCents: Cents,
  uncategorizedTransactionCount: Schema.Int,
  incomeVarianceCents: Cents,
  positiveSpendingCount: Schema.Int,
  positiveSpendingCents: Cents,
  negativeIncomeCount: Schema.Int,
  negativeIncomeCents: Cents,
  unusualSignTransactions: Schema.Array(BudgetUnusualTransaction),
});
export type BudgetAnomalies = typeof BudgetAnomalies.Type;

export const MonthlyBudget = Schema.Struct({
  month: Schema.String,
  defaultExpectedIncomeCents: Cents,
  overrideExpectedIncomeCents: Schema.NullOr(Cents),
  effectiveExpectedIncomeCents: Cents,
  isExpectedIncomeOverridden: Schema.Boolean,
  actualIncomeCents: Cents,
  totalCategoryBudgetsCents: Cents,
  normalCategoryActualSpentCents: Cents,
  uncategorizedSpendingCents: Cents,
  bufferHoldbackCents: Cents,
  minimumDebtPaymentsCents: Cents,
  plannedSurplusCents: Cents,
  actualSurplusCents: Cents,
  surplusVarianceCents: Cents,
  transferCount: Schema.Int,
  categories: Schema.Array(MonthlyBudgetCategory),
  anomalies: BudgetAnomalies,
});
export type MonthlyBudget = typeof MonthlyBudget.Type;
