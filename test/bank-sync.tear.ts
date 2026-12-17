import { Clock, Context, Effect, Exit, Layer, Scope } from "effect";
import { SqlClient } from "effect/sql";
import { EffectHostScheduler } from "@anomaly/tear/host/effect";
import {
  assert,
  choice,
  expect,
  g,
  generated,
  host,
  test,
  type Choice,
} from "@anomaly/tear/mbt";
import { makeDatabaseLayer } from "../src/db/layer.ts";
import { runMigrations } from "../src/db/migrations.ts";
import { deriveOwedPrincipalCents } from "../src/domain/payoff.ts";
import type {
  Account,
  Debt,
  DebtProgress,
  MonthlyBudget,
  SpendingSummary,
  Transaction,
  TransactionKind,
  TransferCandidate,
} from "../src/domain/schemas.ts";
import { AccountService } from "../src/services/AccountService.ts";
import {
  BankSyncProvider,
  type ProviderAccount,
  type ProviderTransaction,
} from "../src/services/BankSyncProvider.ts";
import { BankSyncService } from "../src/services/BankSyncService.ts";
import { BudgetService } from "../src/services/BudgetService.ts";
import { CategoryService } from "../src/services/CategoryService.ts";
import { DebtService } from "../src/services/DebtService.ts";
import { RuleService } from "../src/services/RuleService.ts";
import { AppConfig, SettingsService } from "../src/services/SettingsService.ts";
import { TransactionService } from "../src/services/TransactionService.ts";
import { TransferService } from "../src/services/TransferService.ts";

interface FakeProviderState {
  readonly transactions: ProviderTransaction[];
  readonly balances: Record<string, number>;
  nextTxSeq: number;
}

class FakeProviderControl extends Context.Service<
  FakeProviderControl,
  {
    readonly emitTx: (input: {
      readonly providerAccountId: string;
      readonly date: string;
      readonly merchant: string;
      readonly amountCents: number;
      readonly pending: boolean;
    }) => Effect.Effect<void>;
    readonly postPendingTx: (input: {
      readonly providerTxId: string;
      readonly newDate: string;
      readonly newMerchant: string;
      readonly deltaCents: number;
    }) => Effect.Effect<void>;
    readonly emitTransferPair: (input: {
      readonly date: string;
      readonly amountCents: number;
    }) => Effect.Effect<void>;
  }
>()("FakeProviderControl") {}

const PROVIDER_ACCOUNTS: ReadonlyArray<ProviderAccount> = [
  {
    providerAccountId: "p_chk",
    name: "Synced Checking",
    type: "checking",
    institutionName: "Test Bank",
    balanceCents: 200_000,
    currency: "USD",
    status: "open",
  },
  {
    providerAccountId: "p_cc",
    name: "Synced Card",
    type: "credit_card",
    institutionName: "Test Bank",
    balanceCents: -50_000,
    currency: "USD",
    status: "open",
  },
];

