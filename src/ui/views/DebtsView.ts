import type { Html } from "effect/ui/html";
import { formatBps, formatCents } from "../../domain/money.ts";
import {
  deriveOwedPrincipalCents,
  isLiabilityAccountType,
} from "../../domain/payoff.ts";
import type {
  Account,
  Debt,
  DebtDueDateItem,
  DebtDueDates,
  DebtProgress,
  DueDateStatus,
  PayoffPlan,
  PayoffStrategySummary,
} from "../../domain/schemas.ts";
import { Message, type Model } from "../model.ts";
import { formatAccountType } from "./shared.ts";

const SERIES_COLORS = [
  "#0f766e",
  "#d97706",
  "#64748b",
  "#db2777",
  "#0284c7",
  "#dc2626",
] as const;

function dueStatusBadge(status: DueDateStatus): {
  readonly label: string;
  readonly className: string;
} {
  switch (status) {
    case "paid":
      return { label: "Paid", className: "badge-active" };
    case "due_soon":
      return { label: "Due soon", className: "badge-warning" };
    case "overdue":
      return { label: "Overdue", className: "badge-error" };
    case "upcoming":
      return { label: "Upcoming", className: "" };
  }
}

function renderDebtProgressCard(
  h: Html.H<Message>,
  progress: DebtProgress | null,
) {
  if (progress === null) {
    return "";
  }

  const paidDownCents = Math.max(
    0,
    progress.peakTotalBalanceCents - progress.currentTotalBalanceCents,
  );
  const { series } = progress;

  const width = 640;
  const height = 220;
  const padLeft = 72;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 34;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const maxBalanceCents = Math.max(
    100,
    progress.peakTotalBalanceCents,
    ...series.map((p) => p.totalBalanceCents),
  );
  const xForIndex = (idx: number, count: number): number =>
    count <= 1
      ? padLeft + plotWidth / 2
      : padLeft + (idx / (count - 1)) * plotWidth;
  const yForBalance = (cents: number): number =>
    padTop + plotHeight - (cents / maxBalanceCents) * plotHeight;

  const totalPoints = series
    .map(
      (point, idx) =>
        `${xForIndex(idx, series.length).toFixed(1)},${yForBalance(point.totalBalanceCents).toFixed(1)}`,
    )
    .join(" ");

  const perDebtLines = progress.debts.map((debtSummary, debtIdx) => {
    const color = SERIES_COLORS[debtIdx % SERIES_COLORS.length]!;
    const coords = series.flatMap((point, idx) => {
      const match = point.debts.find((d) => d.debtId === debtSummary.debtId);
      if (!match) return [];
      return [
        {
          x: xForIndex(idx, series.length),
          y: yForBalance(match.balanceCents),
        },
      ];
    });
    return { debtSummary, color, coords };
  });

  const yTicks = [maxBalanceCents, Math.round(maxBalanceCents / 2), 0];

  return h.section.class("card").children(
    h.div.class("panel-head").children(
      h.div.children(
        h.h2.children("Debt Progress Over Time"),
        h.p
          .class("muted")
          .children("Append-only historical balance snapshots across all Debts"),
      ),
      h.div.class("progress-summary-pills").children(
        h.div.class("progress-pill").children(
          h.span.class("summary-label").children("Peak Total"),
          h.span
            .class("amount")
            .children(formatCents(progress.peakTotalBalanceCents)),
        ),
        h.div.class("progress-pill").children(
          h.span.class("summary-label").children("Current Total"),
          h.span
            .class("amount")
            .children(formatCents(progress.currentTotalBalanceCents)),
        ),
        h.div.class("progress-pill").children(
          h.span.class("summary-label").children("Paid Down"),
          h.span.class("amount positive").children(formatCents(paidDownCents)),
        ),
      ),
    ),

    series.length === 0
      ? h.p
          .class("muted")
          .children(
            "No balance snapshots yet. Add or update a Debt to track progress over time.",
          )
      : h.div.class("progress-chart-wrap").children(
          h.svg
            .class("debt-progress-svg")
            .attrs({
              role: "img",
              "aria-label": "Debt progress over time chart",
              viewBox: `0 0 ${width} ${height}`,
            })
            .children(
              ...yTicks.map((tick) => {
                const y = yForBalance(tick);
                return h.g.children(
                  h.line.attrs({
                    x1: String(padLeft),
                    y1: y.toFixed(1),
                    x2: String(width - padRight),
                    y2: y.toFixed(1),
                    class: "progress-grid-line",
                  }),
                  h.svgText
                    .attrs({
                      x: String(padLeft - 8),
                      y: (y + 4).toFixed(1),
                      "text-anchor": "end",
                      class: "progress-axis-label",
                    })
                    .children(formatCents(tick)),
                );
              }),
              ...perDebtLines.map(({ debtSummary, color, coords }) =>
                coords.length >= 2
                  ? h.polyline.attrs({
                      fill: "none",
                      stroke: color,
                      "stroke-width": "2",
                      "stroke-dasharray":
                        debtSummary.status === "paid_off" ? "4 3" : "none",
                      points: coords
                        .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
                        .join(" "),
                    })
                  : coords.length === 1
                    ? h.circle.attrs({
                        cx: coords[0]!.x.toFixed(1),
                        cy: coords[0]!.y.toFixed(1),
                        r: "3.5",
                        fill: color,
                      })
                    : "",
              ),
              series.length >= 2
                ? h.polyline.attrs({
                    fill: "none",
                    class: "progress-line-total",
                    "stroke-width": "3",
                    points: totalPoints,
                  })
                : "",
              ...series.map((point, idx) =>
                h.circle.attrs({
                  cx: xForIndex(idx, series.length).toFixed(1),
                  cy: yForBalance(point.totalBalanceCents).toFixed(1),
                  r: "4",
                  class: "progress-point-total",
                }),
              ),
              h.svgText
                .attrs({
                  x: String(padLeft),
                  y: String(height - 8),
                  "text-anchor": "start",
                  class: "progress-axis-label",
                })
                .children(series[0]!.recordedAt.slice(0, 10)),
              series.length > 1
                ? h.svgText
                    .attrs({
                      x: String(width - padRight),
                      y: String(height - 8),
                      "text-anchor": "end",
                      class: "progress-axis-label",
                    })
                    .children(series[series.length - 1]!.recordedAt.slice(0, 10))
                : "",
            ),

          h.ul.class("progress-legend").children(
            ...perDebtLines.map(({ debtSummary, color }) =>
              h.li.class("progress-legend-item").children(
                h.div.class("progress-legend-title").children(
                  h.span
                    .class("legend-swatch")
                    .style({ backgroundColor: color }),
                  h.span.class("item-name").children(debtSummary.debtName),
                  debtSummary.status === "paid_off"
                    ? h.span.class("badge badge-active").children("Paid off")
                    : "",
                ),
                h.div.class("progress-legend-metrics").children(
                  h.span
                    .class("muted")
                    .children(
                      `Start ${formatCents(debtSummary.startingBalanceCents)}`,
                    ),
                  h.span
                    .class("amount")
                    .children(
                      `Now ${formatCents(debtSummary.currentBalanceCents)}`,
                    ),
                  h.span
                    .class("muted")
                    .children(
                      `${debtSummary.snapshots.length} ${debtSummary.snapshots.length === 1 ? "snapshot" : "snapshots"}`,
                    ),
                ),
              ),
            ),
          ),
        ),
  );
}

