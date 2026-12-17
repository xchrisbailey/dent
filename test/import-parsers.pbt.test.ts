import { describe, expect, test } from "bun:test";
import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/bun";
import { Effect, Layer } from "effect";
import { makeDatabaseLayer } from "../src/db/layer.ts";
import { runMigrations } from "../src/db/migrations.ts";
import {
  computeImportFingerprint,
  normalizeMerchant,
  parseCsvRaw,
  parseCsvTransactions,
  parseOfxTransactions,
  suggestCsvMapping,
} from "../src/domain/importParsers.ts";
import { formatCentsForInput } from "../src/domain/money.ts";
import { AccountService } from "../src/services/AccountService.ts";
import { CategoryService } from "../src/services/CategoryService.ts";
import { ImportService } from "../src/services/ImportService.ts";
import { RuleService } from "../src/services/RuleService.ts";
import { TransactionService } from "../src/services/TransactionService.ts";

function serializeCsvCell(cell: string): string {
  if (
    cell.includes(",") ||
    cell.includes('"') ||
    cell.includes("\n") ||
    cell.includes("\r")
  ) {
    return `"${cell.replaceAll('"', '""')}"`;
  }
  return cell;
}

function serializeCsvRows(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  lineEnding = "\n",
): string {
  return rows
    .map((row) => row.map(serializeCsvCell).join(","))
    .join(lineEnding);
}

