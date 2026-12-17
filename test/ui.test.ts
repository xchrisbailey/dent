import { describe, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { type Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import type {
  Account,
  CreateAccountInput,
  CreateTransactionInput,
  Transaction,
  UpdateAccountInput,
} from "../src/domain/schemas.ts";
import { ApiClient, type ApiClientShape } from "../src/ui/ApiClient.ts";
import { DentApp, DentCommandsLive } from "../src/ui/DentApp.ts";

function makeInMemoryApiClient(seed?: {
  accounts?: Account[];
  transactions?: Record<string, Transaction[]>;
}): ApiClientShape {
  const accounts: Account[] = (seed?.accounts ?? []).map((a) => ({ ...a }));
  const transactionsByAccount: Record<string, Transaction[]> = {};
  for (const [accId, list] of Object.entries(seed?.transactions ?? {})) {
    transactionsByAccount[accId] = list.map((t) => ({ ...t }));
  }
  let seq = 1;

  return {
    listAccounts: () => Effect.succeed(accounts.map((a) => ({ ...a }))),
    createAccount: (input: CreateAccountInput) =>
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
        transactionsByAccount[account.id] = [];
        return { ...account };
      }),
    updateAccount: (id: string, input: UpdateAccountInput) =>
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
    listTransactions: (accountId: string) =>
      Effect.sync(() =>
        (transactionsByAccount[accountId] ?? []).map((t) => ({ ...t })),
      ),
    listAllTransactions: () =>
      Effect.sync(() =>
        Object.values(transactionsByAccount)
          .flat()
          .map((t) => ({ ...t })),
      ),
    createTransaction: (accountId: string, input: CreateTransactionInput) =>
      Effect.sync(() => {
        const idx = accounts.findIndex((a) => a.id === accountId);
        if (idx === -1) throw new Error(`Missing account ${accountId}`);
        const prev = accounts[idx]!;
        accounts[idx] = {
          ...prev,
          balanceCents: prev.balanceCents + input.amountCents,
          updatedAt: "2026-12-17T12:10:00.000Z",
        };
        const tx: Transaction = {
          id: `tx-${seq++}`,
          accountId,
          date: input.date,
          merchant: input.merchant.trim(),
          amountCents: input.amountCents,
          categoryId: null,
          categoryUserModified: false,
          kind: "spending",
          kindUserModified: false,
          linkedTransferId: null,
          transferCandidateId: null,
          createdAt: "2026-12-17T12:10:00.000Z",
        };
        const list = transactionsByAccount[accountId] ?? [];
        list.unshift(tx);
        transactionsByAccount[accountId] = list;
        return { ...tx };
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
    recategorizeTransaction: (id, input) =>
      Effect.sync(() => {
        for (const list of Object.values(transactionsByAccount)) {
          const idx = list.findIndex((t) => t.id === id);
          if (idx !== -1) {
            const updated: Transaction = {
              ...list[idx]!,
              categoryId: input.categoryId,
              categoryUserModified: true,
            };
            list[idx] = updated;
            return { ...updated };
          }
        }
        throw new Error(`Missing transaction ${id}`);
      }),
    listCategories: () => Effect.succeed([]),
    createCategory: (input) =>
      Effect.sync(() => ({
        id: `cat-${seq++}`,
        name: input.name.trim(),
        archivedAt: null,
        createdAt: "2026-12-17T12:00:00.000Z",
        updatedAt: "2026-12-17T12:00:00.000Z",
      })),
    updateCategory: (id) => Effect.fail(new Error(`Missing category ${id}`)),
    listRules: () => Effect.succeed([]),
    createRule: () => Effect.fail(new Error("Not used")),
    updateRule: (id) => Effect.fail(new Error(`Missing rule ${id}`)),
    reorderRules: () => Effect.succeed([]),
    deleteRule: () => Effect.void,
    applyRules: () => Effect.succeed({ updatedCount: 0 }),
    listTransferCandidates: () => Effect.succeed([]),
    confirmTransfer: () => Effect.fail(new Error("Not implemented in seed")),
    unlinkTransfer: () => Effect.fail(new Error("Not implemented in seed")),
    updateTransactionKind: () =>
      Effect.fail(new Error("Not implemented in seed")),
    getSpendingSummary: () =>
      Effect.sync(() => {
        const all = Object.values(transactionsByAccount).flat();
        let spendingRaw = 0;
        let incomeCents = 0;
        let transferCount = 0;
        for (const t of all) {
          if (t.kind === "spending") spendingRaw += t.amountCents;
          else if (t.kind === "income") incomeCents += t.amountCents;
          else if (t.kind === "transfer") transferCount += 1;
        }
        return {
          month: null,
          spendingCents: spendingRaw === 0 ? 0 : -spendingRaw,
          incomeCents,
          transferCount,
        };
      }),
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

describe("DentApp UI", () => {
  test("renders existing Accounts and selects the first Account's Transactions", async () => {
    await runUiTest(
      {
        accounts: [
          {
            id: "acc-1",
            name: "Main Checking",
            type: "checking",
            source: "manual",
            balanceCents: 100000,
            createdAt: "2026-12-17T10:00:00.000Z",
            updatedAt: "2026-12-17T10:00:00.000Z",
          },
          {
            id: "acc-2",
            name: "Sapphire Card",
            type: "credit_card",
            source: "manual",
            balanceCents: -45000,
            createdAt: "2026-12-17T10:01:00.000Z",
            updatedAt: "2026-12-17T10:01:00.000Z",
          },
        ],
        transactions: {
          "acc-1": [
            {
              id: "tx-1",
              accountId: "acc-1",
              date: "2026-12-16",
              merchant: "Trader Joe's",
              amountCents: -4550,
              categoryId: null,
              categoryUserModified: false,
              kind: "spending",
              kindUserModified: false,
              linkedTransferId: null,
              transferCandidateId: null,
              createdAt: "2026-12-16T12:00:00.000Z",
            },
          ],
          "acc-2": [],
        },
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.expect(Locator.text("Main Checking")).toExist();
        yield* play.expect(Locator.text("$1,000.00")).toExist();
        yield* play.expect(Locator.text("Sapphire Card")).toExist();
        yield* play.expect(Locator.text("-$450.00")).toExist();
        yield* play.expect(Locator.text("Trader Joe's")).toExist();
        yield* play.expect(Locator.text("-$45.50")).toExist();
      }),
    );
  });

  test("creates a new manual Account from the form and shows it in the Accounts list", async () => {
    await runUiTest(
      { accounts: [] },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.type(HtmlLocator.label("Account name"), "Auto Loan");
        yield* play.change(HtmlLocator.label("Account type"), "loan");
        yield* play.type(HtmlLocator.label("Initial balance ($)"), "-14500.50");
        yield* play.click(HtmlLocator.role("button", { name: "Add Account" }));

        yield* play.expect(Locator.text("Auto Loan")).toExist();
        yield* play.expect(Locator.text("-$14,500.50")).toExist();
      }),
    );
  });

  test("edits an Account's name and balance", async () => {
    await runUiTest(
      {
        accounts: [
          {
            id: "acc-1",
            name: "Old Checking",
            type: "checking",
            source: "manual",
            balanceCents: 50000,
            createdAt: "2026-12-17T10:00:00.000Z",
            updatedAt: "2026-12-17T10:00:00.000Z",
          },
        ],
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.click(HtmlLocator.role("button", { name: "Edit" }));
        yield* play.type(HtmlLocator.label("Edit account name"), "Primary Checking");
        yield* play.type(HtmlLocator.label("Edit balance ($)"), "750.25");
        yield* play.click(HtmlLocator.role("button", { name: "Save" }));

        yield* play.expect(Locator.text("Primary Checking")).toExist();
        yield* play.expect(Locator.text("$750.25")).toExist();
      }),
    );
  });

  test("adds a Transaction and updates the Transactions list and Account balance", async () => {
    await runUiTest(
      {
        accounts: [
          {
            id: "acc-1",
            name: "Main Checking",
            type: "checking",
            source: "manual",
            balanceCents: 100000,
            createdAt: "2026-12-17T10:00:00.000Z",
            updatedAt: "2026-12-17T10:00:00.000Z",
          },
        ],
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.type(HtmlLocator.label("Date"), "2026-12-17");
        yield* play.type(HtmlLocator.label("Merchant"), "Corner Bakery");
        yield* play.change(HtmlLocator.label("Direction"), "outflow");
        yield* play.type(HtmlLocator.label("Amount ($)"), "12.75");
        yield* play.click(
          HtmlLocator.role("button", { name: "Add Transaction" }),
        );

        yield* play.expect(Locator.text("Corner Bakery")).toExist();
        yield* play.expect(Locator.text("-$12.75")).toExist();
        yield* play.expect(Locator.text("$987.25")).toExist();
      }),
    );
  });

  test("rejects negative Transaction amounts and preserves Account balance", async () => {
    await runUiTest(
      {
        accounts: [
          {
            id: "acc-1",
            name: "Main Checking",
            type: "checking",
            source: "manual",
            balanceCents: 100000,
            createdAt: "2026-12-17T10:00:00.000Z",
            updatedAt: "2026-12-17T10:00:00.000Z",
          },
        ],
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.type(HtmlLocator.label("Date"), "2026-12-17");
        yield* play.type(HtmlLocator.label("Merchant"), "Refund");
        yield* play.change(HtmlLocator.label("Direction"), "inflow");
        yield* play.type(HtmlLocator.label("Amount ($)"), "-25.00");
        yield* play.click(
          HtmlLocator.role("button", { name: "Add Transaction" }),
        );

        yield* play.expect(HtmlLocator.role("alert")).toExist();
        yield* play.expect(Locator.text("Refund")).toBeAbsent();
        yield* play.expect(Locator.text("$1,000.00")).toExist();
      }),
    );
  });
});