function renderDueDatesCard(
  h: Html.H<Message>,
  model: Model,
  dueDates: DebtDueDates | null,
) {
  if (dueDates === null) {
    return "";
  }

  return h.section.class("card").children(
    h.div.class("panel-head").children(
      h.div.children(
        h.h2.children("Upcoming Due Dates"),
        h.p
          .class("muted")
          .children(`Month ${dueDates.month} · As of ${dueDates.asOfDate}`),
      ),
      h.div.class("summary-filter").children(
        h.label.attr("for", "debt-due-month").children("Reminder month"),
        h.input
          .attrs({
            id: "debt-due-month",
            type: "month",
            placeholder: dueDates.month,
            "aria-label": "Due dates month",
          })
          .value(model.dueDatesMonth)
          .on("input", ({ value }) => Message.UpdatedDueDatesMonth({ value })),
      ),
    ),

    dueDates.items.length === 0
      ? h.p
          .class("muted")
          .children("No active Debts with upcoming due dates.")
      : h.ul.class("due-dates-list").children(
          ...dueDates.items.map((item) => {
            const badge = dueStatusBadge(item.status);
            return h.li.class("due-date-row").children(
              h.div.class("due-date-main").children(
                h.div.class("debt-card-title").children(
                  h.span.class("item-name").children(item.debtName),
                  h.span
                    .class("badge", badge.className)
                    .children(badge.label),
                  item.paidSource === "transfer"
                    ? h.span
                        .class("badge badge-override")
                        .children("Auto-cleared via Transfer")
                    : item.paidSource === "manual"
                      ? h.span.class("badge").children("Marked paid")
                      : "",
                ),
                h.div.class("debt-card-meta").children(
                  h.span.children(`Due ${item.dueDate}`),
                  h.span.children(
                    `Min: ${formatCents(item.minimumPaymentCents)}`,
                  ),
                  item.transferPaidCents > 0
                    ? h.span.children(
                        `Transfers: ${formatCents(item.transferPaidCents)}`,
                      )
                    : "",
                ),
              ),
              h.div.class("row-actions").children(
                item.paidSource === "transfer"
                  ? h.span
                      .class("muted")
                      .children(
                        `Paid via Transfer (${formatCents(item.transferPaidCents)})`,
                      )
                  : item.paidSource === "manual"
                    ? h.button
                        .class("btn btn-ghost btn-sm")
                        .attrs({
                          type: "button",
                          "aria-label": `Unmark ${item.debtName} paid`,
                        })
                        .on("click", () =>
                          Message.ClickedUnmarkDebtPaid({
                            debtId: item.debtId,
                            month: dueDates.month,
                          }),
                        )
                        .children("Unmark paid")
                    : h.button
                        .class("btn btn-primary btn-sm")
                        .attrs({
                          type: "button",
                          "aria-label": `Mark ${item.debtName} paid`,
                        })
                        .on("click", () =>
                          Message.ClickedMarkDebtPaid({
                            debtId: item.debtId,
                            month: dueDates.month,
                          }),
                        )
                        .children("Mark paid"),
              ),
            );
          }),
        ),
  );
}

