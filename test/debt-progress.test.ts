import { afterEach, describe, expect, test } from "bun:test";
import { jsonRequest, makeTestApp, type TestApp } from "./helpers/testApp.ts";

describe("Debt progress over time & due-date reminders API", () => {
  const apps: TestApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.dispose();
    }
  });

  test("records balance snapshots on Debt create, manual update, and linked Account changes, and returns progress series", async () => {
    const t0 = Date.UTC(2026, 9, 1, 12, 0, 0); // 2026-10-01
    const app = await makeTestApp({ initialTimeMs: t0 });
    apps.push(app);

    // Create liability credit_card Account (-$3,000 owed)
    const card = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Sapphire Card",
      type: "credit_card",
      initialBalanceCents: -300_000,
    });
    expect(card.status).toBe(201);

    // Create linked Debt at t0 ($3,000 owed)
    const linkedDebt = await jsonRequest(app, "POST", "/api/debts", {
      name: "Sapphire Card",
      accountId: card.data.id,
      aprBps: 2199,
      minimumPaymentCents: 10_000,
      dueDay: 20,
    });
    expect(linkedDebt.status).toBe(201);

    // Create standalone Debt at t1 ($1,500 owed)
    const t1 = Date.UTC(2026, 9, 5, 12, 0, 0);
    app.setTime(t1);
    const standaloneDebt = await jsonRequest(app, "POST", "/api/debts", {
      name: "Personal Loan",
      balanceCents: 150_000,
      aprBps: 800,
      minimumPaymentCents: 5_000,
      dueDay: 10,
    });
    expect(standaloneDebt.status).toBe(201);

    // Manual Debt balance update at t2 ($1,500 -> $1,000)
    const t2 = Date.UTC(2026, 10, 1, 12, 0, 0);
    app.setTime(t2);
    const manualPatch = await jsonRequest(
      app,
      "PATCH",
      `/api/debts/${standaloneDebt.data.id}`,
      { balanceCents: 100_000 },
    );
    expect(manualPatch.status).toBe(200);

    // Non-balance edit at t2b should NOT append duplicate snapshot
    const t2b = Date.UTC(2026, 10, 2, 12, 0, 0);
    app.setTime(t2b);
    const metaPatch = await jsonRequest(
      app,
      "PATCH",
      `/api/debts/${standaloneDebt.data.id}`,
      { name: "Personal Loan Updated" },
    );
    expect(metaPatch.status).toBe(200);

    // Linked Account payment via TransactionService (+$500 -> -$2,500 owed) at t3
    const t3 = Date.UTC(2026, 10, 10, 12, 0, 0);
    app.setTime(t3);
    const txRes = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/transactions`,
      { date: "2026-11-10", merchant: "Payment", amountCents: 50_000 },
    );
    expect(txRes.status).toBe(201);

    // Linked Account update via AccountService (-$2,500 -> -$2,000 owed) at t4
    const t4 = Date.UTC(2026, 10, 20, 12, 0, 0);
    app.setTime(t4);
    const accPatch = await jsonRequest(
      app,
      "PATCH",
      `/api/accounts/${card.data.id}`,
      { balanceCents: -200_000 },
    );
    expect(accPatch.status).toBe(200);

    // Linked Account CSV import (+$500 payment -> -$1,500 owed) at t5
    const t5 = Date.UTC(2026, 11, 5, 12, 0, 0);
    app.setTime(t5);
    const csvRes = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/import/csv`,
      {
        content: "Date,Merchant,Amount\n2026-12-05,Card Payment,500.00",
        mapping: {
          dateColumn: "Date",
          merchantColumn: "Merchant",
          amountColumn: "Amount",
        },
      },
    );
    expect(csvRes.status).toBe(200);

    // Query GET /api/debts/progress
    const progress = await jsonRequest(app, "GET", "/api/debts/progress");
    expect(progress.status).toBe(200);
    expect(progress.data.currentTotalBalanceCents).toBe(250_000);
    expect(progress.data.peakTotalBalanceCents).toBe(450_000);

    // Time-ordered total debt series across t0..t5
    expect(
      progress.data.series.map((p: any) => ({
        recordedAt: p.recordedAt,
        totalBalanceCents: p.totalBalanceCents,
      })),
    ).toEqual([
      { recordedAt: new Date(t0).toISOString(), totalBalanceCents: 300_000 },
      { recordedAt: new Date(t1).toISOString(), totalBalanceCents: 450_000 },
      { recordedAt: new Date(t2).toISOString(), totalBalanceCents: 400_000 },
      { recordedAt: new Date(t3).toISOString(), totalBalanceCents: 350_000 },
      { recordedAt: new Date(t4).toISOString(), totalBalanceCents: 300_000 },
      { recordedAt: new Date(t5).toISOString(), totalBalanceCents: 250_000 },
    ]);

    // Per-Debt snapshots preserved in order
    const cardSeries = progress.data.debts.find(
      (d: any) => d.debtId === linkedDebt.data.id,
    );
    expect(cardSeries.startingBalanceCents).toBe(300_000);
    expect(cardSeries.currentBalanceCents).toBe(150_000);
    expect(cardSeries.paidDownCents).toBe(150_000);
    expect(cardSeries.snapshots.map((s: any) => s.balanceCents)).toEqual([
      300_000,
      250_000,
      200_000,
      150_000,
    ]);

    const loanSeries = progress.data.debts.find(
      (d: any) => d.debtId === standaloneDebt.data.id,
    );
    expect(loanSeries.debtName).toBe("Personal Loan Updated");
    expect(loanSeries.snapshots.map((s: any) => s.balanceCents)).toEqual([
      150_000,
      100_000,
    ]);
  });

  test("archives $0 Debts into paid_off milestones, rejects non-zero archiving, and preserves snapshots", async () => {
    const t0 = Date.UTC(2026, 9, 1, 10, 0, 0);
    const app = await makeTestApp({ initialTimeMs: t0 });
    apps.push(app);

    const rent = await jsonRequest(app, "POST", "/api/categories", {
      name: "Rent",
    });
    await jsonRequest(app, "PUT", "/api/budget/template", {
      expectedIncomeCents: 500_000,
      categories: [
        { categoryId: rent.data.id, limitCents: 200_000, isBuffer: false },
      ],
    });

    const card = await jsonRequest(app, "POST", "/api/debts", {
      name: "Store Card",
      balanceCents: 50_000,
      aprBps: 2499,
      minimumPaymentCents: 5_000,
      dueDay: 15,
    });
    const loan = await jsonRequest(app, "POST", "/api/debts", {
      name: "Car Loan",
      balanceCents: 200_000,
      aprBps: 600,
      minimumPaymentCents: 25_000,
      dueDay: 20,
    });
    expect(card.status).toBe(201);
    expect(loan.status).toBe(201);

    // Reject unknown Debt
    const missingArchive = await jsonRequest(
      app,
      "POST",
      "/api/debts/non-existent/archive",
    );
    expect(missingArchive.status).toBe(404);

    // Reject non-zero balance Debt
    const nonZeroArchive = await jsonRequest(
      app,
      "POST",
      `/api/debts/${card.data.id}/archive`,
    );
    expect(nonZeroArchive.status).toBe(400);

    // Pay Store Card down to $0 at t1
    const t1 = Date.UTC(2026, 10, 15, 10, 0, 0);
    app.setTime(t1);
    const paidDown = await jsonRequest(
      app,
      "PATCH",
      `/api/debts/${card.data.id}`,
      { balanceCents: 0 },
    );
    expect(paidDown.status).toBe(200);

    // Archive $0 Store Card at t2
    const t2 = Date.UTC(2026, 10, 16, 10, 0, 0);
    app.setTime(t2);
    const archived = await jsonRequest(
      app,
      "POST",
      `/api/debts/${card.data.id}/archive`,
    );
    expect(archived.status).toBe(200);
    expect(archived.data.status).toBe("paid_off");
    expect(archived.data.paidOffAt).toBe(new Date(t2).toISOString());

    // Payoff Plan & Budget only include remaining active Car Loan
    const budget = await jsonRequest(
      app,
      "GET",
      "/api/budget/monthly?month=2026-11",
    );
    expect(budget.status).toBe(200);
    expect(budget.data.minimumDebtPaymentsCents).toBe(25_000);

    const plan = await jsonRequest(
      app,
      "GET",
      "/api/payoff/plan?month=2026-11",
    );
    expect(plan.status).toBe(200);
    expect(plan.data.activeDebtCount).toBe(1);
    expect(plan.data.totalDebtBalanceCents).toBe(200_000);

    // Progress endpoint still includes archived Store Card snapshots & milestone
    const progress = await jsonRequest(app, "GET", "/api/debts/progress");
    expect(progress.status).toBe(200);
    expect(progress.data.currentTotalBalanceCents).toBe(200_000);
    expect(progress.data.peakTotalBalanceCents).toBe(250_000);
    expect(progress.data.milestones).toEqual([
      {
        debtId: card.data.id,
        debtName: "Store Card",
        startingBalanceCents: 50_000,
        paidOffAt: new Date(t2).toISOString(),
        createdAt: new Date(t0).toISOString(),
      },
    ]);
    const storeSeries = progress.data.debts.find(
      (d: any) => d.debtId === card.data.id,
    );
    expect(storeSeries.status).toBe("paid_off");
    expect(storeSeries.snapshots.map((s: any) => s.balanceCents)).toEqual([
      50_000,
      0,
    ]);

    // Archived linked Debt remains at $0 with intact snapshots even if linked Account later changes
    const linkedCard = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Rewards Card",
      type: "credit_card",
      initialBalanceCents: 0,
    });
    const linkedZero = await jsonRequest(app, "POST", "/api/debts", {
      name: "Rewards Card",
      accountId: linkedCard.data.id,
      aprBps: 1999,
      minimumPaymentCents: 2_500,
      dueDay: 12,
    });
    const archivedLinked = await jsonRequest(
      app,
      "POST",
      `/api/debts/${linkedZero.data.id}/archive`,
    );
    expect(archivedLinked.status).toBe(200);
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${linkedCard.data.id}/transactions`,
      { date: "2026-11-20", merchant: "New Charge", amountCents: -5_000 },
    );
    const progressAfterCharge = await jsonRequest(
      app,
      "GET",
      "/api/debts/progress",
    );
    const linkedSeries = progressAfterCharge.data.debts.find(
      (d: any) => d.debtId === linkedZero.data.id,
    );
    expect(linkedSeries.status).toBe("paid_off");
    expect(linkedSeries.currentBalanceCents).toBe(0);
    expect(linkedSeries.snapshots.map((s: any) => s.balanceCents)).toEqual([0]);
  });

  test("computes due-date reminders, clamps dueDay in Feb/leap years, auto-clears via confirmed Transfer inflows, and supports manual mark-paid across month boundaries", async () => {
    const tFeb = Date.UTC(2026, 1, 26, 10, 0, 0); // 2026-02-26 (non-leap year)
    const app = await makeTestApp({ initialTimeMs: tFeb });
    apps.push(app);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 300_000,
    });
    const card = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Sapphire",
      type: "credit_card",
      initialBalanceCents: -100_000,
    });
    const loanAcc = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Auto Loan",
      type: "loan",
      initialBalanceCents: -200_000,
    });

    // Standalone due day 31 (clamped to Feb 28 -> 2 days away -> due_soon)
    const debt31 = await jsonRequest(app, "POST", "/api/debts", {
      name: "End-of-Month Loan",
      balanceCents: 80_000,
      aprBps: 500,
      minimumPaymentCents: 8_000,
      dueDay: 31,
    });
    // Standalone due day 10 (Feb 10 < Feb 26 -> overdue)
    const debt10 = await jsonRequest(app, "POST", "/api/debts", {
      name: "Medical Plan",
      balanceCents: 40_000,
      aprBps: 0,
      minimumPaymentCents: 5_000,
      dueDay: 10,
    });
    // Linked credit card due day 15 (Feb 15 < Feb 26 -> overdue until Transfer confirmed)
    const debtCard = await jsonRequest(app, "POST", "/api/debts", {
      name: "Sapphire",
      accountId: card.data.id,
      aprBps: 1999,
      minimumPaymentCents: 10_000,
      dueDay: 15,
    });
    // Linked loan due day 27 (Feb 27 - Feb 26 = 1 -> due_soon; will test partial transfers)
    const debtLoan = await jsonRequest(app, "POST", "/api/debts", {
      name: "Auto Loan",
      accountId: loanAcc.data.id,
      aprBps: 450,
      minimumPaymentCents: 10_000,
      dueDay: 27,
    });
    // Archived $0 Debt should not appear in due-dates
    const paidOffDebt = await jsonRequest(app, "POST", "/api/debts", {
      name: "Old Debt",
      balanceCents: 0,
      aprBps: 0,
      minimumPaymentCents: 5_000,
      dueDay: 5,
    });
    await jsonRequest(app, "POST", `/api/debts/${paidOffDebt.data.id}/archive`);

    // Unconfirmed transfer legs (still kind = 'spending') should NOT auto-clear Sapphire
    const chkOut = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-02-14", merchant: "Sapphire Payment", amountCents: -10_000 },
    );
    const ccIn = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/transactions`,
      { date: "2026-02-14", merchant: "Payment Received", amountCents: 10_000 },
    );
    expect(chkOut.status).toBe(201);
    expect(ccIn.status).toBe(201);

    const initialDue = await jsonRequest(app, "GET", "/api/debts/due-dates");
    expect(initialDue.status).toBe(200);
    expect(initialDue.data.month).toBe("2026-02");
    expect(initialDue.data.asOfDate).toBe("2026-02-26");
    expect(initialDue.data.items.length).toBe(4);

    const byId = (res: any, id: string) =>
      res.data.items.find((i: any) => i.debtId === id);

    expect(byId(initialDue, debt10.data.id)).toMatchObject({
      effectiveDueDay: 10,
      dueDate: "2026-02-10",
      status: "overdue",
      paidSource: null,
    });
    expect(byId(initialDue, debtCard.data.id)).toMatchObject({
      effectiveDueDay: 15,
      dueDate: "2026-02-15",
      status: "overdue",
      paidSource: null,
      transferPaidCents: 0,
    });
    expect(byId(initialDue, debtLoan.data.id)).toMatchObject({
      effectiveDueDay: 27,
      dueDate: "2026-02-27",
      status: "due_soon",
    });
    expect(byId(initialDue, debt31.data.id)).toMatchObject({
      dueDay: 31,
      effectiveDueDay: 28,
      dueDate: "2026-02-28",
      status: "due_soon",
    });

    // Confirm Transfer pair -> Sapphire automatically marked paid via Transfer!
    const confirmed = await jsonRequest(app, "POST", "/api/transfers/confirm", {
      transactionId: chkOut.data.id,
      counterpartId: ccIn.data.id,
    });
    expect(confirmed.status).toBe(200);

    // Partial transfer ($60 of $100 min) on Auto Loan does NOT mark it paid; adding $40 transfer completes it
    const loanIn1 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${loanAcc.data.id}/transactions`,
      { date: "2026-02-20", merchant: "Partial Loan Pay", amountCents: 6_000 },
    );
    await jsonRequest(app, "PATCH", `/api/transactions/${loanIn1.data.id}/kind`, {
      kind: "transfer",
    });

    const midDue = await jsonRequest(app, "GET", "/api/debts/due-dates");
    expect(byId(midDue, debtCard.data.id)).toMatchObject({
      status: "paid",
      paidSource: "transfer",
      transferPaidCents: 10_000,
    });
    expect(byId(midDue, debtLoan.data.id)).toMatchObject({
      status: "due_soon",
      paidSource: null,
      transferPaidCents: 6_000,
    });

    const loanIn2 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${loanAcc.data.id}/transactions`,
      { date: "2026-02-25", merchant: "Second Loan Pay", amountCents: 4_000 },
    );
    await jsonRequest(app, "PATCH", `/api/transactions/${loanIn2.data.id}/kind`, {
      kind: "transfer",
    });

    // Manual 1-tap mark paid on standalone Medical Plan
    const markRes = await jsonRequest(
      app,
      "POST",
      `/api/debts/${debt10.data.id}/mark-paid`,
    );
    expect(markRes.status).toBe(200);
    expect(markRes.data).toMatchObject({
      debtId: debt10.data.id,
      status: "paid",
      paidSource: "manual",
      markedPaidAt: new Date(tFeb).toISOString(),
    });

    const afterPaid = await jsonRequest(app, "GET", "/api/debts/due-dates");
    expect(byId(afterPaid, debtLoan.data.id)).toMatchObject({
      status: "paid",
      paidSource: "transfer",
      transferPaidCents: 10_000,
    });
    expect(byId(afterPaid, debt10.data.id)).toMatchObject({
      status: "paid",
      paidSource: "manual",
    });

    // Unmark paid reverts status back to overdue
    const unmarkRes = await jsonRequest(
      app,
      "DELETE",
      `/api/debts/${debt10.data.id}/mark-paid`,
      { month: "2026-02" },
    );
    expect(unmarkRes.status).toBe(200);
    expect(unmarkRes.data).toMatchObject({
      debtId: debt10.data.id,
      status: "overdue",
      paidSource: null,
      markedPaidAt: null,
    });

    // Re-mark paid in Feb, then advance Clock across month boundary to 2026-03-06
    await jsonRequest(app, "POST", `/api/debts/${debt10.data.id}/mark-paid`, {
      month: "2026-02",
    });
    app.setTime(Date.UTC(2026, 2, 6, 10, 0, 0)); // 2026-03-06

    const marchDue = await jsonRequest(app, "GET", "/api/debts/due-dates");
    expect(marchDue.status).toBe(200);
    expect(marchDue.data.month).toBe("2026-03");
    // Feb payments do NOT satisfy March!
    expect(byId(marchDue, debt10.data.id).status).toBe("due_soon"); // Mar 10 - Mar 6 = 4 <= 5
    expect(byId(marchDue, debtCard.data.id).status).toBe("upcoming"); // Mar 15 - Mar 6 = 9 > 5
    expect(byId(marchDue, debt31.data.id)).toMatchObject({
      effectiveDueDay: 31,
      dueDate: "2026-03-31",
      status: "upcoming",
    });

    // Leap year Feb check (?month=2024-02 -> targetMonth < currentMonth -> overdue unless paid, effectiveDueDay = 29)
    const leapFeb = await jsonRequest(
      app,
      "GET",
      "/api/debts/due-dates?month=2024-02",
    );
    expect(leapFeb.status).toBe(200);
    expect(byId(leapFeb, debt31.data.id)).toMatchObject({
      effectiveDueDay: 29,
      dueDate: "2024-02-29",
      status: "overdue",
    });

    // Cross-month-boundary due_soon: Clock on 2026-02-27 querying 2026-03 for dueDay=1 (2026-03-01 is 2 days away -> due_soon)
    const earlyMonthDebt = await jsonRequest(app, "POST", "/api/debts", {
      name: "First of Month Rent Loan",
      balanceCents: 30_000,
      aprBps: 500,
      minimumPaymentCents: 3_000,
      dueDay: 1,
    });
    app.setTime(Date.UTC(2026, 1, 27, 10, 0, 0)); // 2026-02-27
    const nextMonthDue = await jsonRequest(
      app,
      "GET",
      "/api/debts/due-dates?month=2026-03",
    );
    expect(nextMonthDue.status).toBe(200);
    expect(byId(nextMonthDue, earlyMonthDebt.data.id)).toMatchObject({
      dueDate: "2026-03-01",
      status: "due_soon",
    });

    // Invalid month, archived mark-paid rejection, & unknown debt errors
    expect(
      (await jsonRequest(app, "GET", "/api/debts/due-dates?month=bad")).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(
          app,
          "POST",
          `/api/debts/${paidOffDebt.data.id}/mark-paid`,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(
          app,
          "DELETE",
          `/api/debts/${paidOffDebt.data.id}/mark-paid`,
        )
      ).status,
    ).toBe(400);
    expect(
      (await jsonRequest(app, "POST", "/api/debts/missing/mark-paid")).status,
    ).toBe(404);
    expect(
      (await jsonRequest(app, "DELETE", "/api/debts/missing/mark-paid")).status,
    ).toBe(404);
  });
});
