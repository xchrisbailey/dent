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
) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()(
  "ValidationError",
  { message: Schema.String },
) {}

export class UnauthorizedError extends Schema.TaggedError<UnauthorizedError>()(
  "UnauthorizedError",
  { message: Schema.String },
) {}

export const PasskeyCredentialInfo = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  createdAt: Schema.String,
  lastUsedAt: Schema.NullOr(Schema.String),
});
export type PasskeyCredentialInfo = typeof PasskeyCredentialInfo.Type;

export const AuthStatus = Schema.Struct({
  passkeyAuthEnabled: Schema.Boolean,
  authenticated: Schema.Boolean,
  hasPasskeys: Schema.Boolean,
  passkeys: Schema.Array(PasskeyCredentialInfo),
});
export type AuthStatus = typeof AuthStatus.Type;

export const RegistrationOptionsResponse = Schema.Struct({
  challengeId: Schema.String,
  options: Schema.Unknown,
});
export type RegistrationOptionsResponse = typeof RegistrationOptionsResponse.Type;

export const RegistrationVerifyInput = Schema.Struct({
  challengeId: Schema.String,
  name: Schema.optional(Schema.String),
  response: Schema.Unknown,
});
export type RegistrationVerifyInput = typeof RegistrationVerifyInput.Type;

export const AuthenticationOptionsResponse = Schema.Struct({
  challengeId: Schema.String,
  options: Schema.Unknown,
});
export type AuthenticationOptionsResponse =
  typeof AuthenticationOptionsResponse.Type;

export const AuthenticationVerifyInput = Schema.Struct({
  challengeId: Schema.String,
  response: Schema.Unknown,
});
export type AuthenticationVerifyInput = typeof AuthenticationVerifyInput.Type;

export const AuthActionResult = Schema.Struct({
  authenticated: Schema.Boolean,
});
export type AuthActionResult = typeof AuthActionResult.Type;

export const UpdateAuthSettingsInput = Schema.Struct({
  passkeyAuthEnabled: Schema.Boolean,
});
export type UpdateAuthSettingsInput = typeof UpdateAuthSettingsInput.Type;

export const BackupRunStatus = Schema.Literals(["ok", "error"]);
export type BackupRunStatus = typeof BackupRunStatus.Type;

export const BackupRun = Schema.Struct({
  id: Schema.String,
  filename: Schema.String,
  sizeBytes: Schema.Int,
  status: BackupRunStatus,
  errorMessage: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
});
export type BackupRun = typeof BackupRun.Type;

export const BackupStatus = Schema.Struct({
  backupDir: Schema.String,
  retentionCount: Schema.Int,
  lastBackup: Schema.NullOr(BackupRun),
  recentBackups: Schema.Array(BackupRun),
});
export type BackupStatus = typeof BackupStatus.Type;
