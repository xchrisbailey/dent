import { Effect, Layer, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { formatCents, parseUsdToCents } from "../domain/money.ts";
import {
  Account,
  AccountType,
  CreateAccountInput,
  CreateTransactionInput,
  Transaction,
  UpdateAccountInput,
} from "../domain/schemas.ts";
import { ApiClient } from "./ApiClient.ts";

const ACCOUNT_TYPE_OPTIONS: ReadonlyArray<{
  readonly value: AccountType;
  readonly label: string;
}> = [
  { value: "checking", label: "Checking" },
  { value: "savings", label: "Savings" },
  { value: "credit_card", label: "Credit Card" },
  { value: "loan", label: "Loan" },
];

function formatAccountType(type: AccountType): string {
  return (
    ACCOUNT_TYPE_OPTIONS.find((opt) => opt.value === type)?.label ?? type
  );
}

function centsToInputValue(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${negative ? "-" : ""}${dollars}.${String(rem).padStart(2, "0")}`;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

const TxDirection = Schema.Literals(["outflow", "inflow"]);
type TxDirection = typeof TxDirection.Type;

const Model = Schema.Struct({
  accounts: Schema.Array(Account),
  selectedAccountId: Schema.NullOr(Schema.String),
  transactions: Schema.Array(Transaction),
  loadingAccounts: Schema.Boolean,
  loadingTransactions: Schema.Boolean,
  error: Schema.NullOr(Schema.String),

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
});
type Model = typeof Model.Type;

const Message = UiSchema.TaggedEnum({
  LoadedAccounts: { accounts: Schema.Array(Account) },
  LoadedTransactions: {
    accountId: Schema.String,
    transactions: Schema.Array(Transaction),
  },
  SelectedAccount: { accountId: Schema.String },
  FailedRequest: { message: Schema.String },
  DismissedError: {},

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
});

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

export const DentCommandsLive = Layer.mergeAll(
  LoadAccounts.layer,
  CreateAccountCmd.layer,
  UpdateAccountCmd.layer,
  LoadTransactions.layer,
  CreateTransactionCmd.layer,
);

function parseAccountType(raw: string): AccountType {
  if (
    raw === "checking" ||
    raw === "savings" ||
    raw === "credit_card" ||
    raw === "loan"
  ) {
    return raw;
  }
  return "checking";
}

function parseDirection(raw: string): TxDirection {
  return raw === "inflow" ? "inflow" : "outflow";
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
    }).run(LoadAccounts.make()),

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
            error: "Initial balance must be a valid USD amount (e.g. 1250.00 or -450.25).",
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
          editAccountBalance: centsToInputValue(account.balanceCents),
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
        if (parsedCents === null || parsedCents === 0) {
          return $.evolve({
            error: "Amount must be a non-zero USD value (e.g. 24.50).",
          });
        }
        const absCents = Math.abs(parsedCents);
        const amountCents =
          $.model.newTxDirection === "outflow" ? -absCents : absCents;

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
        const updatedTransactions = [transaction, ...$.model.transactions].sort(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            b.createdAt.localeCompare(a.createdAt),
        );
        return $.evolve({
          accounts: updatedAccounts,
          transactions: updatedTransactions,
          newTxMerchant: "",
          newTxAmount: "",
          error: null,
        });
      },
    }),

  view: (h, model) => {
    const selectedAccount =
      model.accounts.find((a) => a.id === model.selectedAccountId) ?? null;

    return h.div.class("dent-shell").children(
      h.header.class("dent-header").children(
        h.div.class("dent-brand").children(
          h.h1.class("dent-title").children("dent"),
          h.p.class("dent-subtitle").children(
            "Self-hosted budgeting & debt payoff",
          ),
        ),
      ),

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
        // Left column: Accounts
        h.section.class("card accounts-panel").children(
          h.div.class("panel-head").children(
            h.h2.children("Accounts"),
          ),

          model.loadingAccounts
            ? h.p.class("muted").children("Loading accounts...")
            : model.accounts.length === 0
              ? h.p.class("muted").children(
                  "No accounts yet. Add your first manual Account below.",
                )
              : h.ul.class("account-list").children(
                  ...model.accounts.map((account) => {
                    const isSelected = account.id === model.selectedAccountId;
                    const isEditing = account.id === model.editingAccountId;

                    if (isEditing) {
                      return h.li.class("account-card editing").children(
                        h.form
                          .class("stack-form")
                          .on("submit", Message.SubmittedEditAccount())
                          .children(
                            h.div.class("field").children(
                              h.label
                                .attr("for", `edit-name-${account.id}`)
                                .children("Edit account name"),
                              h.input
                                .attrs({
                                  id: `edit-name-${account.id}`,
                                  type: "text",
                                })
                                .value(model.editAccountName)
                                .on("input", ({ value }) =>
                                  Message.UpdatedEditAccountName({ value }),
                                ),
                            ),
                            h.div.class("field").children(
                              h.label
                                .attr("for", `edit-type-${account.id}`)
                                .children("Edit account type"),
                              h.select
                                .attrs({ id: `edit-type-${account.id}` })
                                .value(model.editAccountType)
                                .on("change", ({ value }) =>
                                  Message.UpdatedEditAccountType({
                                    value: parseAccountType(value),
                                  }),
                                )
                                .children(
                                  ...ACCOUNT_TYPE_OPTIONS.map((opt) =>
                                    h.option
                                      .attr("value", opt.value)
                                      .selected(
                                        opt.value === model.editAccountType,
                                      )
                                      .children(opt.label),
                                  ),
                                ),
                            ),
                            h.div.class("field").children(
                              h.label
                                .attr("for", `edit-balance-${account.id}`)
                                .children("Edit balance ($)"),
                              h.input
                                .attrs({
                                  id: `edit-balance-${account.id}`,
                                  type: "text",
                                  inputmode: "decimal",
                                })
                                .value(model.editAccountBalance)
                                .on("input", ({ value }) =>
                                  Message.UpdatedEditAccountBalance({ value }),
                                ),
                            ),
                            h.div.class("row-actions").children(
                              h.button
                                .class("btn btn-primary")
                                .attr("type", "submit")
                                .children("Save"),
                              h.button
                                .class("btn btn-ghost")
                                .attr("type", "button")
                                .on("click", Message.CancelledEditAccount())
                                .children("Cancel"),
                            ),
                          ),
                      );
                    }

                    return h.li
                      .class("account-card", isSelected && "selected")
                      .children(
                        h.button
                          .class("account-select")
                          .attr("type", "button")
                          .on("click", () =>
                            Message.SelectedAccount({ accountId: account.id }),
                          )
                          .children(
                            h.div.class("account-meta").children(
                              h.span.class("account-name").children(account.name),
                              h.span
                                .class("badge")
                                .children(formatAccountType(account.type)),
                            ),
                            h.span
                              .class(
                                "amount",
                                account.balanceCents < 0 ? "negative" : "positive",
                              )
                              .children(formatCents(account.balanceCents)),
                          ),
                        h.button
                          .class("btn btn-ghost btn-sm")
                          .attr("type", "button")
                          .on("click", () =>
                            Message.StartedEditAccount({ account }),
                          )
                          .children("Edit"),
                      );
                  }),
                ),

          h.form
            .class("stack-form add-account-form")
            .on("submit", Message.SubmittedNewAccount())
            .children(
              h.h3.children("Add manual Account"),
              h.div.class("field").children(
                h.label.attr("for", "new-account-name").children("Account name"),
                h.input
                  .attrs({
                    id: "new-account-name",
                    type: "text",
                    placeholder: "e.g. Main Checking",
                  })
                  .value(model.newAccountName)
                  .on("input", ({ value }) =>
                    Message.UpdatedNewAccountName({ value }),
                  ),
              ),
              h.div.class("field-row").children(
                h.div.class("field").children(
                  h.label
                    .attr("for", "new-account-type")
                    .children("Account type"),
                  h.select
                    .attrs({ id: "new-account-type" })
                    .value(model.newAccountType)
                    .on("change", ({ value }) =>
                      Message.UpdatedNewAccountType({
                        value: parseAccountType(value),
                      }),
                    )
                    .children(
                      ...ACCOUNT_TYPE_OPTIONS.map((opt) =>
                        h.option
                          .attr("value", opt.value)
                          .selected(opt.value === model.newAccountType)
                          .children(opt.label),
                      ),
                    ),
                ),
                h.div.class("field").children(
                  h.label
                    .attr("for", "new-account-balance")
                    .children("Initial balance ($)"),
                  h.input
                    .attrs({
                      id: "new-account-balance",
                      type: "text",
                      inputmode: "decimal",
                      placeholder: "0.00",
                    })
                    .value(model.newAccountBalance)
                    .on("input", ({ value }) =>
                      Message.UpdatedNewAccountBalance({ value }),
                    ),
                ),
              ),
              h.button
                .class("btn btn-primary")
                .attr("type", "submit")
                .children("Add Account"),
            ),
        ),

        // Right column: Transactions
        h.section.class("card transactions-panel").children(
          selectedAccount === null
            ? h.div.class("empty-state").children(
                h.h2.children("Transactions"),
                h.p.class("muted").children(
                  "Create or select an Account to view and record Transactions.",
                ),
              )
            : h.div.class("tx-workspace").children(
                h.div.class("panel-head").children(
                  h.div.children(
                    h.h2.children(selectedAccount.name),
                    h.span
                      .class("badge")
                      .children(formatAccountType(selectedAccount.type)),
                  ),
                  h.div
                    .class(
                      "hero-balance",
                      selectedAccount.balanceCents < 0
                        ? "negative"
                        : "positive",
                    )
                    .children(formatCents(selectedAccount.balanceCents)),
                ),

                h.form
                  .class("stack-form add-tx-form")
                  .on("submit", Message.SubmittedNewTransaction())
                  .children(
                    h.h3.children("Add Transaction"),
                    h.div.class("field-row").children(
                      h.div.class("field").children(
                        h.label.attr("for", "tx-date").children("Date"),
                        h.input
                          .attrs({
                            id: "tx-date",
                            type: "date",
                          })
                          .value(model.newTxDate)
                          .on("input", ({ value }) =>
                            Message.UpdatedNewTxDate({ value }),
                          ),
                      ),
                      h.div.class("field").children(
                        h.label.attr("for", "tx-direction").children("Direction"),
                        h.select
                          .attrs({ id: "tx-direction" })
                          .value(model.newTxDirection)
                          .on("change", ({ value }) =>
                            Message.UpdatedNewTxDirection({
                              value: parseDirection(value),
                            }),
                          )
                          .children(
                            h.option
                              .attr("value", "outflow")
                              .selected(model.newTxDirection === "outflow")
                              .children("Outflow (-)"),
                            h.option
                              .attr("value", "inflow")
                              .selected(model.newTxDirection === "inflow")
                              .children("Inflow (+)"),
                          ),
                      ),
                    ),
                    h.div.class("field-row").children(
                      h.div.class("field").children(
                        h.label.attr("for", "tx-merchant").children("Merchant"),
                        h.input
                          .attrs({
                            id: "tx-merchant",
                            type: "text",
                            placeholder: "e.g. Trader Joe's",
                          })
                          .value(model.newTxMerchant)
                          .on("input", ({ value }) =>
                            Message.UpdatedNewTxMerchant({ value }),
                          ),
                      ),
                      h.div.class("field").children(
                        h.label.attr("for", "tx-amount").children("Amount ($)"),
                        h.input
                          .attrs({
                            id: "tx-amount",
                            type: "text",
                            inputmode: "decimal",
                            placeholder: "25.00",
                          })
                          .value(model.newTxAmount)
                          .on("input", ({ value }) =>
                            Message.UpdatedNewTxAmount({ value }),
                          ),
                      ),
                    ),
                    h.button
                      .class("btn btn-primary")
                      .attr("type", "submit")
                      .children("Add Transaction"),
                  ),

                model.loadingTransactions
                  ? h.p.class("muted").children("Loading transactions...")
                  : model.transactions.length === 0
                    ? h.p.class("muted").children(
                        "No transactions recorded for this Account yet.",
                      )
                    : h.ul.class("tx-list").children(
                        ...model.transactions.map((tx) =>
                          h.li.class("tx-row").children(
                            h.div.class("tx-info").children(
                              h.span.class("tx-merchant").children(tx.merchant),
                              h.span.class("tx-date").children(tx.date),
                            ),
                            h.span
                              .class(
                                "amount",
                                tx.amountCents < 0 ? "negative" : "positive",
                              )
                              .children(formatCents(tx.amountCents)),
                          ),
                        ),
                      ),
              ),
        ),
      ),
    );
  },
});
