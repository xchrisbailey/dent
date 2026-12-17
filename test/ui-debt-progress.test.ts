import { describe, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { type Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import {
  buildDebtDueDateItem,
  buildDebtProgress,
  calculatePayoffPlan,
} from "../src/domain/payoff.ts";
import type {
  Debt,
  DebtBalanceSnapshot,
  DebtDueDateItem,
  PayoffStrategy,
} from "../src/domain/schemas.ts";
import { ApiClient, type ApiClientShape } from "../src/ui/ApiClient.ts";
import { DentApp, DentCommandsLive } from "../src/ui/DentApp.ts";
import { makeDefaultBudgetApiStub } from "./helpers/budgetApiStub.ts";
import { makeDefaultDebtApiStub } from "./helpers/debtApiStub.ts";
import { makeDefaultSyncApiStub } from "./helpers/syncApiStub.ts";

function makeDebtProgressUiApiClient(seed: {
  debts: Debt[];
  snapshots: DebtBalanceSnapshot[];
  transferPaidByAccountId?: Record<string, number>;
  asOfDate?: string;
}): ApiClientShape {
  const debts: Debt[] = seed.debts.map((d) => ({ ...d }));
  const snapshots: DebtBalanceSnapshot[] = seed.snapshots.map((s) => ({ ...s }));
  const manualPaid = new Map<string, string>();
  const transferPaidByAccountId = seed.transferPaidByAccountId ?? {};
  const asOfDate = seed.asOfDate ?? "2026-12-17";
  const currentMonth = asOfDate.slice(0, 7);
  const currentDay = Number(asOfDate.slice(8, 10));

  const toDueDateItem = (debt: Debt, month: string): DebtDueDateItem =>
    buildDebtDueDateItem({
      debt,
      targetMonth: month,
      currentMonth,
      currentDay,
      transferPaidCents:
        debt.accountId !== null
          ? (transferPaidByAccountId[debt.accountId] ?? 0)
          : 0,
      markedPaidAt: manualPaid.get(`${debt.id}:${month}`) ?? null,
    });

  return {
    ...makeDefaultBudgetApiStub(),
    ...makeDefaultDebtApiStub(),
    ...makeDefaultSyncApiStub(),
    listAccounts: () =>
      Effect.succeed([
        {
          id: "acc-cc",
          name: "Sapphire Card",
          type: "credit_card",
          source: "manual",
          balanceCents: -120_000,
          createdAt: "2026-10-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ]),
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
          month: query?.month ?? currentMonth,
          monthlySurplusCents: query?.monthlySurplusCents ?? 20_000,
          windfallCents: query?.windfallCents ?? 0,
        }),
      ),
    getDebtProgress: () =>
      Effect.sync(() => buildDebtProgress(debts, snapshots)),
    getDebtDueDates: (month?: string) => {
      const targetMonth = month ?? currentMonth;
      return Effect.sync(() => ({
        month: targetMonth,
        asOfDate,
        items: debts
          .filter((d) => d.status === "active")
          .map((d) => toDueDateItem(d, targetMonth))
          .sort((a, b) => a.effectiveDueDay - b.effectiveDueDay),
      }));
    },
    archiveDebt: (id: string) =>
      Effect.sync(() => {
        const idx = debts.findIndex((d) => d.id === id);
        if (idx === -1) throw new Error("Debt not found");
        const existing = debts[idx]!;
        if (existing.balanceCents !== 0) {
          throw new Error("Only Debts with a $0.00 balance can be archived");
        }
        const updated: Debt = {
          ...existing,
          status: "paid_off",
          paidOffAt: `${asOfDate}T12:00:00.000Z`,
          updatedAt: `${asOfDate}T12:00:00.000Z`,
        };
        debts[idx] = updated;
        return { ...updated };
      }),
    markDebtPaid: (id: string, month?: string) =>
      Effect.sync(() => {
        const debt = debts.find((d) => d.id === id);
        if (!debt) throw new Error("Debt not found");
        const targetMonth = month ?? currentMonth;
        manualPaid.set(`${id}:${targetMonth}`, `${asOfDate}T12:00:00.000Z`);
        return toDueDateItem(debt, targetMonth);
      }),
    unmarkDebtPaid: (id: string, month?: string) =>
      Effect.sync(() => {
        const debt = debts.find((d) => d.id === id);
        if (!debt) throw new Error("Debt not found");
        const targetMonth = month ?? currentMonth;
        manualPaid.delete(`${id}:${targetMonth}`);
        return toDueDateItem(debt, targetMonth);
      }),
  };
}

function runDebtProgressUiTest<E>(
  seed: Parameters<typeof makeDebtProgressUiApiClient>[0],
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
  const apiLayer = Layer.succeed(
    ApiClient,
    makeDebtProgressUiApiClient(seed),
  );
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

describe("DentApp Debt Progress & Due-Date Reminders UI", () => {
  test("renders SVG progress chart, due-date badges with 1-tap Mark paid, and archives $0 Debts into Milestones", () =>
    runDebtProgressUiTest(
      {
        asOfDate: "2026-12-17",
        transferPaidByAccountId: { "acc-cc": 10_000 },
        debts: [
          {
            id: "debt-cc",
            name: "Sapphire Card",
            accountId: "acc-cc",
            balanceCents: 120_000,
            aprBps: 2199,
            minimumPaymentCents: 10_000,
            dueDay: 15,
            status: "active",
            paidOffAt: null,
            createdAt: "2026-10-01T00:00:00.000Z",
            updatedAt: "2026-12-05T00:00:00.000Z",
          },
          {
            id: "debt-soon",
            name: "Personal Loan",
            accountId: null,
            balanceCents: 50_000,
            aprBps: 700,
            minimumPaymentCents: 5_000,
            dueDay: 20, // 20 - 17 = 3 -> due_soon
            status: "active",
            paidOffAt: null,
            createdAt: "2026-10-01T00:00:00.000Z",
            updatedAt: "2026-12-01T00:00:00.000Z",
          },
          {
            id: "debt-zero",
            name: "Store Card",
            accountId: null,
            balanceCents: 0,
            aprBps: 2499,
            minimumPaymentCents: 3_500,
            dueDay: 10, // 17 > 10 -> overdue before archived
            status: "active",
            paidOffAt: null,
            createdAt: "2026-10-01T00:00:00.000Z",
            updatedAt: "2026-12-10T00:00:00.000Z",
          },
        ],
        snapshots: [
          {
            id: "s1",
            debtId: "debt-cc",
            balanceCents: 200_000,
            recordedAt: "2026-10-01T00:00:00.000Z",
          },
          {
            id: "s2",
            debtId: "debt-soon",
            balanceCents: 80_000,
            recordedAt: "2026-10-01T00:00:00.000Z",
          },
          {
            id: "s3",
            debtId: "debt-zero",
            balanceCents: 30_000,
            recordedAt: "2026-10-01T00:00:00.000Z",
          },
          {
            id: "s4",
            debtId: "debt-cc",
            balanceCents: 120_000,
            recordedAt: "2026-12-05T00:00:00.000Z",
          },
          {
            id: "s5",
            debtId: "debt-soon",
            balanceCents: 50_000,
            recordedAt: "2026-12-05T00:00:00.000Z",
          },
          {
            id: "s6",
            debtId: "debt-zero",
            balanceCents: 0,
            recordedAt: "2026-12-10T00:00:00.000Z",
          },
        ],
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        yield* play.click(HtmlLocator.role("button", { name: "Debts" }));

        // Accessible SVG progress chart + per-Debt breakdown
        yield* play.expect(Locator.text("Debt Progress Over Time")).toExist();
        yield* play
          .expect(
            HtmlLocator.role("img", {
              name: "Debt progress over time chart",
            }),
          )
          .toExist();
        yield* play.expect(Locator.text("$3,100.00")).toExist(); // Peak total
        yield* play.expect(Locator.text("$1,400.00")).toExist(); // Paid down

        // Upcoming Due Dates panel & badges
        yield* play.expect(Locator.text("Upcoming Due Dates")).toExist();
        yield* play.expect(Locator.text("Auto-cleared via Transfer")).toExist();
        yield* play.expect(Locator.text("Due soon")).toExist();
        yield* play.expect(Locator.text("Overdue")).toExist();

        // 1-tap Mark paid on standalone Personal Loan
        yield* play.click(
          HtmlLocator.role("button", { name: "Mark Personal Loan paid" }),
        );
        yield* play.expect(Locator.text("Marked paid")).toExist();
        yield* play.expect(Locator.text("Due soon")).toBeAbsent();

        // Unmark paid reverts to Due soon
        yield* play.click(
          HtmlLocator.role("button", { name: "Unmark Personal Loan paid" }),
        );
        yield* play.expect(Locator.text("Due soon")).toExist();

        // Archive $0 Store Card -> moves into Archived / Paid-off Milestones while keeping snapshots
        yield* play.click(
          HtmlLocator.role("button", { name: "Archive Store Card" }),
        );
        yield* play
          .expect(Locator.text("Archived / Paid-off Milestones"))
          .toExist();
        yield* play.expect(Locator.text("Paid off 2026-12-17")).toExist();
        // Store Card snapshots remain intact in progress breakdown
        yield* play.expect(Locator.text("2 snapshots")).toExist();
      }),
    ));
});
