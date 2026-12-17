import { Effect, Layer, Schema } from "effect";
import { Command, type Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { formatCentsForInput, parseUsdToCents } from "../domain/money.ts";
import {
  CreateAccountInput,
  CreateTransactionInput,
  TransactionKind,
  UpdateAccountInput,
} from "../domain/schemas.ts";
import { ApiClient } from "./ApiClient.ts";
import { Message, Model, todayIsoDate } from "./model.ts";
import { renderAccountPanel } from "./views/AccountPanel.ts";
import { renderSummaryBar } from "./views/SummaryBar.ts";
import { renderTransactionPanel } from "./views/TransactionPanel.ts";
import { renderTransferCandidatesBanner } from "./views/TransferCandidatesBanner.ts";

class LoadAccounts extends Command.Service<LoadAccounts>()(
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

class CreateAccountCmd extends Command.Service<CreateAccountCmd>()(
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

class UpdateAccountCmd extends Command.Service<UpdateAccountCmd>()(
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

class LoadTransactions extends Command.Service<LoadTransactions>()(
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

class CreateTransactionCmd extends Command.Service<CreateTransactionCmd>()(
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

class LoadTransferCandidates extends Command.Service<LoadTransferCandidates>()(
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

class LoadSpendingSummary extends Command.Service<LoadSpendingSummary>()(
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

class ConfirmTransferCmd extends Command.Service<ConfirmTransferCmd>()(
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

class UnlinkTransferCmd extends Command.Service<UnlinkTransferCmd>()(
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

class UpdateTransactionKindCmd extends Command.Service<UpdateTransactionKindCmd>()(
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

export const DentCommandsLive = Layer.mergeAll(
  LoadAccounts.layer,
  CreateAccountCmd.layer,
  UpdateAccountCmd.layer,
  LoadTransactions.layer,
  CreateTransactionCmd.layer,
  LoadTransferCandidates.layer,
  LoadSpendingSummary.layer,
  ConfirmTransferCmd.layer,
  UnlinkTransferCmd.layer,
  UpdateTransactionKindCmd.layer,
);

const VALID_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function replaceTransactions(
  list: ReadonlyArray<Model["transactions"][number]>,
  updates: ReadonlyArray<Model["transactions"][number]>,
) {
  const byId = new Map(updates.map((u) => [u.id, u]));
  return list.map((tx) => byId.get(tx.id) ?? tx);
}

function refreshAfterTransactionChange<E, R, L>(
  step: Component.Step<Model, Message, E, R, L>,
  selectedAccountId: string | null,
  summaryMonth: string,
) {
  const withSummaryAndCandidates = step
    .run(LoadTransferCandidates.make())
    .run(LoadSpendingSummary.make({ month: summaryMonth }));
  return selectedAccountId !== null
    ? withSummaryAndCandidates.run(
        LoadTransactions.make({ accountId: selectedAccountId }),
      )
    : withSummaryAndCandidates;
}

export const DentApp = Html.component({
  name: "DentApp",
  model: Model,
  message: Message,
}).make({
  init: ($) =>
    $.set({
      accounts: [],
      selectedAccountId: null,
      transactions: [],
      transferCandidates: [],
      summary: null,
      summaryMonth: "",
      loadingAccounts: true,
      loadingTransactions: false,
      error: null,

      newAccountName: "",
      newAccountType: "checking",
      newAccountBalance: "0.00",

      editingAccountId: null,
      editAccountName: "",
      editAccountType: "checking",
      editAccountBalance: "0.00",

      newTxDate: todayIsoDate(),
      newTxMerchant: "",
      newTxDirection: "outflow",
      newTxAmount: "",
    })
      .run(LoadAccounts.make())
      .run(LoadTransferCandidates.make())
      .run(LoadSpendingSummary.make({ month: "" })),

  update: ($, message) =>
    Message.match(message, {
      LoadedAccounts: ({ accounts }) => {
        const currentSelected = $.model.selectedAccountId;
        const stillExists =
          currentSelected !== null &&
          accounts.some((a) => a.id === currentSelected);
        const nextSelected = stillExists
          ? currentSelected
          : (accounts[0]?.id ?? null);

        const next = $.evolve({
          accounts,
          selectedAccountId: nextSelected,
          loadingAccounts: false,
          loadingTransactions: nextSelected !== null,
        });

        return nextSelected !== null
          ? next.run(LoadTransactions.make({ accountId: nextSelected }))
          : next;
      },

      LoadedTransactions: ({ accountId, transactions }) => {
        if ($.model.selectedAccountId !== accountId) {
          return $.evolve({ loadingTransactions: false });
        }
        return $.evolve({
          transactions,
          loadingTransactions: false,
        });
      },

      LoadedTransferCandidates: ({ candidates }) =>
        $.evolve({ transferCandidates: candidates }),

      LoadedSummary: ({ summary }) => $.evolve({ summary }),

      UpdatedSummaryMonth: ({ value }) => {
        const trimmed = value.trim();
        const next = $.evolve({ summaryMonth: value, error: null });
        if (trimmed === "" || VALID_MONTH_RE.test(trimmed)) {
          return next.run(LoadSpendingSummary.make({ month: trimmed }));
        }
        return next;
      },

      SelectedAccount: ({ accountId }) =>
        $.evolve({
          selectedAccountId: accountId,
          transactions: [],
          loadingTransactions: true,
          error: null,
        }).run(LoadTransactions.make({ accountId })),

      FailedRequest: ({ message: errMsg }) =>
        $.evolve({
          loadingAccounts: false,
          loadingTransactions: false,
          error: errMsg,
        }),

      DismissedError: () => $.evolve({ error: null }),

      UpdatedNewAccountName: ({ value }) =>
        $.evolve({ newAccountName: value, error: null }),
      UpdatedNewAccountType: ({ value }) =>
        $.evolve({ newAccountType: value, error: null }),
      UpdatedNewAccountBalance: ({ value }) =>
        $.evolve({ newAccountBalance: value, error: null }),

      SubmittedNewAccount: () => {
        const name = $.model.newAccountName.trim();
        if (name.length === 0) {
          return $.evolve({ error: "Account name cannot be empty." });
        }
        const initialBalanceCents = parseUsdToCents($.model.newAccountBalance);
        if (initialBalanceCents === null) {
          return $.evolve({
            error:
              "Initial balance must be a valid USD amount (e.g. 1250.00 or -450.25).",
          });
        }
        return $.evolve({ error: null }).run(
          CreateAccountCmd.make({
            name,
            type: $.model.newAccountType,
            initialBalanceCents,
          }),
        );
      },

      CreatedAccount: ({ account }) =>
        $.evolve({
          accounts: [...$.model.accounts, account],
          selectedAccountId: account.id,
          transactions: [],
          newAccountName: "",
          newAccountBalance: "0.00",
          error: null,
        }),

      StartedEditAccount: ({ account }) =>
        $.evolve({
          editingAccountId: account.id,
          editAccountName: account.name,
          editAccountType: account.type,
          editAccountBalance: formatCentsForInput(account.balanceCents),
          error: null,
        }),

      CancelledEditAccount: () => $.evolve({ editingAccountId: null }),
      UpdatedEditAccountName: ({ value }) =>
        $.evolve({ editAccountName: value, error: null }),
      UpdatedEditAccountType: ({ value }) =>
        $.evolve({ editAccountType: value, error: null }),
      UpdatedEditAccountBalance: ({ value }) =>
        $.evolve({ editAccountBalance: value, error: null }),

      SubmittedEditAccount: () => {
        const id = $.model.editingAccountId;
        if (id === null) return $.model;
        const name = $.model.editAccountName.trim();
        if (name.length === 0) {
          return $.evolve({ error: "Account name cannot be empty." });
        }
        const balanceCents = parseUsdToCents($.model.editAccountBalance);
        if (balanceCents === null) {
          return $.evolve({
            error: "Balance must be a valid USD amount.",
          });
        }
        return $.evolve({ error: null }).run(
          UpdateAccountCmd.make({
            id,
            input: {
              name,
              type: $.model.editAccountType,
              balanceCents,
            },
          }),
        );
      },

      UpdatedAccount: ({ account }) =>
        $.evolve({
          accounts: $.model.accounts.map((a) =>
            a.id === account.id ? account : a,
          ),
          editingAccountId: null,
          error: null,
        }),

      UpdatedNewTxDate: ({ value }) =>
        $.evolve({ newTxDate: value, error: null }),
      UpdatedNewTxMerchant: ({ value }) =>
        $.evolve({ newTxMerchant: value, error: null }),
      UpdatedNewTxDirection: ({ value }) =>
        $.evolve({ newTxDirection: value, error: null }),
      UpdatedNewTxAmount: ({ value }) =>
        $.evolve({ newTxAmount: value, error: null }),

      SubmittedNewTransaction: () => {
        const accountId = $.model.selectedAccountId;
        if (accountId === null) {
          return $.evolve({ error: "Select or create an Account first." });
        }
        const merchant = $.model.newTxMerchant.trim();
        if (merchant.length === 0) {
          return $.evolve({ error: "Merchant cannot be empty." });
        }
        const parsedCents = parseUsdToCents($.model.newTxAmount);
        if (parsedCents === null || parsedCents <= 0) {
          return $.evolve({
            error:
              "Amount must be a positive USD value (use Direction for outflow/inflow).",
          });
        }
        const amountCents =
          $.model.newTxDirection === "outflow" ? -parsedCents : parsedCents;

        return $.evolve({ error: null }).run(
          CreateTransactionCmd.make({
            accountId,
            input: {
              date: $.model.newTxDate.trim(),
              merchant,
              amountCents,
            },
          }),
        );
      },

      CreatedTransaction: ({ transaction }) => {
        const updatedAccounts = $.model.accounts.map((a) =>
          a.id === transaction.accountId
            ? {
                ...a,
                balanceCents: a.balanceCents + transaction.amountCents,
              }
            : a,
        );
        const updatedTransactions =
          $.model.selectedAccountId === transaction.accountId
            ? [transaction, ...$.model.transactions].sort(
                (a, b) =>
                  b.date.localeCompare(a.date) ||
                  b.createdAt.localeCompare(a.createdAt),
              )
            : $.model.transactions;
        const next = $.evolve({
          accounts: updatedAccounts,
          transactions: updatedTransactions,
          newTxMerchant: "",
          newTxAmount: "",
          error: null,
        });
        return refreshAfterTransactionChange(
          next,
          $.model.selectedAccountId,
          $.model.summaryMonth,
        );
      },

      RequestedConfirmTransfer: ({ transactionId, counterpartId }) =>
        $.evolve({ error: null }).run(
          ConfirmTransferCmd.make({ transactionId, counterpartId }),
        ),

      ConfirmedTransfer: ({ transaction, counterpart }) =>
        refreshAfterTransactionChange(
          $.evolve({
            transactions: replaceTransactions($.model.transactions, [
              transaction,
              counterpart,
            ]),
            error: null,
          }),
          $.model.selectedAccountId,
          $.model.summaryMonth,
        ),

      RequestedUnlinkTransfer: ({ transactionId }) =>
        $.evolve({ error: null }).run(
          UnlinkTransferCmd.make({ transactionId }),
        ),

      UnlinkedTransfer: ({ transaction, counterpart }) =>
        refreshAfterTransactionChange(
          $.evolve({
            transactions: replaceTransactions($.model.transactions, [
              transaction,
              counterpart,
            ]),
            error: null,
          }),
          $.model.selectedAccountId,
          $.model.summaryMonth,
        ),

      RequestedUpdateTransactionKind: ({ transactionId, kind }) =>
        $.evolve({ error: null }).run(
          UpdateTransactionKindCmd.make({ transactionId, kind }),
        ),

      UpdatedTransactionKind: ({ transaction }) =>
        refreshAfterTransactionChange(
          $.evolve({
            transactions: replaceTransactions($.model.transactions, [
              transaction,
            ]),
            error: null,
          }),
          $.model.selectedAccountId,
          $.model.summaryMonth,
        ),
    }),

  view: (h, model) => {
    const selectedAccount =
      model.accounts.find((a) => a.id === model.selectedAccountId) ?? null;

    return h.div.class("dent-shell").children(
      h.header.class("dent-header").children(
        h.div.class("dent-brand").children(
          h.h1.class("dent-title").children("dent"),
          h.p
            .class("dent-subtitle")
            .children("Self-hosted budgeting & debt payoff"),
        ),
      ),

      renderSummaryBar(h, model),

      renderTransferCandidatesBanner(h, model),

      model.error !== null
        ? h.div.class("dent-alert").attr("role", "alert").children(
            h.span.children(model.error),
            h.button
              .class("btn btn-ghost")
              .attr("type", "button")
              .on("click", Message.DismissedError())
              .children("Dismiss"),
          )
        : "",

      h.main.class("dent-grid").children(
        renderAccountPanel(h, model),
        renderTransactionPanel(h, model, selectedAccount),
      ),
    );
  },
});
