import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { type Html } from "effect/ui/html";
import {
  Account,
  AccountSyncResult,
  AccountType,
  AuthStatus,
  BackupRun,
  BackupStatus,
  BudgetTemplate,
  CategorizationRule,
  Category,
  Debt,
  DebtDueDateItem,
  DebtDueDates,
  DebtProgress,
  EnrollTellerResult,
  ImportFormat,
  ImportResult,
  MonthlyBudget,
  PasskeyCredentialInfo,
  PayoffPlan,
  PayoffStrategy,
  SpendingSummary,
  SyncRunResult,
  SyncStatus,
  Transaction,
  TransactionKind,
  TransferCandidate,
} from "../domain/schemas.ts";

export const NavTab = Schema.Literals([
  "accounts",
  "transactions",
  "budget",
  "debts",
  "categories",
  "import",
  "settings",
]);
export type NavTab = typeof NavTab.Type;

export const ImportAmountMode = Schema.Literals(["signed", "split"]);
export type ImportAmountMode = typeof ImportAmountMode.Type;

export const BudgetTemplateDraftCategory = Schema.Struct({
  categoryId: Schema.String,
  categoryName: Schema.String,
  archivedAt: Schema.NullOr(Schema.String),
  limitInput: Schema.String,
  isBuffer: Schema.Boolean,
});
export type BudgetTemplateDraftCategory =
  typeof BudgetTemplateDraftCategory.Type;

export const TxDirection = Schema.Literals(["outflow", "inflow"]);
export type TxDirection = typeof TxDirection.Type;

