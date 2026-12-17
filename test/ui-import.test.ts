import { describe, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { type Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import {
  parseCsvTransactions,
  parseOfxTransactions,
} from "../src/domain/importParsers.ts";
import type {
  Account,
  ImportCsvInput,
  ImportOfxInput,
  ImportResult,
  SpendingSummary,
  Transaction,
} from "../src/domain/schemas.ts";
import { ApiClient, type ApiClientShape } from "../src/ui/ApiClient.ts";
import { DentApp, DentCommandsLive } from "../src/ui/DentApp.ts";
import { makeDefaultBudgetApiStub } from "./helpers/budgetApiStub.ts";
import { makeDefaultDebtApiStub } from "./helpers/debtApiStub.ts";
import { makeDefaultSyncApiStub } from "./helpers/syncApiStub.ts";

function makeImportUiApiClient(): ApiClientShape {
  const accounts: Account[] = [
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
      name: "Rewards Card",
      type: "credit_card",
      source: "manual",
      balanceCents: -25000,
      createdAt: "2026-12-17T10:00:00.000Z",
      updatedAt: "2026-12-17T10:00:00.000Z",
    },
  ];
  const transactions: Transaction[] = [];
  const seenKeys = new Set<string>();
  let seq = 1;

  const importBatch = (
    accountId: string,
    format: "csv" | "ofx",
    parsed: ReturnType<typeof parseCsvTransactions>,
  ): ImportResult => {
    const accIdx = accounts.findIndex((a) => a.id === accountId);
    if (accIdx === -1) throw new Error(`Account not found: ${accountId}`);
    const acc = accounts[accIdx]!;

    const added: Transaction[] = [];
    let skippedCount = 0;
    let delta = 0;

    for (const row of parsed.transactions) {
      const key =
        row.providerTxId !== null
          ? `id:${accountId}:${row.providerTxId}`
          : `fp:${accountId}:${row.date}:${row.amountCents}:${row.merchant.toLowerCase()}`;
      if (seenKeys.has(key)) {
        skippedCount += 1;
        continue;
      }
      seenKeys.add(key);
      const tx: Transaction = {
        id: `tx-${seq++}`,
        accountId,
        date: row.date,
        merchant: row.merchant,
        amountCents: row.amountCents,
        categoryId: null,
        categoryUserModified: false,
        kind: "spending",
        kindUserModified: false,
        linkedTransferId: null,
        transferCandidateId: null,
        createdAt: "2026-12-17T12:00:00.000Z",
      };
      transactions.unshift(tx);
      added.push(tx);
      delta += row.amountCents;
    }
    accounts[accIdx] = { ...acc, balanceCents: acc.balanceCents + delta };
    return {
      accountId,
      format,
      addedCount: added.length,
      skippedCount,
      errorCount: parsed.errors.length,
      errors: parsed.errors,
      addedTransactions: added,
    };
  };

  const computeSummary = (): SpendingSummary => {
    let spendingRaw = 0;
    for (const tx of transactions) {
      if (tx.kind === "spending") spendingRaw += tx.amountCents;
    }
    return {
      month: null,
      spendingCents: spendingRaw === 0 ? 0 : -spendingRaw,
      incomeCents: 0,
      transferCount: 0,
    };
  };

  return {
    listAccounts: () => Effect.succeed(accounts.map((a) => ({ ...a }))),
    createAccount: () => Effect.fail(new Error("Unused")),
    updateAccount: () => Effect.fail(new Error("Unused")),
    listTransactions: (accountId: string) =>
      Effect.succeed(
        transactions
          .filter((t) => t.accountId === accountId)
          .map((t) => ({ ...t })),
      ),
    listAllTransactions: () =>
      Effect.succeed(transactions.map((t) => ({ ...t }))),
    createTransaction: () => Effect.fail(new Error("Unused")),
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
        backupDir: "/tmp/backups",
        retentionCount: 14,
        lastBackup: null,
        recentBackups: [],
      }),
    runBackup: () => Effect.fail(new Error("Unused")),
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
    getSpendingSummary: () => Effect.sync(computeSummary),
    importCsv: (accountId: string, input: ImportCsvInput) =>
      Effect.sync(() =>
        importBatch(
          accountId,
          "csv",
          parseCsvTransactions(input.content, input.mapping),
        ),
      ),
    importOfx: (accountId: string, input: ImportOfxInput) =>
      Effect.sync(() =>
        importBatch(accountId, "ofx", parseOfxTransactions(input.content)),
      ),
    ...makeDefaultBudgetApiStub(),
    ...makeDefaultDebtApiStub(),
    ...makeDefaultSyncApiStub(),
  };
}