function renderStrategySummaryBox(
  h: Html.H<Message>,
  title: string,
  summary: PayoffStrategySummary,
  isActive: boolean,
) {
  const orderText =
    summary.payoffOrder.length > 0
      ? summary.payoffOrder.map((p) => p.debtName).join(" -> ")
      : "—";

  return h.div.class("strategy-card", isActive && "active").children(
    h.div.class("strategy-card-head").children(
      h.h3.children(title),
      isActive ? h.span.class("badge badge-override").children("Selected") : "",
    ),
    h.div.class("strategy-metrics").children(
      h.div.class("strategy-metric").children(
        h.span.class("summary-label").children("Debt-Free Date"),
        h.span
          .class("amount", summary.debtFreeDate === null && "negative")
          .children(summary.debtFreeDate ?? "Not reachable"),
      ),
      h.div.class("strategy-metric").children(
        h.span.class("summary-label").children("Months"),
        h.span
          .class("amount")
          .children(
            summary.monthsToPayoff !== null
              ? String(summary.monthsToPayoff)
              : "—",
          ),
      ),
      h.div.class("strategy-metric").children(
        h.span.class("summary-label").children("Total Interest"),
        h.span
          .class("amount")
          .children(formatCents(summary.totalInterestCents)),
      ),
      h.div.class("strategy-metric").children(
        h.span.class("summary-label").children("Total Paid"),
        h.span.class("amount").children(formatCents(summary.totalPaidCents)),
      ),
    ),
    h.p.class("muted strategy-order").children(`Payoff order: ${orderText}`),
  );
}

