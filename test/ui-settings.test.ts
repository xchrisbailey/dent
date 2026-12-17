import { describe, expect, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { type Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import type {
  AuthStatus,
  BackupRun,
  BackupStatus,
  PasskeyCredentialInfo,
} from "../src/domain/schemas.ts";
import { ApiClient, type ApiClientShape } from "../src/ui/ApiClient.ts";
import { DentApp, DentCommandsLive } from "../src/ui/DentApp.ts";
import {
  PasskeyBrowser,
  type PasskeyBrowserShape,
} from "../src/ui/PasskeyBrowser.ts";

function makeStubApiClient(options?: {
  passkeyAuthEnabled?: boolean;
  authenticated?: boolean;
  passkeys?: PasskeyCredentialInfo[];
  lastBackup?: BackupRun | null;
}): { readonly client: ApiClientShape; readonly navigations: string[] } {
  let passkeyAuthEnabled = options?.passkeyAuthEnabled ?? false;
  let authenticated = options?.authenticated ?? false;
  const passkeys: PasskeyCredentialInfo[] = (options?.passkeys ?? []).map(
    (p) => ({ ...p }),
  );
  let lastBackup: BackupRun | null = options?.lastBackup ?? null;
  const recentBackups: BackupRun[] = lastBackup ? [lastBackup] : [];
  let seq = 1;
  const navigations: string[] = [];

  const getAuthStatus = (): AuthStatus => ({
    passkeyAuthEnabled,
    authenticated,
    hasPasskeys: passkeys.length > 0,
    passkeys:
      !passkeyAuthEnabled || authenticated
        ? passkeys.map((p) => ({ ...p }))
        : [],
  });

  const client: ApiClientShape = {
    listAccounts: () =>
      Effect.succeed([
        {
          id: "acc-1",
          name: "Main Checking",
          type: "checking",
          source: "manual",
          balanceCents: 120000,
          createdAt: "2026-12-17T10:00:00.000Z",
          updatedAt: "2026-12-17T10:00:00.000Z",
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
    getAuthStatus: () => Effect.sync(getAuthStatus),
    startPasskeyRegistration: () =>
      Effect.succeed({
        challengeId: `reg-chal-${seq++}`,
        options: { challenge: "c-reg" },
      }),
    finishPasskeyRegistration: (input) =>
      Effect.sync(() => {
        const created: PasskeyCredentialInfo = {
          id: `pk-${seq++}`,
          name: input.name?.trim() || "Passkey",
          createdAt: "2026-12-17T14:00:00.000Z",
          lastUsedAt: null,
        };
        passkeys.push(created);
        return created;
      }),
    startPasskeyAuthentication: () =>
      Effect.succeed({
        challengeId: `auth-chal-${seq++}`,
        options: { challenge: "c-auth" },
      }),
    finishPasskeyAuthentication: () =>
      Effect.sync(() => {
        authenticated = true;
        if (passkeys[0]) {
          passkeys[0] = {
            ...passkeys[0],
            lastUsedAt: "2026-12-17T14:05:00.000Z",
          };
        }
        return { authenticated: true };
      }),
    logout: () =>
      Effect.sync(() => {
        authenticated = false;
        return { authenticated: false };
      }),
    updateAuthSettings: (input) =>
      Effect.suspend(() => {
        if (input.passkeyAuthEnabled && passkeys.length === 0) {
          return Effect.fail(
            new Error(
              "Register at least one passkey before enabling passkey login",
            ),
          );
        }
        passkeyAuthEnabled = input.passkeyAuthEnabled;
        return Effect.succeed(getAuthStatus());
      }),
    getBackupStatus: (): Effect.Effect<BackupStatus, Error> =>
      Effect.sync(() => ({
        backupDir: "./data/backups",
        retentionCount: 14,
        lastBackup,
        recentBackups: [...recentBackups],
      })),
    runBackup: () =>
      Effect.sync(() => {
        const n = seq++;
        const run: BackupRun = {
          id: `bak-${n}`,
          filename: `dent-backup-20261217-141000-00${n}.sqlite`,
          sizeBytes: 32768,
          status: "ok",
          errorMessage: null,
          createdAt: "2026-12-17T14:10:00.000Z",
        };
        lastBackup = run;
        recentBackups.unshift(run);
        return run;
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

  return { client, navigations };
}

function makeStubPasskeyBrowser(
  navigations: string[],
): PasskeyBrowserShape {
  return {
    startRegistration: () =>
      Effect.succeed({ id: "cred-ui-1", response: {} }),
    startAuthentication: () =>
      Effect.succeed({ id: "cred-ui-1", response: {} }),
    navigate: (path) =>
      Effect.sync(() => {
        navigations.push(path);
      }),
  };
}

function runSettingsUiTest<E>(
  seed: Parameters<typeof makeStubApiClient>[0],
  program: (navigations: string[]) => Effect.Effect<
    void,
    E,
    | Layer.Success<typeof DentCommandsLive>
    | TestHost.TestHost
    | TestHtmlHost.TestHtmlHost
    | Html.Host
    | Scope.Scope
  >,
) {
  const { client, navigations } = makeStubApiClient(seed);
  const apiLayer = Layer.succeed(ApiClient, client);
  const passkeyLayer = Layer.succeed(
    PasskeyBrowser,
    makeStubPasskeyBrowser(navigations),
  );
  const commandsLayer = DentCommandsLive.pipe(
    Layer.provide(apiLayer),
    Layer.provide(passkeyLayer),
  );
  const testLayer = Layer.mergeAll(
    TestHost.layer(),
    TestHtmlHost.layer(),
    commandsLayer,
  );
  return Effect.runPromise(
    program(navigations).pipe(Effect.scoped, Effect.provide(testLayer)),
  );
}

describe("DentApp Settings & Passkey Login UI", () => {
  test("navigates to Settings, registers a passkey, toggles passkey login, and triggers a manual backup", async () => {
    await runSettingsUiTest({}, () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        // Default view shows Accounts
        yield* play.expect(Locator.text("Main Checking")).toExist();

        // Switch to Settings tab
        yield* play.click(HtmlLocator.role("button", { name: "Settings" }));
        yield* play.expect(Locator.text("Off")).toExist();
        yield* play.expect(Locator.text("./data/backups")).toExist();
        yield* play.expect(Locator.text("No backups run yet.")).toExist();

        // Enabling with 0 passkeys surfaces validation alert
        yield* play.click(
          HtmlLocator.role("button", { name: "Enable Passkey Login" }),
        );
        yield* play.expect(HtmlLocator.role("alert")).toExist();

        // Register a passkey
        yield* play.type(HtmlLocator.label("Passkey name"), "Laptop Touch ID");
        yield* play.click(
          HtmlLocator.role("button", { name: "Register Passkey" }),
        );
        yield* play.expect(Locator.text("Laptop Touch ID")).toExist();

        // Trigger manual backup
        yield* play.click(
          HtmlLocator.role("button", { name: "Run Backup Now" }),
        );
        yield* play
          .expect(Locator.text("dent-backup-20261217-141000-003.sqlite"))
          .toExist();

        // Enable passkey login -> transitions to Passkey Login view because unauthenticated
        yield* play.click(
          HtmlLocator.role("button", { name: "Enable Passkey Login" }),
        );
        yield* play.expect(Locator.text("Sign in to dent")).toExist();
      }),
    );
  });

  test("renders Passkey Login view when locked, signs in with passkey, and supports Sign out", async () => {
    await runSettingsUiTest(
      {
        passkeyAuthEnabled: true,
        authenticated: false,
        passkeys: [
          {
            id: "pk-1",
            name: "YubiKey",
            createdAt: "2026-12-17T10:00:00.000Z",
            lastUsedAt: null,
          },
        ],
      },
      (navigations) =>
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(DentApp, {});

          // Locked state renders Sign in view and hides Accounts
          yield* play.expect(Locator.text("Sign in to dent")).toExist();
          yield* play.expect(Locator.text("Main Checking")).toBeAbsent();

          // Sign in with passkey
          yield* play.click(
            HtmlLocator.role("button", { name: "Sign in with Passkey" }),
          );
          expect(navigations).toContain("/");
          yield* play.expect(Locator.text("Main Checking")).toExist();

          // Go to Settings and Sign out
          yield* play.click(HtmlLocator.role("button", { name: "Settings" }));
          yield* play.expect(Locator.text("YubiKey")).toExist();
          yield* play.click(HtmlLocator.role("button", { name: "Sign out" }));
          yield* play.expect(Locator.text("Sign in to dent")).toExist();
        }),
    );
  });
});