describe("importParsers property-based & unit tests", () => {
  const cellGen = gen.stringOf(
    gen.constantFrom(
      "a",
      "b",
      "1",
      "2",
      " ",
      ",",
      '"',
      "\n",
      "$",
      "-",
      ".",
      "/",
    ),
    { minLength: 0, maxLength: 12 },
  );

  propTest(
    "parseCsvRaw round-trips arbitrary RFC-4180 rows with commas, quotes, and embedded newlines",
    property(
      gen.int({ min: 1, max: 5 }),
      gen.int({ min: 1, max: 6 }),
      gen.constantFrom("\n", "\r\n"),
      gen.array(cellGen, { minLength: 1, maxLength: 30 }),
      (cols, rowCount, lineEnding, flatCells, cx) => {
        const rows: string[][] = [];
        for (let r = 0; r < rowCount; r++) {
          const row: string[] = [];
          for (let c = 0; c < cols; c++) {
            const raw = flatCells[(r * cols + c) % flatCells.length] ?? "";
            // Avoid generating a 1-column row that is purely empty since blank lines are skipped
            row.push(cols === 1 && raw === "" ? "x" : raw);
          }
          rows.push(row);
        }
        cx.collect(lineEnding === "\r\n" ? "crlf" : "lf");
        const csv = serializeCsvRows(rows, lineEnding);
        expect(parseCsvRaw(csv)).toEqual(rows);
      },
    ),
  );

  propTest(
    "parseCsvTransactions and parseOfxTransactions never throw on arbitrary strings",
    property(gen.string({ maxLength: 200 }), (raw) => {
      const csvRes = parseCsvTransactions(raw, {
        dateColumn: "Date",
        merchantColumn: "Merchant",
        amountColumn: "Amount",
      });
      expect(Array.isArray(csvRes.transactions)).toBe(true);
      expect(Array.isArray(csvRes.errors)).toBe(true);

      const ofxRes = parseOfxTransactions(raw);
      expect(Array.isArray(ofxRes.transactions)).toBe(true);
      expect(Array.isArray(ofxRes.errors)).toBe(true);
    }),
  );

  test("normalizeMerchant collapses whitespace and lowercases", () => {
    expect(normalizeMerchant("  TRADER   JOE'S #123  ")).toBe(
      "trader joe's #123",
    );
  });

  test("computeImportFingerprint is deterministic and account-scoped", async () => {
    const a = await computeImportFingerprint(
      "acc-1",
      "2026-12-15",
      -4250,
      "Trader Joe's",
    );
    const b = await computeImportFingerprint(
      "acc-1",
      "2026-12-15",
      -4250,
      "  TRADER   JOE'S ",
    );
    const c = await computeImportFingerprint(
      "acc-2",
      "2026-12-15",
      -4250,
      "Trader Joe's",
    );
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a.length).toBe(64);
  });

  test("suggestCsvMapping detects common bank header names", () => {
    expect(
      suggestCsvMapping(["Transaction Date", "Description", "Amount", "FITID"]),
    ).toEqual({
      dateColumn: "Transaction Date",
      merchantColumn: "Description",
      amountColumn: "Amount",
      idColumn: "FITID",
      invertSign: false,
    });
    expect(
      suggestCsvMapping(["Posted Date", "Payee", "Debit", "Credit"]),
    ).toEqual({
      dateColumn: "Posted Date",
      merchantColumn: "Payee",
      debitColumn: "Debit",
      creditColumn: "Credit",
      invertSign: false,
    });
  });

  const dateTupleGen = gen
    .tuple(
      gen.int({ min: 2024, max: 2026 }),
      gen.int({ min: 1, max: 12 }),
      gen.int({ min: 1, max: 28 }),
    )
    .map(([y, m, d]) => ({
      iso: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      us: `${m}/${d}/${y}`,
      slashIso: `${y}/${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")}`,
      ofx: `${y}${String(m).padStart(2, "0")}${String(d).padStart(2, "0")}`,
    }));

  const merchantGen = gen
    .constantFrom(
      "Trader Joe's",
      "Blue Bottle Coffee",
      "Acme Corp",
      "Whole Foods",
      "City Water",
      "Rent Payment",
    )
    .map((m) => m);

  const txInputGen = gen.record({
    date: dateTupleGen,
    merchant: merchantGen,
    amountCents: gen.int({ min: -50_000, max: 50_000 }),
    fitid: gen.stringOf(gen.constantFrom("a", "b", "c", "1", "2", "3"), {
      minLength: 2,
      maxLength: 6,
    }),
  });

  propTest(
    "parseCsvTransactions round-trips date formats, currency formatting, invertSign, and split Debit/Credit",
    property(
      gen.array(txInputGen, { minLength: 1, maxLength: 6 }),
      gen.constantFrom("iso", "us", "slashIso"),
      gen.bool(),
      gen.bool(),
      (items, dateFmt, invertSign, useSplitColumns, cx) => {
        cx.collect(useSplitColumns ? "split-debit-credit" : invertSign ? "signed-inverted" : "signed");
        if (useSplitColumns) {
          const rows = [
            ["Date", "Merchant", "Debit", "Credit"],
            ...items.map((it) => {
              const dStr = it.date[dateFmt];
              const absFormatted = formatCentsForInput(Math.abs(it.amountCents));
              return it.amountCents < 0
                ? [dStr, it.merchant, `$${absFormatted}`, ""]
                : [dStr, it.merchant, "", `$${absFormatted}`];
            }),
          ];
          const res = parseCsvTransactions(serializeCsvRows(rows), {
            dateColumn: "Date",
            merchantColumn: "Merchant",
            debitColumn: "Debit",
            creditColumn: "Credit",
          });
          expect(res.errors).toEqual([]);
          expect(res.transactions.length).toBe(items.length);
          for (let i = 0; i < items.length; i++) {
            expect(res.transactions[i]!.date).toBe(items[i]!.date.iso);
            expect(res.transactions[i]!.merchant).toBe(items[i]!.merchant);
            expect(res.transactions[i]!.amountCents).toBe(items[i]!.amountCents);
          }
        } else {
          const rows = [
            ["Date", "Merchant", "Amount"],
            ...items.map((it) => {
              const effective = invertSign ? -it.amountCents : it.amountCents;
              const formatted =
                effective < 0
                  ? `($${formatCentsForInput(Math.abs(effective))})`
                  : `$${formatCentsForInput(effective)}`;
              return [it.date[dateFmt], it.merchant, formatted];
            }),
          ];
          const res = parseCsvTransactions(serializeCsvRows(rows), {
            dateColumn: "Date",
            merchantColumn: "Merchant",
            amountColumn: "Amount",
            invertSign,
          });
          expect(res.errors).toEqual([]);
          expect(res.transactions.length).toBe(items.length);
          for (let i = 0; i < items.length; i++) {
            expect(res.transactions[i]!.date).toBe(items[i]!.date.iso);
            expect(res.transactions[i]!.merchant).toBe(items[i]!.merchant);
            expect(res.transactions[i]!.amountCents).toBe(items[i]!.amountCents);
          }
        }
      },
    ),
  );

  propTest(
    "parseOfxTransactions round-trips both OFX 1.x SGML and OFX 2.x XML",
    property(
      gen.array(txInputGen, { minLength: 1, maxLength: 6 }),
      gen.bool(),
      (items, isXml, cx) => {
        cx.collect(isXml ? "ofx-2-xml" : "ofx-1-sgml");
        const body = items
          .map((it) => {
            const amt = formatCentsForInput(it.amountCents);
            if (isXml) {
              return `<STMTTRN><TRNTYPE>${it.amountCents < 0 ? "DEBIT" : "CREDIT"}</TRNTYPE><DTPOSTED>${it.date.ofx}</DTPOSTED><TRNAMT>${amt}</TRNAMT><FITID>${it.fitid}</FITID><NAME>${it.merchant} &amp; Co</NAME></STMTTRN>`;
            }
            return [
              "<STMTTRN>",
              `<TRNTYPE>${it.amountCents < 0 ? "DEBIT" : "CREDIT"}`,
              `<DTPOSTED>${it.date.ofx}120000[-5:EST]`,
              `<TRNAMT>${amt}`,
              `<FITID>${it.fitid}`,
              `<NAME>${it.merchant}`,
              "</STMTTRN>",
            ].join("\n");
          })
          .join("\n");

        const content = isXml
          ? `<?xml version="1.0" encoding="UTF-8"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>${body}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`
          : `OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\n\n<OFX>\n<BANKMSGSRSV1>\n<STMTTRNRS>\n<STMTRS>\n<BANKTRANLIST>\n${body}\n</BANKTRANLIST>\n</STMTRS>\n</STMTTRNRS>\n</BANKMSGSRSV1>\n</OFX>`;

        const res = parseOfxTransactions(content);
        expect(res.errors).toEqual([]);
        expect(res.transactions.length).toBe(items.length);
        for (let i = 0; i < items.length; i++) {
          expect(res.transactions[i]!.date).toBe(items[i]!.date.iso);
          expect(res.transactions[i]!.amountCents).toBe(items[i]!.amountCents);
          expect(res.transactions[i]!.providerTxId).toBe(items[i]!.fitid);
          expect(res.transactions[i]!.merchant).toBe(
            isXml ? `${items[i]!.merchant} & Co` : items[i]!.merchant,
          );
        }
      },
    ),
  );

  propTest(
    "re-importing identical, shuffled, or overlapping CSV/OFX slices is idempotent in SQLite",
    { maxRuns: 30 },
    property(
      gen.array(txInputGen, { minLength: 1, maxLength: 6 }),
      gen.bool(),
      gen.int({ min: 0, max: 5 }),
      async (rawItems, isOfx, sliceStart, cx) => {
        // Ensure distinct FITIDs when testing OFX or distinct rows when testing CSV
        const items = rawItems.map((it, idx) => ({
          ...it,
          fitid: `fit-${idx}-${it.fitid}`,
        }));
        cx.collect(isOfx ? "idempotent-ofx" : "idempotent-csv");

        const dbLayer = makeDatabaseLayer(":memory:");
        const migrationsLayer = Layer.effectDiscard(runMigrations).pipe(
          Layer.provide(dbLayer),
        );
        const categoryLayer = CategoryService.layer;
        const ruleLayer = RuleService.layer.pipe(
          Layer.provideMerge(categoryLayer),
        );
        const servicesLayer = Layer.mergeAll(
          AccountService.layer,
          TransactionService.layer.pipe(Layer.provideMerge(ruleLayer)),
          ImportService.layer.pipe(Layer.provideMerge(ruleLayer)),
        ).pipe(
          Layer.provideMerge(migrationsLayer),
          Layer.provideMerge(dbLayer),
        );

        const toCsv = (subset: typeof items) =>
          serializeCsvRows([
            ["Date", "Merchant", "Amount"],
            ...subset.map((it) => [
              it.date.iso,
              it.merchant,
              formatCentsForInput(it.amountCents),
            ]),
          ]);

        const toOfx = (subset: typeof items) =>
          `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>${subset
            .map(
              (it) =>
                `<STMTTRN><DTPOSTED>${it.date.ofx}<TRNAMT>${formatCentsForInput(it.amountCents)}<FITID>${it.fitid}<NAME>${it.merchant}</STMTTRN>`,
            )
            .join("\n")}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

        const csvMapping = {
          dateColumn: "Date",
          merchantColumn: "Merchant",
          amountColumn: "Amount",
        };

        await Effect.runPromise(
          Effect.gen(function* () {
            const accounts = yield* AccountService;
            const imports = yield* ImportService;
            const txs = yield* TransactionService;

            const account = yield* accounts.create({
              name: "Checking",
              type: "checking",
              initialBalanceCents: 100_000,
            });

            const firstRes = isOfx
              ? yield* imports.importOfx(account.id, { content: toOfx(items) })
              : yield* imports.importCsv(account.id, {
                  content: toCsv(items),
                  mapping: csvMapping,
                });

            const afterFirstAcc = yield* accounts.get(account.id);
            const afterFirstTxs = yield* txs.listByAccount(account.id);

            // Re-import overlapping reversed slice
            const clampedStart = Math.min(sliceStart, items.length - 1);
            const overlapping = items.slice(clampedStart).reverse();
            const secondRes = isOfx
              ? yield* imports.importOfx(account.id, {
                  content: toOfx(overlapping),
                })
              : yield* imports.importCsv(account.id, {
                  content: toCsv(overlapping),
                  mapping: csvMapping,
                });

            expect(secondRes.addedCount).toBe(0);
            expect(secondRes.skippedCount).toBe(overlapping.length);
            expect(secondRes.errorCount).toBe(0);
            expect(firstRes.errorCount).toBe(0);

            const afterSecondAcc = yield* accounts.get(account.id);
            const afterSecondTxs = yield* txs.listByAccount(account.id);
            expect(afterSecondAcc.balanceCents).toBe(
              afterFirstAcc.balanceCents,
            );
            expect(afterSecondTxs).toEqual(afterFirstTxs);
          }).pipe(Effect.provide(servicesLayer)),
        );
      },
    ),
  );
});
