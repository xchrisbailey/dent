import type { Html } from "effect/ui/html";
import { Message, type Model } from "../model.ts";
import { renderTransactionRow } from "./shared.ts";

export function renderTransactionsView(h: Html.H<Message>, model: Model) {
  const accountNames = new Map(model.accounts.map((a) => [a.id, a.name]));

  return h.section.class("card").children(
    h.div.class("panel-head").children(
      h.h2.children("All Transactions"),
      h.button
        .class("btn btn-ghost btn-sm")
        .attr("type", "button")
        .on("click", Message.ClearedTxFilters())
        .children("Clear filters"),
    ),

    h.div.class("filter-bar").children(
      h.div.class("field").children(
        h.label.attr("for", "filter-month").children("Filter month"),
        h.input
          .attrs({
            id: "filter-month",
            type: "month",
            placeholder: "YYYY-MM",
          })
          .value(model.filterMonth)
          .on("input", ({ value }) => Message.UpdatedFilterMonth({ value })),
      ),
      h.div.class("field").children(
        h.label.attr("for", "filter-account").children("Filter Account"),
        h.select
          .attrs({ id: "filter-account" })
          .value(model.filterAccountId)
          .on("change", ({ value }) =>
            Message.UpdatedFilterAccount({ value }),
          )
          .children(
            h.option
              .attr("value", "")
              .selected(model.filterAccountId === "")
              .children("All Accounts"),
            ...model.accounts.map((acc) =>
              h.option
                .attr("value", acc.id)
                .selected(acc.id === model.filterAccountId)
                .children(acc.name),
            ),
          ),
      ),
      h.div.class("field").children(
        h.label.attr("for", "filter-category").children("Filter Category"),
        h.select
          .attrs({ id: "filter-category" })
          .value(model.filterCategoryId)
          .on("change", ({ value }) =>
            Message.UpdatedFilterCategory({ value }),
          )
          .children(
            h.option
              .attr("value", "")
              .selected(model.filterCategoryId === "")
              .children("All Categories"),
            ...model.categories.map((cat) =>
              h.option
                .attr("value", cat.id)
                .selected(cat.id === model.filterCategoryId)
                .children(
                  cat.archivedAt !== null
                    ? `${cat.name} (Archived)`
                    : cat.name,
                ),
            ),
          ),
      ),
      h.div.class("field").children(
        h.label.attr("for", "filter-search").children("Search merchant"),
        h.input
          .attrs({
            id: "filter-search",
            type: "search",
            placeholder: "Search merchant...",
          })
          .value(model.filterSearch)
          .on("input", ({ value }) => Message.UpdatedFilterSearch({ value })),
      ),
      h.div.class("field checkbox-field").children(
        h.input
          .attrs({ id: "filter-uncategorized", type: "checkbox" })
          .checked(model.filterUncategorized)
          .on("change", Message.ToggledFilterUncategorized()),
        h.label
          .attr("for", "filter-uncategorized")
          .children("Uncategorized only"),
      ),
    ),

    model.loadingAllTransactions
      ? h.p.class("muted").children("Loading transactions...")
      : model.allTransactions.length === 0
        ? h.p.class("muted").children(
            "No Transactions match the current filters.",
          )
        : h.ul.class("tx-list").children(
            ...model.allTransactions.map((tx) =>
              renderTransactionRow(
                h,
                tx,
                model.categories,
                accountNames.get(tx.accountId),
              ),
            ),
          ),
  );
}