function renderPayoffHeroCard(
  h: Html.H<Message>,
  model: Model,
  plan: PayoffPlan,
) {
  const activeStrategyLabel =
    plan.strategy === "avalanche" ? "Avalanche" : "Snowball";
  const statusBadgeText =
    plan.monthsToPayoff === 0
      ? "Debt-free"
      : plan.monthsToPayoff !== null
        ? `${plan.monthsToPayoff} ${plan.monthsToPayoff === 1 ? "month" : "months"}`
        : "Needs attention";

  return h.section.class("card payoff-hero-card").children(
    h.div.class("panel-head").children(
      h.div.children(
        h.h2.children("Debts & Payoff Plan"),
        h.p
          .class("muted")
          .children(
            `Active: ${activeStrategyLabel} · Starting ${plan.month}`,
          ),
      ),
      h.div.class("strategy-toggle").children(
        h.button
          .class(
            "btn btn-sm",
            model.payoffStrategy === "avalanche" ? "btn-primary" : "btn-ghost",
          )
          .attr("type", "button")
          .on("click", () =>
            Message.SelectedPayoffStrategy({ strategy: "avalanche" }),
          )
          .children("Avalanche (Highest APR)"),
        h.button
          .class(
            "btn btn-sm",
            model.payoffStrategy === "snowball" ? "btn-primary" : "btn-ghost",
          )
          .attr("type", "button")
          .on("click", () =>
            Message.SelectedPayoffStrategy({ strategy: "snowball" }),
          )
          .children("Snowball (Smallest Balance)"),
      ),
    ),

    h.div.class("budget-summary-grid").children(
      h.div.class("budget-stat").children(
        h.div.class("budget-stat-head").children(
          h.span.class("summary-label").children("Debt-Free Date"),
          h.span
            .class(
              "badge",
              plan.debtFreeDate === null ? "badge-error" : "badge-active",
            )
            .children(statusBadgeText),
        ),
        h.span
          .class(
            "summary-value amount",
            plan.debtFreeDate === null ? "negative" : "positive",
          )
          .children(plan.debtFreeDate ?? "Not reachable"),
      ),
      h.div.class("budget-stat").children(
        h.span.class("summary-label").children("Total Active Debt"),
        h.span
          .class("summary-value amount")
          .children(formatCents(plan.totalDebtBalanceCents)),
        h.span
          .class("muted")
          .children(
            `Minimums: ${formatCents(plan.totalMinimumPaymentsCents)}/mo`,
          ),
      ),
      h.div.class("budget-stat").children(
        h.span.class("summary-label").children("Monthly Surplus"),
        h.span
          .class(
            "summary-value amount",
            plan.monthlySurplusCents >= 0 ? "positive" : "negative",
          )
          .children(formatCents(plan.monthlySurplusCents)),
        h.span.class("muted").children("Swept to priority Debt"),
      ),
      h.div.class("budget-stat").children(
        h.label
          .attr("for", "payoff-windfall")
          .class("summary-label")
          .children("One-time windfall ($)"),
        h.input
          .attrs({
            id: "payoff-windfall",
            type: "text",
            inputmode: "decimal",
            placeholder: "0.00",
          })
          .value(model.payoffWindfallInput)
          .on("input", ({ value }) =>
            Message.UpdatedPayoffWindfallInput({ value }),
          ),
        h.span
          .class("muted")
          .children(`Applied in ${plan.month}`),
      ),
    ),

    plan.warnings.length > 0
      ? h.div
          .class("debt-warnings")
          .attr("role", "alert")
          .children(
            h.ul.class("debt-warning-list").children(
              ...plan.warnings.map((w) => h.li.children(w)),
            ),
          )
      : "",
  );
}

function renderComparisonCard(h: Html.H<Message>, plan: PayoffPlan) {
  const { comparison } = plan;
  const savedCents = comparison.interestSavedByAvalancheCents;
  const bothConverged =
    comparison.avalanche.debtFreeDate !== null &&
    comparison.snowball.debtFreeDate !== null;

  return h.section.class("card").children(
    h.div.class("panel-head").children(
      h.h2.children("Side-by-Side Strategy Comparison"),
      bothConverged && savedCents > 0
        ? h.span
            .class("badge badge-active")
            .children(
              `Avalanche saves ${formatCents(savedCents)} in interest`,
            )
        : "",
    ),
    h.div.class("comparison-grid").children(
      renderStrategySummaryBox(
        h,
        "Avalanche (Highest APR)",
        comparison.avalanche,
        plan.strategy === "avalanche",
      ),
      renderStrategySummaryBox(
        h,
        "Snowball (Smallest Balance)",
        comparison.snowball,
        plan.strategy === "snowball",
      ),
    ),
  );
}