export const Model = Schema.Struct({
  activeTab: NavTab,
  authStatus: Schema.NullOr(AuthStatus),
  backupStatus: Schema.NullOr(BackupStatus),
  syncStatus: Schema.NullOr(SyncStatus),
  loadingAuth: Schema.Boolean,
  loadingSync: Schema.Boolean,
  busyPasskey: Schema.Boolean,
  busyBackup: Schema.Boolean,
  syncingAll: Schema.Boolean,
  syncingAccountId: Schema.NullOr(Schema.String),
  busyEnrollTeller: Schema.Boolean,
  manualTellerToken: Schema.String,
  manualTellerInstitution: Schema.String,
  passkeyName: Schema.String,

  accounts: Schema.Array(Account),
  selectedAccountId: Schema.NullOr(Schema.String),
  transactions: Schema.Array(Transaction),
  allTransactions: Schema.Array(Transaction),
  categories: Schema.Array(Category),
  rules: Schema.Array(CategorizationRule),
  transferCandidates: Schema.Array(TransferCandidate),
  summary: Schema.NullOr(SpendingSummary),
  summaryMonth: Schema.String,

  budgetTemplate: Schema.NullOr(BudgetTemplate),
  monthlyBudget: Schema.NullOr(MonthlyBudget),
  budgetMonth: Schema.String,
  loadingBudget: Schema.Boolean,
  templateIncomeInput: Schema.String,
  templateCategoryDrafts: Schema.Array(BudgetTemplateDraftCategory),
  editingMonthIncome: Schema.Boolean,
  monthIncomeOverrideInput: Schema.String,
  editingMonthCategoryId: Schema.NullOr(Schema.String),
  monthCategoryOverrideInput: Schema.String,

  debts: Schema.Array(Debt),
  payoffPlan: Schema.NullOr(PayoffPlan),
  debtProgress: Schema.NullOr(DebtProgress),
  debtDueDates: Schema.NullOr(DebtDueDates),
  dueDatesMonth: Schema.String,
  loadingDebts: Schema.Boolean,
  payoffStrategy: PayoffStrategy,
  payoffWindfallInput: Schema.String,
  newDebtName: Schema.String,
  newDebtAccountId: Schema.String,
  newDebtBalance: Schema.String,
  newDebtApr: Schema.String,
  newDebtMinimum: Schema.String,
  newDebtDueDay: Schema.String,
  editingDebtId: Schema.NullOr(Schema.String),
  editDebtName: Schema.String,
  editDebtAccountId: Schema.String,
  editDebtBalance: Schema.String,
  editDebtApr: Schema.String,
  editDebtMinimum: Schema.String,
  editDebtDueDay: Schema.String,

  loadingAccounts: Schema.Boolean,
  loadingTransactions: Schema.Boolean,
  loadingAllTransactions: Schema.Boolean,
  loadingCategories: Schema.Boolean,
  loadingRules: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  notice: Schema.NullOr(Schema.String),

  newAccountName: Schema.String,
  newAccountType: AccountType,
  newAccountBalance: Schema.String,

  editingAccountId: Schema.NullOr(Schema.String),
  editAccountName: Schema.String,
  editAccountType: AccountType,
  editAccountBalance: Schema.String,

  newTxDate: Schema.String,
  newTxMerchant: Schema.String,
  newTxDirection: TxDirection,
  newTxAmount: Schema.String,

  filterMonth: Schema.String,
  filterAccountId: Schema.String,
  filterCategoryId: Schema.String,
  filterUncategorized: Schema.Boolean,
  filterSearch: Schema.String,

  newCategoryName: Schema.String,
  showArchivedCategories: Schema.Boolean,
  editingCategoryId: Schema.NullOr(Schema.String),
  editCategoryName: Schema.String,

  newRulePattern: Schema.String,
  newRuleCategoryId: Schema.String,
  editingRuleId: Schema.NullOr(Schema.String),
  editRulePattern: Schema.String,
  editRuleCategoryId: Schema.String,

  importAccountId: Schema.String,
  importFormat: ImportFormat,
  importFileName: Schema.NullOr(Schema.String),
  importContent: Schema.String,
  importCsvHeaders: Schema.Array(Schema.String),
  importCsvPreviewRows: Schema.Array(Schema.Array(Schema.String)),
  importDateColumn: Schema.String,
  importMerchantColumn: Schema.String,
  importAmountMode: ImportAmountMode,
  importAmountColumn: Schema.String,
  importDebitColumn: Schema.String,
  importCreditColumn: Schema.String,
  importIdColumn: Schema.String,
  importInvertSign: Schema.Boolean,
  importing: Schema.Boolean,
  importResult: Schema.NullOr(ImportResult),
});
export type Model = typeof Model.Type;

