import { formatCents } from "../../domain/money.ts";
import { type DentView, Message, type Model } from "../model.ts";

export function renderSummaryBar(h: DentView, model: Model) {
  const summary = model.summary;
  const spendingText =
    summary !== null ? formatCents(summary.spendingCents) : "—";
  const incomeText = summary !== null ? formatCents(summary.incomeCents) : "—";
  const transfersText =
    summary !== null ? String(summary.transferCount) : "—";

  return h.section
    .class("card summary-bar")
    .attr("aria-label", "Spending and Income summary")
    .children(
      h.div.class("summary-metrics").children(
        h.div.class("summary-stat").children(
          h.span.class("summary-label").children("Spending"),
          h.span.class("summary-value amount negative").children(spendingText),
        ),
        h.div.class("summary-stat").children(
          h.span.class("summary-label").children("Income"),
          h.span.class("summary-value amount positive").children(incomeText),
        ),
        h.div.class("summary-stat").children(
          h.span.class("summary-label").children("Transfers"),
          h.span.class("summary-value amount").children(transfersText),
        ),
      ),
      h.div.class("summary-filter").children(
        h.label.attr("for", "summary-month").children("Summary month"),
        h.input
          .attrs({
            id: "summary-month",
            type: "month",
            placeholder: "All months",
          })
          .value(model.summaryMonth)
          .on("input", ({ value }) =>
            Message.UpdatedSummaryMonth({ value }),
          ),
      ),
    );
}
