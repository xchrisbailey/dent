import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { type Html } from "effect/ui/html";
import {
  Account,
  AccountType,
  SpendingSummary,
  Transaction,
  TransactionKind,
  TransferCandidate,
} from "../domain/schemas.ts";

export const ACCOUNT_TYPE_OPTIONS: ReadonlyArray<{
  readonly value: AccountType;
  readonly label: string;
}> = [
  { value: "checking", label: "Checking" },
  { value: "savings", label: "Savings" },
  { value: "credit_card", label: "Credit Card" },
  { value: "loan", label: "Loan" },
];

export const TRANSACTION_KIND_OPTIONS: ReadonlyArray<{
  readonly value: TransactionKind;
  readonly label: string;
}> = [
  { value: "spending", label: "Spending" },
  { value: "income", label: "Income" },
  { value: "transfer", label: "Transfer" },
];

export function formatAccountType(type: AccountType): string {
  return (
    ACCOUNT_TYPE_OPTIONS.find((opt) => opt.value === type)?.label ?? type
  );
}

export function formatTransactionKind(kind: TransactionKind): string {
  return (
    TRANSACTION_KIND_OPTIONS.find((opt) => opt.value === kind)?.label ?? kind
  );
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export const TxDirection = Schema.Literals(["outflow", "inflow"]);
export type TxDirection = typeof TxDirection.Type;

const isAccountType = Schema.is(AccountType);
const isTransactionKind = Schema.is(TransactionKind);

export function parseAccountType(raw: string): AccountType {
  return isAccountType(raw) ? raw : "checking";
}

export function parseTransactionKind(raw: string): TransactionKind {
  return isTransactionKind(raw) ? raw : "spending";
}

export function parseDirection(raw: string): TxDirection {
  return raw === "inflow" ? "inflow" : "outflow";
}

export const Model = Schema.Struct({
  accounts: Schema.Array(Account),
  selectedAccountId: Schema.NullOr(Schema.String),
  transactions: Schema.Array(Transaction),
  transferCandidates: Schema.Array(TransferCandidate),
  summary: Schema.NullOr(SpendingSummary),
  summaryMonth: Schema.String,
  loadingAccounts: Schema.Boolean,
  loadingTransactions: Schema.Boolean,
  error: Schema.NullOr(Schema.String),

  newAccountName: Schema.String,
  newAccountType: AccountType,
  newAccountBalance: Schema.String,

  editingAccountId: Schema.NullOr(Schema.String),
  editAccountName: Schema.String,
  editAccountType: AccountType,
  editAccountBalance: Schema.String,

  newTxDate: Schema.String,
  newTxMerchant: Schema.String,
  newTxDirection: TxDirection,
  newTxAmount: Schema.String,
});
export type Model = typeof Model.Type;

export const Message = UiSchema.TaggedEnum({
  LoadedAccounts: { accounts: Schema.Array(Account) },
  LoadedTransactions: {
    accountId: Schema.String,
    transactions: Schema.Array(Transaction),
  },
  LoadedTransferCandidates: { candidates: Schema.Array(TransferCandidate) },
  LoadedSummary: { summary: SpendingSummary },
  UpdatedSummaryMonth: { value: Schema.String },
  SelectedAccount: { accountId: Schema.String },
  FailedRequest: { message: Schema.String },
  DismissedError: {},

  UpdatedNewAccountName: { value: Schema.String },
  UpdatedNewAccountType: { value: AccountType },
  UpdatedNewAccountBalance: { value: Schema.String },
  SubmittedNewAccount: {},
  CreatedAccount: { account: Account },

  StartedEditAccount: { account: Account },
  CancelledEditAccount: {},
  UpdatedEditAccountName: { value: Schema.String },
  UpdatedEditAccountType: { value: AccountType },
  UpdatedEditAccountBalance: { value: Schema.String },
  SubmittedEditAccount: {},
  UpdatedAccount: { account: Account },

  UpdatedNewTxDate: { value: Schema.String },
  UpdatedNewTxMerchant: { value: Schema.String },
  UpdatedNewTxDirection: { value: TxDirection },
  UpdatedNewTxAmount: { value: Schema.String },
  SubmittedNewTransaction: {},
  CreatedTransaction: { transaction: Transaction },

  RequestedConfirmTransfer: {
    transactionId: Schema.String,
    counterpartId: Schema.String,
  },
  ConfirmedTransfer: {
    transaction: Transaction,
    counterpart: Transaction,
  },
  RequestedUnlinkTransfer: { transactionId: Schema.String },
  UnlinkedTransfer: {
    transaction: Transaction,
    counterpart: Transaction,
  },
  RequestedUpdateTransactionKind: {
    transactionId: Schema.String,
    kind: TransactionKind,
  },
  UpdatedTransactionKind: { transaction: Transaction },
});
export type Message = typeof Message.Type;

export type DentView = View.WithTags<Message, {}, Html.Elements>;
