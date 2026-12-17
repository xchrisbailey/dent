import { Schema } from "effect";

export const AccountType = Schema.Literals([
  "checking",
  "savings",
  "credit_card",
  "loan",
]);
export type AccountType = typeof AccountType.Type;

export const AccountSource = Schema.Literals(["manual", "teller"]);
export type AccountSource = typeof AccountSource.Type;

export const Cents = Schema.Int;
export type Cents = typeof Cents.Type;

export const IsoDate = Schema.String;
export type IsoDate = typeof IsoDate.Type;

export const Account = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: AccountType,
  source: AccountSource,
  balanceCents: Cents,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type Account = typeof Account.Type;

export const CreateAccountInput = Schema.Struct({
  name: Schema.String,
  type: AccountType,
  initialBalanceCents: Cents,
});
export type CreateAccountInput = typeof CreateAccountInput.Type;

export const UpdateAccountInput = Schema.Struct({
  name: Schema.optional(Schema.String),
  type: Schema.optional(AccountType),
  balanceCents: Schema.optional(Cents),
});
export type UpdateAccountInput = typeof UpdateAccountInput.Type;

export const TransactionKind = Schema.Literals([
  "spending",
  "income",
  "transfer",
]);
export type TransactionKind = typeof TransactionKind.Type;

export const Transaction = Schema.Struct({
  id: Schema.String,
  accountId: Schema.String,
  date: IsoDate,
  merchant: Schema.String,
  amountCents: Cents,
  categoryId: Schema.NullOr(Schema.String),
  categoryUserModified: Schema.Boolean,
  kind: TransactionKind,
  kindUserModified: Schema.Boolean,
  linkedTransferId: Schema.NullOr(Schema.String),
  transferCandidateId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
});
export type Transaction = typeof Transaction.Type;

export const CreateTransactionInput = Schema.Struct({
  date: IsoDate,
  merchant: Schema.String,
  amountCents: Cents,
});
export type CreateTransactionInput = typeof CreateTransactionInput.Type;

export const RecategorizeTransactionInput = Schema.Struct({
  categoryId: Schema.NullOr(Schema.String),
});
export type RecategorizeTransactionInput =
  typeof RecategorizeTransactionInput.Type;

export const TransactionFilters = Schema.Struct({
  month: Schema.optional(Schema.String),
  accountId: Schema.optional(Schema.String),
  categoryId: Schema.optional(Schema.String),
  uncategorized: Schema.optional(Schema.Boolean),
  search: Schema.optional(Schema.String),
});
export type TransactionFilters = typeof TransactionFilters.Type;

export const UpdateTransactionKindInput = Schema.Struct({
  kind: TransactionKind,
});
export type UpdateTransactionKindInput = typeof UpdateTransactionKindInput.Type;

export const ConfirmTransferInput = Schema.Struct({
  transactionId: Schema.String,
  counterpartId: Schema.String,
});
export type ConfirmTransferInput = typeof ConfirmTransferInput.Type;

export const TransferCandidate = Schema.Struct({
  transaction: Transaction,
  counterpart: Transaction,
});
export type TransferCandidate = typeof TransferCandidate.Type;

export const TransferPairResult = TransferCandidate;
export type TransferPairResult = TransferCandidate;

export const SpendingSummary = Schema.Struct({
  month: Schema.NullOr(Schema.String),
  spendingCents: Cents,
  incomeCents: Cents,
  transferCount: Schema.Int,
});
export type SpendingSummary = typeof SpendingSummary.Type;

export const Category = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  archivedAt: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type Category = typeof Category.Type;

export const CreateCategoryInput = Schema.Struct({
  name: Schema.String,
});
export type CreateCategoryInput = typeof CreateCategoryInput.Type;

export const UpdateCategoryInput = Schema.Struct({
  name: Schema.optional(Schema.String),
  archived: Schema.optional(Schema.Boolean),
});
export type UpdateCategoryInput = typeof UpdateCategoryInput.Type;

export const CategorizationRule = Schema.Struct({
  id: Schema.String,
  pattern: Schema.String,
  categoryId: Schema.String,
  priority: Schema.Int,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type CategorizationRule = typeof CategorizationRule.Type;

export const CreateRuleInput = Schema.Struct({
  pattern: Schema.String,
  categoryId: Schema.String,
});
export type CreateRuleInput = typeof CreateRuleInput.Type;

export const UpdateRuleInput = Schema.Struct({
  pattern: Schema.optional(Schema.String),
  categoryId: Schema.optional(Schema.String),
});
export type UpdateRuleInput = typeof UpdateRuleInput.Type;

export const ReorderRulesInput = Schema.Struct({
  ruleIds: Schema.Array(Schema.String),
});
export type ReorderRulesInput = typeof ReorderRulesInput.Type;

export const ApplyRulesResult = Schema.Struct({
  updatedCount: Schema.Int,
});
export type ApplyRulesResult = typeof ApplyRulesResult.Type;

export const HealthResponse = Schema.Struct({
  status: Schema.Literal("ok"),
});
export type HealthResponse = typeof HealthResponse.Type;

export class AccountNotFoundError extends Schema.TaggedError<AccountNotFoundError>()(
  "AccountNotFoundError",
  { accountId: Schema.String },
) {}

export class CategoryNotFoundError extends Schema.TaggedError<CategoryNotFoundError>()(
  "CategoryNotFoundError",
  { categoryId: Schema.String },
) {}

export class RuleNotFoundError extends Schema.TaggedError<RuleNotFoundError>()(
  "RuleNotFoundError",
  { ruleId: Schema.String },
) {}

export class TransactionNotFoundError extends Schema.TaggedError<TransactionNotFoundError>()(
  "TransactionNotFoundError",
  { transactionId: Schema.String },
) {}

export class DuplicateCategoryError extends Schema.TaggedError<DuplicateCategoryError>()(
  "DuplicateCategoryError",
  { name: Schema.String },
) {}

export class InvalidTransferError extends Schema.TaggedError<InvalidTransferError>()(
  "InvalidTransferError",
  { message: Schema.String },
) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()(
  "ValidationError",
  { message: Schema.String },
) {}
