import { Schema } from "effect";
import type { Html } from "effect/ui/html";
import { formatCents } from "../../domain/money.ts";
import {
  AccountType,
  type Category,
  type Transaction,
} from "../../domain/schemas.ts";
import { Message, type TxDirection } from "../model.ts";

export const ACCOUNT_TYPE_OPTIONS: ReadonlyArray<{
  readonly value: AccountType;
  readonly label: string;
}> = [
  { value: "checking", label: "Checking" },
  { value: "savings", label: "Savings" },
  { value: "credit_card", label: "Credit Card" },
  { value: "loan", label: "Loan" },
];

export function formatAccountType(type: AccountType): string {
  return (
    ACCOUNT_TYPE_OPTIONS.find((opt) => opt.value === type)?.label ?? type
  );
}

const isAccountType = Schema.is(AccountType);

export function parseAccountType(raw: string): AccountType {
  return isAccountType(raw) ? raw : "checking";
}

export function parseDirection(raw: string): TxDirection {
  return raw === "inflow" ? "inflow" : "outflow";
}

export function getActiveCategories(
  categories: ReadonlyArray<Category>,
): ReadonlyArray<Category> {
  return categories.filter((c) => c.archivedAt === null);
}

export function resolveDefaultRuleCategoryId(
  current: string,
  categories: ReadonlyArray<Category>,
): string {
  const active = getActiveCategories(categories);
  if (active.some((c) => c.id === current)) {
    return current;
  }
  return active[0]?.id ?? "";
}

export function renderCategorySelect(
  h: Html.H<Message>,
  tx: Transaction,
  categories: ReadonlyArray<Category>,
) {
  const activeCategories = getActiveCategories(categories);
  const currentArchived =
    tx.categoryId !== null
      ? categories.find(
          (c) => c.id === tx.categoryId && c.archivedAt !== null,
        )
      : undefined;

  const options: Array<{ readonly value: string; readonly label: string }> = [
    { value: "", label: "Uncategorized" },
    ...activeCategories.map((c) => ({ value: c.id, label: c.name })),
  ];
  if (currentArchived) {
    options.push({
      value: currentArchived.id,
      label: `${currentArchived.name} (Archived)`,
    });
  }

  const currentValue = tx.categoryId ?? "";

  return h.select
    .class("tx-category-select")
    .attrs({
      "aria-label": `Category for ${tx.merchant} (${tx.date})`,
    })
    .value(currentValue)
    .on("change", ({ value }) =>
      Message.ChangedTransactionCategory({
        transactionId: tx.id,
        categoryId: value === "" ? null : value,
      }),
    )
    .children(
      ...options.map((opt) =>
        h.option
          .attr("value", opt.value)
          .selected(opt.value === currentValue)
          .children(opt.label),
      ),
    );
}

export function renderTransactionRow(
  h: Html.H<Message>,
  tx: Transaction,
  categories: ReadonlyArray<Category>,
  accountName?: string,
) {
  return h.li.class("tx-row").children(
    h.div.class("tx-info").children(
      h.div.class("tx-title-line").children(
        h.span.class("tx-merchant").children(tx.merchant),
        accountName !== undefined
          ? h.span.class("badge").children(accountName)
          : "",
        tx.categoryUserModified
          ? h.span.class("badge badge-manual").children("Manual")
          : "",
      ),
      h.span.class("tx-date").children(tx.date),
    ),
    h.div.class("tx-controls").children(
      renderCategorySelect(h, tx, categories),
      h.span
        .class("amount", tx.amountCents < 0 ? "negative" : "positive")
        .children(formatCents(tx.amountCents)),
    ),
  );
}
