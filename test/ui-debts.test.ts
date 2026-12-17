import { describe, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { type Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import {
  calculatePayoffPlan,
  deriveOwedPrincipalCents,
  isLiabilityAccountType,
} from "../src/domain/payoff.ts";
import type {
  Account,
  CreateDebtInput,
  Debt,
  PayoffStrategy,
  UpdateDebtInput,
} from "../src/domain/schemas.ts";
import { ApiClient, type ApiClientShape } from "../src/ui/ApiClient.ts";
import { DentApp, DentCommandsLive } from "../src/ui/DentApp.ts";
import { makeDefaultBudgetApiStub } from "./helpers/budgetApiStub.ts";
import { makeDefaultDebtApiStub } from "./helpers/debtApiStub.ts";
import { makeDefaultSyncApiStub } from "./helpers/syncApiStub.ts";

function makeDebtsUiApiClient(seed: {
  accounts?: Account[];
  debts?: Debt[];
  monthlySurplusCents?: number;
}): ApiClientShape {
  const accounts: Account[] = (seed.accounts ?? []).map((a) => ({ ...a }));
  const debts: Debt[] = (seed.debts ?? []).map((d) => ({ ...d }));
  const monthlySurplusCents = seed.monthlySurplusCents ?? 0;
  let nextId = 1;

  const deriveAccountDebtBalance = (accountId: string): number => {
    const acc = accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error("Account not found");
    if (!isLiabilityAccountType(acc.type)) {
      throw new Error("Only liability Accounts can link to a Debt");
    }
    return deriveOwedPrincipalCents(acc.balanceCents);
  };

  return {
    ...makeDefaultBudgetApiStub(),
    ...makeDefaultDebtApiStub(),
    ...makeDefaultSyncApiStub(),
    listAccounts: () => Effect.succeed(accounts.map((a) => ({ ...a }))),
    createAccount: () => Effect.fail(new Error("Unused")),
    updateAccount: () => Effect.fail(new Error("Unused")),
    listTransactions: () => Effect.succeed([]),
    listAllTransactions: () => Effect.succeed([]),
    createTransaction: () => Effect.fail(new Error("Unused")),
    recategorizeTransaction: () => Effect.fail(new Error("Unused")),
    listCategories: () => Effect.succeed([]),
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
    importCsv: () => Effect.fail(new Error("Unused")),
    importOfx: () => Effect.fail(new Error("Unused")),

    listDebts: () => Effect.succeed(debts.map((d) => ({ ...d }))),
    createDebt: (input: CreateDebtInput) =>
      Effect.sync(() => {
        const accountId = input.accountId ?? null;
        if (
          accountId !== null &&
          debts.some((d) => d.accountId === accountId)
        ) {
          throw new Error("Liability Account already linked to another Debt");
        }
        const balanceCents =
          accountId !== null
            ? deriveAccountDebtBalance(accountId)
            : (input.balanceCents ?? 0);
        const now = "2026-12-17T12:00:00.000Z";
        const debt: Debt = {
          id: `debt-${nextId++}`,
          name: input.name,
          accountId,
          balanceCents,
          aprBps: input.aprBps,
          minimumPaymentCents: input.minimumPaymentCents,
          dueDay: input.dueDay,
          status: "active",
          paidOffAt: null,
          createdAt: now,
          updatedAt: now,
        };
        debts.push(debt);
        return { ...debt };
      }),
    updateDebt: (id: string, input: UpdateDebtInput) =>
      Effect.sync(() => {
        const idx = debts.findIndex((d) => d.id === id);
        if (idx === -1) throw new Error("Debt not found");
        const existing = debts[idx]!;
        const nextAccountId =
          input.accountId === undefined ? existing.accountId : input.accountId;
        const nextBalance =
          nextAccountId !== null
            ? deriveAccountDebtBalance(nextAccountId)
            : (input.balanceCents ?? existing.balanceCents);
        const nextStatus = input.status ?? existing.status;
        const updated: Debt = {
          ...existing,
          name: input.name ?? existing.name,
          accountId: nextAccountId,
          balanceCents: nextBalance,
          aprBps: input.aprBps ?? existing.aprBps,
          minimumPaymentCents:
            input.minimumPaymentCents ?? existing.minimumPaymentCents,
          dueDay: input.dueDay ?? existing.dueDay,
          status: nextStatus,
          paidOffAt:
            nextStatus === "paid_off"
              ? (existing.paidOffAt ?? "2026-12-17T12:05:00.000Z")
              : null,
          updatedAt: "2026-12-17T12:05:00.000Z",
        };
        debts[idx] = updated;
        return { ...updated };
      }),
    getPayoffPlan: (query?: {
      readonly strategy?: PayoffStrategy;
      readonly windfallCents?: number;
      readonly month?: string;
      readonly monthlySurplusCents?: number;
    }) =>
      Effect.sync(() =>
        calculatePayoffPlan({
          debts,
          strategy: query?.strategy ?? "avalanche",
          month: query?.month ?? "2026-12",
          monthlySurplusCents:
            query?.monthlySurplusCents ?? monthlySurplusCents,
          windfallCents: query?.windfallCents ?? 0,
        }),
      ),
  };
}

function runDebtsUiTest<E>(
  seed: Parameters<typeof makeDebtsUiApiClient>[0],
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
  const apiLayer = Layer.succeed(ApiClient, makeDebtsUiApiClient(seed));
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

describe("DentApp Debts & Payoff Plan UI", () => {
  test("creates 1:1 Account-linked and standalone Debts, toggles Avalanche vs Snowball, and models windfall impact on Debt-Free Date", () =>
    runDebtsUiTest(
      {
        accounts: [
          {
            id: "acc-chk",
            name: "Main Checking",
            type: "checking",
            source: "manual",
            balanceCents: 400_000,
            createdAt: "2026-12-01T00:00:00.000Z",
            updatedAt: "2026-12-01T00:00:00.000Z",
          },
          {
            id: "acc-cc",
            name: "Sapphire Card",
            type: "credit_card",
            source: "manual",
            balanceCents: -240_000, // $2,400.00 owed
            createdAt: "2026-12-01T00:00:00.000Z",
            updatedAt: "2026-12-01T00:00:00.000Z",
          },
        ],
        monthlySurplusCents: 40_000, // $400/mo Budget Surplus
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        yield* play.click(HtmlLocator.role("button", { name: "Debts" }));
        yield* play.expect(Locator.text("Debts & Payoff Plan")).toExist();

        // Create 1:1 Account-linked Debt (Sapphire Card, -$2,400 -> $2,400.00 owed, 24.00% APR, $100 min)
        yield* play.type(HtmlLocator.label("Debt name"), "Sapphire Card Debt");
        yield* play.change(
          HtmlLocator.label("Link liability Account"),
          "acc-cc",
        );
        yield* play.type(HtmlLocator.label("APR (%)"), "24.00");
        yield* play.type(HtmlLocator.label("Minimum monthly payment ($)"), "100.00");
        yield* play.type(HtmlLocator.label("Due day of month"), "20");
        yield* play.click(HtmlLocator.role("button", { name: "Add Debt" }));

        yield* play.expect(Locator.text("Sapphire Card Debt")).toExist();
        yield* play.expect(Locator.text("$2,400.00")).toExist();
        yield* play.expect(Locator.text("24.00% APR")).toExist();

        // Create standalone Debt ($1,000.00, 6.00% APR, $50.00 min, due day 10)
        yield* play.type(HtmlLocator.label("Debt name"), "Personal Loan");
        yield* play.change(HtmlLocator.label("Link liability Account"), "");
        yield* play.type(HtmlLocator.label("Principal balance ($)"), "1000.00");
        yield* play.type(HtmlLocator.label("APR (%)"), "6.00");
        yield* play.type(HtmlLocator.label("Minimum monthly payment ($)"), "50.00");
        yield* play.type(HtmlLocator.label("Due day of month"), "10");
        yield* play.click(HtmlLocator.role("button", { name: "Add Debt" }));

        yield* play.expect(Locator.text("Personal Loan")).toExist();
        yield* play.expect(Locator.text("Side-by-Side Strategy Comparison")).toExist();

        // Compute expected dates via pure payoff engine for verification
        const expectedAvalanche = calculatePayoffPlan({
          debts: [
            {
              id: "1",
              name: "Sapphire Card Debt",
              balanceCents: 240_000,
              aprBps: 2400,
              minimumPaymentCents: 10_000,
            },
            {
              id: "2",
              name: "Personal Loan",
              balanceCents: 100_000,
              aprBps: 600,
              minimumPaymentCents: 5_000,
            },
          ],
          strategy: "avalanche",
          month: "2026-12",
          monthlySurplusCents: 40_000,
          windfallCents: 0,
        });
        yield* play
          .expect(Locator.text(expectedAvalanche.debtFreeDate!))
          .toExist();

        // Toggle to Snowball strategy
        yield* play.click(
          HtmlLocator.role("button", { name: "Snowball (Smallest Balance)" }),
        );
        yield* play.expect(Locator.text("Active: Snowball")).toExist();

        // Model one-time $1,500 windfall and verify Debt-Free Date accelerates immediately
        const withWindfall = calculatePayoffPlan({
          debts: [
            {
              id: "1",
              name: "Sapphire Card Debt",
              balanceCents: 240_000,
              aprBps: 2400,
              minimumPaymentCents: 10_000,
            },
            {
              id: "2",
              name: "Personal Loan",
              balanceCents: 100_000,
              aprBps: 600,
              minimumPaymentCents: 5_000,
            },
          ],
          strategy: "snowball",
          month: "2026-12",
          monthlySurplusCents: 40_000,
          windfallCents: 150_000,
        });
        yield* play.type(
          HtmlLocator.label("One-time windfall ($)"),
          "1500.00",
        );
        yield* play
          .expect(Locator.text(withWindfall.debtFreeDate!))
          .toExist();
      }),
    ));

  test("edits a Debt, toggles Paid Off, and surfaces warnings when minimums cannot cover interest", () =>
    runDebtsUiTest(
      {
        debts: [
          {
            id: "debt-stuck",
            name: "High Balance Card",
            accountId: null,
            balanceCents: 1_000_000, // $10,000
            aprBps: 2400, // 24% -> $200/mo interest
            minimumPaymentCents: 15_000, // $150/mo < $200 interest
            dueDay: 15,
            status: "active",
            paidOffAt: null,
            createdAt: "2026-12-01T00:00:00.000Z",
            updatedAt: "2026-12-01T00:00:00.000Z",
          },
        ],
        monthlySurplusCents: 0,
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        yield* play.click(HtmlLocator.role("button", { name: "Debts" }));
        yield* play.expect(Locator.text("Not reachable")).toExist();
        yield* play
          .expect(Locator.text("insufficient to cover monthly interest"))
          .toExist();

        // Edit Debt minimum payment to $500.00 so it becomes payable
        yield* play.click(
          HtmlLocator.role("button", { name: "Edit High Balance Card" }),
        );
        yield* play.type(
          HtmlLocator.label("Edit minimum monthly payment ($)"),
          "500.00",
        );
        yield* play.click(HtmlLocator.role("button", { name: "Save Debt" }));

        yield* play.expect(Locator.text("$500.00")).toExist();
        yield* play.expect(Locator.text("Not reachable")).toBeAbsent();

        // Mark Debt paid off
        yield* play.click(
          HtmlLocator.role("button", { name: "Mark High Balance Card paid off" }),
        );
        yield* play.expect(Locator.text("Paid off")).toExist();

        // Invalid negative windfall surfaces a clear validation alert
        yield* play.type(
          HtmlLocator.label("One-time windfall ($)"),
          "-50.00",
        );
        yield* play
          .expect(Locator.text("Windfall must be a non-negative USD amount"))
          .toExist();
      }),
    ));
});
