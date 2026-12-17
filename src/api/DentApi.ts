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
  ConfirmTransferInput,
  CreateAccountInput,
  CreateTransactionInput,
  HealthResponse,
  InvalidTransferError,
  SpendingSummary,
  Transaction,
  TransactionNotFoundError,
  TransferCandidate,
  TransferPairResult,
  UpdateAccountInput,
  UpdateTransactionKindInput,
  ValidationError,
} from "../domain/schemas.ts";

export const SystemGroup = HttpApiGroup.make("system").add(
  HttpApiEndpoint.get("health", "/health", {
    success: HealthResponse,
  }),
);

const ApiNotFoundError = AccountNotFoundError.pipe(HttpApiSchema.status(404));
const ApiTransactionNotFoundError = TransactionNotFoundError.pipe(
  HttpApiSchema.status(404),
);
const ApiInvalidTransferError = InvalidTransferError.pipe(
  HttpApiSchema.status(400),
);
const ApiValidationError = ValidationError.pipe(HttpApiSchema.status(400));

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
  )
  .add(
    HttpApiEndpoint.patch("updateKind", "/transactions/:id/kind", {
      params: { id: Schema.String },
      payload: UpdateTransactionKindInput,
      success: Transaction,
      error: ApiTransactionNotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.post("unlinkTransfer", "/transactions/:id/unlink-transfer", {
      params: { id: Schema.String },
      success: TransferPairResult,
      error: [ApiTransactionNotFoundError, ApiInvalidTransferError],
    }),
  )
  .add(
    HttpApiEndpoint.get("summary", "/transactions/summary", {
      query: { month: Schema.optional(Schema.String) },
      success: SpendingSummary,
      error: ApiValidationError,
    }),
  );

export const TransfersGroup = HttpApiGroup.make("transfers")
  .add(
    HttpApiEndpoint.get("listCandidates", "/transfers/candidates", {
      success: Schema.Array(TransferCandidate),
    }),
  )
  .add(
    HttpApiEndpoint.post("confirm", "/transfers/confirm", {
      payload: ConfirmTransferInput,
      success: TransferPairResult,
      error: [ApiTransactionNotFoundError, ApiInvalidTransferError],
    }),
  )
  .add(
    HttpApiEndpoint.post("detect", "/transfers/detect", {
      success: Schema.Array(TransferCandidate),
    }),
  );

export const DentApi = HttpApi.make("DentApi")
  .add(SystemGroup, AccountsGroup, TransactionsGroup, TransfersGroup)
  .prefix("/api");