function runImportUiTest<E>(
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
  const apiLayer = Layer.succeed(ApiClient, makeImportUiApiClient());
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

describe("DentApp Import UI", () => {
  test("navigates to Import, previews CSV with editable column mapping, reports added/skipped/error counts, and refreshes Accounts", async () => {
    await runImportUiTest(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        yield* play.click(
          HtmlLocator.role("button", { name: "Import" }),
        );

        // Select Rewards Card as target Account
        yield* play.change(HtmlLocator.label("Target Account"), "acc-2");

        // Paste CSV with positive charges (invertSign needed) + 1 bad row + 1 duplicate
        const csvContent = [
          "Posted Date,Payee,Amount",
          "2026-12-14,Blue Bottle,6.50",
          "bad-date,Broken Row,10.00",
          "2026-12-14,Blue Bottle,6.50",
        ].join("\n");

        yield* play.type(
          HtmlLocator.label("Or paste CSV / OFX content"),
          csvContent,
        );

        // Preview table shows parsed header and rows
        yield* play.expect(Locator.text("CSV Preview")).toExist();
        yield* play.expect(Locator.text("Blue Bottle")).toExist();

        // Toggle invert sign for credit card CSV
        yield* play.click(
          HtmlLocator.label("Invert amount sign (e.g. credit card statements)"),
        );

        yield* play.click(
          HtmlLocator.role("button", { name: "Import Transactions" }),
        );

        // Results report 1 added, 1 skipped duplicate, 1 error
        yield* play.expect(Locator.text("Added: 1")).toExist();
        yield* play.expect(Locator.text("Skipped (duplicates): 1")).toExist();
        yield* play.expect(Locator.text("Errors: 1")).toExist();
        yield* play
          .expect(Locator.text('Row 3: Invalid date "bad-date"'))
          .toExist();

        // Switch to Accounts and verify Rewards Card balance updated (-250.00 + -6.50 = -$256.50)
        yield* play.click(HtmlLocator.role("button", { name: "Accounts" }));
        yield* play.expect(Locator.text("-$256.50")).toExist();
      }),
    );
  });

  test("uploads an OFX file via file input, imports Transactions, and deduplicates on re-import", async () => {
    await runImportUiTest(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        yield* play.click(
          HtmlLocator.role("button", { name: "Import" }),
        );

        const ofxContent = [
          "OFXHEADER:100",
          "DATA:OFXSGML",
          "",
          "<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>",
          "<STMTTRN><DTPOSTED>20261215<TRNAMT>-45.00<FITID>OFX-101<NAME>Trader Joe's</STMTTRN>",
          "</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>",
        ].join("\n");

        const file = new File([ofxContent], "statement.ofx", {
          type: "application/x-ofx",
        });

        yield* play.change(
          HtmlLocator.label("Upload CSV or OFX/QFX file"),
          { files: [file] },
        );

        yield* play
          .expect(HtmlLocator.label("File Format"))
          .toHaveValue("ofx");

        yield* play.click(
          HtmlLocator.role("button", { name: "Import Transactions" }),
        );

        yield* play.expect(Locator.text("Added: 1")).toExist();
        yield* play.expect(Locator.text("Skipped (duplicates): 0")).toExist();

        // Re-submit same OFX -> 0 added, 1 skipped
        yield* play.click(
          HtmlLocator.role("button", { name: "Import Transactions" }),
        );
        yield* play.expect(Locator.text("Added: 0")).toExist();
        yield* play.expect(Locator.text("Skipped (duplicates): 1")).toExist();

        // Switch to Transactions tab and confirm Trader Joe's appears
        yield* play.click(
          HtmlLocator.role("button", { name: "Transactions" }),
        );
        yield* play.expect(Locator.text("Trader Joe's")).toExist();
      }),
    );
  });

  test("supports editable split Debit/Credit mapping and Clear action", async () => {
    await runImportUiTest(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        yield* play.click(
          HtmlLocator.role("button", { name: "Import" }),
        );

        const csvSplit = [
          "Date,Description,ColA,ColB,Ref",
          "2026-12-12,Subway,12.50,,id-1",
          "2026-12-13,Paycheck,,100.00,id-2",
        ].join("\n");

        yield* play.type(
          HtmlLocator.label("Or paste CSV / OFX content"),
          csvSplit,
        );

        yield* play.change(HtmlLocator.label("Amount layout"), "split");
        yield* play.change(HtmlLocator.label("Debit column"), "ColA");
        yield* play.change(HtmlLocator.label("Credit column"), "ColB");
        yield* play.change(
          HtmlLocator.label("Transaction ID column (optional)"),
          "Ref",
        );

        // Editing CSV rows preserves manual mapping when headers remain unchanged
        yield* play.type(
          HtmlLocator.label("Or paste CSV / OFX content"),
          `${csvSplit}\n2026-12-14,Cafe,4.00,,id-3`,
        );
        yield* play.expect(HtmlLocator.label("Debit column")).toHaveValue("ColA");
        yield* play.expect(HtmlLocator.label("Credit column")).toHaveValue("ColB");

        yield* play.click(
          HtmlLocator.role("button", { name: "Import Transactions" }),
        );

        yield* play.expect(Locator.text("Added: 3")).toExist();
        yield* play.expect(Locator.text("Errors: 0")).toExist();

        // Clear resets textarea, format, and results
        yield* play.change(HtmlLocator.label("File Format"), "ofx");
        yield* play.click(HtmlLocator.role("button", { name: "Clear" }));
        yield* play
          .expect(HtmlLocator.label("Or paste CSV / OFX content"))
          .toHaveValue("");
        yield* play
          .expect(HtmlLocator.label("File Format"))
          .toHaveValue("csv");
      }),
    );
  });
});
