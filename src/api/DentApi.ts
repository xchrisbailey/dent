import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema,
} from "effect/http-api";
import {
  Account,
  AccountNotFoundError,
  AuthActionResult,
  AuthenticationOptionsResponse,
  AuthenticationVerifyInput,
  AuthStatus,
  BackupRun,
  BackupStatus,
  CreateAccountInput,
  CreateTransactionInput,
  HealthResponse,
  PasskeyCredentialInfo,
  RegistrationOptionsResponse,
  RegistrationVerifyInput,
  Transaction,
  UnauthorizedError,
  UpdateAccountInput,
  UpdateAuthSettingsInput,
  ValidationError,
} from "../domain/schemas.ts";

export const SystemGroup = HttpApiGroup.make("system").add(
  HttpApiEndpoint.get("health", "/health", {
    success: HealthResponse,
  }),
);

const ApiNotFoundError = AccountNotFoundError.pipe(HttpApiSchema.status(404));
const ApiValidationError = ValidationError.pipe(HttpApiSchema.status(400));
const ApiUnauthorizedError = UnauthorizedError.pipe(HttpApiSchema.status(401));

export const AccountsGroup = HttpApiGroup.make("accounts")
  .add(
    HttpApiEndpoint.get("list", "/accounts", {
      success: Schema.Array(Account),
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/accounts", {
      payload: CreateAccountInput,
      success: Account.pipe(HttpApiSchema.status(201)),
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.get("get", "/accounts/:id", {
      params: { id: Schema.String },
      success: Account,
      error: ApiNotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.patch("update", "/accounts/:id", {
      params: { id: Schema.String },
      payload: UpdateAccountInput,
      success: Account,
      error: [ApiNotFoundError, ApiValidationError],
    }),
  );

export const TransactionsGroup = HttpApiGroup.make("transactions")
  .add(
    HttpApiEndpoint.get("listByAccount", "/accounts/:id/transactions", {
      params: { id: Schema.String },
      success: Schema.Array(Transaction),
      error: ApiNotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/accounts/:id/transactions", {
      params: { id: Schema.String },
      payload: CreateTransactionInput,
      success: Transaction.pipe(HttpApiSchema.status(201)),
      error: [ApiNotFoundError, ApiValidationError],
    }),
  );

export const AuthGroup = HttpApiGroup.make("auth")
  .add(
    HttpApiEndpoint.get("status", "/auth/status", {
      success: AuthStatus,
    }),
  )
  .add(
    HttpApiEndpoint.post("registerOptions", "/auth/register/options", {
      success: RegistrationOptionsResponse,
      error: [ApiUnauthorizedError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.post("registerVerify", "/auth/register/verify", {
      payload: RegistrationVerifyInput,
      success: PasskeyCredentialInfo.pipe(HttpApiSchema.status(201)),
      error: [ApiUnauthorizedError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.post("loginOptions", "/auth/login/options", {
      success: AuthenticationOptionsResponse,
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.post("loginVerify", "/auth/login/verify", {
      payload: AuthenticationVerifyInput,
      success: AuthActionResult,
      error: [ApiUnauthorizedError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.post("logout", "/auth/logout", {
      success: AuthActionResult,
    }),
  );

export const SettingsGroup = HttpApiGroup.make("settings").add(
  HttpApiEndpoint.patch("updateAuth", "/settings/auth", {
    payload: UpdateAuthSettingsInput,
    success: AuthStatus,
    error: [ApiUnauthorizedError, ApiValidationError],
  }),
);

export const BackupsGroup = HttpApiGroup.make("backups")
  .add(
    HttpApiEndpoint.get("status", "/backups/status", {
      success: BackupStatus,
    }),
  )
  .add(
    HttpApiEndpoint.post("run", "/backups/run", {
      success: BackupRun,
    }),
  );

export const DentApi = HttpApi.make("DentApi")
  .add(
    SystemGroup,
    AccountsGroup,
    TransactionsGroup,
    AuthGroup,
    SettingsGroup,
    BackupsGroup,
  )
  .prefix("/api");
