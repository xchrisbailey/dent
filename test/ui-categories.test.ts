import { describe, expect, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { type Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import type {
  Account,
  CategorizationRule,
  Category,
  Transaction,
  TransactionFilters,
} from "../src/domain/schemas.ts";
import { ApiClient, type ApiClientShape } from "../src/ui/ApiClient.ts";
import { DentApp, DentCommandsLive } from "../src/ui/DentApp.ts";

function makeInMemoryApiClient(seed?: {
  accounts?: Account[];
  categories?: Category[];
  rules?: CategorizationRule[];
  transactions?: Transaction[];
}): ApiClientShape {
  const accounts: Account[] = (seed?.accounts ?? []).map((a) => ({ ...a }));
  const categories: Category[] = (seed?.categories ?? []).map((c) => ({ ...c }));
  let rules: CategorizationRule[] = (seed?.rules ?? []).map((r) => ({ ...r }));
  const transactions: Transaction[] = (seed?.transactions ?? []).map((t) => ({
    ...t,
  }));
  let seq = 100;

  const matchCategory = (merchant: string): string | null => {
    const activeIds = new Set(
      categories.filter((c) => c.archivedAt === null).map((c) => c.id),
    );
    const lower = merchant.toLowerCase();
    const sorted = [...rules].sort((a, b) => a.priority - b.priority);
    for (const rule of sorted) {
      if (
        activeIds.has(rule.categoryId) &&
        lower.includes(rule.pattern.toLowerCase())
      ) {
        return rule.categoryId;
      }
    }
    return null;
  };

  const sortTx = (list: ReadonlyArray<Transaction>) =>
    [...list].sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
    );

  return {
    listAccounts: () => Effect.succeed(accounts.map((a) => ({ ...a }))),
    createAccount: (input) =>
      Effect.sync(() => {
        const now = "2026-12-17T12:00:00.000Z";
        const account: Account = {
          id: `acc-${seq++}`,
          name: input.name.trim(),
          type: input.type,
          source: "manual",
          balanceCents: input.initialBalanceCents,
          createdAt: now,
          updatedAt: now,
        };
        accounts.push(account);
        return { ...account };
      }),
    updateAccount: (id, input) =>
      Effect.sync(() => {
        const idx = accounts.findIndex((a) => a.id === id);
        if (idx === -1) throw new Error(`Missing account ${id}`);
        const prev = accounts[idx]!;
        const updated: Account = {
          ...prev,
          name: input.name !== undefined ? input.name.trim() : prev.name,
          type: input.type ?? prev.type,
          balanceCents: input.balanceCents ?? prev.balanceCents,
          updatedAt: "2026-12-17T12:05:00.000Z",
        };
        accounts[idx] = updated;
        return { ...updated };
      }),
    listTransactions: (accountId) =>
      Effect.sync(() =>
        sortTx(transactions.filter((t) => t.accountId === accountId)),
      ),
    listAllTransactions: (filters?: TransactionFilters) =>
      Effect.sync(() => {
        let result = sortTx(transactions);
        if (filters?.month) {
          result = result.filter((t) => t.date.startsWith(filters.month!));
        }
        if (filters?.accountId) {
          result = result.filter((t) => t.accountId === filters.accountId);
        }
        if (filters?.uncategorized) {
          result = result.filter((t) => t.categoryId === null);
        } else if (filters?.categoryId) {
          result = result.filter((t) => t.categoryId === filters.categoryId);
        }
        if (filters?.search) {
          const needle = filters.search.toLowerCase();
          result = result.filter((t) =>
            t.merchant.toLowerCase().includes(needle),
          );
        }
        return result;
      }),
    createTransaction: (accountId, input) =>
      Effect.sync(() => {
        const accIdx = accounts.findIndex((a) => a.id === accountId);
        if (accIdx === -1) throw new Error(`Missing account ${accountId}`);
        const prevAcc = accounts[accIdx]!;
        accounts[accIdx] = {
          ...prevAcc,
          balanceCents: prevAcc.balanceCents + input.amountCents,
        };
        const tx: Transaction = {
          id: `tx-${seq++}`,
          accountId,
          date: input.date,
          merchant: input.merchant.trim(),
          amountCents: input.amountCents,
          categoryId: matchCategory(input.merchant.trim()),
          categoryUserModified: false,
          kind: "spending",
          kindUserModified: false,
          linkedTransferId: null,
          transferCandidateId: null,
          createdAt: "2026-12-17T12:10:00.000Z",
        };
        transactions.push(tx);
        return { ...tx };
      }),
    recategorizeTransaction: (id, input) =>
      Effect.sync(() => {
        const idx = transactions.findIndex((t) => t.id === id);
        if (idx === -1) throw new Error(`Missing transaction ${id}`);
        if (input.categoryId !== null) {
          const cat = categories.find((c) => c.id === input.categoryId);
          if (!cat || cat.archivedAt !== null) {
            throw new Error("Invalid or archived Category");
          }
        }
        const updated: Transaction = {
          ...transactions[idx]!,
          categoryId: input.categoryId,
          categoryUserModified: true,
        };
        transactions[idx] = updated;
        return { ...updated };
      }),
    listCategories: (includeArchived) =>
      Effect.sync(() =>
        categories
          .filter((c) => includeArchived || c.archivedAt === null)
          .map((c) => ({ ...c })),
      ),
    createCategory: (input) =>
      Effect.sync(() => {
        const name = input.name.trim();
        if (
          categories.some((c) => c.name.toLowerCase() === name.toLowerCase())
        ) {
          throw new Error(`Duplicate category ${name}`);
        }
        const cat: Category = {
          id: `cat-${seq++}`,
          name,
          archivedAt: null,
          createdAt: "2026-12-17T12:00:00.000Z",
          updatedAt: "2026-12-17T12:00:00.000Z",
        };
        categories.push(cat);
        return { ...cat };
      }),
    updateCategory: (id, input) =>
      Effect.sync(() => {
        const idx = categories.findIndex((c) => c.id === id);
        if (idx === -1) throw new Error(`Missing category ${id}`);
        const prev = categories[idx]!;
        const updated: Category = {
          ...prev,
          name: input.name !== undefined ? input.name.trim() : prev.name,
          archivedAt:
            input.archived === undefined
              ? prev.archivedAt
              : input.archived
                ? (prev.archivedAt ?? "2026-12-17T12:20:00.000Z")
                : null,
          updatedAt: "2026-12-17T12:20:00.000Z",
        };
        categories[idx] = updated;
        return { ...updated };
      }),
    listRules: () =>
      Effect.sync(() =>
        [...rules]
          .sort((a, b) => a.priority - b.priority)
          .map((r) => ({ ...r })),
      ),
    createRule: (input) =>
      Effect.sync(() => {
        const rule: CategorizationRule = {
          id: `rule-${seq++}`,
          pattern: input.pattern.trim(),
          categoryId: input.categoryId,
          priority: rules.length,
          createdAt: "2026-12-17T12:00:00.000Z",
          updatedAt: "2026-12-17T12:00:00.000Z",
        };
        rules.push(rule);
        return { ...rule };
      }),
    updateRule: (id, input) =>
      Effect.sync(() => {
        const idx = rules.findIndex((r) => r.id === id);
        if (idx === -1) throw new Error(`Missing rule ${id}`);
        const prev = rules[idx]!;
        const updated: CategorizationRule = {
          ...prev,
          pattern:
            input.pattern !== undefined ? input.pattern.trim() : prev.pattern,
          categoryId: input.categoryId ?? prev.categoryId,
          updatedAt: "2026-12-17T12:25:00.000Z",
        };
        rules[idx] = updated;
        return { ...updated };
      }),
    reorderRules: (input) =>
      Effect.sync(() => {
        rules = input.ruleIds.map((id, idx) => {
          const found = rules.find((r) => r.id === id)!;
          return { ...found, priority: idx };
        });
        return rules.map((r) => ({ ...r }));
      }),
    deleteRule: (id) =>
      Effect.sync(() => {
        rules = rules.filter((r) => r.id !== id);
      }),
    applyRules: () =>
      Effect.sync(() => {
        let updatedCount = 0;
        for (let i = 0; i < transactions.length; i++) {
          const tx = transactions[i]!;
          if (tx.categoryUserModified) continue;
          const matched = matchCategory(tx.merchant);
          if (matched !== null && matched !== tx.categoryId) {
            transactions[i] = { ...tx, categoryId: matched };
            updatedCount += 1;
          }
        }
        return { updatedCount };
      }),
    listTransferCandidates: () => Effect.succeed([]),
    confirmTransfer: () => Effect.fail(new Error("Not used")),
    unlinkTransfer: () => Effect.fail(new Error("Not used")),
    updateTransactionKind: () => Effect.fail(new Error("Not used")),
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
    getBudgetTemplate: () =>
      Effect.succeed({
        expectedIncomeCents: 0,
        categories: [],
        updatedAt: null,
      }),
    updateBudgetTemplate: () => Effect.fail(new Error("Unused")),
    getMonthlyBudget: (month?: string) =>
      Effect.succeed({
        month: month ?? "2026-12",
        defaultExpectedIncomeCents: 0,
        overrideExpectedIncomeCents: null,
        effectiveExpectedIncomeCents: 0,
        isExpectedIncomeOverridden: false,
        actualIncomeCents: 0,
        totalCategoryBudgetsCents: 0,
        normalCategoryActualSpentCents: 0,
        uncategorizedSpendingCents: 0,
        bufferHoldbackCents: 0,
        minimumDebtPaymentsCents: 0,
        plannedSurplusCents: 0,
        actualSurplusCents: 0,
        surplusVarianceCents: 0,
        transferCount: 0,
        categories: [],
        anomalies: {
          uncategorizedSpendingCents: 0,
          uncategorizedTransactionCount: 0,
          incomeVarianceCents: 0,
          positiveSpendingCount: 0,
          positiveSpendingCents: 0,
          negativeIncomeCount: 0,
          negativeIncomeCents: 0,
          unusualSignTransactions: [],
        },
      }),
    updateBudgetMonthOverride: () => Effect.fail(new Error("Unused")),
  };
}

function runUiTest<E>(
  seed: Parameters<typeof makeInMemoryApiClient>[0],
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
  const apiLayer = Layer.succeed(ApiClient, makeInMemoryApiClient(seed));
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

const seedFixture = () => ({
  accounts: [
    {
      id: "acc-1",
      name: "Main Checking",
      type: "checking" as const,
      source: "manual" as const,
      balanceCents: 200000,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    },
    {
      id: "acc-2",
      name: "Sapphire Card",
      type: "credit_card" as const,
      source: "manual" as const,
      balanceCents: -45000,
      createdAt: "2026-12-01T10:01:00.000Z",
      updatedAt: "2026-12-01T10:01:00.000Z",
    },
  ],
  categories: [
    {
      id: "cat-groceries",
      name: "Groceries",
      archivedAt: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    },
    {
      id: "cat-dining",
      name: "Dining",
      archivedAt: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    },
  ],
  rules: [
    {
      id: "rule-1",
      pattern: "trader",
      categoryId: "cat-groceries",
      priority: 0,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    },
  ],
  transactions: [
    {
      id: "tx-1",
      accountId: "acc-1",
      date: "2026-11-28",
      merchant: "Whole Foods Market",
      amountCents: -8520,
      categoryId: null,
      categoryUserModified: false,
      kind: "spending" as const,
      kindUserModified: false,
      linkedTransferId: null,
      transferCandidateId: null,
      createdAt: "2026-11-28T12:00:00.000Z",
    },
    {
      id: "tx-2",
      accountId: "acc-2",
      date: "2026-12-05",
      merchant: "Blue Bottle Coffee",
      amountCents: -650,
      categoryId: "cat-dining",
      categoryUserModified: false,
      kind: "spending" as const,
      kindUserModified: false,
      linkedTransferId: null,
      transferCandidateId: null,
      createdAt: "2026-12-05T12:00:00.000Z",
    },
    {
      id: "tx-3",
      accountId: "acc-1",
      date: "2026-12-12",
      merchant: "Trader Joe's",
      amountCents: -4200,
      categoryId: "cat-groceries",
      categoryUserModified: false,
      kind: "spending" as const,
      kindUserModified: false,
      linkedTransferId: null,
      transferCandidateId: null,
      createdAt: "2026-12-12T12:00:00.000Z",
    },
  ],
});

describe("DentApp Categories, Filtering & Rules UI", () => {
  test("filters and searches Transactions across all Accounts", async () => {
    await runUiTest(
      seedFixture(),
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.click(HtmlLocator.role("button", { name: "Transactions" }));

        yield* play.expect(Locator.text("Whole Foods Market")).toExist();
        yield* play.expect(Locator.text("Blue Bottle Coffee")).toExist();
        yield* play.expect(Locator.text("Trader Joe's")).toExist();

        // Filter by Account
        yield* play.change(HtmlLocator.label("Filter Account"), "acc-2");
        yield* play.expect(Locator.text("Blue Bottle Coffee")).toExist();
        yield* play.expect(Locator.text("Trader Joe's")).toBeAbsent();

        // Reset Account and filter by Month
        yield* play.change(HtmlLocator.label("Filter Account"), "");
        yield* play.type(HtmlLocator.label("Filter month"), "2026-11");
        yield* play.expect(Locator.text("Whole Foods Market")).toExist();
        yield* play.expect(Locator.text("Blue Bottle Coffee")).toBeAbsent();

        // Clear filters and filter by Uncategorized only
        yield* play.click(
          HtmlLocator.role("button", { name: "Clear filters" }),
        );
        yield* play.click(HtmlLocator.label("Uncategorized only"));
        yield* play.expect(Locator.text("Whole Foods Market")).toExist();
        yield* play.expect(Locator.text("Trader Joe's")).toBeAbsent();

        // Uncheck uncategorized and search merchant
        yield* play.click(HtmlLocator.label("Uncategorized only"));
        yield* play.type(HtmlLocator.label("Search merchant"), "coffee");
        yield* play.expect(Locator.text("Blue Bottle Coffee")).toExist();
        yield* play.expect(Locator.text("Whole Foods Market")).toBeAbsent();

        // Clear search and filter by Category
        yield* play.click(
          HtmlLocator.role("button", { name: "Clear filters" }),
        );
        yield* play.change(
          HtmlLocator.label("Filter Category"),
          "cat-groceries",
        );
        yield* play.expect(Locator.text("Trader Joe's")).toExist();
        yield* play.expect(Locator.text("Blue Bottle Coffee")).toBeAbsent();
      }),
    );
  });

  test("recategorizes a Transaction inline in 1 tap and displays manual override indicator", async () => {
    await runUiTest(
      seedFixture(),
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.click(HtmlLocator.role("button", { name: "Transactions" }));

        yield* play.change(
          HtmlLocator.label("Category for Whole Foods Market", { exact: false }),
          "cat-groceries",
        );

        yield* play.expect(Locator.text("Manual")).toExist();

        // Verify filter by Groceries now includes Whole Foods Market
        yield* play.change(
          HtmlLocator.label("Filter Category"),
          "cat-groceries",
        );
        yield* play.expect(Locator.text("Whole Foods Market")).toExist();

        // Also recategorize inline from the Accounts tab
        yield* play.click(HtmlLocator.role("button", { name: "Accounts" }));
        yield* play.change(
          HtmlLocator.label("Category for Trader Joe's", { exact: false }),
          "cat-dining",
        );
        yield* play.expect(Locator.text("Manual")).toExist();
      }),
    );
  });

  test("creates, renames, and archives Categories while preserving historical Transactions", async () => {
    await runUiTest(
      seedFixture(),
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.click(
          HtmlLocator.role("button", { name: "Categories & Rules" }),
        );

        // Create Category
        yield* play.type(HtmlLocator.label("Category name"), "Utilities");
        yield* play.click(
          HtmlLocator.role("button", { name: "Add Category" }),
        );
        yield* play.expect(Locator.text("Utilities")).toExist();

        // Rename Utilities -> Home Utilities
        yield* play.click(
          HtmlLocator.role("button", { name: "Rename Utilities" }),
        );
        yield* play.type(
          HtmlLocator.label("Edit Category name"),
          "Home Utilities",
        );
        yield* play.click(HtmlLocator.role("button", { name: "Save" }));
        yield* play.expect(Locator.text("Home Utilities")).toExist();

        // Archive Dining -> hidden until Show archived is toggled
        yield* play.click(
          HtmlLocator.role("button", { name: "Archive Dining" }),
        );
        yield* play.expect(Locator.text("Dining")).toBeAbsent();

        yield* play.click(HtmlLocator.label("Show archived Categories"));
        yield* play.expect(Locator.text("Dining")).toExist();

        // Historical Transaction still shows Dining (Archived) on Transactions tab
        yield* play.click(HtmlLocator.role("button", { name: "Transactions" }));
        yield* play
          .expect(
            HtmlLocator.label("Category for Blue Bottle Coffee", {
              exact: false,
            }),
          )
          .toExist();
        yield* play.expect(Locator.text("Dining (Archived)")).toExist();
      }),
    );
  });

  test("creates, edits, reorders, deletes, and applies merchant rules while preserving manual edits", async () => {
    await runUiTest(
      seedFixture(),
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        // First manually recategorize Blue Bottle Coffee -> Groceries so it has a manual override
        yield* play.click(HtmlLocator.role("button", { name: "Transactions" }));
        yield* play.change(
          HtmlLocator.label("Category for Blue Bottle Coffee", { exact: false }),
          "cat-groceries",
        );

        // Switch to Categories & Rules
        yield* play.click(
          HtmlLocator.role("button", { name: "Categories & Rules" }),
        );

        // Create rules for "whole foods" -> Groceries and "coffee" -> Dining
        yield* play.type(HtmlLocator.label("Merchant pattern"), "whole foods");
        yield* play.change(HtmlLocator.label("Rule Category"), "cat-groceries");
        yield* play.click(HtmlLocator.role("button", { name: "Add Rule" }));
        yield* play.expect(Locator.text("whole foods")).toExist();

        yield* play.type(HtmlLocator.label("Merchant pattern"), "coffee");
        yield* play.change(HtmlLocator.label("Rule Category"), "cat-dining");
        yield* play.click(HtmlLocator.role("button", { name: "Add Rule" }));
        yield* play.expect(Locator.text("coffee")).toExist();

        // Edit rule "whole foods" -> "whole"
        yield* play.click(
          HtmlLocator.role("button", { name: "Edit rule whole foods" }),
        );
        yield* play.type(HtmlLocator.label("Edit rule pattern"), "whole");
        yield* play.click(HtmlLocator.role("button", { name: "Save rule" }));
        yield* play.expect(Locator.text("whole")).toExist();

        // Move "coffee" up
        yield* play.click(
          HtmlLocator.role("button", { name: "Move up coffee" }),
        );

        // Delete "trader"
        yield* play.click(
          HtmlLocator.role("button", { name: "Delete rule trader" }),
        );
        yield* play.expect(Locator.text("trader")).toBeAbsent();

        // Apply rules: updates Whole Foods Market (1 Transaction), preserves Blue Bottle Coffee (manual Groceries)
        yield* play.click(
          HtmlLocator.role("button", { name: "Apply Rules" }),
        );
        yield* play.expect(
          Locator.text("Applied rules to 1 Transaction."),
        ).toExist();

        // Verify on Transactions tab
        yield* play.click(HtmlLocator.role("button", { name: "Transactions" }));
        yield* play.change(
          HtmlLocator.label("Filter Category"),
          "cat-groceries",
        );
        yield* play.expect(Locator.text("Whole Foods Market")).toExist();
        yield* play.expect(Locator.text("Blue Bottle Coffee")).toExist();
      }),
    );
  });

  test("editing a rule whose Category was archived normalizes to an active Category cleanly", async () => {
    await runUiTest(
      seedFixture(),
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.click(
          HtmlLocator.role("button", { name: "Categories & Rules" }),
        );

        // Archive Groceries (which rule-1 "trader" currently points to)
        yield* play.click(
          HtmlLocator.role("button", { name: "Archive Groceries" }),
        );

        // Edit rule-1 pattern without manually touching the Category dropdown
        yield* play.click(
          HtmlLocator.role("button", { name: "Edit rule trader" }),
        );
        yield* play.type(HtmlLocator.label("Edit rule pattern"), "trader joes");
        yield* play.click(HtmlLocator.role("button", { name: "Save rule" }));

        yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
        yield* play.expect(Locator.text("trader joes")).toExist();
      }),
    );
  });
});