function renderAccountLinkSelect(
  h: Html.H<Message>,
  idAttr: string,
  labelText: string,
  value: string,
  accounts: ReadonlyArray<Account>,
  debts: ReadonlyArray<Debt>,
  excludeDebtId: string | null,
  onChange: (value: string) => Message,
) {
  const liabilityAccounts = accounts.filter((a) =>
    isLiabilityAccountType(a.type),
  );
  const linkedByOther = new Set(
    debts
      .filter((d) => d.accountId !== null && d.id !== excludeDebtId)
      .map((d) => d.accountId!),
  );

  const options = [
    { value: "", label: "Standalone (no linked Account)" },
    ...liabilityAccounts.map((acc) => {
      const taken = linkedByOther.has(acc.id);
      const owed = formatCents(deriveOwedPrincipalCents(acc.balanceCents));
      return {
        value: acc.id,
        label: `${acc.name} (${formatAccountType(acc.type)} · ${owed} owed)${taken ? " [Linked]" : ""}`,
      };
    }),
  ];

  return h.div.class("field").children(
    h.label.attr("for", idAttr).children(labelText),
    h.select
      .attrs({ id: idAttr })
      .value(value)
      .on("change", ({ value: v }) => onChange(v))
      .children(
        ...options.map((opt) =>
          h.option
            .attr("value", opt.value)
            .selected(opt.value === value)
            .children(opt.label),
        ),
      ),
  );
}

function renderDebtLinkBadge(
  h: Html.H<Message>,
  debt: Debt,
  accountById: ReadonlyMap<string, Account>,
) {
  const linkedAccount =
    debt.accountId !== null ? accountById.get(debt.accountId) : undefined;
  return linkedAccount
    ? h.span
        .class("badge badge-override")
        .children(`Linked: ${linkedAccount.name}`)
    : h.span.class("badge").children("Standalone");
}

