import { afterEach, describe, expect, test } from "bun:test";
import { jsonRequest, makeTestApp, type TestApp } from "./helpers/testApp.ts";

describe("Categories, filtering, recategorization, and merchant rules API", () => {
  const apps: TestApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.dispose();
    }
  });

  test("Category CRUD: creates, lists, renames, enforces case-insensitive uniqueness, and archives/unarchives", async () => {
    const t0 = Date.UTC(2026, 11, 17, 10, 0, 0);
    const app = await makeTestApp({ initialTimeMs: t0 });
    apps.push(app);

    const empty = await jsonRequest(app, "GET", "/api/categories");
    expect(empty.status).toBe(200);
    expect(empty.data).toEqual([]);

    const groceries = await jsonRequest(app, "POST", "/api/categories", {
      name: "  Groceries  ",
    });
    expect(groceries.status).toBe(201);
    expect(groceries.data).toMatchObject({
      name: "Groceries",
      archivedAt: null,
      createdAt: new Date(t0).toISOString(),
      updatedAt: new Date(t0).toISOString(),
    });

    // Duplicate name (case-insensitive) fails with 409
    const duplicate = await jsonRequest(app, "POST", "/api/categories", {
      name: "groceries",
    });
    expect(duplicate.status).toBe(409);

    // Blank name fails with 400
    const blank = await jsonRequest(app, "POST", "/api/categories", {
      name: "   ",
    });
    expect(blank.status).toBe(400);

    app.advanceTime(60_000);
    const dining = await jsonRequest(app, "POST", "/api/categories", {
      name: "Dining",
    });
    expect(dining.status).toBe(201);

    // Rename Dining -> Dining Out
    app.advanceTime(60_000);
    const t2 = t0 + 120_000;
    const renamed = await jsonRequest(
      app,
      "PATCH",
      `/api/categories/${dining.data.id}`,
      { name: "  Dining Out  " },
    );
    expect(renamed.status).toBe(200);
    expect(renamed.data).toMatchObject({
      id: dining.data.id,
      name: "Dining Out",
      archivedAt: null,
      updatedAt: new Date(t2).toISOString(),
    });

    // Renaming to existing category name fails with 409
    const renameDup = await jsonRequest(
      app,
      "PATCH",
      `/api/categories/${dining.data.id}`,
      { name: "GROCERIES" },
    );
    expect(renameDup.status).toBe(409);

    // Archive Dining Out
    app.advanceTime(60_000);
    const t3 = t2 + 60_000;
    const archived = await jsonRequest(
      app,
      "PATCH",
      `/api/categories/${dining.data.id}`,
      { archived: true },
    );
    expect(archived.status).toBe(200);
    expect(archived.data).toMatchObject({
      id: dining.data.id,
      name: "Dining Out",
      archivedAt: new Date(t3).toISOString(),
    });

    // Default list hides archived
    const activeList = await jsonRequest(app, "GET", "/api/categories");
    expect(activeList.status).toBe(200);
    expect(activeList.data.map((c: any) => c.name)).toEqual(["Groceries"]);

    // includeArchived=true includes archived
    const allList = await jsonRequest(
      app,
      "GET",
      "/api/categories?includeArchived=true",
    );
    expect(allList.status).toBe(200);
    expect(allList.data.map((c: any) => c.name)).toEqual([
      "Groceries",
      "Dining Out",
    ]);

    // Unarchive
    const unarchived = await jsonRequest(
      app,
      "PATCH",
      `/api/categories/${dining.data.id}`,
      { archived: false },
    );
    expect(unarchived.status).toBe(200);
    expect(unarchived.data.archivedAt).toBeNull();

    // Missing category returns 404
    const missing = await jsonRequest(
      app,
      "PATCH",
      "/api/categories/missing-id",
      { name: "Other" },
    );
    expect(missing.status).toBe(404);
  });

  test("Cross-Account Transaction filtering, manual recategorization, and archived Category preservation", async () => {
    const t0 = Date.UTC(2026, 11, 17, 10, 0, 0);
    const app = await makeTestApp({ initialTimeMs: t0 });
    apps.push(app);

    const checking = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 200000,
    });
    const card = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Sapphire",
      type: "credit_card",
      initialBalanceCents: 0,
    });

    const groceries = await jsonRequest(app, "POST", "/api/categories", {
      name: "Groceries",
    });
    const dining = await jsonRequest(app, "POST", "/api/categories", {
      name: "Dining",
    });
    const utilities = await jsonRequest(app, "POST", "/api/categories", {
      name: "Utilities",
    });

    // Archive Utilities before attempting to assign it
    await jsonRequest(app, "PATCH", `/api/categories/${utilities.data.id}`, {
      archived: true,
    });

    app.advanceTime(1_000);
    const tx1 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-11-28", merchant: "Whole Foods Market", amountCents: -8520 },
    );
    app.advanceTime(1_000);
    const tx2 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${card.data.id}/transactions`,
      { date: "2026-12-05", merchant: "Blue Bottle Coffee", amountCents: -650 },
    );
    app.advanceTime(1_000);
    const tx3 = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${checking.data.id}/transactions`,
      { date: "2026-12-12", merchant: "Trader Joe's", amountCents: -5400 },
    );

    // Manually recategorize tx1 -> Groceries, tx2 -> Dining
    const recat1 = await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${tx1.data.id}/category`,
      { categoryId: groceries.data.id },
    );
    expect(recat1.status).toBe(200);
    expect(recat1.data).toMatchObject({
      id: tx1.data.id,
      categoryId: groceries.data.id,
      categoryUserModified: true,
    });

    const recat2 = await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${tx2.data.id}/category`,
      { categoryId: dining.data.id },
    );
    expect(recat2.status).toBe(200);

    // Reject assigning an archived Category
    const recatArchived = await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${tx3.data.id}/category`,
      { categoryId: utilities.data.id },
    );
    expect(recatArchived.status).toBe(400);

    // Reject missing Category (404) or missing Transaction (404)
    expect(
      (
        await jsonRequest(
          app,
          "PATCH",
          `/api/transactions/${tx3.data.id}/category`,
          { categoryId: "missing-cat" },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await jsonRequest(
          app,
          "PATCH",
          "/api/transactions/missing-tx/category",
          { categoryId: groceries.data.id },
        )
      ).status,
    ).toBe(404);

    // List all across Accounts (newest first)
    const allTx = await jsonRequest(app, "GET", "/api/transactions");
    expect(allTx.status).toBe(200);
    expect(allTx.data.map((t: any) => t.id)).toEqual([
      tx3.data.id,
      tx2.data.id,
      tx1.data.id,
    ]);

    // Filter by month
    const decTx = await jsonRequest(app, "GET", "/api/transactions?month=2026-12");
    expect(decTx.status).toBe(200);
    expect(decTx.data.map((t: any) => t.id)).toEqual([tx3.data.id, tx2.data.id]);

    // Filter by accountId
    const cardTx = await jsonRequest(
      app,
      "GET",
      `/api/transactions?accountId=${card.data.id}`,
    );
    expect(cardTx.status).toBe(200);
    expect(cardTx.data.map((t: any) => t.id)).toEqual([tx2.data.id]);

    // Filter by categoryId
    const grocTx = await jsonRequest(
      app,
      "GET",
      `/api/transactions?categoryId=${groceries.data.id}`,
    );
    expect(grocTx.status).toBe(200);
    expect(grocTx.data.map((t: any) => t.id)).toEqual([tx1.data.id]);

    // Filter by uncategorized=true
    const uncatTx = await jsonRequest(
      app,
      "GET",
      "/api/transactions?uncategorized=true",
    );
    expect(uncatTx.status).toBe(200);
    expect(uncatTx.data.map((t: any) => t.id)).toEqual([tx3.data.id]);

    // Filter by case-insensitive merchant search
    const searchTx = await jsonRequest(
      app,
      "GET",
      "/api/transactions?search=coffee",
    );
    expect(searchTx.status).toBe(200);
    expect(searchTx.data.map((t: any) => t.id)).toEqual([tx2.data.id]);

    // Archiving Dining keeps historical tx2's categoryId intact
    await jsonRequest(app, "PATCH", `/api/categories/${dining.data.id}`, {
      archived: true,
    });
    const afterArchive = await jsonRequest(
      app,
      "GET",
      `/api/transactions?categoryId=${dining.data.id}`,
    );
    expect(afterArchive.status).toBe(200);
    expect(afterArchive.data.map((t: any) => t.id)).toEqual([tx2.data.id]);
    expect(afterArchive.data[0].categoryId).toBe(dining.data.id);

    // Clearing Category back to null still keeps categoryUserModified = true
    const cleared = await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${tx1.data.id}/category`,
      { categoryId: null },
    );
    expect(cleared.status).toBe(200);
    expect(cleared.data).toMatchObject({
      id: tx1.data.id,
      categoryId: null,
      categoryUserModified: true,
    });
  });

  test("Merchant rules CRUD, priority reorder, auto-categorization, and manual-override preservation", async () => {
    const t0 = Date.UTC(2026, 11, 17, 12, 0, 0);
    const app = await makeTestApp({ initialTimeMs: t0 });
    apps.push(app);

    const acc = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Checking",
      type: "checking",
      initialBalanceCents: 100000,
    });
    const groceries = await jsonRequest(app, "POST", "/api/categories", {
      name: "Groceries",
    });
    const coffee = await jsonRequest(app, "POST", "/api/categories", {
      name: "Coffee",
    });
    const shopping = await jsonRequest(app, "POST", "/api/categories", {
      name: "Shopping",
    });
    const archivedCat = await jsonRequest(app, "POST", "/api/categories", {
      name: "Old Bucket",
    });
    await jsonRequest(app, "PATCH", `/api/categories/${archivedCat.data.id}`, {
      archived: true,
    });

    // Validation errors on rule creation
    expect(
      (
        await jsonRequest(app, "POST", "/api/rules", {
          pattern: "   ",
          categoryId: groceries.data.id,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(app, "POST", "/api/rules", {
          pattern: "market",
          categoryId: "missing",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await jsonRequest(app, "POST", "/api/rules", {
          pattern: "old",
          categoryId: archivedCat.data.id,
        })
      ).status,
    ).toBe(400);

    // Create two overlapping rules: "Market" -> Groceries (priority 0), "Coffee" -> Coffee (priority 1)
    const rMarket = await jsonRequest(app, "POST", "/api/rules", {
      pattern: "  market  ",
      categoryId: groceries.data.id,
    });
    expect(rMarket.status).toBe(201);
    expect(rMarket.data).toMatchObject({
      pattern: "market",
      categoryId: groceries.data.id,
      priority: 0,
    });

    const rCoffeeMarket = await jsonRequest(app, "POST", "/api/rules", {
      pattern: "coffee",
      categoryId: coffee.data.id,
    });
    expect(rCoffeeMarket.status).toBe(201);
    expect(rCoffeeMarket.data.priority).toBe(1);

    // Incoming Transaction "Blue Bottle Coffee Market" matches "market" first (priority 0)
    const txOverlap = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${acc.data.id}/transactions`,
      {
        date: "2026-12-17",
        merchant: "BLUE BOTTLE COFFEE MARKET",
        amountCents: -950,
      },
    );
    expect(txOverlap.status).toBe(201);
    expect(txOverlap.data).toMatchObject({
      categoryId: groceries.data.id,
      categoryUserModified: false,
    });

    // Unmatched Transaction stays uncategorized
    const txManual = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${acc.data.id}/transactions`,
      {
        date: "2026-12-17",
        merchant: "Corner Hardware",
        amountCents: -2500,
      },
    );
    expect(txManual.data.categoryId).toBeNull();
    expect(txManual.data.categoryUserModified).toBe(false);

    // User manually categorizes txOverlap -> Shopping (sets override marker)
    await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${txOverlap.data.id}/category`,
      { categoryId: shopping.data.id },
    );

    // Create a second unmatched Transaction that will later match a new rule
    const txAutoLater = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${acc.data.id}/transactions`,
      {
        date: "2026-12-17",
        merchant: "Trader Joe's #104",
        amountCents: -4200,
      },
    );
    expect(txAutoLater.data.categoryId).toBeNull();

    // User manually clears txManual -> null (override marker set!)
    await jsonRequest(
      app,
      "PATCH",
      `/api/transactions/${txManual.data.id}/category`,
      { categoryId: null },
    );

    // Reorder rules: Coffee first, then market. Reject bad reorder payloads.
    expect(
      (
        await jsonRequest(app, "PUT", "/api/rules/reorder", {
          ruleIds: [rCoffeeMarket.data.id],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await jsonRequest(app, "PUT", "/api/rules/reorder", {
          ruleIds: [rCoffeeMarket.data.id, rCoffeeMarket.data.id],
        })
      ).status,
    ).toBe(400);

    const reordered = await jsonRequest(app, "PUT", "/api/rules/reorder", {
      ruleIds: [rCoffeeMarket.data.id, rMarket.data.id],
    });
    expect(reordered.status).toBe(200);
    expect(reordered.data.map((r: any) => [r.id, r.priority])).toEqual([
      [rCoffeeMarket.data.id, 0],
      [rMarket.data.id, 1],
    ]);

    // Add rules for Trader Joe's and Hardware
    const rTj = await jsonRequest(app, "POST", "/api/rules", {
      pattern: "trader joe",
      categoryId: groceries.data.id,
    });
    await jsonRequest(app, "POST", "/api/rules", {
      pattern: "hardware",
      categoryId: shopping.data.id,
    });

    // Edit rTj pattern
    const editedRule = await jsonRequest(
      app,
      "PATCH",
      `/api/rules/${rTj.data.id}`,
      { pattern: "trader joe's" },
    );
    expect(editedRule.status).toBe(200);
    expect(editedRule.data.pattern).toBe("trader joe's");

    // Apply rules: updates txAutoLater -> Groceries, leaves txOverlap (Shopping) & txManual (null) untouched!
    const applied = await jsonRequest(app, "POST", "/api/rules/apply");
    expect(applied.status).toBe(200);
    expect(applied.data).toEqual({ updatedCount: 1 });

    const allAfterApply = await jsonRequest(app, "GET", "/api/transactions");
    const byId = new Map(allAfterApply.data.map((t: any) => [t.id, t]));
    expect(byId.get(txAutoLater.data.id)).toMatchObject({
      categoryId: groceries.data.id,
      categoryUserModified: false,
    });
    expect(byId.get(txOverlap.data.id)).toMatchObject({
      categoryId: shopping.data.id,
      categoryUserModified: true,
    });
    expect(byId.get(txManual.data.id)).toMatchObject({
      categoryId: null,
      categoryUserModified: true,
    });

    // Archiving Coffee category skips rCoffeeMarket when matching incoming Transactions
    await jsonRequest(app, "PATCH", `/api/categories/${coffee.data.id}`, {
      archived: true,
    });
    const txAfterArchive = await jsonRequest(
      app,
      "POST",
      `/api/accounts/${acc.data.id}/transactions`,
      {
        date: "2026-12-17",
        merchant: "Blue Bottle Coffee Market",
        amountCents: -700,
      },
    );
    expect(txAfterArchive.data.categoryId).toBe(groceries.data.id);

    // Delete rule
    const deleted = await jsonRequest(
      app,
      "DELETE",
      `/api/rules/${rMarket.data.id}`,
    );
    expect(deleted.status).toBe(204);
    expect(
      (await jsonRequest(app, "DELETE", "/api/rules/missing-rule")).status,
    ).toBe(404);
  });
});
