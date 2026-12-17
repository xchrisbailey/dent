import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import { makeDatabaseLayer } from "../src/db/layer.ts";
import { runMigrations } from "../src/db/migrations.ts";
import { EnrollmentExpiredError } from "../src/domain/schemas.ts";
import {
  decryptSecret,
  encryptSecret,
  loadMtlsCredentials,
} from "../src/services/SecretCrypto.ts";
import {
  BankSyncProvider,
  type ProviderAccount,
  type ProviderTransaction,
} from "../src/services/BankSyncProvider.ts";
import {
  BankSyncService,
  makeBankSyncSchedulerLayer,
} from "../src/services/BankSyncService.ts";
import { CategoryService } from "../src/services/CategoryService.ts";
import { RuleService } from "../src/services/RuleService.ts";
import { AppConfig, SettingsService } from "../src/services/SettingsService.ts";
import { makeTellerBankSyncProviderLayer } from "../src/services/TellerBankSyncProvider.ts";
import { jsonRequest, makeTestApp, type TestApp } from "./helpers/testApp.ts";

describe("SecretCrypto (AES-256-GCM & mTLS 0600 loader)", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  test("encrypts and decrypts access tokens with AES-256-GCM and rejects tampering or wrong keys", () => {
    const keyHex =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const otherKeyHex =
      "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
    const plaintext = "test_token_ky6igyqi3qxa4";

    const c1 = Effect.runSync(encryptSecret(plaintext, keyHex));
    const c2 = Effect.runSync(encryptSecret(plaintext, keyHex));
    expect(c1).not.toBe(plaintext);
    expect(c1).not.toBe(c2); // random IV per encryption

    const decrypted = Effect.runSync(decryptSecret(c1, keyHex));
    expect(decrypted).toBe(plaintext);

    // Wrong key fails
    const wrongKeyExit = Effect.runSyncExit(decryptSecret(c1, otherKeyHex));
    expect(wrongKeyExit._tag).toBe("Failure");

    // Tampered ciphertext fails GCM authentication
    const tampered = c1.slice(0, -2) + (c1.endsWith("AA") ? "BB" : "AA");
    const tamperedExit = Effect.runSyncExit(decryptSecret(tampered, keyHex));
    expect(tamperedExit._tag).toBe("Failure");

    // Missing/empty key fails with BankSyncConfigError
    const emptyKeyExit = Effect.runSyncExit(encryptSecret(plaintext, "   "));
    expect(emptyKeyExit._tag).toBe("Failure");
  });

  test("loadMtlsCredentials requires 0600 permissions on cert and key files before reading", () => {
    const dir = mkdtempSync(join(tmpdir(), "dent-mtls-test-"));
    tempDirs.push(dir);
    const certPath = join(dir, "cert.pem");
    const keyPath = join(dir, "key.pem");
    writeFileSync(certPath, "CERT-PEM-DATA", "utf8");
    writeFileSync(keyPath, "KEY-PEM-DATA", "utf8");

    // Permissive mode (0644) must be rejected
    chmodSync(certPath, 0o600);
    chmodSync(keyPath, 0o644);
    const badKeyExit = Effect.runSyncExit(
      loadMtlsCredentials(certPath, keyPath),
    );
    expect(badKeyExit._tag).toBe("Failure");

    chmodSync(certPath, 0o644);
    chmodSync(keyPath, 0o600);
    const badCertExit = Effect.runSyncExit(
      loadMtlsCredentials(certPath, keyPath),
    );
    expect(badCertExit._tag).toBe("Failure");

    // Strict 0600 succeeds
    chmodSync(certPath, 0o600);
    chmodSync(keyPath, 0o600);
    const creds = Effect.runSync(loadMtlsCredentials(certPath, keyPath));
    expect(creds).toEqual({
      cert: "CERT-PEM-DATA",
      key: "KEY-PEM-DATA",
    });
  });
});