function renderDebtRow(
  h: Html.H<Message>,
  model: Model,
  debt: Debt,
  accountById: ReadonlyMap<string, Account>,
  dueDateByDebtId: ReadonlyMap<string, DebtDueDateItem>,
) {
  const isEditing = model.editingDebtId === debt.id;
  if (isEditing) {
    const linkedAcc =
      model.editDebtAccountId !== ""
        ? accountById.get(model.editDebtAccountId)
        : undefined;

    return h.li.class("debt-card editing").children(
      h.form
        .class("stack-form")
        .on("submit", Message.SubmittedEditDebt())
        .children(
          h.div.class("field").children(
            h.label
              .attr("for", `edit-debt-name-${debt.id}`)
              .children("Edit debt name"),
            h.input
              .attrs({ id: `edit-debt-name-${debt.id}`, type: "text" })
              .value(model.editDebtName)
              .on("input", ({ value }) =>
                Message.UpdatedEditDebtName({ value }),
              ),
          ),
          renderAccountLinkSelect(
            h,
            `edit-debt-account-${debt.id}`,
            "Edit linked liability Account",
            model.editDebtAccountId,
            model.accounts,
            model.debts,
            debt.id,
            (value) => Message.UpdatedEditDebtAccountId({ value }),
          ),
          linkedAcc
            ? h.p
                .class("muted")
                .children(
                  `Synced from ${linkedAcc.name}: ${formatCents(deriveOwedPrincipalCents(linkedAcc.balanceCents))}`,
                )
            : h.div.class("field").children(
                h.label
                  .attr("for", `edit-debt-balance-${debt.id}`)
                  .children("Edit principal balance ($)"),
                h.input
                  .attrs({
                    id: `edit-debt-balance-${debt.id}`,
                    type: "text",
                    inputmode: "decimal",
                  })
                  .value(model.editDebtBalance)
                  .on("input", ({ value }) =>
                    Message.UpdatedEditDebtBalance({ value }),
                  ),
              ),
          h.div.class("field-row").children(
            h.div.class("field").children(
              h.label
                .attr("for", `edit-debt-apr-${debt.id}`)
                .children("Edit APR (%)"),
              h.input
                .attrs({
                  id: `edit-debt-apr-${debt.id}`,
                  type: "text",
                  inputmode: "decimal",
                })
                .value(model.editDebtApr)
                .on("input", ({ value }) =>
                  Message.UpdatedEditDebtApr({ value }),
                ),
            ),
            h.div.class("field").children(
              h.label
                .attr("for", `edit-debt-min-${debt.id}`)
                .children("Edit minimum monthly payment ($)"),
              h.input
                .attrs({
                  id: `edit-debt-min-${debt.id}`,
                  type: "text",
                  inputmode: "decimal",
                })
                .value(model.editDebtMinimum)
                .on("input", ({ value }) =>
                  Message.UpdatedEditDebtMinimum({ value }),
                ),
            ),
          ),
          h.div.class("field").children(
            h.label
              .attr("for", `edit-debt-due-${debt.id}`)
              .children("Edit due day of month"),
            h.input
              .attrs({
                id: `edit-debt-due-${debt.id}`,
                type: "number",
                min: "1",
                max: "31",
              })
              .value(model.editDebtDueDay)
              .on("input", ({ value }) =>
                Message.UpdatedEditDebtDueDay({ value }),
              ),
          ),
          h.div.class("row-actions").children(
            h.button
              .class("btn btn-primary btn-sm")
              .attr("type", "submit")
              .children("Save Debt"),
            h.button
              .class("btn btn-ghost btn-sm")
              .attr("type", "button")
              .on("click", Message.CancelledEditDebt())
              .children("Cancel"),
          ),
        ),
    );
  }

  const dueItem = dueDateByDebtId.get(debt.id);
  const dueBadge = dueItem ? dueStatusBadge(dueItem.status) : null;

  return h.li.class("debt-card").children(
    h.div.class("debt-card-main").children(
      h.div.class("debt-card-title").children(
        h.span.class("item-name").children(debt.name),
        renderDebtLinkBadge(h, debt, accountById),
        h.span.class("badge").children("Active"),
        dueBadge
          ? h.span
              .class("badge", dueBadge.className)
              .children(dueBadge.label)
          : "",
      ),
      h.div.class("debt-card-meta").children(
        h.span.children(`${formatBps(debt.aprBps)} APR`),
        h.span.children(`Min: ${formatCents(debt.minimumPaymentCents)}`),
        h.span.children(`Due day ${debt.dueDay}`),
      ),
    ),
    h.div.class("debt-card-side").children(
      h.span
        .class("amount debt-balance")
        .children(formatCents(debt.balanceCents)),
      h.div.class("row-actions").children(
        h.button
          .class("btn btn-ghost btn-sm")
          .attrs({
            type: "button",
            "aria-label": `Edit ${debt.name}`,
          })
          .on("click", () => Message.StartedEditDebt({ debt }))
          .children("Edit"),
        debt.balanceCents === 0
          ? h.button
              .class("btn btn-primary btn-sm")
              .attrs({
                type: "button",
                "aria-label": `Archive ${debt.name}`,
              })
              .on("click", () => Message.ClickedArchiveDebt({ debt }))
              .children("Archive")
          : h.button
              .class("btn btn-ghost btn-sm")
              .attrs({
                type: "button",
                "aria-label": `Mark ${debt.name} paid off`,
              })
              .on("click", () => Message.ToggledDebtStatus({ debt }))
              .children("Mark Paid Off"),
      ),
    ),
  );
}