export const Message = UiSchema.TaggedEnum({
  LoadedAuthStatus: { authStatus: AuthStatus },
  LoadedBackupStatus: { backupStatus: BackupStatus },
  SwitchedTab: { tab: NavTab },

  UpdatedPasskeyName: { value: Schema.String },
  ClickedRegisterPasskey: {},
  RegisteredPasskey: { passkey: PasskeyCredentialInfo },
  ClickedTogglePasskeyAuth: { enabled: Schema.Boolean },
  UpdatedAuthSettings: { authStatus: AuthStatus },
  ClickedLoginWithPasskey: {},
  LoggedIn: { authStatus: AuthStatus },
  ClickedLogout: {},
  LoggedOut: {},

  ClickedRunBackup: {},
  CompletedBackup: { run: BackupRun },

  LoadedSyncStatus: { syncStatus: SyncStatus },
  ClickedConnectTeller: { enrollmentId: Schema.NullOr(Schema.String) },
  UpdatedManualTellerToken: { value: Schema.String },
  UpdatedManualTellerInstitution: { value: Schema.String },
  SubmittedManualTellerEnroll: {},
  CompletedTellerEnroll: { result: EnrollTellerResult },
  ClickedSyncAll: {},
  CompletedSyncAll: { result: SyncRunResult },
  ClickedSyncAccount: { accountId: Schema.String },
  CompletedAccountSync: { result: AccountSyncResult },

  LoadedAccounts: { accounts: Schema.Array(Account) },
  LoadedTransactions: {
    accountId: Schema.String,
    transactions: Schema.Array(Transaction),
  },
  LoadedAllTransactions: { transactions: Schema.Array(Transaction) },
  LoadedCategories: { categories: Schema.Array(Category) },
  LoadedRules: { rules: Schema.Array(CategorizationRule) },
  LoadedTransferCandidates: { candidates: Schema.Array(TransferCandidate) },
  LoadedSummary: { summary: SpendingSummary },
  UpdatedSummaryMonth: { value: Schema.String },

  SelectedAccount: { accountId: Schema.String },
  FailedRequest: { message: Schema.String },
  DismissedError: {},
  DismissedNotice: {},

  UpdatedNewAccountName: { value: Schema.String },
  UpdatedNewAccountType: { value: AccountType },
  UpdatedNewAccountBalance: { value: Schema.String },
  SubmittedNewAccount: {},
  CreatedAccount: { account: Account },

  StartedEditAccount: { account: Account },
  CancelledEditAccount: {},
  UpdatedEditAccountName: { value: Schema.String },
  UpdatedEditAccountType: { value: AccountType },
  UpdatedEditAccountBalance: { value: Schema.String },
  SubmittedEditAccount: {},
  UpdatedAccount: { account: Account },

  UpdatedNewTxDate: { value: Schema.String },
  UpdatedNewTxMerchant: { value: Schema.String },
  UpdatedNewTxDirection: { value: TxDirection },
  UpdatedNewTxAmount: { value: Schema.String },
  SubmittedNewTransaction: {},
  CreatedTransaction: { transaction: Transaction },

  ChangedTransactionCategory: {
    transactionId: Schema.String,
    categoryId: Schema.NullOr(Schema.String),
  },
  RecategorizedTransaction: { transaction: Transaction },

  RequestedConfirmTransfer: {
    transactionId: Schema.String,
    counterpartId: Schema.String,
  },
  ConfirmedTransfer: {
    transaction: Transaction,
    counterpart: Transaction,
  },
  RequestedUnlinkTransfer: { transactionId: Schema.String },
  UnlinkedTransfer: {
    transaction: Transaction,
    counterpart: Transaction,
  },
  RequestedUpdateTransactionKind: {
    transactionId: Schema.String,
    kind: TransactionKind,
  },
  UpdatedTransactionKind: { transaction: Transaction },

  UpdatedFilterMonth: { value: Schema.String },
  UpdatedFilterAccount: { value: Schema.String },
  UpdatedFilterCategory: { value: Schema.String },
  ToggledFilterUncategorized: {},
  UpdatedFilterSearch: { value: Schema.String },
  ClearedTxFilters: {},

  UpdatedNewCategoryName: { value: Schema.String },
  SubmittedNewCategory: {},
  CreatedCategory: { category: Category },
  ToggledShowArchivedCategories: {},
  StartedEditCategory: { category: Category },
  CancelledEditCategory: {},
  UpdatedEditCategoryName: { value: Schema.String },
  SubmittedEditCategory: {},
  ToggledArchiveCategory: { category: Category },
  UpdatedCategory: { category: Category },

  UpdatedNewRulePattern: { value: Schema.String },
  UpdatedNewRuleCategoryId: { value: Schema.String },
  SubmittedNewRule: {},
  CreatedRule: { rule: CategorizationRule },
  StartedEditRule: { rule: CategorizationRule },
  CancelledEditRule: {},
  UpdatedEditRulePattern: { value: Schema.String },
  UpdatedEditRuleCategoryId: { value: Schema.String },
  SubmittedEditRule: {},
  UpdatedRule: { rule: CategorizationRule },
  MovedRule: { ruleId: Schema.String, direction: Schema.Literals(["up", "down"]) },
  ReorderedRules: { rules: Schema.Array(CategorizationRule) },
  ClickedDeleteRule: { ruleId: Schema.String },
  DeletedRule: { ruleId: Schema.String },
  ClickedApplyRules: {},
  AppliedRules: { updatedCount: Schema.Int },

  UpdatedImportAccountId: { value: Schema.String },
  UpdatedImportFormat: { value: ImportFormat },
  SelectedImportFile: { files: Schema.Array(Schema.instanceOf(File)) },
  LoadedImportFile: { fileName: Schema.String, content: Schema.String },
  UpdatedImportContent: { value: Schema.String },
  UpdatedImportDateColumn: { value: Schema.String },
  UpdatedImportMerchantColumn: { value: Schema.String },
  UpdatedImportAmountMode: { value: ImportAmountMode },
  UpdatedImportAmountColumn: { value: Schema.String },
  UpdatedImportDebitColumn: { value: Schema.String },
  UpdatedImportCreditColumn: { value: Schema.String },
  UpdatedImportIdColumn: { value: Schema.String },
  ToggledImportInvertSign: {},
  SubmittedImport: {},
  CompletedImport: { result: ImportResult },
  ClearedImport: {},

  LoadedBudgetTemplate: { template: BudgetTemplate },
  LoadedMonthlyBudget: { budget: MonthlyBudget },
  UpdatedBudgetMonth: { value: Schema.String },
  UpdatedTemplateIncomeInput: { value: Schema.String },
  UpdatedTemplateCategoryLimit: {
    categoryId: Schema.String,
    value: Schema.String,
  },
  ToggledTemplateCategoryBuffer: { categoryId: Schema.String },
  SubmittedBudgetTemplate: {},
  SavedBudgetTemplate: { template: BudgetTemplate },

  StartedEditMonthIncomeOverride: {},
  CancelledEditMonthIncomeOverride: {},
  UpdatedMonthIncomeOverrideInput: { value: Schema.String },
  SubmittedMonthIncomeOverride: {},
  ClearedMonthIncomeOverride: {},

  StartedEditMonthCategoryOverride: { categoryId: Schema.String },
  CancelledEditMonthCategoryOverride: {},
  UpdatedMonthCategoryOverrideInput: { value: Schema.String },
  SubmittedMonthCategoryOverride: {},
  ClearedMonthCategoryOverride: { categoryId: Schema.String },
  SavedBudgetMonthOverride: { budget: MonthlyBudget },

  LoadedDebts: { debts: Schema.Array(Debt) },
  LoadedPayoffPlan: { plan: PayoffPlan },
  LoadedDebtProgress: { progress: DebtProgress },
  LoadedDebtDueDates: { dueDates: DebtDueDates },
  UpdatedDueDatesMonth: { value: Schema.String },
  SelectedPayoffStrategy: { strategy: PayoffStrategy },
  UpdatedPayoffWindfallInput: { value: Schema.String },
  UpdatedNewDebtName: { value: Schema.String },
  UpdatedNewDebtAccountId: { value: Schema.String },
  UpdatedNewDebtBalance: { value: Schema.String },
  UpdatedNewDebtApr: { value: Schema.String },
  UpdatedNewDebtMinimum: { value: Schema.String },
  UpdatedNewDebtDueDay: { value: Schema.String },
  SubmittedNewDebt: {},
  CreatedDebt: { debt: Debt },
  StartedEditDebt: { debt: Debt },
  CancelledEditDebt: {},
  UpdatedEditDebtName: { value: Schema.String },
  UpdatedEditDebtAccountId: { value: Schema.String },
  UpdatedEditDebtBalance: { value: Schema.String },
  UpdatedEditDebtApr: { value: Schema.String },
  UpdatedEditDebtMinimum: { value: Schema.String },
  UpdatedEditDebtDueDay: { value: Schema.String },
  SubmittedEditDebt: {},
  ToggledDebtStatus: { debt: Debt },
  UpdatedDebt: { debt: Debt },
  ClickedArchiveDebt: { debt: Debt },
  ArchivedDebt: { debt: Debt },
  ClickedMarkDebtPaid: { debtId: Schema.String, month: Schema.String },
  ClickedUnmarkDebtPaid: { debtId: Schema.String, month: Schema.String },
  UpdatedDebtDueDateItem: { item: DebtDueDateItem },
});
export type Message = typeof Message.Type;

