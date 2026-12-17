import { afterEach, describe, expect, test } from "bun:test";
import { calculateMonthlyBudget } from "../src/domain/budget.ts";
import type { Category, Transaction } from "../src/domain/schemas.ts";
import { jsonRequest, makeTestApp, type TestApp } from "./helpers/testApp.ts";

function makeCategory(
  overrides: Partial<Category> & { id: string; name: string },
): Category {
  return {
    archivedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeTx(
  overrides: Partial<Transaction> & {
    id: string;
    date: string;
    merchant: string;
    amountCents: number;
  },
): Transaction {
  return {
    accountId: "acc-1",
    categoryId: null,
    categoryUserModified: false,
    kind: "spending",
    kindUserModified: false,
    linkedTransferId: null,
    transferCandidateId: null,
    createdAt: "2026-12-01T12:00:00.000Z",
    ...overrides,
  };
}

describe("calculateMonthlyBudget (pure)", () => {
  test("computes Planned vs Actual Surplus with unspent normal categories sweeping into Surplus and Transfers excluded", () => {
    const groceries = makeCategory({ id: "cat-groc", name: "Groceries" });
    const dining = makeCategory({ id: "cat-dine", name: "Dining" });

    const transactions: Transaction[] = [
      // Income: $5,000.00
      makeTx({
        id: "tx-1",
        date: "2026-12-01",
        merchant: "Employer Payroll",
        amountCents: 500000,
        kind: "income",
      }),
      // Groceries: $350.00 spent out of $500.00 budget -> $150.00 unspent sweeps into Surplus
      makeTx({
        id: "tx-2",
        date: "2026-12-05",
        merchant: "Trader Joe's",
        amountCents: -35000,
        categoryId: groceries.id,
        kind: "spending",
      }),
      // Dining: $240.00 spent out of $200.00 budget -> $40.00 overspent
      makeTx({
        id: "tx-3",
        date: "2026-12-08",
        merchant: "Bistro",
        amountCents: -24000,
        categoryId: dining.id,
        kind: "spending",
      }),
      // Transfer: $1,000.00 between accounts -> must be completely excluded
      makeTx({
        id: "tx-4",
        date: "2026-12-10",
        merchant: "Card Payment",
        amountCents: -100000,
        categoryId: groceries.id,
        kind: "transfer",
      }),
      // Different month transaction -> must be excluded for 2026-12
      makeTx({
        id: "tx-5",
        date: "2026-11-30",
        merchant: "Old Month",
        amountCents: -99900,
        categoryId: groceries.id,
        kind: "spending",
      }),
    ];

    const result = calculateMonthlyBudget({
      month: "2026-12",
      defaultExpectedIncomeCents: 500000,
      overrideExpectedIncomeCents: null,
      categories: [groceries, dining],
      templateCategories: [
        { categoryId: groceries.id, limitCents: 50000, isBuffer: false },
        { categoryId: dining.id, limitCents: 20000, isBuffer: false },
      ],
      categoryOverrides: [],
      transactions,
    });

    // Planned: 5000.00 - (500.00 + 200.00) - 0 = 4300.00 (430000)
    // Actual: 5000.00 - (350.00 + 240.00) - 0 - 0 - 0 = 4410.00 (441000)
    // Variance: 4410.00 - 4300.00 = +110.00 (+11000) (+150 unspent groceries - 40 overspent dining)
    expect(result.month).toBe("2026-12");
    expect(result.effectiveExpectedIncomeCents).toBe(500000);
    expect(result.actualIncomeCents).toBe(500000);
    expect(result.totalCategoryBudgetsCents).toBe(70000);
    expect(result.normalCategoryActualSpentCents).toBe(59000);
    expect(result.bufferHoldbackCents).toBe(0);
    expect(result.uncategorizedSpendingCents).toBe(0);
    expect(result.minimumDebtPaymentsCents).toBe(0);
    expect(result.plannedSurplusCents).toBe(430000);
    expect(result.actualSurplusCents).toBe(441000);
    expect(result.surplusVarianceCents).toBe(11000);
    expect(result.transferCount).toBe(1);

    const grocRow = result.categories.find((c) => c.categoryId === groceries.id);
    expect(grocRow).toMatchObject({
      effectiveLimitCents: 50000,
      actualSpentCents: 35000,
      remainingCents: 15000,
      overspentCents: 0,
      transactionCount: 1,
    });

    const dineRow = result.categories.find((c) => c.categoryId === dining.id);
    expect(dineRow).toMatchObject({
      effectiveLimitCents: 20000,
      actualSpentCents: 24000,
      remainingCents: 0,
      overspentCents: 4000,
      transactionCount: 1,
    });
  });

  test("holds back Buffer / Savings Category allocation instead of sweeping unspent amount into Surplus", () => {
    const buffer = makeCategory({ id: "cat-buf", name: "Emergency Buffer" });
    const groceries = makeCategory({ id: "cat-groc", name: "Groceries" });

    // Case 1: Buffer under-spent ($100 spent out of $500 budgeted) -> full $500 held back
    const underSpent = calculateMonthlyBudget({
      month: "2026-12",
      defaultExpectedIncomeCents: 400000,
      overrideExpectedIncomeCents: null,
      categories: [buffer, groceries],
      templateCategories: [
        { categoryId: buffer.id, limitCents: 50000, isBuffer: true },
        { categoryId: groceries.id, limitCents: 40000, isBuffer: false },
      ],
      categoryOverrides: [],
      transactions: [
        makeTx({
          id: "tx-inc",
          date: "2026-12-01",
          merchant: "Paycheck",
          amountCents: 400000,
          kind: "income",
        }),
        makeTx({
          id: "tx-buf",
          date: "2026-12-03",
          merchant: "Car Repair",
          amountCents: -10000,
          categoryId: buffer.id,
        }),
        makeTx({
          id: "tx-groc",
          date: "2026-12-04",
          merchant: "Market",
          amountCents: -40000,
          categoryId: groceries.id,
        }),
      ],
    });

    // Planned Surplus = 4000 - (500 + 400) = 3100 (310000)
    // Actual Surplus = 4000 - 400 (normal) - 0 (uncat) - 500 (buffer holdback) = 3100 (310000)
    expect(underSpent.bufferHoldbackCents).toBe(50000);
    expect(underSpent.plannedSurplusCents).toBe(310000);
    expect(underSpent.actualSurplusCents).toBe(310000);
    expect(underSpent.surplusVarianceCents).toBe(0);

    // Case 2: Buffer overspent ($700 spent out of $500 budgeted) -> $700 held back
    const overSpent = calculateMonthlyBudget({
      month: "2026-12",
      defaultExpectedIncomeCents: 400000,
      overrideExpectedIncomeCents: null,
      categories: [buffer, groceries],
      templateCategories: [
        { categoryId: buffer.id, limitCents: 50000, isBuffer: true },
        { categoryId: groceries.id, limitCents: 40000, isBuffer: false },
      ],
      categoryOverrides: [],
      transactions: [
        makeTx({
          id: "tx-inc",
          date: "2026-12-01",
          merchant: "Paycheck",
          amountCents: 400000,
          kind: "income",
        }),
        makeTx({
          id: "tx-buf",
          date: "2026-12-03",
          merchant: "Major Repair",
          amountCents: -70000,
          categoryId: buffer.id,
        }),
        makeTx({
          id: "tx-groc",
          date: "2026-12-04",
          merchant: "Market",
          amountCents: -40000,
          categoryId: groceries.id,
        }),
      ],
    });

    expect(overSpent.bufferHoldbackCents).toBe(70000);
    expect(overSpent.actualSurplusCents).toBe(290000);
    expect(overSpent.surplusVarianceCents).toBe(-20000);
  });

  test("resolves sparse per-month overrides and surfaces uncategorized spending and income/sign anomalies", () => {
    const groceries = makeCategory({ id: "cat-groc", name: "Groceries" });
    const utilities = makeCategory({ id: "cat-util", name: "Utilities" });

    const result = calculateMonthlyBudget({
      month: "2026-12",
      defaultExpectedIncomeCents: 500000,
      overrideExpectedIncomeCents: 550000,
      categories: [groceries, utilities],
      templateCategories: [
        { categoryId: groceries.id, limitCents: 50000, isBuffer: false },
        { categoryId: utilities.id, limitCents: 20000, isBuffer: false },
      ],
      // Only Groceries is overridden; Utilities keeps its template default
      categoryOverrides: [{ categoryId: groceries.id, limitCents: 75000 }],
      transactions: [
        // Actual income: $4,800 (480000) + negative income reversal -$300 (-30000) = $4,500 (450000)
        makeTx({
          id: "tx-inc1",
          date: "2026-12-01",
          merchant: "Payroll",
          amountCents: 480000,
          kind: "income",
        }),
        makeTx({
          id: "tx-inc2",
          date: "2026-12-02",
          merchant: "Tax Adjustment",
          amountCents: -30000,
          kind: "income",
        }),
        // Positive spending (e.g. refund) +$25 (2500)
        makeTx({
          id: "tx-ref",
          date: "2026-12-06",
          merchant: "Grocery Refund",
          amountCents: 2500,
          categoryId: groceries.id,
          kind: "spending",
        }),
        // Normal grocery spend -$225 (-22500) -> net Groceries spent = 20000
        makeTx({
          id: "tx-groc",
          date: "2026-12-07",
          merchant: "Grocery Store",
          amountCents: -22500,
          categoryId: groceries.id,
          kind: "spending",
        }),
        // Uncategorized spending -$85 (-8500)
        makeTx({
          id: "tx-uncat",
          date: "2026-12-10",
          merchant: "Mystery Shop",
          amountCents: -8500,
          categoryId: null,
          kind: "spending",
        }),
      ],
    });

    expect(result.isExpectedIncomeOverridden).toBe(true);
    expect(result.effectiveExpectedIncomeCents).toBe(550000);
    expect(result.actualIncomeCents).toBe(450000);
    // Planned = 550000 - (75000 + 20000) = 455000
    expect(result.plannedSurplusCents).toBe(455000);
    // Actual = 450000 - 20000 (groceries net) - 8500 (uncat) = 421500
    expect(result.actualSurplusCents).toBe(421500);
    expect(result.surplusVarianceCents).toBe(-33500);

    const grocRow = result.categories.find((c) => c.categoryId === groceries.id)!;
    expect(grocRow.isOverridden).toBe(true);
    expect(grocRow.defaultLimitCents).toBe(50000);
    expect(grocRow.overrideLimitCents).toBe(75000);
    expect(grocRow.effectiveLimitCents).toBe(75000);

    const utilRow = result.categories.find((c) => c.categoryId === utilities.id)!;
    expect(utilRow.isOverridden).toBe(false);
    expect(utilRow.overrideLimitCents).toBeNull();
    expect(utilRow.effectiveLimitCents).toBe(20000);

    expect(result.anomalies).toEqual({
      uncategorizedSpendingCents: 8500,
      uncategorizedTransactionCount: 1,
      incomeVarianceCents: -100000,
      positiveSpendingCount: 1,
      positiveSpendingCents: 2500,
      negativeIncomeCount: 1,
      negativeIncomeCents: -30000,
      unusualSignTransactions: [
        {
          id: "tx-inc2",
          date: "2026-12-02",
          merchant: "Tax Adjustment",
          amountCents: -30000,
          kind: "income",
        },
        {
          id: "tx-ref",
          date: "2026-12-06",
          merchant: "Grocery Refund",
          amountCents: 2500,
          kind: "spending",
        },
      ],
    });
  });
});


describe("Budget HTTP API + SQLite integration", () => {
  const apps: TestApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.dispose();
    }
  });

  test("GET /api/budget/template and PUT /api/budget/template persist expected income, category limits, and Buffer/Savings flag", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const groceries = await jsonRequest(app, "POST", "/api/categories", {
      name: "Groceries",
    });
    const buffer = await jsonRequest(app, "POST", "/api/categories", {
      name: "Buffer / Savings",
    });
    expect(groceries.status).toBe(201);
    expect(buffer.status).toBe(201);

    const initial = await jsonRequest(app, "GET", "/api/budget/template");
    expect(initial.status).toBe(200);
    expect(initial.data).toEqual({
      expectedIncomeCents: 0,
      updatedAt: null,
      categories: [
        {
          categoryId: buffer.data.id,
          categoryName: "Buffer / Savings",
          archivedAt: null,
          limitCents: 0,
          isBuffer: false,
        },
        {
          categoryId: groceries.data.id,
          categoryName: "Groceries",
          archivedAt: null,
          limitCents: 0,
          isBuffer: false,
        },
      ],
    });

    // Reject negative limits
    const invalidLimit = await jsonRequest(app, "PUT", "/api/budget/template", {
      expectedIncomeCents: 500000,
      categories: [
        { categoryId: groceries.data.id, limitCents: -100, isBuffer: false },
      ],
    });
    expect(invalidLimit.status).toBe(400);

    // Reject unknown categoryId
    const missingCategory = await jsonRequest(
      app,
      "PUT",
      "/api/budget/template",
      {
        expectedIncomeCents: 500000,
        categories: [
          { categoryId: "non-existent", limitCents: 10000, isBuffer: false },
        ],
      },
    );
    expect(missingCategory.status).toBe(404);

    // Save valid template
    const saved = await jsonRequest(app, "PUT", "/api/budget/template", {
      expectedIncomeCents: 520000,
      categories: [
        { categoryId: groceries.data.id, limitCents: 60000, isBuffer: false },
        { categoryId: buffer.data.id, limitCents: 40000, isBuffer: true },
      ],
    });
    expect(saved.status).toBe(200);
    expect(saved.data.expectedIncomeCents).toBe(520000);
    expect(saved.data.updatedAt).toBe("2026-12-17T10:00:00.000Z");

    const fetched = await jsonRequest(app, "GET", "/api/budget/template");
    expect(fetched.status).toBe(200);
    expect(fetched.data).toEqual(saved.data);
  });

  test("sparse per-month overrides layer over defaults without duplicating unchanged defaults and can be cleared with null", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const groceries = await jsonRequest(app, "POST", "/api/categories", {
      name: "Groceries",
    });
    const dining = await jsonRequest(app, "POST", "/api/categories", {
      name: "Dining",
    });

    await jsonRequest(app, "PUT", "/api/budget/template", {
      expectedIncomeCents: 500000,
      categories: [
        { categoryId: groceries.data.id, limitCents: 50000, isBuffer: false },
        { categoryId: dining.data.id, limitCents: 20000, isBuffer: false },
      ],
    });

    // Override only expected income and Groceries for 2026-12
    const decOverride = await jsonRequest(
      app,
      "PUT",
      "/api/budget/monthly/2026-12/override",
      {
        expectedIncomeCents: 600000,
        categoryOverrides: [{ categoryId: groceries.data.id, limitCents: 80000 }],
      },
    );
    expect(decOverride.status).toBe(200);
    expect(decOverride.data.effectiveExpectedIncomeCents).toBe(600000);
    expect(decOverride.data.isExpectedIncomeOverridden).toBe(true);
    expect(decOverride.data.plannedSurplusCents).toBe(500000);

    // Update template Dining default from $200 to $250 — 2026-12 Dining must reflect $250 automatically!
    await jsonRequest(app, "PUT", "/api/budget/template", {
      expectedIncomeCents: 500000,
      categories: [
        { categoryId: groceries.data.id, limitCents: 50000, isBuffer: false },
        { categoryId: dining.data.id, limitCents: 25000, isBuffer: false },
      ],
    });

    const decAfterTemplateEdit = await jsonRequest(
      app,
      "GET",
      "/api/budget/monthly?month=2026-12",
    );
    expect(decAfterTemplateEdit.status).toBe(200);
    const decDining = decAfterTemplateEdit.data.categories.find(
      (c: any) => c.categoryId === dining.data.id,
    );
    const decGroceries = decAfterTemplateEdit.data.categories.find(
      (c: any) => c.categoryId === groceries.data.id,
    );
    expect(decDining.effectiveLimitCents).toBe(25000);
    expect(decDining.isOverridden).toBe(false);
    expect(decGroceries.effectiveLimitCents).toBe(80000);
    expect(decGroceries.isOverridden).toBe(true);

    // Other months remain untouched by 2026-12 overrides
    const jan = await jsonRequest(
      app,
      "GET",
      "/api/budget/monthly?month=2027-01",
    );
    expect(jan.status).toBe(200);
    expect(jan.data.effectiveExpectedIncomeCents).toBe(500000);
    expect(jan.data.isExpectedIncomeOverridden).toBe(false);

    // Clear 2026-12 overrides with null
    const cleared = await jsonRequest(
      app,
      "PUT",
      "/api/budget/monthly/2026-12/override",
      {
        expectedIncomeCents: null,
        categoryOverrides: [{ categoryId: groceries.data.id, limitCents: null }],
      },
    );
    expect(cleared.status).toBe(200);
    expect(cleared.data.effectiveExpectedIncomeCents).toBe(500000);
    expect(cleared.data.isExpectedIncomeOverridden).toBe(false);
    expect(
      cleared.data.categories.find(
        (c: any) => c.categoryId === groceries.data.id,
      ).effectiveLimitCents,
    ).toBe(50000);
  });

  test("GET /api/budget/monthly calculates live Surplus, Buffer holdback, Transfer exclusion, and anomalies from real SQLite transactions", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 300000,
    });
    const savings = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Savings",
      type: "savings",
      initialBalanceCents: 100000,
    });
    const groceries = await jsonRequest(app, "POST", "/api/categories", {
      name: "Groceries",
    });
    const buffer = await jsonRequest(app, "POST", "/api/categories", {
      name: "Buffer / Savings",
    });

    await jsonRequest(app, "PUT", "/api/budget/template", {
      expectedIncomeCents: 500000,
      categories: [
        { categoryId: groceries.data.id, limitCents: 60000, isBuffer: false },
        { categoryId: buffer.data.id, limitCents: 50000, isBuffer: true },
      ],
    });

    // Income $4,500
    const inc = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-01", merchant: "Payroll", amountCents: 450000 },
    );
    await jsonRequest(app, "PATCH", `/api/transactions/${inc.data.id}/kind`, {
      kind: "income",
    });

    // Grocery spend $400 (leaves $200 unspent that sweeps into Surplus)
    const grocTx = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-05", merchant: "Trader Joe's", amountCents: -40000 },
    );
    await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${grocTx.data.id}/category`,
      { categoryId: groceries.data.id },
    );

    // Buffer spend $100 (full $500 still held back!)
    const bufTx = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-06", merchant: "Vet Visit", amountCents: -10000 },
    );
    await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${bufTx.data.id}/category`,
      { categoryId: buffer.data.id },
    );

    // Uncategorized spending $50
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-08", merchant: "Corner Shop", amountCents: -5000 },
    );

    // Confirmed Transfer pair $1,000 -> excluded
    const xferOut = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-10", merchant: "To Savings", amountCents: -100000 },
    );
    const xferIn = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${savings.data.id}/transactions`,
      { date: "2026-12-10", merchant: "From Checking", amountCents: 100000 },
    );
    await jsonRequest(app, "POST", "/api/transfers/confirm", {
      transactionId: xferOut.data.id,
      counterpartId: xferIn.data.id,
    });

    // Omit ?month -> defaults to 2026-12 from Clock
    const monthly = await jsonRequest(app, "GET", "/api/budget/monthly");
    expect(monthly.status).toBe(200);
    expect(monthly.data.month).toBe("2026-12");
    expect(monthly.data.plannedSurplusCents).toBe(390000); // 5000 - (600 + 500)
    // Actual = 4500 - 400 (groceries) - 50 (uncat) - 500 (buffer holdback) = 3550
    expect(monthly.data.actualSurplusCents).toBe(355000);
    expect(monthly.data.surplusVarianceCents).toBe(-35000);
    expect(monthly.data.transferCount).toBe(2);
    expect(monthly.data.anomalies.uncategorizedSpendingCents).toBe(5000);
    expect(monthly.data.anomalies.uncategorizedTransactionCount).toBe(1);
    expect(monthly.data.anomalies.incomeVarianceCents).toBe(-50000);

    // Invalid month returns 400
    const badMonth = await jsonRequest(
      app,
      "GET",
      "/api/budget/monthly?month=not-a-month",
    );
    expect(badMonth.status).toBe(400);
  });

  test("validates override inputs and preserves archived Categories with historical spending", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 100000,
    });
    const wedding = await jsonRequest(app, "POST", "/api/categories", {
      name: "Wedding",
    });

    const tx = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-11-15", merchant: "Florist", amountCents: -25000 },
    );
    await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${tx.data.id}/category`,
      { categoryId: wedding.data.id },
    );
    await jsonRequest(app, "PATCH", `/api/categories/${wedding.data.id}`, {
      archived: true,
    });

    // Historical month with spending includes the archived category
    const nov = await jsonRequest(
      app,
      "GET",
      "/api/budget/monthly?month=2026-11",
    );
    expect(nov.status).toBe(200);
    expect(
      nov.data.categories.find((c: any) => c.categoryId === wedding.data.id),
    ).toMatchObject({
      categoryName: "Wedding",
      actualSpentCents: 25000,
    });

    // Current month without spending/template/override omits the archived category
    const dec = await jsonRequest(
      app,
      "GET",
      "/api/budget/monthly?month=2026-12",
    );
    expect(dec.status).toBe(200);
    expect(
      dec.data.categories.find((c: any) => c.categoryId === wedding.data.id),
    ).toBeUndefined();

    // Reject invalid month, negative override, and missing category on override
    expect(
      (
        await jsonRequest(app, "PUT", "/api/budget/monthly/bad/override", {
          expectedIncomeCents: 1000,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(app, "PUT", "/api/budget/monthly/2026-12/override", {
          expectedIncomeCents: -1,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(app, "PUT", "/api/budget/monthly/2026-12/override", {
          categoryOverrides: [{ categoryId: "missing-cat", limitCents: 1000 }],
        })
      ).status,
    ).toBe(404);
  });
});
