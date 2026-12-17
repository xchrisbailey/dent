import { Effect, Layer, Option, Schema } from "effect";
import { Command } from "effect/ui";
import { HtmlFiles } from "effect/ui/html";
import {
  CreateAccountInput,
  CreateCategoryInput,
  CreateDebtInput,
  CreateRuleInput,
  CreateTransactionInput,
  EnrollTellerInput,
  ImportCsvInput,
  ImportOfxInput,
  PayoffStrategy,
  RecategorizeTransactionInput,
  ReorderRulesInput,
  TransactionFilters,
  TransactionKind,
  UpdateAccountInput,
  UpdateBudgetMonthOverrideInput,
  UpdateBudgetTemplateInput,
  UpdateCategoryInput,
  UpdateDebtInput,
  UpdateRuleInput,
} from "../domain/schemas.ts";
import { ApiClient } from "./ApiClient.ts";
import { Message } from "./model.ts";
import {
  defaultPasskeyBrowser,
  PasskeyBrowser,
  type PasskeyBrowserShape,
} from "./PasskeyBrowser.ts";
import {
  defaultTellerConnectBrowser,
  TellerConnectBrowser,
  type TellerConnectBrowserShape,
} from "./TellerConnectBrowser.ts";

const getPasskeyBrowser: Effect.Effect<PasskeyBrowserShape> =
  Effect.serviceOption(PasskeyBrowser).pipe(
    Effect.map(Option.getOrElse(() => defaultPasskeyBrowser)),
  );

const getTellerConnectBrowser: Effect.Effect<TellerConnectBrowserShape> =
  Effect.serviceOption(TellerConnectBrowser).pipe(
    Effect.map(Option.getOrElse(() => defaultTellerConnectBrowser)),
  );

