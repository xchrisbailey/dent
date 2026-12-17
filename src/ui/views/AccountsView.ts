import type { Html } from "effect/ui/html";
import { formatCents } from "../../domain/money.ts";
import { Message, type Model } from "../model.ts";
import {
  ACCOUNT_TYPE_OPTIONS,
  formatAccountType,
  parseAccountType,
  parseDirection,
  renderTransactionRow,
} from "./shared.ts";

export function renderAccountsView(h: Html.H<Message>, model: Model) {
  const selectedAccount =
    model.accounts.find((a) => a.id === model.selectedAccountId) ?? null;

  return h.div.class("dent-grid").children(
    // Left column: Accounts
    h.section.class("card accounts-panel").children(
      h.div.class("panel-head").children(h.h2.children("Accounts")),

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
                                  .selected(opt.value === model.editAccountType)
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

    // Right column: Selected Account Transactions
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
                  selectedAccount.balanceCents < 0 ? "negative" : "positive",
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
                      renderTransactionRow(h, tx, model.categories),
                    ),
                  ),
          ),
    ),
  );
}
