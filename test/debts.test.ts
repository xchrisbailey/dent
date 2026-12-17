import { afterEach, describe, expect, test } from "bun:test";
import { jsonRequest, makeTestApp, type TestApp } from "./helpers/testApp.ts";

describe("Debts, linked Account sync, Budget Surplus & Payoff Plan API", () => {
  const apps: TestApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.dispose();
    }
  });

  test("Debt CRUD: creates standalone and 1:1 linked Debts, validates constraints, and supports editing/paid_off", async () => {
    const t0 = Date.UTC(2026, 11, 17, 10, 0, 0);
    const app = await makeTestApp({ initialTimeMs: t0 });
    apps.push(app);

    // Initially empty
    const empty = await jsonRequest(app, "GET", "/api/debts");
    expect(empty.status).toBe(200);
    expect(empty.data).toEqual([]);

    // Create checking + credit_card + loan Accounts
    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Main Checking",
      type: "checking",
      initialBalanceCents: 500_000,
    });
    const card = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Sapphire Reserve",
      type: "credit_card",
      initialBalanceCents: -245_000, // $2,450.00 owed
    });
    const loan = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Auto Loan",
      type: "loan",
      initialBalanceCents: -800_000, // $8,000.00 owed
    });
    expect(checking.status).toBe(201);
    expect(card.status).toBe(201);
    expect(loan.status).toBe(201);

    // Reject linking to non-liability checking Account
    const badLink = await jsonRequest(app, "POST", "/api/debts", {
      name: "Checking Debt",
      accountId: checking.data.id,
      aprBps: 1500,
      minimumPaymentCents: 5_000,
      dueDay: 15,
    });
    expect(badLink.status).toBe(400);

    // Reject invalid dueDay, negative APR, missing standalone balance
    expect(
      (
        await jsonRequest(app, "POST", "/api/debts", {
          name: "Bad Day",
          balanceCents: 10_000,
          aprBps: 1000,
          minimumPaymentCents: 1_000,
          dueDay: 32,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(app, "POST", "/api/debts", {
          name: "Negative APR",
          balanceCents: 10_000,
          aprBps: -100,
          minimumPaymentCents: 1_000,
          dueDay: 10,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(app, "POST", "/api/debts", {
          name: "Missing Balance",
          aprBps: 1000,
          minimumPaymentCents: 1_000,
          dueDay: 10,
        })
      ).status,
    ).toBe(400);

    // Create linked Debt -> derives balanceCents = 245_000 from card (-245_000)
    const linked = await jsonRequest(app, "POST", "/api/debts", {
      name: "Sapphire Card",
      accountId: card.data.id,
      aprBps: 2199,
      minimumPaymentCents: 7_500,
      dueDay: 20,
    });
    expect(linked.status).toBe(201);
    expect(linked.data).toMatchObject({
      name: "Sapphire Card",
      accountId: card.data.id,
      balanceCents: 245_000,
      aprBps: 2199,
      minimumPaymentCents: 7_500,
      dueDay: 20,
      status: "active",
      paidOffAt: null,
      createdAt: new Date(t0).toISOString(),
      updatedAt: new Date(t0).toISOString(),
    });

    // Reject second Debt linking to the same Account (1:1 constraint)
    const dupLink = await jsonRequest(app, "POST", "/api/debts", {
      name: "Duplicate Card Link",
      accountId: card.data.id,
      aprBps: 1999,
      minimumPaymentCents: 5_000,
      dueDay: 5,
    });
    expect(dupLink.status).toBe(409);

    // Create standalone Debt
    app.advanceTime(60_000);
    const t1 = t0 + 60_000;
    const standalone = await jsonRequest(app, "POST", "/api/debts", {
      name: "Medical Payment Plan",
      balanceCents: 120_000,
      aprBps: 0,
      minimumPaymentCents: 10_000,
      dueDay: 1,
    });
    expect(standalone.status).toBe(201);
    expect(standalone.data).toMatchObject({
      name: "Medical Payment Plan",
      accountId: null,
      balanceCents: 120_000,
      aprBps: 0,
      minimumPaymentCents: 10_000,
      dueDay: 1,
      status: "active",
    });

    // Edit standalone Debt: mark paid_off, then link to loan and reactivate
    app.advanceTime(60_000);
    const t2 = t1 + 60_000;
    const paidOff = await jsonRequest(
      app,
      "PATCH",
      `/api/debts/${standalone.data.id}`,
      { status: "paid_off" },
    );
    expect(paidOff.status).toBe(200);
    expect(paidOff.data.status).toBe("paid_off");
    expect(paidOff.data.paidOffAt).toBe(new Date(t2).toISOString());

    app.advanceTime(60_000);
    const relinked = await jsonRequest(
      app,
      "PATCH",
      `/api/debts/${standalone.data.id}`,
      {
        name: "Auto Loan",
        accountId: loan.data.id,
        aprBps: 650,
        status: "active",
      },
    );
    expect(relinked.status).toBe(200);
    expect(relinked.data).toMatchObject({
      name: "Auto Loan",
      accountId: loan.data.id,
      balanceCents: 800_000, // synced from Auto Loan Account (-800_000)
      aprBps: 650,
      status: "active",
      paidOffAt: null,
    });

    // List returns both Debts
    const list = await jsonRequest(app, "GET", "/api/debts");
    expect(list.status).toBe(200);
    expect(list.data.length).toBe(2);

    // Unknown Debt ID returns 404
    const missing = await jsonRequest(app, "PATCH", "/api/debts/missing-id", {
      name: "Nope",
    });
    expect(missing.status).toBe(404);

    // Unlink Debt from Account (becomes standalone, keeps current balanceCents)
    const unlinked = await jsonRequest(
      app,
      "PATCH",
      `/api/debts/${relinked.data.id}`,
      { accountId: null, balanceCents: 750_000 },
    );
    expect(unlinked.status).toBe(200);
    expect(unlinked.data.accountId).toBeNull();
    expect(unlinked.data.balanceCents).toBe(750_000);
  });

  test("keeps linked Debt balance_cents in sync across Account update, Transaction creation, and CSV/OFX import", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const card = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Chase Freedom",
      type: "credit_card",
      initialBalanceCents: -100_000, // $1,000 owed
    });
    const debt = await jsonRequest(app, "POST", "/api/debts", {
      name: "Chase Freedom",
      accountId: card.data.id,
      aprBps: 1999,
      minimumPaymentCents: 3_500,
      dueDay: 12,
    });
    expect(debt.data.balanceCents).toBe(100_000);

    // 1. AccountService.update changes Account balance -> Debt syncs
    const accPatch = await jsonRequest(
      app,
      "PATCH",
      `/api/accounts/${card.data.id}`,
      { balanceCents: -125_000 },
    );
    expect(accPatch.status).toBe(200);
    let debts = await jsonRequest(app, "GET", "/api/debts");
    expect(debts.data[0].balanceCents).toBe(125_000);

    // Reject changing linked Account type to checking
    const badType = await jsonRequest(
      app,
      "PATCH",
      `/api/accounts/${card.data.id}`,
      { type: "checking" },
    );
    expect(badType.status).toBe(400);

    // 2. TransactionService.create: new charge -$250 (-25_000) -> Account -150_000 -> Debt 150_000
    const txCharge = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/transactions`,
      { date: "2026-12-10", merchant: "Airline", amountCents: -25_000 },
    );
    expect(txCharge.status).toBe(201);
    debts = await jsonRequest(app, "GET", "/api/debts");
    expect(debts.data[0].balanceCents).toBe(150_000);

    // 3. ImportService (CSV): payment +$500 (+50_000) and charge -$100 (-10_000) -> net +40_000 -> Account -110_000 -> Debt 110_000
    const csvRes = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/import/csv`,
      {
        content: [
          "Date,Merchant,Amount",
          "2026-12-12,Card Payment,500.00",
          "2026-12-14,Grocery,-100.00",
        ].join("\n"),
        mapping: {
          dateColumn: "Date",
          merchantColumn: "Merchant",
          amountColumn: "Amount",
        },
      },
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.data.addedCount).toBe(2);
    debts = await jsonRequest(app, "GET", "/api/debts");
    expect(debts.data[0].balanceCents).toBe(110_000);

    // 4. ImportService (OFX): charge -$15 (-1_500) -> Account -111_500 -> Debt 111_500
    const ofxRes = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/import/ofx`,
      {
        content: `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST><STMTTRN><DTPOSTED>20261215<TRNAMT>-15.00<FITID>ofx-1<NAME>Coffee Shop</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`,
      },
    );
    expect(ofxRes.status).toBe(200);
    expect(ofxRes.data.addedCount).toBe(1);
    debts = await jsonRequest(app, "GET", "/api/debts");
    expect(debts.data[0].balanceCents).toBe(111_500);

    // 5. Positive/overpaid credit card Account balance clamps Debt owed principal to 0
    const overpay = await jsonRequest(
      app,
      "PATCH",
      `/api/accounts/${card.data.id}`,
      { balanceCents: 5_000 },
    );
    expect(overpay.status).toBe(200);
    debts = await jsonRequest(app, "GET", "/api/debts");
    expect(debts.data[0].balanceCents).toBe(0);
  });

  test("active Debt minimums factor into Budget Surplus and feed GET /api/payoff/plan", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    // Set up Budget template: $5,000 expected income, $2,000 Rent Category
    const rent = await jsonRequest(app, "POST", "/api/categories", {
      name: "Rent",
    });
    await jsonRequest(app, "PUT", "/api/budget/template", {
      expectedIncomeCents: 500_000,
      categories: [
        { categoryId: rent.data.id, limitCents: 200_000, isBuffer: false },
      ],
    });

    // Create two active Debts ($100 + $150 = $250 minimums) and one paid_off Debt ($500 min ignored)
    const d1 = await jsonRequest(app, "POST", "/api/debts", {
      name: "High APR Card",
      balanceCents: 300_000, // $3,000
      aprBps: 2400, // 24%
      minimumPaymentCents: 10_000, // $100
      dueDay: 15,
    });
    const d2 = await jsonRequest(app, "POST", "/api/debts", {
      name: "Car Loan",
      balanceCents: 150_000, // $1,500
      aprBps: 600, // 6%
      minimumPaymentCents: 15_000, // $150
      dueDay: 25,
    });
    const d3 = await jsonRequest(app, "POST", "/api/debts", {
      name: "Paid Off Student Loan",
      balanceCents: 0,
      aprBps: 500,
      minimumPaymentCents: 50_000,
      dueDay: 1,
    });
    await jsonRequest(app, "PATCH", `/api/debts/${d3.data.id}`, {
      status: "paid_off",
    });
    expect(d1.status).toBe(201);
    expect(d2.status).toBe(201);

    // Budget monthly reflects active minimumDebtPaymentsCents = 25_000
    // Planned Surplus = 500_000 - 200_000 - 25_000 = 275_000 ($2,750.00)
    const budget = await jsonRequest(
      app,
      "GET",
      "/api/budget/monthly?month=2026-12",
    );
    expect(budget.status).toBe(200);
    expect(budget.data.minimumDebtPaymentsCents).toBe(25_000);
    expect(budget.data.plannedSurplusCents).toBe(275_000);

    // GET /api/payoff/plan defaults to avalanche and Budget Surplus (275_000)
    const plan = await jsonRequest(
      app,
      "GET",
      "/api/payoff/plan?month=2026-12",
    );
    expect(plan.status).toBe(200);
    expect(plan.data.strategy).toBe("avalanche");
    expect(plan.data.monthlySurplusCents).toBe(275_000);
    expect(plan.data.activeDebtCount).toBe(2);
    expect(plan.data.totalDebtBalanceCents).toBe(450_000);
    expect(plan.data.totalMinimumPaymentsCents).toBe(25_000);
    expect(plan.data.monthsToPayoff).toBe(2);
    expect(plan.data.debtFreeDate).toBe("2027-01");
    expect(plan.data.comparison.avalanche.totalInterestCents).toBeLessThan(
      plan.data.comparison.snowball.totalInterestCents,
    );

    // Snowball + windfall + explicit monthlySurplusCents override
    const customPlan = await jsonRequest(
      app,
      "GET",
      "/api/payoff/plan?strategy=snowball&month=2026-12&windfallCents=150000&monthlySurplusCents=50000",
    );
    expect(customPlan.status).toBe(200);
    expect(customPlan.data.strategy).toBe("snowball");
    expect(customPlan.data.windfallCents).toBe(150_000);
    expect(customPlan.data.monthlySurplusCents).toBe(50_000);
    expect(customPlan.data.payoffOrder[0].debtId).toBe(d2.data.id);

    // Reject negative windfallCents
    const badWindfall = await jsonRequest(
      app,
      "GET",
      "/api/payoff/plan?windfallCents=-500",
    );
    expect(badWindfall.status).toBe(400);

    // Active Debt with $0 balance (e.g. paid down) does not subtract its minimum from Budget Surplus
    const zeroBalDebt = await jsonRequest(app, "POST", "/api/debts", {
      name: "Zero Balance Card",
      balanceCents: 0,
      aprBps: 1800,
      minimumPaymentCents: 20_000,
      dueDay: 10,
    });
    expect(zeroBalDebt.status).toBe(201);
    const budgetAfterZero = await jsonRequest(
      app,
      "GET",
      "/api/budget/monthly?month=2026-12",
    );
    expect(budgetAfterZero.status).toBe(200);
    expect(budgetAfterZero.data.minimumDebtPaymentsCents).toBe(25_000);
  });
});