function makeFakeProviderLayer() {
  const state: FakeProviderState = {
    transactions: [],
    balances: {
      p_chk: 200_000,
      p_cc: -50_000,
    },
    nextTxSeq: 1,
  };

  const providerLayer = Layer.succeed(BankSyncProvider, {
    providerName: "teller",
    listAccounts: () => Effect.succeed(PROVIDER_ACCOUNTS),
    fetchBalance: (_token, providerAccountId) =>
      Effect.gen(function* () {
        yield* Effect.yieldNow;
        return {
          providerAccountId,
          balanceCents: state.balances[providerAccountId] ?? 0,
        };
      }),
    fetchTransactions: (_token, providerAccountId, options) =>
      Effect.gen(function* () {
        yield* Effect.yieldNow;
        const filtered = state.transactions.filter(
          (tx) =>
            tx.providerAccountId === providerAccountId &&
            (!options.fromDate || tx.date >= options.fromDate),
        );
        return {
          transactions: filtered,
          nextCursor: null,
          hasMore: false,
        };
      }),
  });

  const controlLayer = Layer.succeed(FakeProviderControl, {
    emitTx: (input) =>
      Effect.sync(() => {
        const id = `ptx_${state.nextTxSeq++}`;
        state.transactions.push({
          providerTxId: id,
          providerAccountId: input.providerAccountId,
          date: input.date,
          merchant: input.merchant,
          amountCents: input.amountCents,
          pending: input.pending,
        });
        state.balances[input.providerAccountId] =
          (state.balances[input.providerAccountId] ?? 0) + input.amountCents;
      }),
    postPendingTx: (input) =>
      Effect.sync(() => {
        const idx = state.transactions.findIndex(
          (t) => t.providerTxId === input.providerTxId,
        );
        if (idx === -1) return;
        const prev = state.transactions[idx]!;
        if (!prev.pending) return;
        state.transactions[idx] = {
          ...prev,
          date: input.newDate,
          merchant: input.newMerchant,
          amountCents: prev.amountCents + input.deltaCents,
          pending: false,
        };
        state.balances[prev.providerAccountId] =
          (state.balances[prev.providerAccountId] ?? 0) + input.deltaCents;
      }),
    emitTransferPair: (input) =>
      Effect.sync(() => {
        const outId = `ptx_${state.nextTxSeq++}`;
        const inId = `ptx_${state.nextTxSeq++}`;
        state.transactions.push(
          {
            providerTxId: outId,
            providerAccountId: "p_chk",
            date: input.date,
            merchant: "CARD PAYMENT",
            amountCents: -input.amountCents,
            pending: false,
          },
          {
            providerTxId: inId,
            providerAccountId: "p_cc",
            date: input.date,
            merchant: "PAYMENT THANK YOU",
            amountCents: input.amountCents,
            pending: false,
          },
        );
        state.balances.p_chk = (state.balances.p_chk ?? 0) - input.amountCents;
        state.balances.p_cc = (state.balances.p_cc ?? 0) + input.amountCents;
      }),
  });

  return Layer.mergeAll(providerLayer, controlLayer);
}

type Act =
  | {
      readonly op: "emitTx";
      readonly providerAccountId: "p_chk" | "p_cc";
      readonly dayOffset: number;
      readonly merchant: string;
      readonly amountCents: number;
      readonly pending: boolean;
    }
  | {
      readonly op: "postPendingTx";
      readonly providerTxId: string;
      readonly newMerchant: string;
      readonly deltaCents: number;
    }
  | {
      readonly op: "emitTransferPair";
      readonly amountCents: number;
    }
  | {
      readonly op: "advanceDays";
      readonly days: number;
    }
  | {
      readonly op: "syncAccount";
      readonly accountId: string;
    }
  | {
      readonly op: "syncAll";
    }
  | {
      readonly op: "recategorizeTx";
      readonly transactionId: string;
      readonly categoryId: string;
    }
  | {
      readonly op: "updateKind";
      readonly transactionId: string;
      readonly kind: TransactionKind;
    }
  | {
      readonly op: "confirmTransfer";
      readonly transactionId: string;
      readonly counterpartId: string;
    }
  | {
      readonly op: "unlinkTransfer";
      readonly transactionId: string;
    }
  | {
      readonly op: "createLinkedDebt";
      readonly ccAccountId: string;
    };

type HostReply =
  | { readonly op: "ok" }
  | {
      readonly op: "recategorized";
      readonly transactionId: string;
      readonly categoryId: string;
    }
  | {
      readonly op: "updatedKind";
      readonly transactionId: string;
      readonly kind: TransactionKind;
      readonly alsoUnlinkedId: string | null;
    }
  | {
      readonly op: "confirmedTransfer";
      readonly transactionId: string;
      readonly counterpartId: string;
    };

interface Snap {
  readonly today: string;
  readonly accounts: ReadonlyArray<Account>;
  readonly transactions: ReadonlyArray<Transaction>;
  readonly providerTxRows: ReadonlyArray<{
    readonly id: string;
    readonly accountId: string;
    readonly providerTxId: string;
    readonly pending: boolean;
  }>;
  readonly pendingProviderTxIds: ReadonlyArray<string>;
  readonly categoryIds: ReadonlyArray<string>;
  readonly transferCandidates: ReadonlyArray<TransferCandidate>;
  readonly summary: SpendingSummary;
  readonly monthlyBudget: MonthlyBudget;
  readonly debts: ReadonlyArray<Debt>;
  readonly debtProgress: DebtProgress;
}

