import type { Html } from "effect/ui/html";
import { formatCents } from "../../domain/money.ts";
import type { MonthlyBudget, MonthlyBudgetCategory } from "../../domain/schemas.ts";
import { Message, type Model } from "../model.ts";

function formatSignedCents(cents: number): string {
  return cents > 0 ? `+${formatCents(cents)}` : formatCents(cents);
}

function renderBudgetSummaryCard(
  h: Html.H<Message>,
  model: Model,
  budget: MonthlyBudget,
) {
  const varianceClass =
    budget.surplusVarianceCents > 0
      ? "positive"
      : budget.surplusVarianceCents < 0
        ? "negative"
        : "";

  return h.section.class("card budget-summary-card").children(
    h.div.class("panel-head").children(
      h.div.children(
        h.h2.children("Monthly Budget & Surplus"),
        h.p
          .class("muted")
          .children(
            `Minimum Debt payments: ${formatCents(budget.minimumDebtPaymentsCents)}`,
          ),
      ),
      h.div.class("summary-filter").children(
        h.label.attr("for", "budget-month").children("Budget month"),
        h.input
          .attrs({
            id: "budget-month",
            type: "month",
            placeholder: "YYYY-MM",
          })
          .value(model.budgetMonth)
          .on("input", ({ value }) => Message.UpdatedBudgetMonth({ value })),
      ),
    ),

    h.div.class("budget-summary-grid").children(
      h.div.class("budget-stat").children(
        h.div.class("budget-stat-head").children(
          h.span.class("summary-label").children("Expected Income"),
          budget.isExpectedIncomeOverridden
            ? h.span.class("badge badge-override").children("Override")
            : "",
        ),
        model.editingMonthIncome
          ? h.form
              .class("inline-override-form")
              .on("submit", Message.SubmittedMonthIncomeOverride())
              .children(
                h.label
                  .attr("for", "override-expected-income")
                  .children("Override expected income ($)"),
                h.input
                  .attrs({
                    id: "override-expected-income",
                    type: "text",
                    inputmode: "decimal",
                  })
                  .value(model.monthIncomeOverrideInput)
                  .on("input", ({ value }) =>
                    Message.UpdatedMonthIncomeOverrideInput({ value }),
                  ),
                h.div.class("row-actions").children(
                  h.button
                    .class("btn btn-primary btn-sm")
                    .attr("type", "submit")
                    .children("Save Income Override"),
                  h.button
                    .class("btn btn-ghost btn-sm")
                    .attr("type", "button")
                    .on("click", Message.CancelledEditMonthIncomeOverride())
                    .children("Cancel"),
                ),
              )
          : h.div.class("budget-stat-body").children(
              h.span
                .class("summary-value amount")
                .children(formatCents(budget.effectiveExpectedIncomeCents)),
              h.div.class("row-actions").children(
                h.button
                  .class("btn btn-ghost btn-sm")
                  .attrs({
                    type: "button",
                    "aria-label": "Edit expected income override",
                  })
                  .on("click", Message.StartedEditMonthIncomeOverride())
                  .children("Override"),
                budget.isExpectedIncomeOverridden
                  ? h.button
                      .class("btn btn-ghost btn-sm")
                      .attrs({
                        type: "button",
                        "aria-label": "Reset expected income override",
                      })
                      .on("click", Message.ClearedMonthIncomeOverride())
                      .children("Reset")
                  : "",
              ),
            ),
      ),

      h.div.class("budget-stat").children(
        h.span.class("summary-label").children("Actual Income"),
        h.span
          .class("summary-value amount positive")
          .children(formatCents(budget.actualIncomeCents)),
        h.span
          .class(
            "muted amount",
            budget.anomalies.incomeVarianceCents >= 0 ? "positive" : "negative",
          )
          .children(
            `vs. expected: ${formatSignedCents(budget.anomalies.incomeVarianceCents)}`,
          ),
      ),

      h.div.class("budget-stat").children(
        h.span.class("summary-label").children("Planned Surplus"),
        h.span
          .class(
            "summary-value amount",
            budget.plannedSurplusCents >= 0 ? "positive" : "negative",
          )
          .children(formatCents(budget.plannedSurplusCents)),
        h.span
          .class("muted")
          .children(
            `Category budgets: ${formatCents(budget.totalCategoryBudgetsCents)}`,
          ),
      ),

      h.div.class("budget-stat").children(
        h.span.class("summary-label").children("Actual Surplus"),
        h.span
          .class(
            "summary-value amount",
            budget.actualSurplusCents >= 0 ? "positive" : "negative",
          )
          .children(formatCents(budget.actualSurplusCents)),
        h.span
          .class("amount", varianceClass)
          .children(
            `Variance: ${formatSignedCents(budget.surplusVarianceCents)}`,
          ),
        budget.bufferHoldbackCents > 0
          ? h.span
              .class("muted")
              .children(
                `Buffer held back: ${formatCents(budget.bufferHoldbackCents)}`,
              )
          : "",
      ),
    ),

    budget.transferCount > 0
      ? h.p
          .class("muted budget-transfer-note")
          .children(
            `${budget.transferCount} ${budget.transferCount === 1 ? "Transfer" : "Transfers"} excluded from spending and income.`,
          )
      : "",
  );
}