export type DentView = Html.H<Message>;

export function isLoginRequired(model: Model): boolean {
  return (
    model.authStatus !== null &&
    model.authStatus.passkeyAuthEnabled &&
    !model.authStatus.authenticated
  );
}

export function resolveImportAccountId(
  model: Pick<Model, "importAccountId" | "selectedAccountId" | "accounts">,
): string {
  return (
    model.importAccountId ||
    model.selectedAccountId ||
    model.accounts[0]?.id ||
    ""
  );
}

export function emptyImportState() {
  return {
    importFormat: "csv" as const,
    importFileName: null as string | null,
    importContent: "",
    importCsvHeaders: [] as string[],
    importCsvPreviewRows: [] as string[][],
    importDateColumn: "",
    importMerchantColumn: "",
    importAmountMode: "signed" as const,
    importAmountColumn: "",
    importDebitColumn: "",
    importCreditColumn: "",
    importIdColumn: "",
    importInvertSign: false,
    importing: false,
    importResult: null as ImportResult | null,
  };
}

export function initialModel(todayIso: string): Model {
  return {
    activeTab: "accounts",
    authStatus: null,
    backupStatus: null,
    syncStatus: null,
    loadingAuth: true,
    loadingSync: false,
    busyPasskey: false,
    busyBackup: false,
    syncingAll: false,
    syncingAccountId: null,
    busyEnrollTeller: false,
    manualTellerToken: "",
    manualTellerInstitution: "",
    passkeyName: "",

    accounts: [],
    selectedAccountId: null,
    transactions: [],
    allTransactions: [],
    categories: [],
    rules: [],
    transferCandidates: [],
    summary: null,
    summaryMonth: "",

    budgetTemplate: null,
    monthlyBudget: null,
    budgetMonth: todayIso.slice(0, 7),
    loadingBudget: true,
    templateIncomeInput: "0.00",
    templateCategoryDrafts: [],
    editingMonthIncome: false,
    monthIncomeOverrideInput: "",
    editingMonthCategoryId: null,
    monthCategoryOverrideInput: "",

    debts: [],
    payoffPlan: null,
    debtProgress: null,
    debtDueDates: null,
    dueDatesMonth: "",
    loadingDebts: true,
    payoffStrategy: "avalanche",
    payoffWindfallInput: "",
    newDebtName: "",
    newDebtAccountId: "",
    newDebtBalance: "",
    newDebtApr: "",
    newDebtMinimum: "",
    newDebtDueDay: "15",
    editingDebtId: null,
    editDebtName: "",
    editDebtAccountId: "",
    editDebtBalance: "",
    editDebtApr: "",
    editDebtMinimum: "",
    editDebtDueDay: "15",

    loadingAccounts: true,
    loadingTransactions: false,
    loadingAllTransactions: false,
    loadingCategories: true,
    loadingRules: true,
    error: null,
    notice: null,

    newAccountName: "",
    newAccountType: "checking",
    newAccountBalance: "0.00",

    editingAccountId: null,
    editAccountName: "",
    editAccountType: "checking",
    editAccountBalance: "0.00",

    newTxDate: todayIso,
    newTxMerchant: "",
    newTxDirection: "outflow",
    newTxAmount: "",

    filterMonth: "",
    filterAccountId: "",
    filterCategoryId: "",
    filterUncategorized: false,
    filterSearch: "",

    newCategoryName: "",
    showArchivedCategories: false,
    editingCategoryId: null,
    editCategoryName: "",

    newRulePattern: "",
    newRuleCategoryId: "",
    editingRuleId: null,
    editRulePattern: "",
    editRuleCategoryId: "",

    importAccountId: "",
    ...emptyImportState(),
  };
}