interface State {
  readonly manualCategories: Record<
    string,
    { step: number; allowed: string[] }
  >;
  readonly manualKinds: Record<
    string,
    { step: number; allowed: TransactionKind[] }
  >;
}

type HostServices =
  | AccountService
  | BudgetService
  | CategoryService
  | DebtService
  | FakeProviderControl
  | BankSyncService
  | TransactionService
  | TransferService
  | SqlClient.SqlClient;

interface DentAppInstance {
  readonly sched: EffectHostScheduler;
  readonly scope: Scope.Closeable;
  readonly built: Context.Context<HostServices>;
}

const dentHost = host<DentAppInstance, Act, HostReply, Snap>({
  async open(ctx) {
    const sched = new EffectHostScheduler({
      seed: ctx.seed,
      maxOpsBeforeYield: 128,
      runtime: {
        seedWallClockAndCrypto: true,
        epochMillis: Date.UTC(2026, 11, 10, 12, 0, 0),
      },
    });

    const DbLive = makeDatabaseLayer(":memory:");
    const MigrationsLive = Layer.effectDiscard(runMigrations).pipe(
      Layer.provideMerge(DbLive),
    );
    const ConfigLive = AppConfig.make({
      encryptionKey:
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      tellerApiUrl: "http://localhost:9999",
    });
    const SettingsLive = SettingsService.layer.pipe(Layer.provide(ConfigLive));
    const AccountLive = AccountService.layer;
    const CategoryLive = CategoryService.layer;
    const RuleLive = RuleService.layer.pipe(Layer.provideMerge(CategoryLive));
    const BudgetLive = BudgetService.layer.pipe(Layer.provideMerge(CategoryLive));
    const DebtLive = DebtService.layer.pipe(
      Layer.provideMerge(AccountLive),
      Layer.provideMerge(BudgetLive),
    );
    const TransactionLive = TransactionService.layer.pipe(
      Layer.provideMerge(RuleLive),
    );
    const ProviderBundleLive = makeFakeProviderLayer();
    const BankSyncLive = BankSyncService.layer.pipe(
      Layer.provideMerge(ProviderBundleLive),
      Layer.provideMerge(RuleLive),
      Layer.provideMerge(SettingsLive),
    );

    const BaseLive = Layer.mergeAll(
      AccountLive,
      CategoryLive,
      RuleLive,
      BudgetLive,
      DebtLive,
      TransactionLive,
      TransferService.layer,
      SettingsLive,
      ProviderBundleLive,
      BankSyncLive,
    ).pipe(Layer.provideMerge(MigrationsLive));

    const SeedLive = Layer.effectDiscard(
      Effect.gen(function* () {
        const categories = yield* CategoryService;
        const rules = yield* RuleService;
        const sync = yield* BankSyncService;
        const groceries = yield* categories.create({ name: "Groceries" });
        yield* categories.create({ name: "Dining" });
        yield* rules.create({
          pattern: "Whole Foods",
          categoryId: groceries.id,
        });
        yield* sync.enrollTeller({
          accessToken: "mbt_tok_1",
          institutionName: "Test Bank",
        });
      }),
    );

    const AppLive = SeedLive.pipe(
      Layer.provideMerge(BaseLive),
      Layer.provideMerge(sched.runtime.layer),
      Layer.orDie,
    );

    const scope = Scope.makeUnsafe();
    const built = (await sched.run(
      Layer.buildWithScope(AppLive, scope),
    )) as Context.Context<HostServices>;

    return { sched, scope, built };
  },
  scheduler: (app) => app.sched,
  act(app, action) {
    if (action.op === "advanceDays") {
      return app.sched.run(
        Effect.sync(() => {
          app.sched.runtime.advanceClockByMs(action.days * 86_400_000);
          return { op: "ok" } satisfies HostReply;
        }),
      );
    }

    const eff = Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const bankSync = yield* BankSyncService;
      const providerCtrl = yield* FakeProviderControl;
      const txService = yield* TransactionService;
      const transferService = yield* TransferService;
      const debtService = yield* DebtService;
      const nowMs = yield* clock.currentTimeMillis;

      switch (action.op) {
        case "emitTx": {
          const targetDate = new Date(
            nowMs + action.dayOffset * 86_400_000,
          )
            .toISOString()
            .slice(0, 10);
          yield* providerCtrl.emitTx({
            providerAccountId: action.providerAccountId,
            date: targetDate,
            merchant: action.merchant,
            amountCents: action.amountCents,
            pending: action.pending,
          });
          return { op: "ok" } satisfies HostReply;
        }
        case "postPendingTx": {
          const newDate = new Date(nowMs).toISOString().slice(0, 10);
          yield* providerCtrl.postPendingTx({
            providerTxId: action.providerTxId,
            newDate,
            newMerchant: action.newMerchant,
            deltaCents: action.deltaCents,
          });
          return { op: "ok" } satisfies HostReply;
        }
        case "emitTransferPair": {
          const date = new Date(nowMs).toISOString().slice(0, 10);
          yield* providerCtrl.emitTransferPair({
            date,
            amountCents: action.amountCents,
          });
          return { op: "ok" } satisfies HostReply;
        }
        case "syncAccount": {
          yield* bankSync.syncAccount(action.accountId);
          return { op: "ok" } satisfies HostReply;
        }
        case "syncAll": {
          yield* bankSync.syncAll();
          return { op: "ok" } satisfies HostReply;
        }
        case "recategorizeTx": {
          yield* txService.recategorize(action.transactionId, action.categoryId);
          return {
            op: "recategorized",
            transactionId: action.transactionId,
            categoryId: action.categoryId,
          } satisfies HostReply;
        }
        case "updateKind": {
          const before = (yield* txService.listAll()).find(
            (t) => t.id === action.transactionId,
          );
          const alsoUnlinkedId =
            before?.linkedTransferId && action.kind !== "transfer"
              ? before.linkedTransferId
              : null;
          yield* transferService.updateKind(action.transactionId, action.kind);
          return {
            op: "updatedKind",
            transactionId: action.transactionId,
            kind: action.kind,
            alsoUnlinkedId,
          } satisfies HostReply;
        }
        case "confirmTransfer": {
          const txs = yield* txService.listAll();
          const a = txs.find((t) => t.id === action.transactionId);
          const b = txs.find((t) => t.id === action.counterpartId);
          if (
            !a ||
            !b ||
            a.linkedTransferId !== null ||
            b.linkedTransferId !== null
          ) {
            return { op: "ok" } satisfies HostReply;
          }
          return yield* transferService
            .confirmTransfer(action.transactionId, action.counterpartId)
            .pipe(
              Effect.as({
                op: "confirmedTransfer",
                transactionId: action.transactionId,
                counterpartId: action.counterpartId,
              } satisfies HostReply),
              Effect.catchTag("InvalidTransferError", () =>
                Effect.succeed({ op: "ok" } satisfies HostReply),
              ),
            );
        }
        case "unlinkTransfer": {
          const before = (yield* txService.listAll()).find(
            (t) => t.id === action.transactionId,
          );
          if (!before || before.linkedTransferId === null) {
            return { op: "ok" } satisfies HostReply;
          }
          const counterpartId = before.linkedTransferId;
          return yield* transferService
            .unlinkTransfer(action.transactionId)
            .pipe(
              Effect.as({
                op: "updatedKind",
                transactionId: action.transactionId,
                kind: "spending",
                alsoUnlinkedId: counterpartId,
              } satisfies HostReply),
              Effect.catchTag("InvalidTransferError", () =>
                Effect.succeed({ op: "ok" } satisfies HostReply),
              ),
            );
        }
        case "createLinkedDebt": {
          const existing = yield* debtService.list();
          if (existing.some((d) => d.accountId === action.ccAccountId)) {
            return { op: "ok" } satisfies HostReply;
          }
          return yield* debtService
            .create({
              name: "Synced Card Debt",
              accountId: action.ccAccountId,
              aprBps: 1999,
              minimumPaymentCents: 5_000,
              dueDay: 20,
            })
            .pipe(
              Effect.as({ op: "ok" } satisfies HostReply),
              Effect.catchTag("DebtAccountAlreadyLinkedError", () =>
                Effect.succeed({ op: "ok" } satisfies HostReply),
              ),
            );
        }
      }
    }).pipe(Effect.provideContext(app.built), Effect.orDie);

    return app.sched.run(eff);
  },
  observe(app) {
    const eff = Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const sql = yield* SqlClient.SqlClient;
      const accountService = yield* AccountService;
      const budgetService = yield* BudgetService;
      const txService = yield* TransactionService;
      const catService = yield* CategoryService;
      const transferService = yield* TransferService;
      const debtService = yield* DebtService;

      const today = new Date(yield* clock.currentTimeMillis)
        .toISOString()
        .slice(0, 10);
      const currentMonth = today.slice(0, 7);
      const accounts = yield* accountService.list();
      const transactions = yield* txService.listAll();
      const categories = yield* catService.list();
      const transferCandidates = yield* transferService.listCandidates();
      const summary = yield* transferService.getSpendingSummary();
      const monthlyBudget = yield* budgetService.getMonthlyBudget(currentMonth);
      const debts = yield* debtService.list();
      const debtProgress = yield* debtService.getProgress();
      const rawRows = yield* sql<{
        readonly id: string;
        readonly account_id: string;
        readonly provider_tx_id: string;
        readonly pending: number;
      }>`
        SELECT id, account_id, provider_tx_id, pending
        FROM transactions
        WHERE provider_tx_id IS NOT NULL
        ORDER BY id ASC
      `;

      return {
        today,
        accounts,
        transactions,
        providerTxRows: rawRows.map((r) => ({
          id: r.id,
          accountId: r.account_id,
          providerTxId: r.provider_tx_id,
          pending: r.pending !== 0,
        })),
        pendingProviderTxIds: rawRows
          .filter((r) => r.pending !== 0)
          .map((r) => r.provider_tx_id),
        categoryIds: categories.map((c) => c.id),
        transferCandidates,
        summary,
        monthlyBudget,
        debts,
        debtProgress,
      } satisfies Snap;
    }).pipe(Effect.provideContext(app.built), Effect.orDie);

    return app.sched.run(eff);
  },
  async close(app) {
    try {
      await app.sched.run(Scope.close(app.scope, Exit.void));
    } finally {
      app.sched.teardown();
    }
  },
});

