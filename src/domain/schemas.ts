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

export const TransferPairResult = Schema.Struct({
  transaction: Transaction,
  counterpart: Transaction,
});
export type TransferPairResult = typeof TransferPairResult.Type;

export const SpendingSummary = Schema.Struct({
  month: Schema.NullOr(Schema.String),
  spendingCents: Cents,
  incomeCents: Cents,
  transferCount: Schema.Int,
});
export type SpendingSummary = typeof SpendingSummary.Type;

export const HealthResponse = Schema.Struct({
  status: Schema.Literal("ok"),
});
export type HealthResponse = typeof HealthResponse.Type;

export class AccountNotFoundError extends Schema.TaggedError<AccountNotFoundError>()(
  "AccountNotFoundError",
  { accountId: Schema.String },
) {}

export class TransactionNotFoundError extends Schema.TaggedError<TransactionNotFoundError>()(
  "TransactionNotFoundError",
  { transactionId: Schema.String },
) {}

export class InvalidTransferError extends Schema.TaggedError<InvalidTransferError>()(
  "InvalidTransferError",
  { message: Schema.String },
) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()(
  "ValidationError",
  { message: Schema.String },
) {}