describe("TellerBankSyncProvider (HTTP adapter against mock Teller API)", () => {
  const servers: Array<ReturnType<typeof Bun.serve>> = [];
  const tempDirs: string[] = [];

  afterEach(() => {
    while (servers.length > 0) {
      servers.pop()!.stop(true);
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  test("lists accounts, fetches signed balances, paginates transactions, and maps Teller errors", async () => {
    const requests: string[] = [];
    const authHeaders: string[] = [];
    let mode: "ok" | "disconnected" | "server_error" = "ok";

    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        requests.push(`${url.pathname}${url.search}`);
        authHeaders.push(req.headers.get("authorization") ?? "");

        if (mode === "disconnected") {
          return Response.json(
            {
              error: {
                code: "enrollment.disconnected.user_action.mfa_required",
                message: "Enrollment disconnected; user re-authentication required",
              },
            },
            { status: 410 },
          );
        }
        if (mode === "server_error") {
          return Response.json(
            { error: { code: "internal_error", message: "Upstream error" } },
            { status: 502 },
          );
        }

        if (url.pathname === "/accounts") {
          return Response.json([
            {
              id: "acc_chk_1",
              name: "Everyday Checking",
              type: "depository",
              subtype: "checking",
              status: "open",
              currency: "USD",
              institution: { id: "chase", name: "Chase" },
            },
            {
              id: "acc_cc_1",
              name: "Sapphire Preferred",
              type: "credit",
              subtype: "credit_card",
              status: "open",
              currency: "USD",
              institution: { id: "chase", name: "Chase" },
            },
          ]);
        }

        if (url.pathname === "/accounts/acc_chk_1") {
          return Response.json({
            id: "acc_chk_1",
            name: "Everyday Checking",
            type: "depository",
            subtype: "checking",
            status: "open",
            currency: "USD",
            institution: { id: "chase", name: "Chase" },
          });
        }

        if (url.pathname === "/accounts/acc_cc_1") {
          return Response.json({
            id: "acc_cc_1",
            name: "Sapphire Preferred",
            type: "credit",
            subtype: "credit_card",
            status: "open",
            currency: "USD",
            institution: { id: "chase", name: "Chase" },
          });
        }

        if (url.pathname === "/accounts/acc_chk_1/balances") {
          return Response.json({
            account_id: "acc_chk_1",
            ledger: "2500.75",
            available: "2450.00",
          });
        }

        if (url.pathname === "/accounts/acc_cc_1/balances") {
          return Response.json({
            account_id: "acc_cc_1",
            ledger: "450.25",
            available: "4549.75",
          });
        }

        if (url.pathname === "/accounts/acc_chk_1/transactions") {
          const fromId = url.searchParams.get("from_id");
          if (!fromId) {
            return Response.json([
              {
                id: "tx_2",
                account_id: "acc_chk_1",
                date: "2026-12-16",
                description: "COFFEE *PENDING",
                details: {
                  counterparty: { name: "Blue Bottle", type: "organization" },
                },
                amount: "-5.50",
                status: "pending",
              },
              {
                id: "tx_1",
                account_id: "acc_chk_1",
                date: "2026-12-15",
                description: "DIRECT DEPOSIT PAYROLL",
                details: {},
                amount: "2500.00",
                status: "posted",
              },
            ]);
          }
          return Response.json([]);
        }

        return new Response("Not found", { status: 404 });
      },
    });
    servers.push(server);

    const providerLayer = makeTellerBankSyncProviderLayer({
      baseUrl: server.url.toString().replace(/\/$/, ""),
      pageSize: 2,
    });

    const accounts = await Effect.runPromise(
      Effect.gen(function* () {
        const provider = yield* BankSyncProvider;
        return yield* provider.listAccounts("test_token_abc");
      }).pipe(Effect.provide(providerLayer)),
    );

    expect(authHeaders[0]).toBe(
      `Basic ${Buffer.from("test_token_abc:").toString("base64")}`,
    );
    expect(accounts).toEqual([
      {
        providerAccountId: "acc_chk_1",
        name: "Everyday Checking",
        type: "checking",
        institutionName: "Chase",
        balanceCents: 0,
        currency: "USD",
        status: "open",
      },
      {
        providerAccountId: "acc_cc_1",
        name: "Sapphire Preferred",
        type: "credit_card",
        institutionName: "Chase",
        balanceCents: 0,
        currency: "USD",
        status: "open",
      },
    ]);

    const chkBal = await Effect.runPromise(
      Effect.gen(function* () {
        const provider = yield* BankSyncProvider;
        return yield* provider.fetchBalance("test_token_abc", "acc_chk_1");
      }).pipe(Effect.provide(providerLayer)),
    );
    expect(chkBal.balanceCents).toBe(250075);

    // Credit card ledger "450.25" owed maps to -45025 in dent's Account balance convention
    const ccBal = await Effect.runPromise(
      Effect.gen(function* () {
        const provider = yield* BankSyncProvider;
        return yield* provider.fetchBalance("test_token_abc", "acc_cc_1");
      }).pipe(Effect.provide(providerLayer)),
    );
    expect(ccBal.balanceCents).toBe(-45025);

    const txResult = await Effect.runPromise(
      Effect.gen(function* () {
        const provider = yield* BankSyncProvider;
        return yield* provider.fetchTransactions(
          "test_token_abc",
          "acc_chk_1",
          { fromDate: "2026-12-10" },
        );
      }).pipe(Effect.provide(providerLayer)),
    );
    expect(requests.some((r) => r.includes("start_date=2026-12-10"))).toBe(true);
    expect(txResult.transactions).toEqual([
      {
        providerTxId: "tx_2",
        providerAccountId: "acc_chk_1",
        date: "2026-12-16",
        merchant: "Blue Bottle",
        amountCents: -550,
        pending: true,
      },
      {
        providerTxId: "tx_1",
        providerAccountId: "acc_chk_1",
        date: "2026-12-15",
        merchant: "DIRECT DEPOSIT PAYROLL",
        amountCents: 250000,
        pending: false,
      },
    ]);

    // Disconnected enrollment maps to EnrollmentExpiredError
    mode = "disconnected";
    const expiredErr = await Effect.runPromise(
      Effect.gen(function* () {
        const provider = yield* BankSyncProvider;
        return yield* provider
          .fetchBalance("test_token_abc", "acc_chk_1")
          .pipe(Effect.flip);
      }).pipe(Effect.provide(providerLayer)),
    );
    expect(expiredErr._tag).toBe("EnrollmentExpiredError");

    // 502 maps to BankSyncProviderError
    mode = "server_error";
    const providerErr = await Effect.runPromise(
      Effect.gen(function* () {
        const provider = yield* BankSyncProvider;
        return yield* provider
          .fetchBalance("test_token_abc", "acc_chk_1")
          .pipe(Effect.flip);
      }).pipe(Effect.provide(providerLayer)),
    );
    expect(providerErr._tag).toBe("BankSyncProviderError");

    // Enforces 0600 on mTLS files when configured
    const dir = mkdtempSync(join(tmpdir(), "dent-teller-mtls-"));
    tempDirs.push(dir);
    const certPath = join(dir, "cert.pem");
    const keyPath = join(dir, "key.pem");
    writeFileSync(certPath, "CERT", "utf8");
    writeFileSync(keyPath, "KEY", "utf8");
    chmodSync(certPath, 0o644);
    chmodSync(keyPath, 0o600);
    const badMtlsLayer = makeTellerBankSyncProviderLayer({
      baseUrl: server.url.toString().replace(/\/$/, ""),
      certPath,
      keyPath,
    });
    const configErr = await Effect.runPromise(
      Effect.gen(function* () {
        const provider = yield* BankSyncProvider;
        return yield* provider
          .listAccounts("test_token_abc")
          .pipe(Effect.flip);
      }).pipe(Effect.provide(badMtlsLayer)),
    );
    expect(configErr._tag).toBe("BankSyncConfigError");
  });
});