export default test<Act, State, { dent: typeof dentHost }>({
  id: "bank-sync-invariants",
  maxSteps: 14,
  concurrency: 2,
  hosts: { dent: dentHost },
  state: () => ({
    manualCategories: {},
    manualKinds: {},
  }),
  choices(w): Choice<Act>[] {
    const snap = w.snapshots.dent;
    const chk = snap.accounts.find((a) => a.type === "checking");
    const cc = snap.accounts.find((a) => a.type === "credit_card");
    const list: Choice<Act>[] = [
      generated<Act>(
        "emitTx",
        g.object({
          op: "emitTx" as const,
          providerAccountId: g.element(["p_chk", "p_cc"] as const),
          dayOffset: g.int(-4, 0),
          merchant: g.element([
            "Whole Foods Market",
            "Blue Bottle Coffee",
            "Corner Deli",
            "Paycheck",
          ] as const),
          amountCents: g.element([-450, -2500, -6400, 5000] as const),
          pending: g.bool(),
        }),
        3,
      ),
      generated<Act>(
        "emitTransferPair",
        g.object({
          op: "emitTransferPair" as const,
          amountCents: g.element([2500, 5000, 10000] as const),
        }),
        1,
      ),
      generated<Act>(
        "advanceDays",
        g.object({
          op: "advanceDays" as const,
          days: g.int(1, 5),
        }),
        1,
      ),
      choice<Act>({ op: "syncAll" }, 2),
    ];

    if (chk) {
      list.push(choice<Act>({ op: "syncAccount", accountId: chk.id }, 2));
    }
    if (cc) {
      list.push(choice<Act>({ op: "syncAccount", accountId: cc.id }, 1));
    }

    if (cc && snap.debts.length === 0) {
      list.push(
        generated<Act>(
          "createLinkedDebt",
          g.constant({
            op: "createLinkedDebt" as const,
            ccAccountId: cc.id,
          }),
          3,
        ),
      );
    }

    if (snap.pendingProviderTxIds.length > 0) {
      list.push(
        generated<Act>(
          "postPendingTx",
          g.object({
            op: "postPendingTx" as const,
            providerTxId: g.element(snap.pendingProviderTxIds),
            newMerchant: g.element([
              "Blue Bottle Posted",
              "Whole Foods Market",
            ] as const),
            deltaCents: g.element([0, -100, -200] as const),
          }),
          2,
        ),
      );
    }

    if (snap.transactions.length > 0 && snap.categoryIds.length > 0) {
      const txIds = snap.transactions.map((t) => t.id);
      list.push(
        generated<Act>(
          "recategorizeTx",
          g.object({
            op: "recategorizeTx" as const,
            transactionId: g.element(txIds),
            categoryId: g.element(snap.categoryIds),
          }),
          2,
        ),
        generated<Act>(
          "updateKind",
          g.object({
            op: "updateKind" as const,
            transactionId: g.element(txIds),
            kind: g.element(["spending", "income", "transfer"] as const),
          }),
          1,
        ),
      );
    }

    if (snap.transferCandidates.length > 0) {
      const pair = snap.transferCandidates[0]!;
      list.push(
        choice<Act>(
          {
            op: "confirmTransfer",
            transactionId: pair.transaction.id,
            counterpartId: pair.counterpart.id,
          },
          2,
        ),
      );
    }

    const linkedTx = snap.transactions.find((t) => t.linkedTransferId !== null);
    if (linkedTx) {
      list.push(
        choice<Act>({ op: "unlinkTransfer", transactionId: linkedTx.id }, 1),
      );
    }

    return list;
  },
  act(w, action) {
    w.hosts.dent.send(action);
  },
  reply(w, _sent, reply) {
    const r = reply as HostReply;
    const recordCat = (txId: string, categoryId: string) => {
      const prev = w.state.manualCategories[txId];
      if (prev && prev.step === w.step) {
        if (!prev.allowed.includes(categoryId)) prev.allowed.push(categoryId);
      } else {
        w.state.manualCategories[txId] = {
          step: w.step,
          allowed: [categoryId],
        };
      }
    };
    const recordKind = (txId: string, kind: TransactionKind) => {
      const prev = w.state.manualKinds[txId];
      if (prev && prev.step === w.step) {
        if (!prev.allowed.includes(kind)) prev.allowed.push(kind);
      } else {
        w.state.manualKinds[txId] = {
          step: w.step,
          allowed: [kind],
        };
      }
    };

    if (r.op === "recategorized") {
      recordCat(r.transactionId, r.categoryId);
    } else if (r.op === "updatedKind") {
      recordKind(r.transactionId, r.kind);
      if (r.alsoUnlinkedId) {
        recordKind(r.alsoUnlinkedId, "spending");
      }
    } else if (r.op === "confirmedTransfer") {
      recordKind(r.transactionId, "transfer");
      recordKind(r.counterpartId, "transfer");
    }
  },
  check(w) {
    const snap = w.snapshots.dent;

    // 1. Zero duplicate (accountId, providerTxId)
    const seenProviderTxKeys = new Set<string>();
    for (const row of snap.providerTxRows) {
      const key = `${row.accountId}:${row.providerTxId}`;
      assert(
        !seenProviderTxKeys.has(key),
        "no-duplicate-provider-tx",
        `Duplicate providerTxId ${key}`,
      );
      seenProviderTxKeys.add(key);
    }

    // 2. Integer-cent balances & amounts
    for (const acc of snap.accounts) {
      assert(
        Number.isSafeInteger(acc.balanceCents),
        "account-integer-cents",
        `Non-integer account balance on ${acc.id}`,
      );
    }

    const txById = new Map(snap.transactions.map((t) => [t.id, t]));

    // 3. Manual Category edits strictly preserved across re-syncs
    for (const [txId, entry] of Object.entries(w.state.manualCategories)) {
      const tx = txById.get(txId);
      assert(
        tx !== undefined,
        "manual-cat-tx-present",
        `Transaction ${txId} missing`,
      );
      if (!tx) continue;
      assert(
        tx.categoryUserModified,
        "manual-category-flag-preserved",
        `categoryUserModified lost on ${txId}`,
      );
      assert(
        tx.categoryId !== null && entry.allowed.includes(tx.categoryId),
        "manual-category-value-preserved",
        `Expected categoryId in [${entry.allowed.join(", ")}] on ${txId}, got ${tx.categoryId}`,
      );
    }

    // 4. Manual Transfer/Kind edits strictly preserved across re-syncs
    for (const [txId, entry] of Object.entries(w.state.manualKinds)) {
      const tx = txById.get(txId);
      assert(
        tx !== undefined,
        "manual-kind-tx-present",
        `Transaction ${txId} missing`,
      );
      if (!tx) continue;
      assert(
        tx.kindUserModified,
        "manual-kind-flag-preserved",
        `kindUserModified lost on ${txId}`,
      );
      assert(
        entry.allowed.includes(tx.kind),
        "manual-kind-value-preserved",
        `Expected kind in [${entry.allowed.join(", ")}] on ${txId}, got ${tx.kind}`,
      );
    }

    // 5. Transfers never counted in Category spending
    let expectedSpendingRaw = 0;
    let expectedIncomeRaw = 0;
    let expectedTransferCount = 0;
    for (const tx of snap.transactions) {
      if (tx.kind === "spending") expectedSpendingRaw += tx.amountCents;
      else if (tx.kind === "income") expectedIncomeRaw += tx.amountCents;
      else if (tx.kind === "transfer") expectedTransferCount += 1;
    }
    const expectedSpendingCents =
      expectedSpendingRaw === 0 ? 0 : -expectedSpendingRaw;
    expect(snap.summary.spendingCents, "transfers-excluded-from-spending").toEqual(
      expectedSpendingCents,
    );
    expect(snap.summary.incomeCents, "income-matches").toEqual(
      expectedIncomeRaw,
    );
    expect(snap.summary.transferCount, "transfer-count-matches").toEqual(
      expectedTransferCount,
    );

    const budgetMonth = snap.monthlyBudget.month;
    for (const cat of snap.monthlyBudget.categories) {
      let expectedCatRaw = 0;
      for (const tx of snap.transactions) {
        if (
          tx.date.slice(0, 7) === budgetMonth &&
          tx.kind === "spending" &&
          tx.categoryId === cat.categoryId
        ) {
          expectedCatRaw += tx.amountCents;
        }
      }
      const expectedCatSpent = expectedCatRaw === 0 ? 0 : -expectedCatRaw;
      expect(cat.actualSpentCents, "category-spending-excludes-transfers").toEqual(
        expectedCatSpent,
      );
    }

    // 6. Linked Debt balance & snapshots monotonic with updates
    const cc = snap.accounts.find((a) => a.type === "credit_card");
    if (cc && snap.debts.length > 0) {
      const debt = snap.debts[0]!;
      expect(debt.balanceCents, "linked-debt-balance-synced").toEqual(
        deriveOwedPrincipalCents(cc.balanceCents),
      );
      const debtSeries = snap.debtProgress.debts.find(
        (d) => d.debtId === debt.id,
      );
      assert(
        debtSeries !== undefined && debtSeries.snapshots.length >= 1,
        "linked-debt-snapshots-present",
        "Linked debt missing snapshots",
      );
      if (debtSeries && debtSeries.snapshots.length > 0) {
        const lastSnap = debtSeries.snapshots[debtSeries.snapshots.length - 1]!;
        expect(lastSnap.balanceCents, "latest-debt-snapshot-matches").toEqual(
          debt.balanceCents,
        );
        for (let i = 1; i < debtSeries.snapshots.length; i++) {
          assert(
            debtSeries.snapshots[i]!.recordedAt >=
              debtSeries.snapshots[i - 1]!.recordedAt,
            "debt-snapshots-monotonic-timestamps",
            "Debt snapshot timestamps must be monotonic",
          );
        }
      }
    }
  },
});
