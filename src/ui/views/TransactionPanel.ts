import { formatCents } from "../../domain/money.ts";
import { type Account } from "../../domain/schemas.ts";
import {
  type DentView,
  formatAccountType,
  formatTransactionKind,
  Message,
  type Model,
  parseDirection,
  parseTransactionKind,
  TRANSACTION_KIND_OPTIONS,
} from "../model.ts";

export function renderTransactionPanel(
  h: DentView,
  model: Model,
  selectedAccount: Account | null,
) {
  return h.section.class("card transactions-panel").children(
    selectedAccount === null
      ? h.div.class("empty-state").children(
          h.h2.children("Transactions"),
          h.p
            .class("muted")
            .children("Create or select an Account to view and record Transactions."),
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
              ? h.p
                  .class("muted")
                  .children("No transactions recorded for this Account yet.")
              : h.ul.class("tx-list").children(
                  ...model.transactions.map((tx) =>
                    h.li.class("tx-row").children(
                      h.div.class("tx-info").children(
                        h.div.class("tx-title-row").children(
                          h.span.class("tx-merchant").children(tx.merchant),
                          h.span
                            .class("badge", `kind-badge kind-${tx.kind}`)
                            .children(formatTransactionKind(tx.kind)),
                          tx.transferCandidateId !== null &&
                            tx.linkedTransferId === null
                            ? h.span
                                .class("badge candidate-badge")
                                .children("Candidate")
                            : "",
                        ),
                        h.span.class("tx-date").children(tx.date),
                      ),
                      h.div.class("tx-controls").children(
                        h.label
                          .class("sr-only")
                          .attr("for", `tx-kind-${tx.id}`)
                          .children(`Kind for ${tx.merchant}`),
                        h.select
                          .class("tx-kind-select")
                          .attrs({ id: `tx-kind-${tx.id}` })
                          .value(tx.kind)
                          .on("change", ({ value }) =>
                            Message.RequestedUpdateTransactionKind({
                              transactionId: tx.id,
                              kind: parseTransactionKind(value),
                            }),
                          )
                          .children(
                            ...TRANSACTION_KIND_OPTIONS.map((opt) =>
                              h.option
                                .attr("value", opt.value)
                                .selected(opt.value === tx.kind)
                                .children(opt.label),
                            ),
                          ),
                        tx.linkedTransferId !== null
                          ? h.button
                              .class("btn btn-ghost btn-sm")
                              .attr("type", "button")
                              .on("click", () =>
                                Message.RequestedUnlinkTransfer({
                                  transactionId: tx.id,
                                }),
                              )
                              .children("Unlink")
                          : "",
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
  );
}