export class LoadAuthStatus extends Command.Service<LoadAuthStatus>()(
  "dent/LoadAuthStatus",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.getAuthStatus().pipe(
          Effect.match({
            onSuccess: (authStatus) => Message.LoadedAuthStatus({ authStatus }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadBackupStatus extends Command.Service<LoadBackupStatus>()(
  "dent/LoadBackupStatus",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.getBackupStatus().pipe(
          Effect.match({
            onSuccess: (backupStatus) =>
              Message.LoadedBackupStatus({ backupStatus }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class RegisterPasskeyCmd extends Command.Service<RegisterPasskeyCmd>()(
  "dent/RegisterPasskey",
  { args: Schema.Struct({ name: Schema.String }), success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      const browser = yield* getPasskeyBrowser;
      return ({ name }) =>
        Effect.gen(function* () {
          const { challengeId, options } =
            yield* api.startPasskeyRegistration();
          const response = yield* browser.startRegistration(options);
          return yield* api.finishPasskeyRegistration({
            challengeId,
            name,
            response,
          });
        }).pipe(
          Effect.match({
            onSuccess: (passkey) => Message.RegisteredPasskey({ passkey }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class TogglePasskeyAuthCmd extends Command.Service<TogglePasskeyAuthCmd>()(
  "dent/TogglePasskeyAuth",
  { args: Schema.Struct({ enabled: Schema.Boolean }), success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ enabled }) =>
        api.updateAuthSettings({ passkeyAuthEnabled: enabled }).pipe(
          Effect.match({
            onSuccess: (authStatus) =>
              Message.UpdatedAuthSettings({ authStatus }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoginWithPasskeyCmd extends Command.Service<LoginWithPasskeyCmd>()(
  "dent/LoginWithPasskey",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      const browser = yield* getPasskeyBrowser;
      return () =>
        Effect.gen(function* () {
          const { challengeId, options } =
            yield* api.startPasskeyAuthentication();
          const response = yield* browser.startAuthentication(options);
          yield* api.finishPasskeyAuthentication({ challengeId, response });
          yield* browser.navigate("/");
          return yield* api.getAuthStatus();
        }).pipe(
          Effect.match({
            onSuccess: (authStatus) => Message.LoggedIn({ authStatus }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LogoutCmd extends Command.Service<LogoutCmd>()("dent/Logout", {
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      const browser = yield* getPasskeyBrowser;
      return () =>
        Effect.gen(function* () {
          yield* api.logout();
          yield* browser.navigate("/login");
        }).pipe(
          Effect.match({
            onSuccess: () => Message.LoggedOut(),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class RunBackupCmd extends Command.Service<RunBackupCmd>()("dent/RunBackup", {
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.runBackup().pipe(
          Effect.match({
            onSuccess: (run) => Message.CompletedBackup({ run }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadAccounts extends Command.Service<LoadAccounts>()(
  "dent/LoadAccounts",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.listAccounts().pipe(
          Effect.match({
            onSuccess: (accounts) => Message.LoadedAccounts({ accounts }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class CreateAccountCmd extends Command.Service<CreateAccountCmd>()(
  "dent/CreateAccount",
  { args: CreateAccountInput, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return (input) =>
        api.createAccount(input).pipe(
          Effect.match({
            onSuccess: (account) => Message.CreatedAccount({ account }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class UpdateAccountCmd extends Command.Service<UpdateAccountCmd>()(
  "dent/UpdateAccount",
  {
    args: Schema.Struct({
      id: Schema.String,
      input: UpdateAccountInput,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ id, input }) =>
        api.updateAccount(id, input).pipe(
          Effect.match({
            onSuccess: (account) => Message.UpdatedAccount({ account }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadTransactions extends Command.Service<LoadTransactions>()(
  "dent/LoadTransactions",
  { args: { accountId: Schema.String }, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ accountId }) =>
        api.listTransactions(accountId).pipe(
          Effect.match({
            onSuccess: (transactions) =>
              Message.LoadedTransactions({ accountId, transactions }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadAllTransactions extends Command.Service<LoadAllTransactions>()(
  "dent/LoadAllTransactions",
  { args: TransactionFilters, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return (filters) =>
        api.listAllTransactions(filters).pipe(
          Effect.match({
            onSuccess: (transactions) =>
              Message.LoadedAllTransactions({ transactions }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class CreateTransactionCmd extends Command.Service<CreateTransactionCmd>()(
  "dent/CreateTransaction",
  {
    args: Schema.Struct({
      accountId: Schema.String,
      input: CreateTransactionInput,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ accountId, input }) =>
        api.createTransaction(accountId, input).pipe(
          Effect.match({
            onSuccess: (transaction) =>
              Message.CreatedTransaction({ transaction }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class RecategorizeTransactionCmd extends Command.Service<RecategorizeTransactionCmd>()(
  "dent/RecategorizeTransaction",
  {
    args: Schema.Struct({
      id: Schema.String,
      input: RecategorizeTransactionInput,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ id, input }) =>
        api.recategorizeTransaction(id, input).pipe(
          Effect.match({
            onSuccess: (transaction) =>
              Message.RecategorizedTransaction({ transaction }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadTransferCandidates extends Command.Service<LoadTransferCandidates>()(
  "dent/LoadTransferCandidates",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.listTransferCandidates().pipe(
          Effect.match({
            onSuccess: (candidates) =>
              Message.LoadedTransferCandidates({ candidates }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadSpendingSummary extends Command.Service<LoadSpendingSummary>()(
  "dent/LoadSpendingSummary",
  { args: { month: Schema.String }, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ month }) =>
        api.getSpendingSummary(month.trim() === "" ? undefined : month).pipe(
          Effect.match({
            onSuccess: (summary) => Message.LoadedSummary({ summary }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class ConfirmTransferCmd extends Command.Service<ConfirmTransferCmd>()(
  "dent/ConfirmTransfer",
  {
    args: Schema.Struct({
      transactionId: Schema.String,
      counterpartId: Schema.String,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return (input) =>
        api.confirmTransfer(input).pipe(
          Effect.match({
            onSuccess: (pair) => Message.ConfirmedTransfer(pair),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class UnlinkTransferCmd extends Command.Service<UnlinkTransferCmd>()(
  "dent/UnlinkTransfer",
  { args: { transactionId: Schema.String }, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ transactionId }) =>
        api.unlinkTransfer(transactionId).pipe(
          Effect.match({
            onSuccess: (pair) => Message.UnlinkedTransfer(pair),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class UpdateTransactionKindCmd extends Command.Service<UpdateTransactionKindCmd>()(
  "dent/UpdateTransactionKind",
  {
    args: Schema.Struct({
      transactionId: Schema.String,
      kind: TransactionKind,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ transactionId, kind }) =>
        api.updateTransactionKind(transactionId, kind).pipe(
          Effect.match({
            onSuccess: (transaction) =>
              Message.UpdatedTransactionKind({ transaction }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadCategories extends Command.Service<LoadCategories>()(
  "dent/LoadCategories",
  {
    args: Schema.Struct({ includeArchived: Schema.Boolean }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ includeArchived }) =>
        api.listCategories(includeArchived).pipe(
          Effect.match({
            onSuccess: (categories) => Message.LoadedCategories({ categories }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class CreateCategoryCmd extends Command.Service<CreateCategoryCmd>()(
  "dent/CreateCategory",
  { args: CreateCategoryInput, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return (input) =>
        api.createCategory(input).pipe(
          Effect.match({
            onSuccess: (category) => Message.CreatedCategory({ category }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class UpdateCategoryCmd extends Command.Service<UpdateCategoryCmd>()(
  "dent/UpdateCategory",
  {
    args: Schema.Struct({
      id: Schema.String,
      input: UpdateCategoryInput,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ id, input }) =>
        api.updateCategory(id, input).pipe(
          Effect.match({
            onSuccess: (category) => Message.UpdatedCategory({ category }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadRules extends Command.Service<LoadRules>()(
  "dent/LoadRules",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.listRules().pipe(
          Effect.match({
            onSuccess: (rules) => Message.LoadedRules({ rules }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class CreateRuleCmd extends Command.Service<CreateRuleCmd>()(
  "dent/CreateRule",
  { args: CreateRuleInput, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return (input) =>
        api.createRule(input).pipe(
          Effect.match({
            onSuccess: (rule) => Message.CreatedRule({ rule }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class UpdateRuleCmd extends Command.Service<UpdateRuleCmd>()(
  "dent/UpdateRule",
  {
    args: Schema.Struct({
      id: Schema.String,
      input: UpdateRuleInput,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ id, input }) =>
        api.updateRule(id, input).pipe(
          Effect.match({
            onSuccess: (rule) => Message.UpdatedRule({ rule }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class ReorderRulesCmd extends Command.Service<ReorderRulesCmd>()(
  "dent/ReorderRules",
  { args: ReorderRulesInput, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return (input) =>
        api.reorderRules(input).pipe(
          Effect.match({
            onSuccess: (rules) => Message.ReorderedRules({ rules }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class DeleteRuleCmd extends Command.Service<DeleteRuleCmd>()(
  "dent/DeleteRule",
  { args: Schema.Struct({ id: Schema.String }), success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ id }) =>
        api.deleteRule(id).pipe(
          Effect.match({
            onSuccess: () => Message.DeletedRule({ ruleId: id }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class ApplyRulesCmd extends Command.Service<ApplyRulesCmd>()(
  "dent/ApplyRules",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.applyRules().pipe(
          Effect.match({
            onSuccess: ({ updatedCount }) =>
              Message.AppliedRules({ updatedCount }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class ReadImportFileCmd extends Command.Service<ReadImportFileCmd>()(
  "dent/ReadImportFile",
  { args: Schema.Struct({ file: Schema.instanceOf(File) }), success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ file }) =>
      HtmlFiles.readAsText(file).pipe(
        Effect.match({
          onSuccess: (content) =>
            Message.LoadedImportFile({ fileName: file.name, content }),
          onFailure: () =>
            Message.FailedRequest({
              message: `Failed to read file "${file.name}"`,
            }),
        }),
      ),
    ),
  );
}

export class ImportCsvCmd extends Command.Service<ImportCsvCmd>()(
  "dent/ImportCsv",
  {
    args: Schema.Struct({
      accountId: Schema.String,
      input: ImportCsvInput,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ accountId, input }) =>
        api.importCsv(accountId, input).pipe(
          Effect.match({
            onSuccess: (result) => Message.CompletedImport({ result }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class ImportOfxCmd extends Command.Service<ImportOfxCmd>()(
  "dent/ImportOfx",
  {
    args: Schema.Struct({
      accountId: Schema.String,
      input: ImportOfxInput,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ accountId, input }) =>
        api.importOfx(accountId, input).pipe(
          Effect.match({
            onSuccess: (result) => Message.CompletedImport({ result }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadBudgetTemplate extends Command.Service<LoadBudgetTemplate>()(
  "dent/LoadBudgetTemplate",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.getBudgetTemplate().pipe(
          Effect.match({
            onSuccess: (template) => Message.LoadedBudgetTemplate({ template }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class UpdateBudgetTemplateCmd extends Command.Service<UpdateBudgetTemplateCmd>()(
  "dent/UpdateBudgetTemplate",
  { args: UpdateBudgetTemplateInput, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return (input) =>
        api.updateBudgetTemplate(input).pipe(
          Effect.match({
            onSuccess: (template) => Message.SavedBudgetTemplate({ template }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadMonthlyBudget extends Command.Service<LoadMonthlyBudget>()(
  "dent/LoadMonthlyBudget",
  { args: { month: Schema.String }, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ month }) =>
        api.getMonthlyBudget(month.trim() === "" ? undefined : month).pipe(
          Effect.match({
            onSuccess: (budget) => Message.LoadedMonthlyBudget({ budget }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class UpdateBudgetMonthOverrideCmd extends Command.Service<UpdateBudgetMonthOverrideCmd>()(
  "dent/UpdateBudgetMonthOverride",
  {
    args: Schema.Struct({
      month: Schema.String,
      input: UpdateBudgetMonthOverrideInput,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ month, input }) =>
        api.updateBudgetMonthOverride(month, input).pipe(
          Effect.match({
            onSuccess: (budget) => Message.SavedBudgetMonthOverride({ budget }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadDebts extends Command.Service<LoadDebts>()("dent/LoadDebts", {
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.listDebts().pipe(
          Effect.match({
            onSuccess: (debts) => Message.LoadedDebts({ debts }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class CreateDebtCmd extends Command.Service<CreateDebtCmd>()(
  "dent/CreateDebt",
  { args: CreateDebtInput, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return (input) =>
        api.createDebt(input).pipe(
          Effect.match({
            onSuccess: (debt) => Message.CreatedDebt({ debt }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class UpdateDebtCmd extends Command.Service<UpdateDebtCmd>()(
  "dent/UpdateDebt",
  {
    args: Schema.Struct({
      id: Schema.String,
      input: UpdateDebtInput,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ id, input }) =>
        api.updateDebt(id, input).pipe(
          Effect.match({
            onSuccess: (debt) => Message.UpdatedDebt({ debt }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadPayoffPlan extends Command.Service<LoadPayoffPlan>()(
  "dent/LoadPayoffPlan",
  {
    args: Schema.Struct({
      strategy: PayoffStrategy,
      windfallCents: Schema.Int,
      month: Schema.String,
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ strategy, windfallCents, month }) =>
        api
          .getPayoffPlan({
            strategy,
            windfallCents,
            month: month.trim() === "" ? undefined : month,
          })
          .pipe(
            Effect.match({
              onSuccess: (plan) => Message.LoadedPayoffPlan({ plan }),
              onFailure: (err) =>
                Message.FailedRequest({ message: err.message }),
            }),
          );
    }),
  );
}

export class LoadDebtProgress extends Command.Service<LoadDebtProgress>()(
  "dent/LoadDebtProgress",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.getDebtProgress().pipe(
          Effect.match({
            onSuccess: (progress) => Message.LoadedDebtProgress({ progress }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadDebtDueDates extends Command.Service<LoadDebtDueDates>()(
  "dent/LoadDebtDueDates",
  { args: { month: Schema.String }, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ month }) =>
        api.getDebtDueDates(month.trim() === "" ? undefined : month).pipe(
          Effect.match({
            onSuccess: (dueDates) => Message.LoadedDebtDueDates({ dueDates }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class ArchiveDebtCmd extends Command.Service<ArchiveDebtCmd>()(
  "dent/ArchiveDebt",
  { args: { id: Schema.String }, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ id }) =>
        api.archiveDebt(id).pipe(
          Effect.match({
            onSuccess: (debt) => Message.ArchivedDebt({ debt }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class MarkDebtPaidCmd extends Command.Service<MarkDebtPaidCmd>()(
  "dent/MarkDebtPaid",
  {
    args: Schema.Struct({ id: Schema.String, month: Schema.String }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ id, month }) =>
        api.markDebtPaid(id, month.trim() === "" ? undefined : month).pipe(
          Effect.match({
            onSuccess: (item) => Message.UpdatedDebtDueDateItem({ item }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class UnmarkDebtPaidCmd extends Command.Service<UnmarkDebtPaidCmd>()(
  "dent/UnmarkDebtPaid",
  {
    args: Schema.Struct({ id: Schema.String, month: Schema.String }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ id, month }) =>
        api.unmarkDebtPaid(id, month.trim() === "" ? undefined : month).pipe(
          Effect.match({
            onSuccess: (item) => Message.UpdatedDebtDueDateItem({ item }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class LoadSyncStatus extends Command.Service<LoadSyncStatus>()(
  "dent/LoadSyncStatus",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.getSyncStatus().pipe(
          Effect.match({
            onSuccess: (syncStatus) => Message.LoadedSyncStatus({ syncStatus }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class ConnectTellerCmd extends Command.Service<ConnectTellerCmd>()(
  "dent/ConnectTeller",
  {
    args: Schema.Struct({
      applicationId: Schema.String,
      environment: Schema.String,
      enrollmentId: Schema.NullOr(Schema.String),
    }),
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      const browser = yield* getTellerConnectBrowser;
      return ({ applicationId, environment, enrollmentId }) =>
        Effect.gen(function* () {
          const connected = yield* browser.openConnect({
            applicationId,
            environment,
            ...(enrollmentId ? { enrollmentId } : {}),
          });
          return yield* api.enrollTeller({
            accessToken: connected.accessToken,
            ...(connected.institutionName
              ? { institutionName: connected.institutionName }
              : {}),
            ...(enrollmentId
              ? { enrollmentId }
              : connected.enrollmentId
                ? { enrollmentId: connected.enrollmentId }
                : {}),
          });
        }).pipe(
          Effect.match({
            onSuccess: (result) => Message.CompletedTellerEnroll({ result }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class EnrollTellerTokenCmd extends Command.Service<EnrollTellerTokenCmd>()(
  "dent/EnrollTellerToken",
  { args: EnrollTellerInput, success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return (input) =>
        api.enrollTeller(input).pipe(
          Effect.match({
            onSuccess: (result) => Message.CompletedTellerEnroll({ result }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class RunSyncAllCmd extends Command.Service<RunSyncAllCmd>()(
  "dent/RunSyncAll",
  { success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return () =>
        api.runSyncAll().pipe(
          Effect.match({
            onSuccess: (result) => Message.CompletedSyncAll({ result }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export class SyncAccountCmd extends Command.Service<SyncAccountCmd>()(
  "dent/SyncAccount",
  { args: Schema.Struct({ accountId: Schema.String }), success: Message },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* ApiClient;
      return ({ accountId }) =>
        api.syncAccount(accountId).pipe(
          Effect.match({
            onSuccess: (result) => Message.CompletedAccountSync({ result }),
            onFailure: (err) => Message.FailedRequest({ message: err.message }),
          }),
        );
    }),
  );
}

export const DentCommandsLive = Layer.mergeAll(
  LoadAuthStatus.layer,
  LoadBackupStatus.layer,
  RegisterPasskeyCmd.layer,
  TogglePasskeyAuthCmd.layer,
  LoginWithPasskeyCmd.layer,
  LogoutCmd.layer,
  RunBackupCmd.layer,
  LoadAccounts.layer,
  CreateAccountCmd.layer,
  UpdateAccountCmd.layer,
  LoadTransactions.layer,
  LoadAllTransactions.layer,
  CreateTransactionCmd.layer,
  RecategorizeTransactionCmd.layer,
  LoadTransferCandidates.layer,
  LoadSpendingSummary.layer,
  ConfirmTransferCmd.layer,
  UnlinkTransferCmd.layer,
  UpdateTransactionKindCmd.layer,
  LoadCategories.layer,
  CreateCategoryCmd.layer,
  UpdateCategoryCmd.layer,
  LoadRules.layer,
  CreateRuleCmd.layer,
  UpdateRuleCmd.layer,
  ReorderRulesCmd.layer,
  DeleteRuleCmd.layer,
  ApplyRulesCmd.layer,
  ReadImportFileCmd.layer,
  ImportCsvCmd.layer,
  ImportOfxCmd.layer,
  LoadBudgetTemplate.layer,
  UpdateBudgetTemplateCmd.layer,
  LoadMonthlyBudget.layer,
  UpdateBudgetMonthOverrideCmd.layer,
  LoadDebts.layer,
  CreateDebtCmd.layer,
  UpdateDebtCmd.layer,
  LoadPayoffPlan.layer,
  LoadDebtProgress.layer,
  LoadDebtDueDates.layer,
  ArchiveDebtCmd.layer,
  MarkDebtPaidCmd.layer,
  UnmarkDebtPaidCmd.layer,
  LoadSyncStatus.layer,
  ConnectTellerCmd.layer,
  EnrollTellerTokenCmd.layer,
  RunSyncAllCmd.layer,
  SyncAccountCmd.layer,
);