describe("BankSyncService & Sync HTTP API integration", () => {
  const apps: TestApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.dispose();
    }
  });

  test("enrolls Teller, deduplicates & updates pending-to-posted, catches up after downtime, preserves manual edits, syncs linked Debt, and handles relink", async () => {
    const t0 = Date.UTC(2026, 11, 10, 12, 0, 0);
    const encryptionKey =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    let validToken = "token_v1";
    const balances: Record<string, number> = {
      p_chk: 200_000,
      p_cc: -50_000,
    };
    const providerAccounts: ProviderAccount[] = [
      {
        providerAccountId: "p_chk",
        name: "Daily Checking",
        type: "checking",
        institutionName: "Chase",
        balanceCents: 0,
        currency: "USD",
        status: "open",
      },
      {
        providerAccountId: "p_cc",
        name: "Sapphire Card",
        type: "credit_card",
        institutionName: "Chase",
        balanceCents: 0,
        currency: "USD",
        status: "open",
      },
    ];
    let providerTxs: ProviderTransaction[] = [
      {
        providerTxId: "ptx_pending_1",
        providerAccountId: "p_chk",
        date: "2026-12-10",
        merchant: "COFFEE *PENDING",
        amountCents: -450,
        pending: true,
      },
      {
        providerTxId: "ptx_grocery_1",
        providerAccountId: "p_chk",
        date: "2026-12-09",
        merchant: "Whole Foods Market",
        amountCents: -8500,
        pending: false,
      },
    ];
    const requestedFromDates: Array<string | null | undefined> = [];

    const fakeProviderLayer = Layer.succeed(BankSyncProvider, {
      providerName: "teller",
      listAccounts: (token) =>
        token === validToken
          ? Effect.succeed(providerAccounts)
          : Effect.fail(
              new EnrollmentExpiredError({
                message: "Teller enrollment disconnected; re-link required",
              }),
            ),
      fetchBalance: (token, providerAccountId) =>
        token === validToken
          ? Effect.succeed({
              providerAccountId,
              balanceCents: balances[providerAccountId] ?? 0,
              asOf: null,
            })
          : Effect.fail(
              new EnrollmentExpiredError({
                message: "Teller enrollment disconnected; re-link required",
              }),
            ),
      fetchTransactions: (token, providerAccountId, options) => {
        if (token !== validToken) {
          return Effect.fail(
            new EnrollmentExpiredError({
              message: "Teller enrollment disconnected; re-link required",
            }),
          );
        }
        requestedFromDates.push(options.fromDate);
        const filtered = providerTxs.filter(
          (tx) =>
            tx.providerAccountId === providerAccountId &&
            (!options.fromDate || tx.date >= options.fromDate),
        );
        return Effect.succeed({
          transactions: filtered,
          nextCursor: null,
          hasMore: false,
        });
      },
    });

    const app = await makeTestApp({
      initialTimeMs: t0,
      encryptionKey,
      tellerAppId: "app_test_123",
      tellerEnv: "sandbox",
      tellerApiUrl: "http://localhost:9999",
      bankSyncProvider: fakeProviderLayer,
    });
    apps.push(app);

    // Check initial sync status
    const status0 = await jsonRequest(app, "GET", "/api/sync/status");
    expect(status0.status).toBe(200);
    expect(status0.data).toMatchObject({
      tellerConfigured: true,
      tellerAppId: "app_test_123",
      tellerEnv: "sandbox",
      enrollments: [],
      accounts: [],
    });

    // Create categories and a merchant rule for Whole Foods
    const catGroceries = await jsonRequest(app, "POST", "/api/categories", {
      name: "Groceries",
    });
    const catDining = await jsonRequest(app, "POST", "/api/categories", {
      name: "Dining",
    });
    await jsonRequest(app, "POST", "/api/rules", {
      pattern: "Whole Foods",
      categoryId: catGroceries.data.id,
    });

    // Enroll Teller
    const enrollRes = await jsonRequest(
      app,
      "POST",
      "/api/sync/enrollments/teller",
      {
        accessToken: "token_v1",
        institutionName: "Chase",
      },
    );
    expect(enrollRes.status).toBe(201);
    expect(enrollRes.data.enrollment.status).toBe("active");
    expect(enrollRes.data.accounts).toHaveLength(2);
    expect(enrollRes.data.syncResult.syncedAccounts).toBe(2);

    const chkAcc = enrollRes.data.accounts.find(
      (a: any) => a.type === "checking",
    );
    const ccAcc = enrollRes.data.accounts.find(
      (a: any) => a.type === "credit_card",
    );
    expect(chkAcc.balanceCents).toBe(200_000);
    expect(ccAcc.balanceCents).toBe(-50_000);

    // Link a Debt to Sapphire Card
    const debtRes = await jsonRequest(app, "POST", "/api/debts", {
      name: "Sapphire Debt",
      accountId: ccAcc.id,
      aprBps: 1999,
      minimumPaymentCents: 10_000,
      dueDay: 20,
    });
    expect(debtRes.status).toBe(201);
    expect(debtRes.data.balanceCents).toBe(50_000);

    // Verify rule categorization + pending flag
    const chkTxs1 = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${chkAcc.id}/transactions`,
    );
    expect(chkTxs1.data).toHaveLength(2);
    const pendingTx = chkTxs1.data.find(
      (t: any) => t.merchant === "COFFEE *PENDING",
    );
    const groceryTx = chkTxs1.data.find(
      (t: any) => t.merchant === "Whole Foods Market",
    );
    expect(pendingTx.pending).toBe(true);
    expect(groceryTx.categoryId).toBe(catGroceries.data.id);

    // Manual edits: recategorize groceryTx to Dining and mark pendingTx kind to transfer? No, recategorize pendingTx to Dining and mark groceryTx kind as income
    await jsonRequest(app, "PATCH", `/api/transactions/${pendingTx.id}/category`, {
      categoryId: catDining.data.id,
    });
    await jsonRequest(app, "PATCH", `/api/transactions/${groceryTx.id}/kind`, {
      kind: "income",
    });

    // Simulate 5 days of host downtime + pending-to-posted update + card payment transfer pair + debt payoff progress
    app.advanceTime(5 * 24 * 60 * 60 * 1000);
    balances.p_chk = 169_475;
    balances.p_cc = -20_000;
    providerTxs = [
      // Pending -> posted with tip and updated date & merchant
      {
        providerTxId: "ptx_pending_1",
        providerAccountId: "p_chk",
        date: "2026-12-11",
        merchant: "Blue Bottle Coffee",
        amountCents: -525,
        pending: false,
      },
      // Existing unchanged transaction
      {
        providerTxId: "ptx_grocery_1",
        providerAccountId: "p_chk",
        date: "2026-12-09",
        merchant: "Whole Foods Market",
        amountCents: -8500,
        pending: false,
      },
      // Downtime missed transactions + transfer pair paying Sapphire Card
      {
        providerTxId: "ptx_pay_out",
        providerAccountId: "p_chk",
        date: "2026-12-14",
        merchant: "CHASE CARD PAYMENT",
        amountCents: -30_000,
        pending: false,
      },
      {
        providerTxId: "ptx_pay_in",
        providerAccountId: "p_cc",
        date: "2026-12-14",
        merchant: "PAYMENT THANK YOU",
        amountCents: 30_000,
        pending: false,
      },
    ];

    const runRes = await jsonRequest(app, "POST", "/api/sync/run");
    expect(runRes.status).toBe(200);
    expect(runRes.data.syncedAccounts).toBe(2);
    expect(runRes.data.failedAccounts).toBe(0);
    // Overlapping lookback window requested fromDate <= 2026-12-03
    expect(requestedFromDates.some((d) => typeof d === "string" && d <= "2026-12-04")).toBe(
      true,
    );

    // Zero duplicate transactions & pending-to-posted updated in place
    const chkTxs2 = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${chkAcc.id}/transactions`,
    );
    expect(chkTxs2.data).toHaveLength(3);
    const postedCoffee = chkTxs2.data.find((t: any) => t.id === pendingTx.id);
    expect(postedCoffee).toMatchObject({
      id: pendingTx.id,
      date: "2026-12-11",
      merchant: "Blue Bottle Coffee",
      amountCents: -525,
      pending: false,
      categoryId: catDining.data.id,
      categoryUserModified: true,
    });
    const preservedGrocery = chkTxs2.data.find((t: any) => t.id === groceryTx.id);
    expect(preservedGrocery).toMatchObject({
      id: groceryTx.id,
      kind: "income",
      kindUserModified: true,
    });

    // Transfer candidate detected for the card payment; confirming it satisfies due date
    const candidates = await jsonRequest(app, "GET", "/api/transfers/candidates");
    expect(candidates.data).toHaveLength(1);
    const payOut = candidates.data[0].transaction;
    const payIn = candidates.data[0].counterpart;
    await jsonRequest(app, "POST", "/api/transfers/confirm", {
      transactionId: payOut.id,
      counterpartId: payIn.id,
    });

    const dueDates = await jsonRequest(
      app,
      "GET",
      "/api/debts/due-dates?month=2026-12",
    );
    expect(dueDates.data.items[0].status).toBe("paid");
    expect(dueDates.data.items[0].paidSource).toBe("transfer");

    // Linked Debt balance & snapshot recorded
    const progress = await jsonRequest(app, "GET", "/api/debts/progress");
    expect(progress.data.currentTotalBalanceCents).toBe(20_000);
    expect(progress.data.debts[0].snapshots.map((s: any) => s.balanceCents)).toEqual([
      50_000,
      20_000,
    ]);

    // Simulate expired enrollment -> relink_required
    validToken = "token_v2";
    const expiredSync = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${chkAcc.id}/sync`,
    );
    expect(expiredSync.status).toBe(401);

    const statusExpired = await jsonRequest(app, "GET", "/api/sync/status");
    expect(statusExpired.data.enrollments[0].status).toBe("relink_required");
    expect(
      statusExpired.data.accounts.every(
        (a: any) => a.syncStatus === "relink_required",
      ),
    ).toBe(true);

    // Re-link enrollment with new token_v2 -> restores active/ok without duplicating accounts
    const relinkRes = await jsonRequest(
      app,
      "POST",
      "/api/sync/enrollments/teller",
      {
        enrollmentId: enrollRes.data.enrollment.id,
        accessToken: "token_v2",
        institutionName: "Chase",
      },
    );
    expect(relinkRes.status).toBe(201);
    expect(relinkRes.data.enrollment.id).toBe(enrollRes.data.enrollment.id);
    expect(relinkRes.data.enrollment.status).toBe("active");
    expect(relinkRes.data.accounts).toHaveLength(2);
    const allAccounts = await jsonRequest(app, "GET", "/api/accounts");
    expect(allAccounts.data).toHaveLength(2);

    // Concurrent syncAccount + syncAll never duplicate transactions or collide
    const [c1, c2, c3] = await Promise.all([
      jsonRequest(app, "POST", `/api/accounts/${chkAcc.id}/sync`),
      jsonRequest(app, "POST", `/api/accounts/${chkAcc.id}/sync`),
      jsonRequest(app, "POST", "/api/sync/run"),
    ]);
    expect(c1.status).toBe(200);
    expect(c2.status).toBe(200);
    expect(c3.status).toBe(200);
    const afterConcurrentTxs = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${chkAcc.id}/transactions`,
    );
    expect(afterConcurrentTxs.data).toHaveLength(3);

    // Manual account and missing account sync error handling
    const manualAcc = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Cash Wallet",
      type: "checking",
      initialBalanceCents: 5000,
    });
    expect(
      (await jsonRequest(app, "POST", `/api/accounts/${manualAcc.data.id}/sync`))
        .status,
    ).toBe(400);
    expect(
      (await jsonRequest(app, "POST", "/api/accounts/missing-id/sync")).status,
    ).toBe(404);
  });

  test("makeBankSyncSchedulerLayer runs startup catch-up and periodic background sync", async () => {
    const encryptionKey =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    let fetchCount = 0;

    const fakeProvider = Layer.succeed(BankSyncProvider, {
      providerName: "teller",
      listAccounts: () =>
        Effect.succeed([
          {
            providerAccountId: "p_sched_1",
            name: "Scheduled Checking",
            type: "checking",
            institutionName: "Chase",
            balanceCents: 0,
            currency: "USD",
            status: "open",
          },
        ]),
      fetchBalance: () => {
        fetchCount += 1;
        return Effect.succeed({
          providerAccountId: "p_sched_1",
          balanceCents: 100_000 + fetchCount * 100,
          asOf: null,
        });
      },
      fetchTransactions: () =>
        Effect.succeed({
          transactions: [],
          nextCursor: null,
          hasMore: false,
        }),
    });

    const dbLayer = makeDatabaseLayer(":memory:");
    const migLayer = Layer.effectDiscard(runMigrations).pipe(
      Layer.provideMerge(dbLayer),
    );
    const cfgLayer = AppConfig.make({
      encryptionKey,
      tellerApiUrl: "http://localhost:9999",
    });
    const settingsLayer = SettingsService.layer.pipe(Layer.provide(cfgLayer));
    const ruleLayer = RuleService.layer.pipe(
      Layer.provideMerge(CategoryService.layer),
    );
    const syncServiceLayer = BankSyncService.layer.pipe(
      Layer.provideMerge(fakeProvider),
      Layer.provideMerge(ruleLayer),
      Layer.provideMerge(settingsLayer),
      Layer.provideMerge(migLayer),
    );

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const sync = yield* BankSyncService;
          yield* sync.enrollTeller({ accessToken: "sched_tok" });
          expect(fetchCount).toBe(1);

          // Build scheduler layer (runs startup catch-up + periodic tick)
          const scope = yield* Effect.scope;
          yield* Layer.buildWithScope(
            makeBankSyncSchedulerLayer({ interval: "15 millis" }),
            scope,
          ).pipe(Effect.provideService(BankSyncService, sync));

          yield* Effect.sleep("60 millis");
          expect(fetchCount).toBeGreaterThanOrEqual(3);
        }).pipe(Effect.provide(syncServiceLayer)),
      ),
    );
  });
});
