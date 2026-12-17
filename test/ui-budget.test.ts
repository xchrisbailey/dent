import { describe, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { type Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { calculateMonthlyBudget } from "../src/domain/budget.ts";
import type {
  Account,
  BudgetTemplate,
  Category,
  MonthlyBudget,
  Transaction,
  UpdateBudgetMonthOverrideInput,
  UpdateBudgetTemplateInput,
} from "../src/domain/schemas.ts";
import { ApiClient, type ApiClientShape } from "../src/ui/ApiClient.ts";
import { DentApp, DentCommandsLive } from "../src/ui/DentApp.ts";
import { makeDefaultDebtApiStub } from "./helpers/debtApiStub.ts";
import { makeDefaultSyncApiStub } from "./helpers/syncApiStub.ts";

function makeBudgetUiApiClient(seed: {
  accounts?: Account[];
  categories?: Category[];
  transactions?: Transaction[];
  expectedIncomeCents?: number;
  templateCategories?: Array<{
    categoryId: string;
    limitCents: number;
    isBuffer: boolean;
  }>;
}): ApiClientShape {
  const accounts: Account[] = (seed.accounts ?? []).map((a) => ({ ...a }));
  const categories: Category[] = (seed.categories ?? []).map((c) => ({ ...c }));
  const transactions: Transaction[] = (seed.transactions ?? []).map((t) => ({
    ...t,
  }));

  let expectedIncomeCents = seed.expectedIncomeCents ?? 0;
  let templateUpdatedAt: string | null =
    seed.expectedIncomeCents !== undefined || seed.templateCategories
      ? "2026-12-17T10:00:00.000Z"
      : null;
  let templateCategories = (seed.templateCategories ?? []).map((tc) => ({
    ...tc,
  }));
  const monthIncomeOverrides = new Map<string, number>();
  const monthCategoryOverrides = new Map<string, Map<string, number>>();

  const getTemplate = (): BudgetTemplate => {
    const byId = new Map(templateCategories.map((tc) => [tc.categoryId, tc]));
    return {
      expectedIncomeCents,
      updatedAt: templateUpdatedAt,
      categories: categories
        .filter((c) => c.archivedAt === null || byId.has(c.id))
        .map((c) => {
          const templateCat = byId.get(c.id);
          return {
            categoryId: c.id,
            categoryName: c.name,
            archivedAt: c.archivedAt,
            limitCents: templateCat?.limitCents ?? 0,
            isBuffer: templateCat?.isBuffer ?? false,
          };
        }),
    };
  };

  const getMonthlyBudget = (month?: string): MonthlyBudget => {
    const m = month && month.trim().length > 0 ? month.trim() : "2026-12";
    const catOverridesMap = monthCategoryOverrides.get(m);
    const catOverrides = catOverridesMap
      ? Array.from(catOverridesMap.entries()).map(([categoryId, limitCents]) => ({
          categoryId,
          limitCents,
        }))
      : [];
    return calculateMonthlyBudget({
      month: m,
      defaultExpectedIncomeCents: expectedIncomeCents,
      overrideExpectedIncomeCents: monthIncomeOverrides.get(m) ?? null,
      categories,
      templateCategories,
      categoryOverrides: catOverrides,
      transactions,
    });
  };

  return {
    listAccounts: () => Effect.succeed(accounts.map((a) => ({ ...a }))),
    createAccount: () => Effect.fail(new Error("Unused")),
    updateAccount: () => Effect.fail(new Error("Unused")),
    listTransactions: (accountId) =>
      Effect.succeed(
        transactions
          .filter((t) => t.accountId === accountId)
          .map((t) => ({ ...t })),
      ),
    listAllTransactions: () =>
      Effect.succeed(transactions.map((t) => ({ ...t }))),
    createTransaction: () => Effect.fail(new Error("Unused")),
    recategorizeTransaction: () => Effect.fail(new Error("Unused")),
    listCategories: () => Effect.succeed(categories.map((c) => ({ ...c }))),
    createCategory: () => Effect.fail(new Error("Unused")),
    updateCategory: () => Effect.fail(new Error("Unused")),
    listRules: () => Effect.succeed([]),
    createRule: () => Effect.fail(new Error("Unused")),
    updateRule: () => Effect.fail(new Error("Unused")),
    reorderRules: () => Effect.succeed([]),
    deleteRule: () => Effect.void,
    applyRules: () => Effect.succeed({ updatedCount: 0 }),
    listTransferCandidates: () => Effect.succeed([]),
    confirmTransfer: () => Effect.fail(new Error("Unused")),
    unlinkTransfer: () => Effect.fail(new Error("Unused")),
    updateTransactionKind: () => Effect.fail(new Error("Unused")),
    getSpendingSummary: () =>
      Effect.succeed({
        month: null,
        spendingCents: 0,
        incomeCents: 0,
        transferCount: 0,
      }),
    getAuthStatus: () =>
      Effect.succeed({
        passkeyAuthEnabled: false,
        authenticated: false,
        hasPasskeys: false,
        passkeys: [],
      }),
    startPasskeyRegistration: () => Effect.fail(new Error("Unused")),
    finishPasskeyRegistration: () => Effect.fail(new Error("Unused")),
    startPasskeyAuthentication: () => Effect.fail(new Error("Unused")),
    finishPasskeyAuthentication: () => Effect.fail(new Error("Unused")),
    logout: () => Effect.succeed({ authenticated: false }),
    updateAuthSettings: () => Effect.fail(new Error("Unused")),
    getBackupStatus: () =>
      Effect.succeed({
        backupDir: "./data/backups",
        retentionCount: 14,
        lastBackup: null,
        recentBackups: [],
      }),
    runBackup: () => Effect.fail(new Error("Unused")),
    getBudgetTemplate: () => Effect.sync(getTemplate),
    updateBudgetTemplate: (input: UpdateBudgetTemplateInput) =>
      Effect.sync(() => {
        expectedIncomeCents = input.expectedIncomeCents;
        templateCategories = input.categories
          .filter((c) => c.limitCents > 0 || c.isBuffer)
          .map((c) => ({ ...c }));
        templateUpdatedAt = "2026-12-17T12:00:00.000Z";
        return getTemplate();
      }),
    getMonthlyBudget: (month?: string) =>
      Effect.sync(() => getMonthlyBudget(month)),
    updateBudgetMonthOverride: (
      month: string,
      input: UpdateBudgetMonthOverrideInput,
    ) =>
      Effect.sync(() => {
        if (input.expectedIncomeCents !== undefined) {
          if (input.expectedIncomeCents === null) {
            monthIncomeOverrides.delete(month);
          } else {
            monthIncomeOverrides.set(month, input.expectedIncomeCents);
          }
        }
        if (input.categoryOverrides !== undefined) {
          let map = monthCategoryOverrides.get(month);
          if (!map) {
            map = new Map();
            monthCategoryOverrides.set(month, map);
          }
          for (const item of input.categoryOverrides) {
            if (item.limitCents === null) {
              map.delete(item.categoryId);
            } else {
              map.set(item.categoryId, item.limitCents);
            }
          }
        }
        return getMonthlyBudget(month);
      }),
    importCsv: () => Effect.fail(new Error("Unused")),
    importOfx: () => Effect.fail(new Error("Unused")),
    ...makeDefaultDebtApiStub(),
    ...makeDefaultSyncApiStub(),
  };
}

function runBudgetUiTest<E>(
  seed: Parameters<typeof makeBudgetUiApiClient>[0],
  program: Effect.Effect<
    void,
    E,
    | Layer.Success<typeof DentCommandsLive>
    | TestHost.TestHost
    | TestHtmlHost.TestHtmlHost
    | Html.Host
    | Scope.Scope
  >,
) {
  const apiLayer = Layer.succeed(ApiClient, makeBudgetUiApiClient(seed));
  const commandsLayer = DentCommandsLive.pipe(Layer.provide(apiLayer));
  const testLayer = Layer.mergeAll(
    TestHost.layer(),
    TestHtmlHost.layer(),
    commandsLayer,
  );
  return Effect.runPromise(
    program.pipe(Effect.scoped, Effect.provide(testLayer)),
  );
}

function makeSeed() {
  const groceries: Category = {
    id: "cat-groc",
    name: "Groceries",
    archivedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const buffer: Category = {
    id: "cat-buf",
    name: "Emergency Buffer",
    archivedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  return {
    accounts: [
      {
        id: "acc-1",
        name: "Main Checking",
        type: "checking" as const,
        source: "manual" as const,
        balanceCents: 300000,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    categories: [groceries, buffer],
    transactions: [
      {
        id: "tx-inc",
        accountId: "acc-1",
        date: "2026-12-01",
        merchant: "Employer Payroll",
        amountCents: 450000,
        categoryId: null,
        categoryUserModified: false,
        kind: "income" as const,
        kindUserModified: true,
        linkedTransferId: null,
        transferCandidateId: null,
        createdAt: "2026-12-01T09:00:00.000Z",
      },
      {
        id: "tx-groc",
        accountId: "acc-1",
        date: "2026-12-05",
        merchant: "Trader Joe's",
        amountCents: -35000,
        categoryId: groceries.id,
        categoryUserModified: false,
        kind: "spending" as const,
        kindUserModified: false,
        linkedTransferId: null,
        transferCandidateId: null,
        createdAt: "2026-12-05T12:00:00.000Z",
      },
      {
        id: "tx-buf",
        accountId: "acc-1",
        date: "2026-12-06",
        merchant: "Car Battery",
        amountCents: -10000,
        categoryId: buffer.id,
        categoryUserModified: false,
        kind: "spending" as const,
        kindUserModified: false,
        linkedTransferId: null,
        transferCandidateId: null,
        createdAt: "2026-12-06T12:00:00.000Z",
      },
      {
        id: "tx-uncat",
        accountId: "acc-1",
        date: "2026-12-08",
        merchant: "Corner Market",
        amountCents: -5000,
        categoryId: null,
        categoryUserModified: false,
        kind: "spending" as const,
        kindUserModified: false,
        linkedTransferId: null,
        transferCandidateId: null,
        createdAt: "2026-12-08T12:00:00.000Z",
      },
      {
        id: "tx-xfer",
        accountId: "acc-1",
        date: "2026-12-10",
        merchant: "Transfer to Savings",
        amountCents: -50000,
        categoryId: null,
        categoryUserModified: false,
        kind: "transfer" as const,
        kindUserModified: true,
        linkedTransferId: "tx-xfer-2",
        transferCandidateId: null,
        createdAt: "2026-12-10T12:00:00.000Z",
      },
    ],
  };
}

describe("DentApp Budget & Surplus UI", () => {
  test("configures default template with Buffer/Savings toggle, displays Planned vs Actual Surplus, and surfaces anomalies", () =>
    runBudgetUiTest(
      makeSeed(),
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        yield* play.click(HtmlLocator.role("button", { name: "Budget" }));
        yield* play.expect(Locator.text("Monthly Budget & Surplus")).toExist();

        // Configure default template: $5,000 income, $500 Groceries, $400 Emergency Buffer (buffer=true)
        yield* play.type(
          HtmlLocator.label("Expected monthly net income ($)"),
          "5000.00",
        );
        yield* play.type(
          HtmlLocator.label("Default limit for Groceries ($)"),
          "500.00",
        );
        yield* play.type(
          HtmlLocator.label("Default limit for Emergency Buffer ($)"),
          "400.00",
        );
        yield* play.click(
          HtmlLocator.label("Hold back Emergency Buffer as Buffer / Savings"),
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Save Default Template" }),
        );

        // Planned Surplus: 5000 - (500 + 400) = $4,100.00
        // Actual Surplus: 4500 - 350 (Groceries) - 50 (Uncategorized) - 400 (Buffer holdback) = $3,700.00
        // Variance: 3700 - 4100 = -$400.00
        yield* play.expect(Locator.text("$4,100.00")).toExist();
        yield* play.expect(Locator.text("$3,700.00")).toExist();
        yield* play.expect(Locator.text("-$400.00")).toExist();

        // Groceries remaining $150.00, Buffer held back $400.00, 1 Transfer excluded
        yield* play.expect(Locator.text("Remaining: $150.00")).toExist();
        yield* play.expect(Locator.text("Held back: $400.00")).toExist();
        yield* play.expect(Locator.text("1 Transfer excluded")).toExist();

        // Anomalies surfaced: uncategorized $50.00 and income variance -$500.00
        yield* play.expect(Locator.text("Uncategorized spending")).toExist();
        yield* play.expect(Locator.text("$50.00")).toExist();
        yield* play.expect(Locator.text("-$500.00")).toExist();
      }),
    ));

  test("applies sparse per-month overrides for expected income and Category limit, then resets to defaults", () =>
    runBudgetUiTest(
      {
        ...makeSeed(),
        expectedIncomeCents: 500000,
        templateCategories: [
          { categoryId: "cat-groc", limitCents: 50000, isBuffer: false },
          { categoryId: "cat-buf", limitCents: 40000, isBuffer: true },
        ],
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        yield* play.click(HtmlLocator.role("button", { name: "Budget" }));
        yield* play.expect(Locator.text("$4,100.00")).toExist();

        // Override expected income for the month to $5,500.00
        yield* play.click(
          HtmlLocator.role("button", { name: "Edit expected income override" }),
        );
        yield* play.type(
          HtmlLocator.label("Override expected income ($)"),
          "5500.00",
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Save Income Override" }),
        );
        yield* play.expect(Locator.text("$4,600.00")).toExist();

        // Override Groceries limit to $300.00 (makes $350 spend $50 overspent)
        yield* play.click(
          HtmlLocator.role("button", { name: "Override Groceries" }),
        );
        yield* play.type(
          HtmlLocator.label("Override limit for Groceries ($)"),
          "300.00",
        );
        yield* play.click(
          HtmlLocator.role("button", { name: "Save Override" }),
        );

        yield* play.expect(Locator.text("Overspent: $50.00")).toExist();
        // Planned Surplus now: 5500 - (300 + 400) = $4,800.00
        yield* play.expect(Locator.text("$4,800.00")).toExist();

        // Reset Groceries override back to default ($500.00)
        yield* play.click(
          HtmlLocator.role("button", { name: "Reset Groceries to default" }),
        );
        yield* play.expect(Locator.text("Remaining: $150.00")).toExist();

        // Reset expected income override back to default ($5,000.00)
        yield* play.click(
          HtmlLocator.role("button", {
            name: "Reset expected income override",
          }),
        );
        yield* play.expect(Locator.text("$4,100.00")).toExist();
      }),
    ));
});
