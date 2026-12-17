import { describe, expect, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { type Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import type {
  Account,
  BankEnrollment,
  SyncedAccountStatus,
  SyncStatus,
  Transaction,
} from "../src/domain/schemas.ts";
import { ApiClient, type ApiClientShape } from "../src/ui/ApiClient.ts";
import { DentApp, DentCommandsLive } from "../src/ui/DentApp.ts";
import {
  TellerConnectBrowser,
  type TellerConnectBrowserShape,
} from "../src/ui/TellerConnectBrowser.ts";
import { makeDefaultBudgetApiStub } from "./helpers/budgetApiStub.ts";
import { makeDefaultDebtApiStub } from "./helpers/debtApiStub.ts";

function makeSyncUiApiClient(options?: {
  readonly expiredInitially?: boolean;
}) {
  let enrollments: BankEnrollment[] = options?.expiredInitially
    ? [
        {
          id: "enr-1",
          provider: "teller",
          institutionName: "Chase",
          status: "relink_required",
          lastError: "Teller enrollment disconnected; re-link required",
          createdAt: "2026-12-10T10:00:00.000Z",
          updatedAt: "2026-12-16T10:00:00.000Z",
        },
      ]
    : [];

  let accounts: Account[] = options?.expiredInitially
    ? [
        {
          id: "acc-chk",
          name: "Daily Checking",
          type: "checking",
          source: "teller",
          balanceCents: 150_000,
          createdAt: "2026-12-10T10:00:00.000Z",
          updatedAt: "2026-12-16T10:00:00.000Z",
        },
      ]
    : [];

  let accountSyncStatuses: SyncedAccountStatus[] = options?.expiredInitially
    ? [
        {
          accountId: "acc-chk",
          accountName: "Daily Checking",
          type: "checking",
          source: "teller",
          enrollmentId: "enr-1",
          providerAccountId: "p_chk",
          lastSyncedAt: "2026-12-15T12:00:00.000Z",
          syncStatus: "relink_required",
          syncError: "Teller enrollment disconnected; re-link required",
        },
      ]
    : [];

  const txsByAccount: Record<string, Transaction[]> = {};
  if (options?.expiredInitially) {
    txsByAccount["acc-chk"] = [
      {
        id: "tx-1",
        accountId: "acc-chk",
        date: "2026-12-15",
        merchant: "COFFEE *PENDING",
        amountCents: -450,
        categoryId: null,
        categoryUserModified: false,
        kind: "spending",
        kindUserModified: false,
        linkedTransferId: null,
        transferCandidateId: null,
        pending: true,
        createdAt: "2026-12-15T12:00:00.000Z",
      },
    ];
  }

  let syncCallCount = 0;

  const client: ApiClientShape = {
    listAccounts: () => Effect.sync(() => accounts.map((a) => ({ ...a }))),
    createAccount: () => Effect.fail(new Error("Unused")),
    updateAccount: () => Effect.fail(new Error("Unused")),
    listTransactions: (accountId) =>
      Effect.sync(() => (txsByAccount[accountId] ?? []).map((t) => ({ ...t }))),
    listAllTransactions: () =>
      Effect.sync(() =>
        Object.values(txsByAccount)
          .flat()
          .map((t) => ({ ...t })),
      ),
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
    importCsv: () => Effect.fail(new Error("Unused")),
    importOfx: () => Effect.fail(new Error("Unused")),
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
    ...makeDefaultBudgetApiStub(),
    ...makeDefaultDebtApiStub(),
    getSyncStatus: (): Effect.Effect<SyncStatus, Error> =>
      Effect.sync(() => ({
        tellerConfigured: true,
        tellerAppId: "app_test_123",
        tellerEnv: "sandbox",
        enrollments: enrollments.map((e) => ({ ...e })),
        accounts: accountSyncStatuses.map((a) => ({ ...a })),
      })),
    enrollTeller: (input) =>
      Effect.sync(() => {
        const now = "2026-12-17T12:00:00.000Z";
        const enrollment: BankEnrollment = {
          id: input.enrollmentId ?? "enr-1",
          provider: "teller",
          institutionName: input.institutionName ?? "Chase",
          status: "active",
          lastError: null,
          createdAt: now,
          updatedAt: now,
        };
        enrollments = [enrollment];
        const chk: Account = {
          id: "acc-chk",
          name: "Daily Checking",
          type: "checking",
          source: "teller",
          balanceCents: 245_000,
          createdAt: now,
          updatedAt: now,
        };
        accounts = [chk];
        accountSyncStatuses = [
          {
            accountId: chk.id,
            accountName: chk.name,
            type: chk.type,
            source: chk.source,
            enrollmentId: enrollment.id,
            providerAccountId: "p_chk",
            lastSyncedAt: now,
            syncStatus: "ok",
            syncError: null,
          },
        ];
        txsByAccount[chk.id] = [
          {
            id: "tx-1",
            accountId: chk.id,
            date: "2026-12-17",
            merchant: "Blue Bottle Coffee",
            amountCents: -525,
            categoryId: null,
            categoryUserModified: false,
            kind: "spending",
            kindUserModified: false,
            linkedTransferId: null,
            transferCandidateId: null,
            pending: false,
            createdAt: now,
          },
        ];
        return {
          enrollment,
          accounts: [chk],
          syncResult: {
            syncedAccounts: 1,
            failedAccounts: 0,
            results: [
              {
                accountId: chk.id,
                addedCount: 1,
                updatedCount: 0,
                skippedCount: 0,
                balanceCents: 245_000,
                syncStatus: "ok",
                syncError: null,
                lastSyncedAt: now,
              },
            ],
          },
        };
      }),
    runSyncAll: () =>
      Effect.sync(() => {
        syncCallCount += 1;
        const now = "2026-12-17T12:30:00.000Z";
        accounts = accounts.map((a) => ({
          ...a,
          balanceCents: 244_000,
          updatedAt: now,
        }));
        accountSyncStatuses = accountSyncStatuses.map((s) => ({
          ...s,
          lastSyncedAt: now,
          syncStatus: "ok",
          syncError: null,
        }));
        txsByAccount["acc-chk"] = [
          {
            id: "tx-2",
            accountId: "acc-chk",
            date: "2026-12-17",
            merchant: "Trader Joe's",
            amountCents: -1_000,
            categoryId: null,
            categoryUserModified: false,
            kind: "spending",
            kindUserModified: false,
            linkedTransferId: null,
            transferCandidateId: null,
            pending: true,
            createdAt: now,
          },
          ...(txsByAccount["acc-chk"] ?? []),
        ];
        return {
          syncedAccounts: 1,
          failedAccounts: 0,
          results: [
            {
              accountId: "acc-chk",
              addedCount: 1,
              updatedCount: 0,
              skippedCount: 1,
              balanceCents: 244_000,
              syncStatus: "ok",
              syncError: null,
              lastSyncedAt: now,
            },
          ],
        };
      }),
    syncAccount: (accountId) =>
      Effect.sync(() => {
        syncCallCount += 1;
        const now = "2026-12-17T12:45:00.000Z";
        return {
          accountId,
          addedCount: 0,
          updatedCount: 0,
          skippedCount: 1,
          balanceCents: 244_000,
          syncStatus: "ok",
          syncError: null,
          lastSyncedAt: now,
        };
      }),
  };

  return {
    client,
    getSyncCallCount: () => syncCallCount,
  };
}

function runSyncUiTest<E>(
  options: Parameters<typeof makeSyncUiApiClient>[0],
  program: (ctx: {
    readonly getSyncCallCount: () => number;
    readonly connectCalls: Array<{ enrollmentId?: string }>;
  }) => Effect.Effect<
    void,
    E,
    | Layer.Success<typeof DentCommandsLive>
    | TestHost.TestHost
    | TestHtmlHost.TestHtmlHost
    | Html.Host
    | Scope.Scope
  >,
) {
  const { client, getSyncCallCount } = makeSyncUiApiClient(options);
  const connectCalls: Array<{ enrollmentId?: string }> = [];
  const tellerBrowserStub: TellerConnectBrowserShape = {
    openConnect: (opts) =>
      Effect.sync(() => {
        connectCalls.push({ enrollmentId: opts.enrollmentId });
        return {
          accessToken: "teller_tok_ui_1",
          institutionName: "Chase",
          enrollmentId: opts.enrollmentId,
        };
      }),
  };

  const apiLayer = Layer.succeed(ApiClient, client);
  const tellerLayer = Layer.succeed(TellerConnectBrowser, tellerBrowserStub);
  const commandsLayer = DentCommandsLive.pipe(
    Layer.provide(apiLayer),
    Layer.provide(tellerLayer),
  );
  const testLayer = Layer.mergeAll(
    TestHost.layer(),
    TestHtmlHost.layer(),
    commandsLayer,
  );
  return Effect.runPromise(
    program({ getSyncCallCount, connectCalls }).pipe(
      Effect.scoped,
      Effect.provide(testLayer),
    ),
  );
}

describe("DentApp Bank Sync & Teller UI", () => {
  test("connects via Teller Connect in Settings, displays synced Account status, and triggers Sync now in Accounts", async () => {
    await runSyncUiTest({}, ({ getSyncCallCount, connectCalls }) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        // Navigate to Settings -> Bank Sync (Teller.io)
        yield* play.click(HtmlLocator.role("button", { name: "Settings" }));
        yield* play.expect(Locator.text("Bank Sync (Teller.io)")).toExist();
        yield* play.expect(Locator.text("Configured")).toExist();

        // Click Connect Bank with Teller
        yield* play.click(
          HtmlLocator.role("button", { name: "Connect Bank with Teller" }),
        );
        expect(connectCalls).toHaveLength(1);
        yield* play.expect(Locator.text("Chase")).toExist();

        // Switch to Accounts tab and verify synced account & Sync now
        yield* play.click(HtmlLocator.role("button", { name: "Accounts" }));
        yield* play.expect(Locator.text("Daily Checking")).toExist();
        yield* play.expect(Locator.text("Blue Bottle Coffee")).toExist();
        yield* play.expect(Locator.text("$2,450.00")).toExist();

        // Trigger "Sync now" -> loads new pending transaction & updates balance
        yield* play.click(HtmlLocator.role("button", { name: "Sync now" }));
        expect(getSyncCallCount()).toBe(1);
        yield* play.expect(Locator.text("Trader Joe's")).toExist();
        yield* play.expect(Locator.text("Pending")).toExist();
        yield* play.expect(Locator.text("$2,440.00")).toExist();
      }),
    );
  });

  test("surfaces Re-link required badge and actionable error, and re-links cleanly", async () => {
    await runSyncUiTest(
      { expiredInitially: true },
      ({ connectCalls }) =>
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(DentApp, {});

          // Accounts view shows Re-link required badge & actionable error message
          yield* play.expect(Locator.text("Daily Checking")).toExist();
          yield* play.expect(Locator.text("Re-link required")).toExist();
          yield* play
            .expect(
              Locator.text("Teller enrollment disconnected; re-link required"),
            )
            .toExist();
          yield* play.expect(Locator.text("Pending")).toExist();

          // Click Re-link button -> invokes TellerConnect with existing enrollmentId and clears error
          yield* play.click(HtmlLocator.role("button", { name: "Re-link" }));
          expect(connectCalls).toEqual([{ enrollmentId: "enr-1" }]);
          yield* play.expect(Locator.text("Re-link required")).toBeAbsent();
          yield* play.expect(Locator.text("$2,450.00")).toExist();
        }),
    );
  });
});