function renderAnomalyItem(
  h: Html.H<Message>,
  label: string,
  valueText: string,
  amountClass?: string,
) {
  return h.li.class("anomaly-item").children(
    h.span.class("anomaly-label").children(label),
    h.span.class("amount", amountClass ?? false).children(valueText),
  );
}

function renderAnomaliesCard(h: Html.H<Message>, budget: MonthlyBudget) {
  const { anomalies } = budget;
  const hasUncategorized = anomalies.uncategorizedTransactionCount > 0;
  const hasIncomeVariance = anomalies.incomeVarianceCents !== 0;
  const hasUnusualSigns = anomalies.unusualSignTransactions.length > 0;

  if (!hasUncategorized && !hasIncomeVariance && !hasUnusualSigns) {
    return "";
  }

  return h.section
    .class("card budget-anomalies")
    .attr("aria-label", "Budget anomalies")
    .children(
      h.div.class("panel-head").children(h.h3.children("Attention & Anomalies")),
      h.ul.class("anomaly-list").children(
        hasUncategorized
          ? renderAnomalyItem(
              h,
              "Uncategorized spending",
              `${anomalies.uncategorizedTransactionCount} Transaction(s) · ${formatCents(anomalies.uncategorizedSpendingCents)}`,
              "negative",
            )
          : "",
        hasIncomeVariance
          ? renderAnomalyItem(
              h,
              "Income variance",
              formatSignedCents(anomalies.incomeVarianceCents),
              anomalies.incomeVarianceCents >= 0 ? "positive" : "negative",
            )
          : "",
        anomalies.positiveSpendingCount > 0
          ? renderAnomalyItem(
              h,
              "Positive spending Transactions",
              `${anomalies.positiveSpendingCount} Transaction(s) · ${formatCents(anomalies.positiveSpendingCents)}`,
            )
          : "",
        anomalies.negativeIncomeCount > 0
          ? renderAnomalyItem(
              h,
              "Negative income Transactions",
              `${anomalies.negativeIncomeCount} Transaction(s) · ${formatCents(anomalies.negativeIncomeCents)}`,
              "negative",
            )
          : "",
      ),
      hasUnusualSigns
        ? h.ul.class("unusual-tx-list").children(
            ...anomalies.unusualSignTransactions.map((tx) =>
              h.li.class("unusual-tx-row").children(
                h.span.children(`${tx.date} · ${tx.merchant} (${tx.kind})`),
                h.span
                  .class("amount", tx.amountCents < 0 ? "negative" : "positive")
                  .children(formatCents(tx.amountCents)),
              ),
            ),
          )
        : "",
    );
}

function renderTemplateEditor(h: Html.H<Message>, model: Model) {
  return h.section.class("card").children(
    h.div.class("panel-head").children(h.h2.children("Default Budget Template")),
    h.form
      .class("stack-form template-form")
      .on("submit", Message.SubmittedBudgetTemplate())
      .children(
        h.div.class("field").children(
          h.label
            .attr("for", "template-expected-income")
            .children("Expected monthly net income ($)"),
          h.input
            .attrs({
              id: "template-expected-income",
              type: "text",
              inputmode: "decimal",
              placeholder: "0.00",
            })
            .value(model.templateIncomeInput)
            .on("input", ({ value }) =>
              Message.UpdatedTemplateIncomeInput({ value }),
            ),
        ),
        model.templateCategoryDrafts.length === 0
          ? h.p
              .class("muted")
              .children("Create Categories first to assign monthly limits.")
          : h.ul.class("template-cat-list").children(
              ...model.templateCategoryDrafts.map((cat) =>
                h.li.class("template-cat-row").children(
                  h.div.class("field").children(
                    h.label
                      .attr("for", `tpl-limit-${cat.categoryId}`)
                      .children(`Default limit for ${cat.categoryName} ($)`),
                    h.input
                      .attrs({
                        id: `tpl-limit-${cat.categoryId}`,
                        type: "text",
                        inputmode: "decimal",
                        placeholder: "0.00",
                      })
                      .value(cat.limitInput)
                      .on("input", ({ value }) =>
                        Message.UpdatedTemplateCategoryLimit({
                          categoryId: cat.categoryId,
                          value,
                        }),
                      ),
                  ),
                  h.div.class("checkbox-field").children(
                    h.input
                      .attrs({
                        id: `tpl-buffer-${cat.categoryId}`,
                        type: "checkbox",
                      })
                      .checked(cat.isBuffer)
                      .on("change", () =>
                        Message.ToggledTemplateCategoryBuffer({
                          categoryId: cat.categoryId,
                        }),
                      ),
                    h.label
                      .attr("for", `tpl-buffer-${cat.categoryId}`)
                      .children(
                        `Hold back ${cat.categoryName} as Buffer / Savings`,
                      ),
                  ),
                ),
              ),
            ),
        h.button
          .class("btn btn-primary")
          .attr("type", "submit")
          .children("Save Default Template"),
      ),
  );
}

