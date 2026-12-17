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
  pending: Schema.optional(Schema.Boolean),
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

export class DebtNotFoundError extends Schema.TaggedError<DebtNotFoundError>()(
  "DebtNotFoundError",
  { debtId: Schema.String, message: Schema.String },
) {}

export class DebtAccountAlreadyLinkedError extends Schema.TaggedError<DebtAccountAlreadyLinkedError>()(
  "DebtAccountAlreadyLinkedError",
  { accountId: Schema.String, message: Schema.String },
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

export const DebtStatus = Schema.Literals(["active", "paid_off"]);
export type DebtStatus = typeof DebtStatus.Type;

export const PayoffStrategy = Schema.Literals(["avalanche", "snowball"]);
export type PayoffStrategy = typeof PayoffStrategy.Type;

export const Debt = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  accountId: Schema.NullOr(Schema.String),
  balanceCents: Cents,
  aprBps: Schema.Int,
  minimumPaymentCents: Cents,
  dueDay: Schema.Int,
  status: DebtStatus,
  paidOffAt: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type Debt = typeof Debt.Type;

export const CreateDebtInput = Schema.Struct({
  name: Schema.String,
  accountId: Schema.optional(Schema.NullOr(Schema.String)),
  balanceCents: Schema.optional(Cents),
  aprBps: Schema.Int,
  minimumPaymentCents: Cents,
  dueDay: Schema.Int,
});
export type CreateDebtInput = typeof CreateDebtInput.Type;

export const UpdateDebtInput = Schema.Struct({
  name: Schema.optional(Schema.String),
  accountId: Schema.optional(Schema.NullOr(Schema.String)),
  balanceCents: Schema.optional(Cents),
  aprBps: Schema.optional(Schema.Int),
  minimumPaymentCents: Schema.optional(Cents),
  dueDay: Schema.optional(Schema.Int),
  status: Schema.optional(DebtStatus),
});
export type UpdateDebtInput = typeof UpdateDebtInput.Type;

export const PayoffDebtAllocation = Schema.Struct({
  debtId: Schema.String,
  debtName: Schema.String,
  startingBalanceCents: Cents,
  interestCents: Cents,
  minimumPaymentCents: Cents,
  extraPaymentCents: Cents,
  totalPaymentCents: Cents,
  endingBalanceCents: Cents,
  paidOff: Schema.Boolean,
});
export type PayoffDebtAllocation = typeof PayoffDebtAllocation.Type;

export const PayoffMonthEntry = Schema.Struct({
  monthIndex: Schema.Int,
  month: Schema.String,
  startingBalanceCents: Cents,
  interestCents: Cents,
  minimumPaymentsCents: Cents,
  extraPaymentCents: Cents,
  totalPaymentCents: Cents,
  endingBalanceCents: Cents,
  debts: Schema.Array(PayoffDebtAllocation),
});
export type PayoffMonthEntry = typeof PayoffMonthEntry.Type;

export const PayoffOrderItem = Schema.Struct({
  debtId: Schema.String,
  debtName: Schema.String,
  aprBps: Schema.Int,
  startingBalanceCents: Cents,
  paidOffMonth: Schema.String,
  monthsToPayoff: Schema.Int,
  totalInterestCents: Cents,
  totalPaidCents: Cents,
});
export type PayoffOrderItem = typeof PayoffOrderItem.Type;

export const PayoffStrategySummary = Schema.Struct({
  strategy: PayoffStrategy,
  debtFreeDate: Schema.NullOr(Schema.String),
  monthsToPayoff: Schema.NullOr(Schema.Int),
  totalStartingBalanceCents: Cents,
  totalInterestCents: Cents,
  totalPaidCents: Cents,
  payoffOrder: Schema.Array(PayoffOrderItem),
  warnings: Schema.Array(Schema.String),
});
export type PayoffStrategySummary = typeof PayoffStrategySummary.Type;

export const PayoffComparison = Schema.Struct({
  avalanche: PayoffStrategySummary,
  snowball: PayoffStrategySummary,
  interestSavedByAvalancheCents: Cents,
  monthsSavedByAvalanche: Schema.NullOr(Schema.Int),
});
export type PayoffComparison = typeof PayoffComparison.Type;

export const PayoffPlan = Schema.Struct({
  strategy: PayoffStrategy,
  month: Schema.String,
  monthlySurplusCents: Cents,
  windfallCents: Cents,
  activeDebtCount: Schema.Int,
  totalDebtBalanceCents: Cents,
  totalMinimumPaymentsCents: Cents,
  debtFreeDate: Schema.NullOr(Schema.String),
  monthsToPayoff: Schema.NullOr(Schema.Int),
  totalInterestCents: Cents,
  totalPaidCents: Cents,
  payoffOrder: Schema.Array(PayoffOrderItem),
  monthlySchedule: Schema.Array(PayoffMonthEntry),
  warnings: Schema.Array(Schema.String),
  comparison: PayoffComparison,
});
export type PayoffPlan = typeof PayoffPlan.Type;

export const DebtBalanceSnapshot = Schema.Struct({
  id: Schema.String,
  debtId: Schema.String,
  balanceCents: Cents,
  recordedAt: Schema.String,
});
export type DebtBalanceSnapshot = typeof DebtBalanceSnapshot.Type;

export const DebtProgressDebtPoint = Schema.Struct({
  debtId: Schema.String,
  debtName: Schema.String,
  balanceCents: Cents,
});
export type DebtProgressDebtPoint = typeof DebtProgressDebtPoint.Type;

export const DebtProgressPoint = Schema.Struct({
  recordedAt: Schema.String,
  totalBalanceCents: Cents,
  debts: Schema.Array(DebtProgressDebtPoint),
});
export type DebtProgressPoint = typeof DebtProgressPoint.Type;

export const DebtProgressSeriesDebt = Schema.Struct({
  debtId: Schema.String,
  debtName: Schema.String,
  status: DebtStatus,
  paidOffAt: Schema.NullOr(Schema.String),
  startingBalanceCents: Cents,
  currentBalanceCents: Cents,
  paidDownCents: Cents,
  snapshots: Schema.Array(DebtBalanceSnapshot),
});
export type DebtProgressSeriesDebt = typeof DebtProgressSeriesDebt.Type;

export const DebtMilestone = Schema.Struct({
  debtId: Schema.String,
  debtName: Schema.String,
  startingBalanceCents: Cents,
  paidOffAt: Schema.String,
  createdAt: Schema.String,
});
export type DebtMilestone = typeof DebtMilestone.Type;

export const DebtProgress = Schema.Struct({
  currentTotalBalanceCents: Cents,
  peakTotalBalanceCents: Cents,
  series: Schema.Array(DebtProgressPoint),
  debts: Schema.Array(DebtProgressSeriesDebt),
  milestones: Schema.Array(DebtMilestone),
});
export type DebtProgress = typeof DebtProgress.Type;

export const DueDateStatus = Schema.Literals([
  "paid",
  "due_soon",
  "overdue",
  "upcoming",
]);
export type DueDateStatus = typeof DueDateStatus.Type;

export const DebtDueDatePaymentSource = Schema.Literals(["transfer", "manual"]);
export type DebtDueDatePaymentSource = typeof DebtDueDatePaymentSource.Type;

export const DebtDueDateItem = Schema.Struct({
  debtId: Schema.String,
  debtName: Schema.String,
  accountId: Schema.NullOr(Schema.String),
  balanceCents: Cents,
  minimumPaymentCents: Cents,
  dueDay: Schema.Int,
  effectiveDueDay: Schema.Int,
  dueDate: IsoDate,
  status: DueDateStatus,
  paidSource: Schema.NullOr(DebtDueDatePaymentSource),
  transferPaidCents: Cents,
  markedPaidAt: Schema.NullOr(Schema.String),
});
export type DebtDueDateItem = typeof DebtDueDateItem.Type;

export const DebtDueDates = Schema.Struct({
  month: Schema.String,
  asOfDate: IsoDate,
  items: Schema.Array(DebtDueDateItem),
});
export type DebtDueDates = typeof DebtDueDates.Type;

export const MarkDebtPaidInput = Schema.Struct({
  month: Schema.optional(Schema.String),
});
export type MarkDebtPaidInput = typeof MarkDebtPaidInput.Type;

export const EnrollmentStatus = Schema.Literals([
  "active",
  "relink_required",
  "error",
]);
export type EnrollmentStatus = typeof EnrollmentStatus.Type;

export const AccountSyncStatus = Schema.Literals([
  "idle",
  "syncing",
  "ok",
  "error",
  "relink_required",
]);
export type AccountSyncStatus = typeof AccountSyncStatus.Type;

export const BankEnrollment = Schema.Struct({
  id: Schema.String,
  provider: Schema.String,
  institutionName: Schema.String,
  status: EnrollmentStatus,
  lastError: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type BankEnrollment = typeof BankEnrollment.Type;

export const SyncedAccountStatus = Schema.Struct({
  accountId: Schema.String,
  accountName: Schema.String,
  type: AccountType,
  source: AccountSource,
  enrollmentId: Schema.NullOr(Schema.String),
  providerAccountId: Schema.NullOr(Schema.String),
  lastSyncedAt: Schema.NullOr(Schema.String),
  syncStatus: AccountSyncStatus,
  syncError: Schema.NullOr(Schema.String),
});
export type SyncedAccountStatus = typeof SyncedAccountStatus.Type;

export const SyncStatus = Schema.Struct({
  tellerConfigured: Schema.Boolean,
  tellerAppId: Schema.NullOr(Schema.String),
  tellerEnv: Schema.String,
  enrollments: Schema.Array(BankEnrollment),
  accounts: Schema.Array(SyncedAccountStatus),
});
export type SyncStatus = typeof SyncStatus.Type;

export const EnrollTellerInput = Schema.Struct({
  accessToken: Schema.String,
  institutionName: Schema.optional(Schema.String),
  enrollmentId: Schema.optional(Schema.String),
});
export type EnrollTellerInput = typeof EnrollTellerInput.Type;

export const AccountSyncResult = Schema.Struct({
  accountId: Schema.String,
  addedCount: Schema.Int,
  updatedCount: Schema.Int,
  skippedCount: Schema.Int,
  balanceCents: Cents,
  syncStatus: AccountSyncStatus,
  syncError: Schema.NullOr(Schema.String),
  lastSyncedAt: Schema.NullOr(Schema.String),
});
export type AccountSyncResult = typeof AccountSyncResult.Type;

export const SyncRunResult = Schema.Struct({
  syncedAccounts: Schema.Int,
  failedAccounts: Schema.Int,
  results: Schema.Array(AccountSyncResult),
});
export type SyncRunResult = typeof SyncRunResult.Type;

export const EnrollTellerResult = Schema.Struct({
  enrollment: BankEnrollment,
  accounts: Schema.Array(Account),
  syncResult: SyncRunResult,
});
export type EnrollTellerResult = typeof EnrollTellerResult.Type;

export class EnrollmentNotFoundError extends Schema.TaggedError<EnrollmentNotFoundError>()(
  "EnrollmentNotFoundError",
  { enrollmentId: Schema.String },
) {}

export class EnrollmentExpiredError extends Schema.TaggedError<EnrollmentExpiredError>()(
  "EnrollmentExpiredError",
  { message: Schema.String },
) {}

export class BankSyncProviderError extends Schema.TaggedError<BankSyncProviderError>()(
  "BankSyncProviderError",
  {
    message: Schema.String,
    statusCode: Schema.optional(Schema.Int),
  },
) {}

export class BankSyncConfigError extends Schema.TaggedError<BankSyncConfigError>()(
  "BankSyncConfigError",
  { message: Schema.String },
) {}
