import { Effect, Layer, Schema } from "effect";
import { Command } from "effect/ui";
import {
  CreateAccountInput,
  CreateCategoryInput,
  CreateRuleInput,
  CreateTransactionInput,
  RecategorizeTransactionInput,
  ReorderRulesInput,
  TransactionFilters,
  TransactionKind,
  UpdateAccountInput,
  UpdateCategoryInput,
  UpdateRuleInput,
} from "../domain/schemas.ts";
import { ApiClient } from "./ApiClient.ts";
import { Message } from "./model.ts";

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

export const DentCommandsLive = Layer.mergeAll(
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
);
