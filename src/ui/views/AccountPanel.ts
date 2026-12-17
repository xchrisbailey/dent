import { formatCents } from "../../domain/money.ts";
import {
  ACCOUNT_TYPE_OPTIONS,
  type DentView,
  formatAccountType,
  Message,
  type Model,
  parseAccountType,
} from "../model.ts";

export function renderAccountPanel(h: DentView, model: Model) {
  return h.section.class("card accounts-panel").children(
    h.div.class("panel-head").children(h.h2.children("Accounts")),

    model.loadingAccounts
      ? h.p.class("muted").children("Loading accounts...")
      : model.accounts.length === 0
        ? h.p
            .class("muted")
            .children("No accounts yet. Add your first manual Account below.")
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
                    .on("click", () => Message.StartedEditAccount({ account }))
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
            h.label.attr("for", "new-account-type").children("Account type"),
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
  );
}
