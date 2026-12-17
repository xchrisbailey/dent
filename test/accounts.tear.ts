import { assert, expect, g, generated, host, test, type Choice } from "@anomaly/tear/mbt";
import type { Account, AccountType, Transaction } from "../src/domain/schemas.ts";
import { jsonRequest, makeTestApp, type TestApp } from "./helpers/testApp.ts";

type Act =
  | {
      readonly op: "createAccount";
      readonly name: string;
      readonly type: AccountType;
      readonly initialBalanceCents: number;
    }
  | {
      readonly op: "updateAccount";
      readonly accountId: string;
      readonly name?: string;
      readonly balanceCents?: number;
    }
  | {
      readonly op: "addTransaction";
      readonly accountId: string;
      readonly date: string;
      readonly merchant: string;
      readonly amountCents: number;
    };

type Reply =
  | { readonly op: "createAccount"; readonly account: Account }
  | { readonly op: "updateAccount"; readonly account: Account }
  | { readonly op: "addTransaction"; readonly transaction: Transaction };

interface Snap {
  readonly accounts: ReadonlyArray<Account>;
  readonly transactionsByAccount: Readonly<Record<string, ReadonlyArray<Transaction>>>;
}

interface State {
  readonly expectedBalances: Record<string, number>;
  readonly expectedTransactionIds: Record<string, string[]>;
}

const ACCOUNT_TYPES: readonly AccountType[] = [
  "checking",
  "savings",
  "credit_card",
  "loan",
];

const dentHost = host<TestApp, Act, Reply, Snap>({
  open: () => makeTestApp({ initialTimeMs: Date.UTC(2026, 11, 17, 12, 0, 0) }),
  async act(app, action) {
    app.advanceTime(1_000);
    switch (action.op) {
      case "createAccount": {
        const res = await jsonRequest(app, "POST", "/api/accounts", {
          name: action.name,
          type: action.type,
          initialBalanceCents: action.initialBalanceCents,
        });
        if (res.status !== 201) {
          throw new Error(`createAccount failed (${res.status}): ${JSON.stringify(res.data)}`);
        }
        return { op: "createAccount", account: res.data };
      }
      case "updateAccount": {
        const res = await jsonRequest(app, "PATCH", `/api/accounts/${action.accountId}`, {
          name: action.name,
          balanceCents: action.balanceCents,
        });
        if (res.status !== 200) {
          throw new Error(`updateAccount failed (${res.status}): ${JSON.stringify(res.data)}`);
        }
        return { op: "updateAccount", account: res.data };
      }
      case "addTransaction": {
        const res = await jsonRequest(
          app,
          "POST",
          `/api/accounts/${action.accountId}/transactions`,
          {
            date: action.date,
            merchant: action.merchant,
            amountCents: action.amountCents,
          },
        );
        if (res.status !== 201) {
          throw new Error(`addTransaction failed (${res.status}): ${JSON.stringify(res.data)}`);
        }
        return { op: "addTransaction", transaction: res.data };
      }
    }
  },
  async observe(app) {
    const accRes = await jsonRequest(app, "GET", "/api/accounts");
    if (accRes.status !== 200) {
      throw new Error(`observe accounts failed: ${accRes.status}`);
    }
    const accounts: ReadonlyArray<Account> = accRes.data;
    const transactionsByAccount: Record<string, ReadonlyArray<Transaction>> = {};
    for (const acc of accounts) {
      const txRes = await jsonRequest(app, "GET", `/api/accounts/${acc.id}/transactions`);
      if (txRes.status !== 200) {
        throw new Error(`observe transactions failed: ${txRes.status}`);
      }
      transactionsByAccount[acc.id] = txRes.data;
    }
    return { accounts, transactionsByAccount };
  },
  close: (app) => app.dispose(),
});

export default test<Act, State, { dent: typeof dentHost }>({
  id: "manual-accounts-and-transactions",
  maxSteps: 10,
  hosts: { dent: dentHost },
  state: () => ({
    expectedBalances: {},
    expectedTransactionIds: {},
  }),
  choices(w): Choice<Act>[] {
    const accounts = w.snapshots.dent.accounts;
    const list: Choice<Act>[] = [
      generated<Act>(
        "createAccount",
        g.object({
          op: "createAccount" as const,
          name: g.element(["Checking", "Savings", "Sapphire", "Auto Loan"] as const),
          type: g.element(ACCOUNT_TYPES),
          initialBalanceCents: g.int(-50_000, 100_000),
        }),
        accounts.length < 2 ? 3 : 1,
      ),
    ];

    if (accounts.length > 0) {
      const accountIds = accounts.map((a) => a.id);
      const idGen = g.element(accountIds);

      list.push(
        generated<Act>(
          "updateAccount",
          g.object({
            op: "updateAccount" as const,
            accountId: idGen,
            name: g.element(["Renamed", "Primary", "Reserve"] as const),
            balanceCents: g.int(-50_000, 100_000),
          }),
          1,
        ),
        generated<Act>(
          "addTransaction",
          g.object({
            op: "addTransaction" as const,
            accountId: idGen,
            date: g.element(["2026-12-10", "2026-12-15", "2026-12-17"] as const),
            merchant: g.element(["Groceries", "Coffee", "Paycheck", "Rent"] as const),
            amountCents: g.int(-25_000, 50_000),
          }),
          4,
        ),
      );
    }

    return list;
  },
  act(w, action) {
    w.hosts.dent.send(action);
  },
  reply(w, _sent, reply) {
    const r = reply as Reply;
    switch (r.op) {
      case "createAccount": {
        w.state.expectedBalances[r.account.id] = r.account.balanceCents;
        w.state.expectedTransactionIds[r.account.id] = [];
        break;
      }
      case "updateAccount": {
        w.state.expectedBalances[r.account.id] = r.account.balanceCents;
        break;
      }
      case "addTransaction": {
        const tx = r.transaction;
        const prev = w.state.expectedBalances[tx.accountId] ?? 0;
        w.state.expectedBalances[tx.accountId] = prev + tx.amountCents;
        const ids = w.state.expectedTransactionIds[tx.accountId] ?? [];
        ids.push(tx.id);
        w.state.expectedTransactionIds[tx.accountId] = ids;
        break;
      }
    }
  },
  check(w) {
    const snap = w.snapshots.dent;
    const expectedIds = Object.keys(w.state.expectedBalances);
    expect(snap.accounts.length, "account-count").toEqual(expectedIds.length);

    for (const accId of expectedIds) {
      const found = snap.accounts.find((a) => a.id === accId);
      assert(found !== undefined, "account-present", `Account ${accId} missing from list`);
      if (!found) continue;

      assert(
        Number.isSafeInteger(found.balanceCents),
        "integer-cents-balance",
        `Account ${accId} balance is not a safe integer`,
      );
      expect(found.balanceCents, "balance-matches-ledger").toEqual(
        w.state.expectedBalances[accId]!,
      );

      const recordedIds = new Set(
        (snap.transactionsByAccount[accId] ?? []).map((t) => t.id),
      );
      for (const txId of w.state.expectedTransactionIds[accId] ?? []) {
        assert(
          recordedIds.has(txId),
          "transaction-recorded",
          `Transaction ${txId} missing from account ${accId}`,
        );
      }
    }
  },
});
