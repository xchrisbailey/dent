import { afterEach, describe, expect, test } from "bun:test";
import { jsonRequest, makeTestApp, type TestApp } from "./helpers/testApp.ts";

describe("CSV and OFX import API", () => {
  const apps: TestApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.dispose();
    }
  });

  test("POST /api/accounts/:accountId/import/csv imports valid rows, deduplicates overlapping re-imports, and updates Account balance atomically", async () => {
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

    const csv1 = [
      "Date,Description,Amount",
      "12/14/2026,Trader Joe's,-$42.50",
      "12/15/2026,Acme Payroll,\"$2,500.00\"",
      "bad-date,Broken Row,-10.00",
      "12/15/2026,  TRADER   JOE'S ,($42.50)", // duplicate within same file? Wait: different date! 12/14 vs 12/15!
    ].join("\n");

    const res1 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/import/csv`,
      {
        content: csv1,
        mapping: {
          dateColumn: "Date",
          merchantColumn: "Description",
          amountColumn: "Amount",
        },
      },
    );
    expect(res1.status).toBe(200);
    expect(res1.data.accountId).toBe(checking.data.id);
    expect(res1.data.format).toBe("csv");
    expect(res1.data.addedCount).toBe(3);
    expect(res1.data.skippedCount).toBe(0);
    expect(res1.data.errorCount).toBe(1);
    expect(res1.data.errors).toEqual([
      { rowNumber: 4, message: 'Invalid date "bad-date"' },
    ]);
    expect(res1.data.addedTransactions.length).toBe(3);

    const accountAfter1 = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${checking.data.id}`,
    );
    // 100000 - 4250 + 250000 - 4250 = 341500
    expect(accountAfter1.data.balanceCents).toBe(341500);

    // Re-import overlapping slice with one duplicate and one new row
    const csv2 = [
      "Date,Description,Amount",
      "2026-12-14,  TRADER   JOE'S ,-$42.50",
      "2026-12-16,Coffee Shop,-5.75",
    ].join("\n");

    const res2 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/import/csv`,
      {
        content: csv2,
        mapping: {
          dateColumn: "Date",
          merchantColumn: "Description",
          amountColumn: "Amount",
        },
      },
    );
    expect(res2.status).toBe(200);
    expect(res2.data.addedCount).toBe(1);
    expect(res2.data.skippedCount).toBe(1);
    expect(res2.data.errorCount).toBe(0);

    const accountAfter2 = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${checking.data.id}`,
    );
    expect(accountAfter2.data.balanceCents).toBe(340925);
  });

  test("handles duplicate rows within the same CSV, split Debit/Credit, invertSign, and idColumn dedup", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const card = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Rewards Card",
      type: "credit_card",
      initialBalanceCents: 0,
    });
    expect(card.status).toBe(201);

    // Same-file duplicate without ID + invertSign
    const csvCard = [
      "Date,Merchant,Amount",
      "2026-12-10,Coffee House,5.50",
      "2026-12-10,Coffee House,5.50",
      "2026-12-11,Refund,-10.00",
    ].join("\n");

    const resCard = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/import/csv`,
      {
        content: csvCard,
        mapping: {
          dateColumn: "Date",
          merchantColumn: "Merchant",
          amountColumn: "Amount",
          invertSign: true,
        },
      },
    );
    expect(resCard.status).toBe(200);
    expect(resCard.data.addedCount).toBe(2);
    expect(resCard.data.skippedCount).toBe(1);
    expect(resCard.data.addedTransactions.map((t: any) => t.amountCents)).toEqual([
      1000,
      -550,
    ]);

    // Split Debit/Credit with ID column allowing two same-day identical Transactions with distinct IDs
    const csvSplit = [
      "Posted Date,Payee,Debit,Credit,Tx ID",
      "12/12/2026,Subway,12.00,,tx-a",
      "12/12/2026,Subway,12.00,,tx-b",
      "12/12/2026,Subway,12.00,,tx-a",
      "12/13/2026,Credit Back,,5.00,tx-c",
    ].join("\n");

    const resSplit = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/import/csv`,
      {
        content: csvSplit,
        mapping: {
          dateColumn: "Posted Date",
          merchantColumn: "Payee",
          debitColumn: "Debit",
          creditColumn: "Credit",
          idColumn: "Tx ID",
        },
      },
    );
    expect(resSplit.status).toBe(200);
    expect(resSplit.data.addedCount).toBe(3);
    expect(resSplit.data.skippedCount).toBe(1);
    expect(resSplit.data.errorCount).toBe(0);
  });

  test("POST /api/accounts/:accountId/import/ofx parses OFX 1.x SGML and 2.x XML, deduplicates by FITID, and reports row errors", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 50000,
    });

    const ofxSgml = [
      "OFXHEADER:100",
      "DATA:OFXSGML",
      "VERSION:102",
      "",
      "<OFX>",
      "<BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>",
      "<STMTTRN>",
      "<TRNTYPE>DEBIT",
      "<DTPOSTED>20261214120000[-5:EST]",
      "<TRNAMT>-5.00",
      "<FITID>FIT-1",
      "<NAME>Starbucks",
      "</STMTTRN>",
      "<STMTTRN>",
      "<TRNTYPE>DEBIT",
      "<DTPOSTED>20261214120500[-5:EST]",
      "<TRNAMT>-5.00",
      "<FITID>FIT-2",
      "<NAME>Starbucks",
      "</STMTTRN>",
      "<STMTTRN>",
      "<TRNTYPE>DEBIT",
      "<DTPOSTED>bad-date",
      "<TRNAMT>-9.00",
      "<FITID>FIT-BAD",
      "<NAME>Broken",
      "</STMTTRN>",
      "</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1>",
      "</OFX>",
    ].join("\n");

    const res1 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/import/ofx`,
      { content: ofxSgml },
    );
    expect(res1.status).toBe(200);
    expect(res1.data.format).toBe("ofx");
    expect(res1.data.addedCount).toBe(2);
    expect(res1.data.skippedCount).toBe(0);
    expect(res1.data.errorCount).toBe(1);
    expect(res1.data.errors).toEqual([
      { rowNumber: 3, message: 'Invalid DTPOSTED "bad-date"' },
    ]);

    // OFX 2.x XML overlapping FIT-2 and adding FIT-3
    const ofxXml = `<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>DEBIT</TRNTYPE>
            <DTPOSTED>20261214</DTPOSTED>
            <TRNAMT>-5.00</TRNAMT>
            <FITID>FIT-2</FITID>
            <NAME>Starbucks Modified Name</NAME>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>CREDIT</TRNTYPE>
            <DTPOSTED>20261215</DTPOSTED>
            <TRNAMT>25.0000</TRNAMT>
            <FITID>FIT-3</FITID>
            <NAME>Straße Café</NAME>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>CREDIT</TRNTYPE>
            <DTPOSTED>20261216</DTPOSTED>
            <TRNAMT>10.00</TRNAMT>
            <FITID>FIT-4</FITID>
            <MEMO>Refund &amp; Credit &amp;lt;tag&amp;gt;</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>`;

    const res2 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/import/ofx`,
      { content: ofxXml },
    );
    expect(res2.status).toBe(200);
    expect(res2.data.addedCount).toBe(2);
    expect(res2.data.skippedCount).toBe(1);
    expect(res2.data.errorCount).toBe(0);
    expect(res2.data.addedTransactions.map((t: any) => t.merchant)).toEqual([
      "Refund & Credit &lt;tag&gt;",
      "Straße Café",
    ]);

    const accAfter = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${checking.data.id}`,
    );
    // 50000 - 500 - 500 + 2500 + 1000 = 52500
    expect(accAfter.data.balanceCents).toBe(52500);
  });

  test("preserves manual Category & Transfer edits on re-import, applies merchant rules, and detects Transfer candidates", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 200000,
    });
    const savings = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Savings",
      type: "savings",
      initialBalanceCents: 50000,
    });

    const groceries = await jsonRequest(app, "POST", "/api/categories", {
      name: "Groceries",
    });
    const dining = await jsonRequest(app, "POST", "/api/categories", {
      name: "Dining",
    });
    await jsonRequest(app, "POST", "/api/rules", {
      pattern: "trader joe",
      categoryId: groceries.data.id,
    });

    // Import into Checking: one grocery tx + one outflow that matches a Savings inflow
    const checkingOfx = `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
      <STMTTRN><DTPOSTED>20261215<TRNAMT>-80.00<FITID>CHK-1<NAME>Trader Joe's</STMTTRN>
      <STMTTRN><DTPOSTED>20261216<TRNAMT>-500.00<FITID>CHK-2<NAME>Transfer to Savings</STMTTRN>
    </BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

    const chkRes = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/import/ofx`,
      { content: checkingOfx },
    );
    expect(chkRes.status).toBe(200);
    const groceryTx = chkRes.data.addedTransactions.find(
      (t: any) => t.merchant === "Trader Joe's",
    );
    expect(groceryTx.categoryId).toBe(groceries.data.id);

    // Manually recategorize Trader Joe's to Dining
    const recat = await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${groceryTx.id}/category`,
      { categoryId: dining.data.id },
    );
    expect(recat.status).toBe(200);

    // Import matching transfer leg into Savings via CSV
    const savingsCsv = [
      "Date,Description,Amount",
      "2026-12-17,Transfer from Checking,500.00",
    ].join("\n");
    const savRes = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${savings.data.id}/import/csv`,
      {
        content: savingsCsv,
        mapping: {
          dateColumn: "Date",
          merchantColumn: "Description",
          amountColumn: "Amount",
        },
      },
    );
    expect(savRes.status).toBe(200);
    expect(savRes.data.addedTransactions[0].transferCandidateId).not.toBeNull();

    // Confirm Transfer
    const candidates = await jsonRequest(app, "GET", "/api/transfers/candidates");
    expect(candidates.data.length).toBe(1);
    const confirm = await jsonRequest(app, "POST", "/api/transfers/confirm", {
      transactionId: candidates.data[0].transaction.id,
      counterpartId: candidates.data[0].counterpart.id,
    });
    expect(confirm.status).toBe(200);

    // Re-import Checking OFX -> manual Category (Dining) and linked Transfer MUST be preserved
    const chkReimport = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/import/ofx`,
      { content: checkingOfx },
    );
    expect(chkReimport.status).toBe(200);
    expect(chkReimport.data.addedCount).toBe(0);
    expect(chkReimport.data.skippedCount).toBe(2);

    const txsAfter = await jsonRequest(
      app,
      "GET",
      `/api/accounts/${checking.data.id}/transactions`,
    );
    const groceryAfter = txsAfter.data.find((t: any) => t.id === groceryTx.id);
    const transferAfter = txsAfter.data.find(
      (t: any) => t.merchant === "Transfer to Savings",
    );
    expect(groceryAfter.categoryId).toBe(dining.data.id);
    expect(groceryAfter.categoryUserModified).toBe(true);
    expect(transferAfter.kind).toBe("transfer");
    expect(transferAfter.linkedTransferId).not.toBeNull();
  });

  test("returns 404 for unknown Account and 400 for empty content or invalid CSV mapping", async () => {
    const app = await makeTestApp({
      initialTimeMs: Date.UTC(2026, 11, 17, 10, 0, 0),
    });
    apps.push(app);

    const missingAcc = await jsonRequest(
      app,
      "POST",
      "/api/accounts/does-not-exist/import/ofx",
      { content: "<OFX></OFX>" },
    );
    expect(missingAcc.status).toBe(404);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 0,
    });

    const emptyCsv = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/import/csv`,
      {
        content: "   ",
        mapping: {
          dateColumn: "Date",
          merchantColumn: "Merchant",
          amountColumn: "Amount",
        },
      },
    );
    expect(emptyCsv.status).toBe(400);

    const badMapping = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/import/csv`,
      {
        content: "Date,Merchant,Amount\n2026-12-15,Coffee,-5.00",
        mapping: {
          dateColumn: "Date",
          merchantColumn: "Merchant",
        },
      },
    );
    expect(badMapping.status).toBe(400);
  });
});