function renderMilestonesCard(
  h: Html.H<Message>,
  model: Model,
  accountById: ReadonlyMap<string, Account>,
) {
  const paidOffDebts = model.debts
    .filter((d) => d.status === "paid_off")
    .sort(
      (a, b) =>
        (b.paidOffAt ?? "").localeCompare(a.paidOffAt ?? "") ||
        b.createdAt.localeCompare(a.createdAt),
    );
  if (paidOffDebts.length === 0) {
    return "";
  }

  const progressByDebtId = new Map(
    (model.debtProgress?.debts ?? []).map((d) => [d.debtId, d]),
  );

  return h.section.class("card").children(
    h.div.class("panel-head").children(
      h.div.children(
        h.h2.children("Archived / Paid-off Milestones"),
        h.p
          .class("muted")
          .children(
            "Completed Debts removed from active Payoff Plan with snapshot history preserved",
          ),
      ),
    ),
    h.ul.class("debt-list").children(
      ...paidOffDebts.map((debt) => {
        const progressSummary = progressByDebtId.get(debt.id);
        const snapshotCount = progressSummary?.snapshots.length ?? 0;
        const paidOffDate = debt.paidOffAt
          ? debt.paidOffAt.slice(0, 10)
          : "Completed";

        return h.li.class("debt-card milestone-card").children(
          h.div.class("debt-card-main").children(
            h.div.class("debt-card-title").children(
              h.span.class("item-name").children(debt.name),
              h.span.class("badge badge-active").children("Paid off"),
              renderDebtLinkBadge(h, debt, accountById),
            ),
            h.div.class("debt-card-meta").children(
              h.span.children(`Paid off ${paidOffDate}`),
              progressSummary
                ? h.span.children(
                    `Started at ${formatCents(progressSummary.startingBalanceCents)}`,
                  )
                : "",
              snapshotCount > 0
                ? h.span.children(
                    `${snapshotCount} ${snapshotCount === 1 ? "snapshot" : "snapshots"}`,
                  )
                : "",
            ),
          ),
          h.div.class("debt-card-side").children(
            h.span
              .class("amount debt-balance positive")
              .children(formatCents(debt.balanceCents)),
            h.div.class("row-actions").children(
              h.button
                .class("btn btn-ghost btn-sm")
                .attrs({
                  type: "button",
                  "aria-label": `Reactivate ${debt.name}`,
                })
                .on("click", () => Message.ToggledDebtStatus({ debt }))
                .children("Reactivate"),
            ),
          ),
        );
      }),
    ),
  );
}

function renderDebtsListAndFormCard(
  h: Html.H<Message>,
  model: Model,
  accountById: ReadonlyMap<string, Account>,
  dueDateByDebtId: ReadonlyMap<string, DebtDueDateItem>,
) {
  const selectedLinked =
    model.newDebtAccountId !== ""
      ? accountById.get(model.newDebtAccountId)
      : undefined;
  const activeDebts = model.debts.filter((d) => d.status === "active");

  return h.section.class("card").children(
    h.div.class("panel-head").children(h.h2.children("Debts")),

    activeDebts.length === 0
      ? h.p
          .class("muted")
          .children(
            model.debts.length === 0
              ? "No Debts tracked yet. Add a standalone or Account-linked Debt below."
              : "No active Debts remaining. See Archived / Paid-off Milestones below.",
          )
      : h.ul.class("debt-list").children(
          ...activeDebts.map((debt) =>
            renderDebtRow(h, model, debt, accountById, dueDateByDebtId),
          ),
        ),

    h.form
      .class("stack-form add-debt-form")
      .on("submit", Message.SubmittedNewDebt())
      .children(
        h.h3.children("Add Debt"),
        h.div.class("field").children(
          h.label.attr("for", "new-debt-name").children("Debt name"),
          h.input
            .attrs({
              id: "new-debt-name",
              type: "text",
              placeholder: "e.g. Sapphire Card",
            })
            .value(model.newDebtName)
            .on("input", ({ value }) => Message.UpdatedNewDebtName({ value })),
        ),
        renderAccountLinkSelect(
          h,
          "new-debt-account",
          "Link liability Account",
          model.newDebtAccountId,
          model.accounts,
          model.debts,
          null,
          (value) => Message.UpdatedNewDebtAccountId({ value }),
        ),
        selectedLinked
          ? h.p
              .class("muted")
              .children(
                `Balance will sync 1:1 from ${selectedLinked.name}: ${formatCents(deriveOwedPrincipalCents(selectedLinked.balanceCents))}`,
              )
          : h.div.class("field").children(
              h.label
                .attr("for", "new-debt-balance")
                .children("Principal balance ($)"),
              h.input
                .attrs({
                  id: "new-debt-balance",
                  type: "text",
                  inputmode: "decimal",
                  placeholder: "2500.00",
                })
                .value(model.newDebtBalance)
                .on("input", ({ value }) =>
                  Message.UpdatedNewDebtBalance({ value }),
                ),
            ),
        h.div.class("field-row").children(
          h.div.class("field").children(
            h.label.attr("for", "new-debt-apr").children("APR (%)"),
            h.input
              .attrs({
                id: "new-debt-apr",
                type: "text",
                inputmode: "decimal",
                placeholder: "18.99",
              })
              .value(model.newDebtApr)
              .on("input", ({ value }) => Message.UpdatedNewDebtApr({ value })),
          ),
          h.div.class("field").children(
            h.label
              .attr("for", "new-debt-min")
              .children("Minimum monthly payment ($)"),
            h.input
              .attrs({
                id: "new-debt-min",
                type: "text",
                inputmode: "decimal",
                placeholder: "75.00",
              })
              .value(model.newDebtMinimum)
              .on("input", ({ value }) =>
                Message.UpdatedNewDebtMinimum({ value }),
              ),
          ),
        ),
        h.div.class("field").children(
          h.label
            .attr("for", "new-debt-due")
            .children("Due day of month"),
          h.input
            .attrs({
              id: "new-debt-due",
              type: "number",
              min: "1",
              max: "31",
            })
            .value(model.newDebtDueDay)
            .on("input", ({ value }) => Message.UpdatedNewDebtDueDay({ value })),
        ),
        h.button
          .class("btn btn-primary")
          .attr("type", "submit")
          .children("Add Debt"),
      ),
  );
}

