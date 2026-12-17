import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  jsonRequest,
  makeTestApp,
  readSqliteJournalMode,
  type TestApp,
} from "./helpers/testApp.ts";

describe("dent HTTP API + SQLite", () => {
  const apps: TestApp[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.dispose();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  test("GET /api/health returns ok and file-backed SQLite runs in WAL mode with idempotent migrations", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dent-api-test-"));
    tempDirs.push(dir);
    const dbFile = join(dir, "dent.sqlite");

    const app1 = await makeTestApp({ dbFilename: dbFile });
    apps.push(app1);

    const health1 = await jsonRequest(app1, "GET", "/api/health");
    expect(health1.status).toBe(200);
    expect(health1.data).toEqual({ status: "ok" });
    expect(readSqliteJournalMode(dbFile).toLowerCase()).toBe("wal");

    // Re-booting against the same DB runs migrations idempotently
    await app1.dispose();
    apps.pop();

    const app2 = await makeTestApp({ dbFilename: dbFile });
    apps.push(app2);
    const health2 = await jsonRequest(app2, "GET", "/api/health");
    expect(health2.status).toBe(200);
    expect(health2.data).toEqual({ status: "ok" });
  });

  test("POST /api/accounts and GET /api/accounts create and list manual Accounts with deterministic Clock timestamps", async () => {
    const t0 = Date.UTC(2026, 11, 17, 10, 0, 0);
    const app = await makeTestApp({ initialTimeMs: t0 });
    apps.push(app);

    const initialList = await jsonRequest(app, "GET", "/api/accounts");
    expect(initialList.status).toBe(200);
    expect(initialList.data).toEqual([]);

    const created1 = await jsonRequest(app, "POST", "/api/accounts", {
      name: "  Main Checking  ",
      type: "checking",
      initialBalanceCents: 250075,
    });
    expect(created1.status).toBe(201);
    expect(created1.data).toMatchObject({
      name: "Main Checking",
      type: "checking",
      source: "manual",
      balanceCents: 250075,
      createdAt: new Date(t0).toISOString(),
      updatedAt: new Date(t0).toISOString(),
    });
    expect(typeof created1.data.id).toBe("string");

    app.advanceTime(60_000);
    const t1 = t0 + 60_000;

    const inputs = [
      { name: "Emergency Savings", type: "savings", initialBalanceCents: 0 },
      { name: "Sapphire Card", type: "credit_card", initialBalanceCents: -145025 },
      { name: "Auto Loan", type: "loan", initialBalanceCents: -1200000 },
    ] as const;

    for (const input of inputs) {
      const res = await jsonRequest(app, "POST", "/api/accounts", input);
      expect(res.status).toBe(201);
      expect(res.data).toMatchObject({
        name: input.name,
        type: input.type,
        source: "manual",
        balanceCents: input.initialBalanceCents,
        createdAt: new Date(t1).toISOString(),
      });
    }

    const listRes = await jsonRequest(app, "GET", "/api/accounts");
    expect(listRes.status).toBe(200);
    expect(listRes.data).toHaveLength(4);
    expect(listRes.data.map((a: any) => a.name)).toEqual([
      "Main Checking",
      "Emergency Savings",
      "Sapphire Card",
      "Auto Loan",
    ]);

    const blankNameRes = await jsonRequest(app, "POST", "/api/accounts", {
      name: "   ",
      type: "checking",
      initialBalanceCents: 100,
    });
    expect(blankNameRes.status).toBe(400);

    const floatBalanceRes = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Bad Cents",
      type: "checking",
      initialBalanceCents: 12.34,
    });
    expect(floatBalanceRes.status).toBe(400);
  });

  test("GET /api/accounts/:id and PATCH /api/accounts/:id retrieve and update an Account cleanly", async () => {
    const t0 = Date.UTC(2026, 11, 17, 11, 0, 0);
    const app = await makeTestApp({ initialTimeMs: t0 });
    apps.push(app);

    const created = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Old Checking",
      type: "checking",
      initialBalanceCents: 10000,
    });
    const id = created.data.id;

    const fetched = await jsonRequest(app, "GET", `/api/accounts/${id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.data).toEqual(created.data);

    const missing = await jsonRequest(app, "GET", "/api/accounts/nonexistent");
    expect(missing.status).toBe(404);

    app.advanceTime(120_000);
    const t1 = t0 + 120_000;

    // Rename only — preserves type and balanceCents
    const renamed = await jsonRequest(app, "PATCH", `/api/accounts/${id}`, {
      name: "  Primary Checking ",
    });
    expect(renamed.status).toBe(200);
    expect(renamed.data).toMatchObject({
      id,
      name: "Primary Checking",
      type: "checking",
      balanceCents: 10000,
      createdAt: new Date(t0).toISOString(),
      updatedAt: new Date(t1).toISOString(),
    });

    // Update type and balanceCents
    app.advanceTime(60_000);
    const t2 = t1 + 60_000;
    const updated = await jsonRequest(app, "PATCH", `/api/accounts/${id}`, {
      type: "savings",
      balanceCents: 25050,
    });
    expect(updated.status).toBe(200);
    expect(updated.data).toMatchObject({
      id,
      name: "Primary Checking",
      type: "savings",
      balanceCents: 25050,
      updatedAt: new Date(t2).toISOString(),
    });

    const patchMissing = await jsonRequest(
      app,
      "PATCH",
      "/api/accounts/nonexistent",
      { name: "Ghost" },
    );
    expect(patchMissing.status).toBe(404);

    const patchBlank = await jsonRequest(app, "PATCH", `/api/accounts/${id}`, {
      name: "   ",
    });
    expect(patchBlank.status).toBe(400);

    const patchFloat = await jsonRequest(app, "PATCH", `/api/accounts/${id}`, {
      balanceCents: 1.5,
    });
    expect(patchFloat.status).toBe(400);
  });

  test("POST /api/accounts/:id/transactions and GET /api/accounts/:id/transactions record Transactions, order newest first, and update Account balance atomically", async () => {
    const t0 = Date.UTC(2026, 11, 17, 12, 0, 0);
    const app = await makeTestApp({ initialTimeMs: t0 });
    apps.push(app);

    const acc = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Daily Checking",
      type: "checking",
      initialBalanceCents: 100000, // $1,000.00
    });
    const accountId = acc.data.id;

    // Outflow on Dec 15
    app.advanceTime(10_000);
    const tx1 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${accountId}/transactions`,
      {
        date: "2026-12-15",
        merchant: "  Trader Joe's ",
        amountCents: -6425,
      },
    );
    expect(tx1.status).toBe(201);
    expect(tx1.data).toMatchObject({
      accountId,
      date: "2026-12-15",
      merchant: "Trader Joe's",
      amountCents: -6425,
    });

    // Inflow on Dec 17
    app.advanceTime(10_000);
    const tx2 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${accountId}/transactions`,
      {
        date: "2026-12-17",
        merchant: "Paycheck",
        amountCents: 250000,
      },
    );
    expect(tx2.status).toBe(201);

    // Older outflow on Dec 10
    app.advanceTime(10_000);
    const tx3 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${accountId}/transactions`,
      {
        date: "2026-12-10",
        merchant: "Electric Co",
        amountCents: -11575,
      },
    );
    expect(tx3.status).toBe(201);

    // Account balance reflects 100000 - 6425 + 250000 - 11575 = 332000
    const updatedAcc = await jsonRequest(app, "GET", `/api/accounts/${accountId}`);
    expect(updatedAcc.status).toBe(200);
    expect(updatedAcc.data.balanceCents).toBe(332000);

    // Transactions ordered newest date first
    const listRes = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${accountId}/transactions`,
    );
    expect(listRes.status).toBe(200);
    expect(listRes.data.map((t: any) => t.merchant)).toEqual([
      "Paycheck",
      "Trader Joe's",
      "Electric Co",
    ]);

    // 404 on unknown account
    expect(
      (
        await jsonRequest(
          app,
          "GET",
          "/api/accounts/missing/transactions",
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await jsonRequest(
          app,
          "POST",
          "/api/accounts/missing/transactions",
          { date: "2026-12-17", merchant: "Coffee", amountCents: -450 },
        )
      ).status,
    ).toBe(404);

    // 400 validation errors
    expect(
      (
        await jsonRequest(
          app,
          "POST",
          `/api/accounts/${accountId}/transactions`,
          { date: "2026-12-17", merchant: "   ", amountCents: -450 },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(
          app,
          "POST",
          `/api/accounts/${accountId}/transactions`,
          { date: "12/17/2026", merchant: "Coffee", amountCents: -450 },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(
          app,
          "POST",
          `/api/accounts/${accountId}/transactions`,
          { date: "2026-02-30", merchant: "Coffee", amountCents: -450 },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(
          app,
          "POST",
          `/api/accounts/${accountId}/transactions`,
          { date: "2026-12-17", merchant: "Coffee", amountCents: -4.5 },
        )
      ).status,
    ).toBe(400);
  });
});
