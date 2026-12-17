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

export const Transaction = Schema.Struct({
  id: Schema.String,
  accountId: Schema.String,
  date: IsoDate,
  merchant: Schema.String,
  amountCents: Cents,
  createdAt: Schema.String,
});
export type Transaction = typeof Transaction.Type;

export const CreateTransactionInput = Schema.Struct({
  date: IsoDate,
  merchant: Schema.String,
  amountCents: Cents,
});
export type CreateTransactionInput = typeof CreateTransactionInput.Type;

export const HealthResponse = Schema.Struct({
  status: Schema.Literal("ok"),
});
export type HealthResponse = typeof HealthResponse.Type;

export class AccountNotFoundError extends Schema.TaggedError<AccountNotFoundError>()(
  "AccountNotFoundError",
  { accountId: Schema.String },
  { httpApiStatus: 404 },
) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()(
  "ValidationError",
  { message: Schema.String },
  { httpApiStatus: 400 },
) {}