function renderScheduleCard(h: Html.H<Message>, plan: PayoffPlan) {
  const previewRows = plan.monthlySchedule.slice(0, 24);

  return h.section.class("card").children(
    h.div
      .class("panel-head")
      .children(h.h2.children("Payoff Order & Monthly Plan Preview")),

    plan.payoffOrder.length === 0
      ? h.p
          .class("muted")
          .children(
            plan.activeDebtCount === 0
              ? "No active Debts remaining."
              : "No Debts reach $0 under current payment levels.",
          )
      : h.ol.class("payoff-order-list").children(
          ...plan.payoffOrder.map((item) =>
            h.li.class("payoff-order-item").children(
              h.span.class("item-name").children(item.debtName),
              h.span
                .class("muted")
                .children(
                  `${item.paidOffMonth} (${item.monthsToPayoff} mo) · Interest: ${formatCents(item.totalInterestCents)}`,
                ),
            ),
          ),
        ),

    previewRows.length > 0
      ? h.div.class("preview-scroll").children(
          h.table.class("preview-table").children(
            h.thead.children(
              h.tr.children(
                h.th.children("Month"),
                h.th.children("Start"),
                h.th.children("Interest"),
                h.th.children("Minimums"),
                h.th.children("Extra"),
                h.th.children("End"),
              ),
            ),
            h.tbody.children(
              ...previewRows.map((row) =>
                h.tr.children(
                  h.td.children(row.month),
                  h.td.class("amount").children(formatCents(row.startingBalanceCents)),
                  h.td.class("amount").children(formatCents(row.interestCents)),
                  h.td.class("amount").children(formatCents(row.minimumPaymentsCents)),
                  h.td.class("amount").children(formatCents(row.extraPaymentCents)),
                  h.td.class("amount").children(formatCents(row.endingBalanceCents)),
                ),
              ),
            ),
          ),
        )
      : "",

    plan.monthlySchedule.length > previewRows.length
      ? h.p
          .class("muted")
          .children(
            `Showing first ${previewRows.length} of ${plan.monthlySchedule.length} months.`,
          )
      : "",
  );
}

export function renderDebtsView(h: Html.H<Message>, model: Model) {
  if (model.loadingDebts || model.payoffPlan === null) {
    return h.section
      .class("card")
      .children(h.p.class("muted").children("Loading Debts & Payoff Plan..."));
  }

  const accountById = new Map(model.accounts.map((a) => [a.id, a]));
  const dueDateByDebtId = new Map(
    (model.debtDueDates?.items ?? []).map((item) => [item.debtId, item]),
  );
  const plan = model.payoffPlan;

  return h.div.class("debts-view").children(
    renderPayoffHeroCard(h, model, plan),
    renderDueDatesCard(h, model, model.debtDueDates),
    renderDebtProgressCard(h, model.debtProgress),
    renderComparisonCard(h, plan),
    h.div.class("dent-grid").children(
      renderDebtsListAndFormCard(h, model, accountById, dueDateByDebtId),
      renderScheduleCard(h, plan),
    ),
    renderMilestonesCard(h, model, accountById),
  );
}
