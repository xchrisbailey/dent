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
  CreateAccountInput,
  CreateTransactionInput,
  HealthResponse,
  Transaction,
  UpdateAccountInput,
  ValidationError,
} from "../domain/schemas.ts";

export const SystemGroup = HttpApiGroup.make("system").add(
  HttpApiEndpoint.get("health", "/health", {
    success: HealthResponse,
  }),
);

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
      error: ValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.get("get", "/accounts/:id", {
      params: { id: Schema.String },
      success: Account,
      error: AccountNotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.patch("update", "/accounts/:id", {
      params: { id: Schema.String },
      payload: UpdateAccountInput,
      success: Account,
      error: [AccountNotFoundError, ValidationError],
    }),
  );

export const TransactionsGroup = HttpApiGroup.make("transactions")
  .add(
    HttpApiEndpoint.get("listByAccount", "/accounts/:id/transactions", {
      params: { id: Schema.String },
      success: Schema.Array(Transaction),
      error: AccountNotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/accounts/:id/transactions", {
      params: { id: Schema.String },
      payload: CreateTransactionInput,
      success: Transaction.pipe(HttpApiSchema.status(201)),
      error: [AccountNotFoundError, ValidationError],
    }),
  );

export const DentApi = HttpApi.make("DentApi")
  .add(SystemGroup, AccountsGroup, TransactionsGroup)
  .prefix("/api");