function renderMonthlyCategoryRow(
  h: Html.H<Message>,
  model: Model,
  cat: MonthlyBudgetCategory,
) {
  const isEditing = model.editingMonthCategoryId === cat.categoryId;
  const pct =
    cat.effectiveLimitCents > 0
      ? Math.min(
          100,
          Math.max(0, Math.round((cat.actualSpentCents * 100) / cat.effectiveLimitCents)),
        )
      : cat.actualSpentCents > 0
        ? 100
        : 0;

  return h.li.class("budget-cat-row").children(
    h.div.class("budget-cat-head").children(
      h.div.class("budget-cat-title").children(
        h.span.class("item-name").children(cat.categoryName),
        cat.isBuffer
          ? h.span.class("badge badge-buffer").children("Buffer / Savings")
          : "",
        cat.isOverridden
          ? h.span.class("badge badge-override").children("Override")
          : "",
        cat.archivedAt !== null
          ? h.span.class("badge").children("Archived")
          : "",
      ),
      h.div.class("row-actions").children(
        h.button
          .class("btn btn-ghost btn-sm")
          .attrs({
            type: "button",
            "aria-label": `Override ${cat.categoryName}`,
          })
          .on("click", () =>
            Message.StartedEditMonthCategoryOverride({
              categoryId: cat.categoryId,
            }),
          )
          .children("Override"),
        cat.isOverridden
          ? h.button
              .class("btn btn-ghost btn-sm")
              .attrs({
                type: "button",
                "aria-label": `Reset ${cat.categoryName} to default`,
              })
              .on("click", () =>
                Message.ClearedMonthCategoryOverride({
                  categoryId: cat.categoryId,
                }),
              )
              .children("Reset")
          : "",
      ),
    ),

    h.div.class("budget-cat-metrics").children(
      h.span.children(`Budgeted: ${formatCents(cat.effectiveLimitCents)}`),
      cat.isOverridden
        ? h.span
            .class("muted")
            .children(`(Default: ${formatCents(cat.defaultLimitCents)})`)
        : "",
      h.span.children(`Spent: ${formatCents(cat.actualSpentCents)}`),
      cat.isBuffer
        ? h.span
            .class("badge badge-buffer")
            .children(`Held back: ${formatCents(cat.effectiveHoldbackCents)}`)
        : "",
      cat.overspentCents > 0
        ? h.span
            .class("amount negative")
            .children(`Overspent: ${formatCents(cat.overspentCents)}`)
        : h.span
            .class("amount positive")
            .children(`Remaining: ${formatCents(cat.remainingCents)}`),
    ),

    h.div.class("budget-progress").children(
      h.div
        .class(
          "budget-progress-fill",
          cat.overspentCents > 0 && "overspent",
          cat.isBuffer && "buffer",
        )
        .attr("style", `width: ${pct}%`),
    ),

    isEditing
      ? h.form
          .class("inline-override-form")
          .on("submit", Message.SubmittedMonthCategoryOverride())
          .children(
            h.div.class("field").children(
              h.label
                .attr("for", `override-cat-${cat.categoryId}`)
                .children(`Override limit for ${cat.categoryName} ($)`),
              h.input
                .attrs({
                  id: `override-cat-${cat.categoryId}`,
                  type: "text",
                  inputmode: "decimal",
                })
                .value(model.monthCategoryOverrideInput)
                .on("input", ({ value }) =>
                  Message.UpdatedMonthCategoryOverrideInput({ value }),
                ),
            ),
            h.div.class("row-actions").children(
              h.button
                .class("btn btn-primary btn-sm")
                .attr("type", "submit")
                .children("Save Override"),
              h.button
                .class("btn btn-ghost btn-sm")
                .attr("type", "button")
                .on("click", Message.CancelledEditMonthCategoryOverride())
                .children("Cancel"),
            ),
          )
      : "",
  );
}

function renderMonthlyBreakdownCard(
  h: Html.H<Message>,
  model: Model,
  budget: MonthlyBudget,
) {
  return h.section.class("card").children(
    h.div
      .class("panel-head")
      .children(h.h2.children(`Category Breakdown (${budget.month})`)),
    budget.categories.length === 0
      ? h.p
          .class("muted")
          .children("No Categories configured for this month.")
      : h.ul.class("budget-cat-list").children(
          ...budget.categories.map((cat) =>
            renderMonthlyCategoryRow(h, model, cat),
          ),
        ),
  );
}

export function renderBudgetView(h: Html.H<Message>, model: Model) {
  if (model.loadingBudget || model.monthlyBudget === null) {
    return h.section
      .class("card")
      .children(h.p.class("muted").children("Loading budget..."));
  }

  const budget = model.monthlyBudget;

  return h.div.class("budget-view").children(
    renderBudgetSummaryCard(h, model, budget),
    renderAnomaliesCard(h, budget),
    h.div.class("dent-grid").children(
      renderTemplateEditor(h, model),
      renderMonthlyBreakdownCard(h, model, budget),
    ),
  );
}
