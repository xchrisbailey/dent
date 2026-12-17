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
  ApplyRulesResult,
  CategorizationRule,
  Category,
  CategoryNotFoundError,
  CreateAccountInput,
  CreateCategoryInput,
  CreateRuleInput,
  CreateTransactionInput,
  DuplicateCategoryError,
  HealthResponse,
  RecategorizeTransactionInput,
  ReorderRulesInput,
  RuleNotFoundError,
  Transaction,
  TransactionNotFoundError,
  UpdateAccountInput,
  UpdateCategoryInput,
  UpdateRuleInput,
  ValidationError,
} from "../domain/schemas.ts";

export const SystemGroup = HttpApiGroup.make("system").add(
  HttpApiEndpoint.get("health", "/health", {
    success: HealthResponse,
  }),
);

const ApiAccountNotFoundError = AccountNotFoundError.pipe(
  HttpApiSchema.status(404),
);
const ApiCategoryNotFoundError = CategoryNotFoundError.pipe(
  HttpApiSchema.status(404),
);
const ApiRuleNotFoundError = RuleNotFoundError.pipe(HttpApiSchema.status(404));
const ApiTransactionNotFoundError = TransactionNotFoundError.pipe(
  HttpApiSchema.status(404),
);
const ApiDuplicateCategoryError = DuplicateCategoryError.pipe(
  HttpApiSchema.status(409),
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
      error: ApiAccountNotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.patch("update", "/accounts/:id", {
      params: { id: Schema.String },
      payload: UpdateAccountInput,
      success: Account,
      error: [ApiAccountNotFoundError, ApiValidationError],
    }),
  );

export const CategoriesGroup = HttpApiGroup.make("categories")
  .add(
    HttpApiEndpoint.get("list", "/categories", {
      query: {
        includeArchived: Schema.optional(Schema.Boolean),
      },
      success: Schema.Array(Category),
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/categories", {
      payload: CreateCategoryInput,
      success: Category.pipe(HttpApiSchema.status(201)),
      error: [ApiDuplicateCategoryError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.patch("update", "/categories/:id", {
      params: { id: Schema.String },
      payload: UpdateCategoryInput,
      success: Category,
      error: [
        ApiCategoryNotFoundError,
        ApiDuplicateCategoryError,
        ApiValidationError,
      ],
    }),
  );

export const RulesGroup = HttpApiGroup.make("rules")
  .add(
    HttpApiEndpoint.get("list", "/rules", {
      success: Schema.Array(CategorizationRule),
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/rules", {
      payload: CreateRuleInput,
      success: CategorizationRule.pipe(HttpApiSchema.status(201)),
      error: [ApiCategoryNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.put("reorder", "/rules/reorder", {
      payload: ReorderRulesInput,
      success: Schema.Array(CategorizationRule),
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.post("apply", "/rules/apply", {
      success: ApplyRulesResult,
    }),
  )
  .add(
    HttpApiEndpoint.patch("update", "/rules/:id", {
      params: { id: Schema.String },
      payload: UpdateRuleInput,
      success: CategorizationRule,
      error: [ApiRuleNotFoundError, ApiCategoryNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.delete("remove", "/rules/:id", {
      params: { id: Schema.String },
      success: HttpApiSchema.NoContent,
      error: ApiRuleNotFoundError,
    }),
  );

export const TransactionsGroup = HttpApiGroup.make("transactions")
  .add(
    HttpApiEndpoint.get("listAll", "/transactions", {
      query: {
        month: Schema.optional(Schema.String),
        accountId: Schema.optional(Schema.String),
        categoryId: Schema.optional(Schema.String),
        uncategorized: Schema.optional(Schema.Boolean),
        search: Schema.optional(Schema.String),
      },
      success: Schema.Array(Transaction),
      error: ApiValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.get("listByAccount", "/accounts/:id/transactions", {
      params: { id: Schema.String },
      success: Schema.Array(Transaction),
      error: ApiAccountNotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/accounts/:id/transactions", {
      params: { id: Schema.String },
      payload: CreateTransactionInput,
      success: Transaction.pipe(HttpApiSchema.status(201)),
      error: [ApiAccountNotFoundError, ApiValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.patch("recategorize", "/transactions/:id/category", {
      params: { id: Schema.String },
      payload: RecategorizeTransactionInput,
      success: Transaction,
      error: [
        ApiTransactionNotFoundError,
        ApiCategoryNotFoundError,
        ApiValidationError,
      ],
    }),
  );

export const DentApi = HttpApi.make("DentApi")
  .add(
    SystemGroup,
    AccountsGroup,
    CategoriesGroup,
    RulesGroup,
    TransactionsGroup,
  )
  .prefix("/api");
