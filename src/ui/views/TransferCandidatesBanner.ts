import { formatCents } from "../../domain/money.ts";
import { type DentView, Message, type Model } from "../model.ts";

export function renderTransferCandidatesBanner(h: DentView, model: Model) {
  if (model.transferCandidates.length === 0) {
    return "";
  }

  const accountNameById = new Map(model.accounts.map((a) => [a.id, a.name]));

  return h.section
    .class("card transfer-banner")
    .attr("aria-label", "Suggested Transfers")
    .children(
      h.div.class("panel-head").children(
        h.h2.children("Suggested Transfers"),
        h.span
          .class("badge")
          .children(`${model.transferCandidates.length} pending`),
      ),
      h.ul.class("candidate-list").children(
        ...model.transferCandidates.map(({ transaction, counterpart }) => {
          const fromName =
            accountNameById.get(transaction.accountId) ?? "Unknown Account";
          const toName =
            accountNameById.get(counterpart.accountId) ?? "Unknown Account";
          const absAmount = formatCents(Math.abs(transaction.amountCents));

          return h.li.class("candidate-row").children(
            h.div.class("candidate-info").children(
              h.span
                .class("candidate-route")
                .children(`${fromName} → ${toName}`),
              h.span
                .class("candidate-meta")
                .children(
                  `${transaction.date} · ${transaction.merchant} / ${counterpart.merchant}`,
                ),
            ),
            h.div.class("candidate-actions").children(
              h.span.class("amount").children(absAmount),
              h.button
                .class("btn btn-primary btn-sm")
                .attr("type", "button")
                .on("click", () =>
                  Message.RequestedConfirmTransfer({
                    transactionId: transaction.id,
                    counterpartId: counterpart.id,
                  }),
                )
                .children("Confirm Transfer"),
            ),
          );
        }),
      ),
    );
}
