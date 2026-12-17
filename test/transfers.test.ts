import { afterEach, describe, expect, test } from "bun:test";
import { jsonRequest, makeTestApp, type TestApp } from "./helpers/testApp.ts";

describe("Transfers and Transaction kind classification", () => {
  const apps: TestApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.dispose();
    }
  });

  test("new Transactions default to kind 'spending' and summary aggregates spending strictly", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Main Checking",
      type: "checking",
      initialBalanceCents: 100000,
    });
    expect(checking.status).toBe(201);

    const tx = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      {
        date: "2026-12-17",
        merchant: "Trader Joe's",
        amountCents: -6425,
      },
    );
    expect(tx.status).toBe(201);
    expect(tx.data).toMatchObject({
      kind: "spending",
      kindUserModified: false,
      linkedTransferId: null,
      transferCandidateId: null,
    });

    const summary = await jsonRequest(app, "GET", "/api/transactions/summary");
    expect(summary.status).toBe(200);
    expect(summary.data).toEqual({
      month: null,
      spendingCents: 6425,
      incomeCents: 0,
      transferCount: 0,
    });
  });

  test("automatically detects Transfer candidates for opposite-sign equal-amount Transactions across distinct Accounts within ±3 days", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 500000,
    });
    const savings = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Savings",
      type: "savings",
      initialBalanceCents: 100000,
    });
    const card = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Sapphire Card",
      type: "credit_card",
      initialBalanceCents: -50000,
    });

    // 1) Boundary: exactly 3 days apart across distinct accounts -> matches
    const txOut3d = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-10", merchant: "Transfer to Savings", amountCents: -50000 },
    );
    app.advanceTime(1000);
    const txIn3d = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${savings.data.id}/transactions`,
      { date: "2026-12-13", merchant: "Transfer from Checking", amountCents: 50000 },
    );

    // 2) Boundary: 4 days apart -> does NOT match
    app.advanceTime(1000);
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-01", merchant: "Too Far Outflow", amountCents: -12000 },
    );
    app.advanceTime(1000);
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${savings.data.id}/transactions`,
      { date: "2026-12-05", merchant: "Too Far Inflow", amountCents: 12000 },
    );

    // 3) Same account opposite sign -> does NOT match
    app.advanceTime(1000);
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-15", merchant: "Same Acc Out", amountCents: -3300 },
    );
    app.advanceTime(1000);
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-15", merchant: "Same Acc In", amountCents: 3300 },
    );

    // 4) Zero amount -> does NOT match
    app.advanceTime(1000);
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-16", merchant: "Zero Check", amountCents: 0 },
    );
    app.advanceTime(1000);
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${savings.data.id}/transactions`,
      { date: "2026-12-16", merchant: "Zero Savings", amountCents: 0 },
    );

    // 5) Closest-date match wins greedily: Dec 12 checking outflow pairs with Dec 12 card inflow, not Dec 10 checking outflow
    app.advanceTime(1000);
    const txFartherOut = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-10", merchant: "Card Payment Earlier", amountCents: -25000 },
    );
    app.advanceTime(1000);
    const txCloserOut = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-12", merchant: "Card Payment Exact", amountCents: -25000 },
    );
    app.advanceTime(1000);
    const txCardIn = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/transactions`,
      { date: "2026-12-12", merchant: "Payment Received", amountCents: 25000 },
    );

    const candidatesRes = await jsonRequest(app, "GET", "/api/transfers/candidates");
    expect(candidatesRes.status).toBe(200);
    expect(candidatesRes.data).toHaveLength(2);

    const pairIds = candidatesRes.data.map((c: any) =>
      [c.transaction.id, c.counterpart.id].sort(),
    );
    expect(pairIds).toContainEqual([txOut3d.data.id, txIn3d.data.id].sort());
    expect(pairIds).toContainEqual([txCloserOut.data.id, txCardIn.data.id].sort());

    const checkingTxs = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${checking.data.id}/transactions`,
    );
    const foundFarther = checkingTxs.data.find(
      (t: any) => t.id === txFartherOut.data.id,
    );
    expect(foundFarther.transferCandidateId).toBeNull();
    const foundCloser = checkingTxs.data.find(
      (t: any) => t.id === txCloserOut.data.id,
    );
    expect(foundCloser.transferCandidateId).toBe(txCardIn.data.id);

    // Explicit detect endpoint re-runs and returns the same candidates
    const detectRes = await jsonRequest(app, "POST", "/api/transfers/detect");
    expect(detectRes.status).toBe(200);
    expect(detectRes.data).toHaveLength(2);
  });

  test("confirming a Transfer links both legs, excludes them from spending totals, and unlinking preserves manual status", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 200000,
    });
    const card = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Sapphire Card",
      type: "credit_card",
      initialBalanceCents: 0,
    });

    // Underlying card Transaction ($85.00)
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/transactions`,
      { date: "2026-12-10", merchant: "Whole Foods", amountCents: -8500 },
    );
    // Card Transfer movement ($300.00) across Checking and Card
    const paymentOut = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-12", merchant: "Chase Card Payment", amountCents: -30000 },
    );
    const paymentIn = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/transactions`,
      { date: "2026-12-13", merchant: "Payment Thank You", amountCents: 30000 },
    );
    // Unrelated outflow on checking ($50.00) for mismatch testing
    const otherOut = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-13", merchant: "Electric Co", amountCents: -5000 },
    );

    // Invalid confirm attempts
    expect(
      (
        await jsonRequest(app, "POST", "/api/transfers/confirm", {
          transactionId: "missing",
          counterpartId: paymentIn.data.id,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await jsonRequest(app, "POST", "/api/transfers/confirm", {
          transactionId: paymentOut.data.id,
          counterpartId: otherOut.data.id, // same account & same sign
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(app, "POST", "/api/transfers/confirm", {
          transactionId: otherOut.data.id,
          counterpartId: paymentIn.data.id, // unequal magnitude
        })
      ).status,
    ).toBe(400);

    // Confirm valid transfer pair
    const confirmed = await jsonRequest(app, "POST", "/api/transfers/confirm", {
      transactionId: paymentOut.data.id,
      counterpartId: paymentIn.data.id,
    });
    expect(confirmed.status).toBe(200);
    expect(confirmed.data.transaction).toMatchObject({
      id: paymentOut.data.id,
      kind: "transfer",
      kindUserModified: true,
      linkedTransferId: paymentIn.data.id,
      transferCandidateId: null,
    });
    expect(confirmed.data.counterpart).toMatchObject({
      id: paymentIn.data.id,
      kind: "transfer",
      kindUserModified: true,
      linkedTransferId: paymentOut.data.id,
      transferCandidateId: null,
    });

    // Candidates list is now empty
    const candidatesAfter = await jsonRequest(
      app,
      "GET",
      "/api/transfers/candidates",
    );
    expect(candidatesAfter.status).toBe(200);
    expect(candidatesAfter.data).toEqual([]);

    // Re-confirming already linked transaction fails with 400
    expect(
      (
        await jsonRequest(app, "POST", "/api/transfers/confirm", {
          transactionId: paymentOut.data.id,
          counterpartId: paymentIn.data.id,
        })
      ).status,
    ).toBe(400);

    // Spending summary counts Whole Foods ($85) + Electric Co ($50) = $135, excluding the $300 transfer
    const summaryConfirmed = await jsonRequest(
      app,
      "GET",
      "/api/transactions/summary",
    );
    expect(summaryConfirmed.status).toBe(200);
    expect(summaryConfirmed.data).toEqual({
      month: null,
      spendingCents: 13500,
      incomeCents: 0,
      transferCount: 2,
    });

    // Unlink transfer
    const unlinked = await jsonRequest(
      app,
      "POST",
      `/api/transactions/${paymentOut.data.id}/unlink-transfer`,
    );
    expect(unlinked.status).toBe(200);
    expect(unlinked.data.transaction).toMatchObject({
      id: paymentOut.data.id,
      kind: "spending",
      kindUserModified: true,
      linkedTransferId: null,
    });
    expect(unlinked.data.counterpart).toMatchObject({
      id: paymentIn.data.id,
      kind: "spending",
      kindUserModified: true,
      linkedTransferId: null,
    });

    // Future detection runs preserve the manual unlink and do NOT re-flag them as candidates
    const detectAfterUnlink = await jsonRequest(
      app,
      "POST",
      "/api/transfers/detect",
    );
    expect(detectAfterUnlink.status).toBe(200);
    expect(detectAfterUnlink.data).toEqual([]);

    // Unlinking again fails with 400; missing id fails with 404
    expect(
      (
        await jsonRequest(
          app,
          "POST",
          `/api/transactions/${paymentOut.data.id}/unlink-transfer`,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(
          app,
          "POST",
          "/api/transactions/missing/unlink-transfer",
        )
      ).status,
    ).toBe(404);
  });

  test("manual kind classification supports income/transfer/spending, unlinks symmetrically, preserves manual edits across detect, and filters summary by month", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 100000,
    });
    const savings = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Savings",
      type: "savings",
      initialBalanceCents: 50000,
    });

    // November spending (should be excluded from Dec summary)
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-11-28", merchant: "Nov Dinner", amountCents: -4000 },
    );
    // December paycheck inflow + groceries outflow + refund
    const paycheck = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-01", merchant: "Acme Payroll", amountCents: 250000 },
    );
    const groceries = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-05", merchant: "Market", amountCents: -10000 },
    );
    // Candidate pair: user will manually lock one as spending
    const candOut = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-10", merchant: "Venmo Out", amountCents: -7500 },
    );
    const candIn = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${savings.data.id}/transactions`,
      { date: "2026-12-10", merchant: "Reimbursement", amountCents: 7500 },
    );

    // 404 on unknown transaction
    expect(
      (
        await jsonRequest(app, "PATCH", "/api/transactions/missing/kind", {
          kind: "income",
        })
      ).status,
    ).toBe(404);

    // Classify paycheck as income
    const incomeRes = await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${paycheck.data.id}/kind`,
      { kind: "income" },
    );
    expect(incomeRes.status).toBe(200);
    expect(incomeRes.data).toMatchObject({
      id: paycheck.data.id,
      kind: "income",
      kindUserModified: true,
    });

    // Lock candidate inflow as income -> clears candidate flag on both and survives detect
    const lockedInRes = await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${candIn.data.id}/kind`,
      { kind: "income" },
    );
    expect(lockedInRes.status).toBe(200);
    expect(lockedInRes.data.transferCandidateId).toBeNull();

    const detectAfterLock = await jsonRequest(app, "POST", "/api/transfers/detect");
    expect(detectAfterLock.status).toBe(200);
    expect(detectAfterLock.data).toEqual([]);

    const checkingAfterLock = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${checking.data.id}/transactions`,
    );
    const outRowAfterLock = checkingAfterLock.data.find(
      (t: any) => t.id === candOut.data.id,
    );
    expect(outRowAfterLock.transferCandidateId).toBeNull();

    // Manually toggle groceries to transfer without linking, then check summary excludes it
    const manualTransfer = await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${groceries.data.id}/kind`,
      { kind: "transfer" },
    );
    expect(manualTransfer.status).toBe(200);
    expect(manualTransfer.data).toMatchObject({
      kind: "transfer",
      kindUserModified: true,
      linkedTransferId: null,
    });

    // Month-filtered summary: Dec has income 250000 + 7500 = 257500, spending 7500 (Venmo Out), transferCount 1
    const decSummary = await jsonRequest(
      app,
      "GET",
      "/api/transactions/summary?month=2026-12",
    );
    expect(decSummary.status).toBe(200);
    expect(decSummary.data).toEqual({
      month: "2026-12",
      spendingCents: 7500,
      incomeCents: 257500,
      transferCount: 1,
    });

    // Invalid month returns 400
    expect(
      (await jsonRequest(app, "GET", "/api/transactions/summary?month=2026-13"))
        .status,
    ).toBe(400);

    // Symmetrically unlinks when changing a linked transfer's kind away from transfer
    const linkOut = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-14", merchant: "Savings Xfer", amountCents: -20000 },
    );
    const linkIn = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${savings.data.id}/transactions`,
      { date: "2026-12-14", merchant: "Savings Xfer In", amountCents: 20000 },
    );
    await jsonRequest(app, "POST", "/api/transfers/confirm", {
      transactionId: linkOut.data.id,
      counterpartId: linkIn.data.id,
    });

    const changedLinked = await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${linkIn.data.id}/kind`,
      { kind: "income" },
    );
    expect(changedLinked.status).toBe(200);
    expect(changedLinked.data).toMatchObject({
      id: linkIn.data.id,
      kind: "income",
      kindUserModified: true,
      linkedTransferId: null,
    });

    const checkingAfterSymUnlink = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${checking.data.id}/transactions`,
    );
    const linkOutAfter = checkingAfterSymUnlink.data.find(
      (t: any) => t.id === linkOut.data.id,
    );
    expect(linkOutAfter).toMatchObject({
      kind: "spending",
      kindUserModified: true,
      linkedTransferId: null,
    });

    // Spending refund (+2000 with kind 'spending') nets cleanly against Dec spending
    await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-15", merchant: "Store Refund", amountCents: 2000 },
    );
    const summaryAfterRefund = await jsonRequest(
      app,
      "GET",
      "/api/transactions/summary?month=2026-12",
    );
    expect(summaryAfterRefund.status).toBe(200);
    // Venmo Out (7500) + unlinked Savings Xfer (20000) - Store Refund (2000) = 25500
    expect(summaryAfterRefund.data.spendingCents).toBe(25500);
  });
});
