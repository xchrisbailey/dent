import { describe, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { type Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import type {
  Account,
  ConfirmTransferInput,
  CreateAccountInput,
  CreateTransactionInput,
  SpendingSummary,
  Transaction,
  TransactionKind,
  TransferCandidate,
  TransferPairResult,
  UpdateAccountInput,
} from "../src/domain/schemas.ts";
import { ApiClient, type ApiClientShape } from "../src/ui/ApiClient.ts";
import { DentApp, DentCommandsLive } from "../src/ui/DentApp.ts";

export function makeTransfersUiApiClient(seed?: {
  accounts?: Account[];
  transactions?: Transaction[];
}): ApiClientShape {
  const accounts: Account[] = (seed?.accounts ?? []).map((a) => ({ ...a }));
  const transactions: Transaction[] = (seed?.transactions ?? []).map((t) => ({
    ...t,
  }));
  let seq = 100;

  const computeCandidates = (): TransferCandidate[] => {
    const byId = new Map(transactions.map((t) => [t.id, t]));
    const seen = new Set<string>();
    const out: TransferCandidate[] = [];
    for (const tx of transactions) {
      if (tx.transferCandidateId === null || tx.linkedTransferId !== null) {
        continue;
      }
      const cp = byId.get(tx.transferCandidateId);
      if (!cp || cp.transferCandidateId !== tx.id) continue;
      const key = tx.id < cp.id ? `${tx.id}:${cp.id}` : `${cp.id}:${tx.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(
        tx.amountCents <= 0
          ? { transaction: { ...tx }, counterpart: { ...cp } }
          : { transaction: { ...cp }, counterpart: { ...tx } },
      );
    }
    return out;
  };

  const computeSummary = (month?: string): SpendingSummary => {
    const validMonth = month && month.trim().length > 0 ? month.trim() : null;
    const filtered =
      validMonth === null
        ? transactions
        : transactions.filter((t) => t.date.startsWith(validMonth));
    let spendingRaw = 0;
    let incomeCents = 0;
    let transferCount = 0;
    for (const tx of filtered) {
      if (tx.kind === "spending") spendingRaw += tx.amountCents;
      else if (tx.kind === "income") incomeCents += tx.amountCents;
      else if (tx.kind === "transfer") transferCount += 1;
    }
    return {
      month: validMonth,
      spendingCents: spendingRaw === 0 ? 0 : -spendingRaw,
      incomeCents,
      transferCount,
    };
  };

  return {
    listAccounts: () => Effect.succeed(accounts.map((a) => ({ ...a }))),
    createAccount: (input: CreateAccountInput) =>
      Effect.sync(() => {
        const account: Account = {
          id: `acc-${seq++}`,
          name: input.name.trim(),
          type: input.type,
          source: "manual",
          balanceCents: input.initialBalanceCents,
          createdAt: "2026-12-17T12:00:00.000Z",
          updatedAt: "2026-12-17T12:00:00.000Z",
        };
        accounts.push(account);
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
        transactions
          .filter((t) => t.accountId === accountId)
          .sort(
            (a, b) =>
              b.date.localeCompare(a.date) ||
              b.createdAt.localeCompare(a.createdAt),
          )
          .map((t) => ({ ...t })),
      ),
    listAllTransactions: () =>
      Effect.sync(() => transactions.map((t) => ({ ...t }))),
    createTransaction: (accountId: string, input: CreateTransactionInput) =>
      Effect.sync(() => {
        const idx = accounts.findIndex((a) => a.id === accountId);
        if (idx === -1) throw new Error(`Missing account ${accountId}`);
        const prev = accounts[idx]!;
        accounts[idx] = {
          ...prev,
          balanceCents: prev.balanceCents + input.amountCents,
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
        transactions.unshift(tx);
        return { ...tx };
      }),
    recategorizeTransaction: () => Effect.fail(new Error("Not used")),
    listCategories: () => Effect.succeed([]),
    createCategory: () => Effect.fail(new Error("Not used")),
    updateCategory: () => Effect.fail(new Error("Not used")),
    listRules: () => Effect.succeed([]),
    createRule: () => Effect.fail(new Error("Not used")),
    updateRule: () => Effect.fail(new Error("Not used")),
    reorderRules: () => Effect.succeed([]),
    deleteRule: () => Effect.void,
    applyRules: () => Effect.succeed({ updatedCount: 0 }),
    listTransferCandidates: () => Effect.sync(computeCandidates),
    confirmTransfer: (input: ConfirmTransferInput) =>
      Effect.sync((): TransferPairResult => {
        const aIdx = transactions.findIndex(
          (t) => t.id === input.transactionId,
        );
        const bIdx = transactions.findIndex(
          (t) => t.id === input.counterpartId,
        );
        if (aIdx === -1 || bIdx === -1) {
          throw new Error("Transaction not found");
        }
        const a = transactions[aIdx]!;
        const b = transactions[bIdx]!;
        transactions[aIdx] = {
          ...a,
          kind: "transfer",
          kindUserModified: true,
          linkedTransferId: b.id,
          transferCandidateId: null,
        };
        transactions[bIdx] = {
          ...b,
          kind: "transfer",
          kindUserModified: true,
          linkedTransferId: a.id,
          transferCandidateId: null,
        };
        return {
          transaction: { ...transactions[aIdx]! },
          counterpart: { ...transactions[bIdx]! },
        };
      }),
    unlinkTransfer: (transactionId: string) =>
      Effect.sync((): TransferPairResult => {
        const aIdx = transactions.findIndex((t) => t.id === transactionId);
        if (aIdx === -1) throw new Error("Transaction not found");
        const a = transactions[aIdx]!;
        if (a.linkedTransferId === null) {
          throw new Error("Transaction is not linked");
        }
        const bIdx = transactions.findIndex(
          (t) => t.id === a.linkedTransferId,
        );
        if (bIdx === -1) throw new Error("Counterpart not found");
        const b = transactions[bIdx]!;
        transactions[aIdx] = {
          ...a,
          kind: "spending",
          kindUserModified: true,
          linkedTransferId: null,
          transferCandidateId: null,
        };
        transactions[bIdx] = {
          ...b,
          kind: "spending",
          kindUserModified: true,
          linkedTransferId: null,
          transferCandidateId: null,
        };
        return {
          transaction: { ...transactions[aIdx]! },
          counterpart: { ...transactions[bIdx]! },
        };
      }),
    updateTransactionKind: (transactionId: string, kind: TransactionKind) =>
      Effect.sync(() => {
        const idx = transactions.findIndex((t) => t.id === transactionId);
        if (idx === -1) throw new Error("Transaction not found");
        const prev = transactions[idx]!;
        if (prev.linkedTransferId !== null && kind !== "transfer") {
          const cpIdx = transactions.findIndex(
            (t) => t.id === prev.linkedTransferId,
          );
          if (cpIdx !== -1) {
            transactions[cpIdx] = {
              ...transactions[cpIdx]!,
              kind: "spending",
              kindUserModified: true,
              linkedTransferId: null,
              transferCandidateId: null,
            };
          }
        }
        for (let i = 0; i < transactions.length; i++) {
          if (transactions[i]!.transferCandidateId === transactionId) {
            transactions[i] = {
              ...transactions[i]!,
              transferCandidateId: null,
            };
          }
        }
        transactions[idx] = {
          ...prev,
          kind,
          kindUserModified: true,
          linkedTransferId: kind === "transfer" ? prev.linkedTransferId : null,
          transferCandidateId: null,
        };
        return { ...transactions[idx]! };
      }),
    getSpendingSummary: (month?: string) =>
      Effect.sync(() => computeSummary(month)),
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
  seed: Parameters<typeof makeTransfersUiApiClient>[0],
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
  const apiLayer = Layer.succeed(ApiClient, makeTransfersUiApiClient(seed));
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

describe("DentApp Transfers & Kind Classification UI", () => {
  test("displays Spending & Income summary bar excluding Transfers", async () => {
    await runUiTest(
      {
        accounts: [
          {
            id: "acc-1",
            name: "Main Checking",
            type: "checking",
            source: "manual",
            balanceCents: 200000,
            createdAt: "2026-12-17T10:00:00.000Z",
            updatedAt: "2026-12-17T10:00:00.000Z",
          },
          {
            id: "acc-2",
            name: "Sapphire Card",
            type: "credit_card",
            source: "manual",
            balanceCents: -12500,
            createdAt: "2026-12-17T10:01:00.000Z",
            updatedAt: "2026-12-17T10:01:00.000Z",
          },
        ],
        transactions: [
          {
            id: "tx-1",
            accountId: "acc-2",
            date: "2026-12-15",
            merchant: "Whole Foods",
            amountCents: -8500,
            categoryId: null,
            categoryUserModified: false,
            kind: "spending",
            kindUserModified: false,
            linkedTransferId: null,
            transferCandidateId: null,
            createdAt: "2026-12-15T12:00:00.000Z",
          },
          {
            id: "tx-2",
            accountId: "acc-1",
            date: "2026-12-16",
            merchant: "Acme Payroll",
            amountCents: 250000,
            categoryId: null,
            categoryUserModified: false,
            kind: "income",
            kindUserModified: true,
            linkedTransferId: null,
            transferCandidateId: null,
            createdAt: "2026-12-16T12:00:00.000Z",
          },
          {
            id: "tx-3",
            accountId: "acc-1",
            date: "2026-12-17",
            merchant: "Card Payment",
            amountCents: -30000,
            categoryId: null,
            categoryUserModified: false,
            kind: "transfer",
            kindUserModified: true,
            linkedTransferId: "tx-4",
            transferCandidateId: null,
            createdAt: "2026-12-17T12:00:00.000Z",
          },
          {
            id: "tx-4",
            accountId: "acc-2",
            date: "2026-12-17",
            merchant: "Payment Thank You",
            amountCents: 30000,
            categoryId: null,
            categoryUserModified: false,
            kind: "transfer",
            kindUserModified: true,
            linkedTransferId: "tx-3",
            transferCandidateId: null,
            createdAt: "2026-12-17T12:00:00.000Z",
          },
        ],
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.expect(Locator.text("Spending")).toExist();
        yield* play.expect(Locator.text("$85.00")).toExist();
        yield* play.expect(Locator.text("Income")).toExist();
        yield* play.expect(Locator.text("$2,500.00")).toExist();
      }),
    );
  });

  test("shows Suggested Transfers banner and confirms candidate pair with 1 click", async () => {
    await runUiTest(
      {
        accounts: [
          {
            id: "acc-1",
            name: "Main Checking",
            type: "checking",
            source: "manual",
            balanceCents: 170000,
            createdAt: "2026-12-17T10:00:00.000Z",
            updatedAt: "2026-12-17T10:00:00.000Z",
          },
          {
            id: "acc-2",
            name: "Sapphire Card",
            type: "credit_card",
            source: "manual",
            balanceCents: -8500,
            createdAt: "2026-12-17T10:01:00.000Z",
            updatedAt: "2026-12-17T10:01:00.000Z",
          },
        ],
        transactions: [
          {
            id: "tx-1",
            accountId: "acc-2",
            date: "2026-12-15",
            merchant: "Whole Foods",
            amountCents: -8500,
            categoryId: null,
            categoryUserModified: false,
            kind: "spending",
            kindUserModified: false,
            linkedTransferId: null,
            transferCandidateId: null,
            createdAt: "2026-12-15T12:00:00.000Z",
          },
          {
            id: "tx-2",
            accountId: "acc-1",
            date: "2026-12-16",
            merchant: "Card Payment",
            amountCents: -30000,
            categoryId: null,
            categoryUserModified: false,
            kind: "spending",
            kindUserModified: false,
            linkedTransferId: null,
            transferCandidateId: "tx-3",
            createdAt: "2026-12-16T12:00:00.000Z",
          },
          {
            id: "tx-3",
            accountId: "acc-2",
            date: "2026-12-17",
            merchant: "Payment Thank You",
            amountCents: 30000,
            categoryId: null,
            categoryUserModified: false,
            kind: "spending",
            kindUserModified: false,
            linkedTransferId: null,
            transferCandidateId: "tx-2",
            createdAt: "2026-12-17T12:00:00.000Z",
          },
        ],
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});
        yield* play.expect(Locator.text("Suggested Transfers")).toExist();
        yield* play.expect(Locator.text("Main Checking → Sapphire Card")).toExist();
        yield* play.expect(Locator.text("$300.00")).toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: "Confirm Transfer" }),
        );
        yield* play
          .expect(HtmlLocator.role("button", { name: "Confirm Transfer" }))
          .toBeAbsent();
        yield* play.expect(Locator.text("Suggested Transfers")).toBeAbsent();
      }),
    );
  });

  test("allows classifying inflows as income, toggling Transfer, and unlinking linked Transfers", async () => {
    await runUiTest(
      {
        accounts: [
          {
            id: "acc-1",
            name: "Main Checking",
            type: "checking",
            source: "manual",
            balanceCents: 300000,
            createdAt: "2026-12-17T10:00:00.000Z",
            updatedAt: "2026-12-17T10:00:00.000Z",
          },
          {
            id: "acc-2",
            name: "Savings",
            type: "savings",
            source: "manual",
            balanceCents: 50000,
            createdAt: "2026-12-17T10:01:00.000Z",
            updatedAt: "2026-12-17T10:01:00.000Z",
          },
        ],
        transactions: [
          {
            id: "tx-1",
            accountId: "acc-1",
            date: "2026-12-15",
            merchant: "Acme Payroll",
            amountCents: 250000,
            categoryId: null,
            categoryUserModified: false,
            kind: "spending",
            kindUserModified: false,
            linkedTransferId: null,
            transferCandidateId: null,
            createdAt: "2026-12-15T12:00:00.000Z",
          },
          {
            id: "tx-2",
            accountId: "acc-1",
            date: "2026-12-16",
            merchant: "Utility AutoPay",
            amountCents: -10000,
            categoryId: null,
            categoryUserModified: false,
            kind: "spending",
            kindUserModified: false,
            linkedTransferId: null,
            transferCandidateId: null,
            createdAt: "2026-12-16T12:00:00.000Z",
          },
          {
            id: "tx-3",
            accountId: "acc-1",
            date: "2026-12-17",
            merchant: "Transfer to Savings",
            amountCents: -50000,
            categoryId: null,
            categoryUserModified: false,
            kind: "transfer",
            kindUserModified: true,
            linkedTransferId: "tx-4",
            transferCandidateId: null,
            createdAt: "2026-12-17T12:00:00.000Z",
          },
          {
            id: "tx-4",
            accountId: "acc-2",
            date: "2026-12-17",
            merchant: "Transfer from Checking",
            amountCents: 50000,
            categoryId: null,
            categoryUserModified: false,
            kind: "transfer",
            kindUserModified: true,
            linkedTransferId: "tx-3",
            transferCandidateId: null,
            createdAt: "2026-12-17T12:00:00.000Z",
          },
        ],
      },
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DentApp, {});

        // Classify inflow as income
        yield* play.change(
          HtmlLocator.label("Kind for Acme Payroll"),
          "income",
        );
        yield* play.expect(Locator.text("$2,500.00")).toExist();

        // Toggle outflow to transfer -> summary spending drops from -$2,400.00 to -$2,500.00? No: before Utility AutoPay was -10000 and Acme Payroll was +250000 (already moved to income), so spending goes from $100.00 to $0.00
        yield* play.expect(Locator.text("$100.00")).toExist();
        yield* play.change(
          HtmlLocator.label("Kind for Utility AutoPay"),
          "transfer",
        );
        yield* play.expect(Locator.text("$0.00")).toExist();

        // Unlink linked transfer
        yield* play.click(HtmlLocator.role("button", { name: "Unlink" }));
        yield* play
          .expect(HtmlLocator.role("button", { name: "Unlink" }))
          .toBeAbsent();
        yield* play.expect(Locator.text("$500.00")).toExist();
      }),
    );
  });
});
