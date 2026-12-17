import { parseUsdToCents } from "./money.ts";
import type { CsvColumnMapping, ImportRowError } from "./schemas.ts";

export interface ParsedImportTransaction {
  readonly rowNumber: number;
  readonly date: string;
  readonly merchant: string;
  readonly amountCents: number;
  readonly providerTxId: string | null;
}

export interface ParsedImportBatch {
  readonly transactions: ReadonlyArray<ParsedImportTransaction>;
  readonly errors: ReadonlyArray<ImportRowError>;
}

const ISO_DATE_FLEX_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const US_DATE_FLEX_RE = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/;
const OFX_DATE_PREFIX_RE = /^(\d{4})(\d{2})(\d{2})/;

/** Collapses whitespace and lowercases a merchant string for stable fingerprinting. */
export function normalizeMerchant(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

function cleanMerchant(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/** Computes a deterministic SHA-256 hex fingerprint scoped to an Account. */
export async function computeImportFingerprint(
  accountId: string,
  date: string,
  amountCents: number,
  merchant: string,
): Promise<string> {
  const payload = JSON.stringify([
    accountId,
    date,
    amountCents,
    normalizeMerchant(merchant),
  ]);
  const bytes = new TextEncoder().encode(payload);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function formatValidatedDate(
  year: number,
  month: number,
  day: number,
): string | null {
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Parses YYYY-MM-DD, YYYY/MM/DD, MM/DD/YYYY, or MM-DD-YYYY into YYYY-MM-DD. */
export function parseImportDate(raw: string): string | null {
  const trimmed = raw.trim();
  const isoMatch = ISO_DATE_FLEX_RE.exec(trimmed);
  if (isoMatch) {
    return formatValidatedDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3]),
    );
  }
  const usMatch = US_DATE_FLEX_RE.exec(trimmed);
  if (usMatch) {
    return formatValidatedDate(
      Number(usMatch[3]),
      Number(usMatch[1]),
      Number(usMatch[2]),
    );
  }
  return null;
}

/** Parses signed currency amounts including parentheses for negatives (e.g. ($42.50)). */
export function parseImportAmountCents(raw: string): number | null {
  let trimmed = raw.trim();
  if (trimmed.length === 0) return null;

  let negativeParens = false;
  if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
    negativeParens = true;
    trimmed = trimmed.slice(1, -1).trim();
    if (trimmed.startsWith("-") || trimmed.startsWith("+")) {
      return null;
    }
  }

  if (trimmed.startsWith("$-")) {
    if (negativeParens) return null;
    trimmed = `-$${trimmed.slice(2)}`;
  } else if (trimmed.startsWith("$+")) {
    if (negativeParens) return null;
    trimmed = `+$${trimmed.slice(2)}`;
  }

  const cents = parseUsdToCents(trimmed);
  if (cents === null) return null;
  if (negativeParens) {
    return cents === 0 ? 0 : -cents;
  }
  return cents;
}

/** Parses RFC-4180 CSV text into rows of string cells without throwing on malformed input. */
export function parseCsvRaw(content: string): ReadonlyArray<ReadonlyArray<string>> {
  const input = content.startsWith("\uFEFF") ? content.slice(1) : content;
  if (input.length === 0) return [];

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let cellWasQuoted = false;
  let i = 0;

  const pushCell = () => {
    row.push(cell);
    cell = "";
  };

  const pushRow = () => {
    const isBlankUnquotedLine =
      row.length === 1 && row[0] === "" && !cellWasQuoted;
    if (!isBlankUnquotedLine) {
      rows.push(row);
    }
    row = [];
    cellWasQuoted = false;
  };

  while (i < input.length) {
    const ch = input[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      cell += ch;
      i += 1;
      continue;
    }

    if (ch === '"' && cell.length === 0 && !cellWasQuoted) {
      inQuotes = true;
      cellWasQuoted = true;
      i += 1;
      continue;
    }

    if (ch === ",") {
      pushCell();
      cellWasQuoted = false;
      i += 1;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      pushCell();
      pushRow();
      if (ch === "\r" && input[i + 1] === "\n") {
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    cell += ch;
    i += 1;
  }

  const hasTrailingData =
    cell.length > 0 || row.length > 0 || cellWasQuoted;
  if (hasTrailingData) {
    pushCell();
    pushRow();
  }

  return rows;
}

function findMatchingHeader(
  headers: ReadonlyArray<string>,
  candidates: ReadonlyArray<string>,
  used: Set<string>,
): string | undefined {
  const normalized = headers.map((h) => ({
    original: h,
    lower: h.trim().toLowerCase(),
  }));

  for (const candidate of candidates) {
    const exact = normalized.find(
      (h) => !used.has(h.original) && h.lower === candidate,
    );
    if (exact) {
      used.add(exact.original);
      return exact.original;
    }
  }

  for (const candidate of candidates) {
    const partial = normalized.find(
      (h) => !used.has(h.original) && h.lower.includes(candidate),
    );
    if (partial) {
      used.add(partial.original);
      return partial.original;
    }
  }

  return undefined;
}

/** Suggests a CsvColumnMapping from CSV header names. */
export function suggestCsvMapping(
  headers: ReadonlyArray<string>,
): CsvColumnMapping {
  const used = new Set<string>();
  const dateColumn =
    findMatchingHeader(
      headers,
      [
        "date",
        "transaction date",
        "posted date",
        "posting date",
        "trans date",
        "tx date",
        "settlement date",
      ],
      used,
    ) ??
    headers[0] ??
    "";
  used.add(dateColumn);

  const merchantColumn =
    findMatchingHeader(
      headers,
      [
        "merchant",
        "description",
        "payee",
        "name",
        "merchant name",
        "original description",
        "memo",
      ],
      used,
    ) ??
    headers.find((h) => !used.has(h)) ??
    headers[0] ??
    "";
  used.add(merchantColumn);

  const amountColumn = findMatchingHeader(
    headers,
    ["amount", "transaction amount", "amount (usd)", "usd amount"],
    used,
  );
  const debitColumn = amountColumn
    ? undefined
    : findMatchingHeader(
        headers,
        ["debit", "withdrawal", "outflow", "charge", "debit amount"],
        used,
      );
  const creditColumn = amountColumn
    ? undefined
    : findMatchingHeader(
        headers,
        ["credit", "deposit", "inflow", "payment", "credit amount"],
        used,
      );
  const idColumn = findMatchingHeader(
    headers,
    [
      "fitid",
      "transaction id",
      "tx id",
      "provider id",
      "reference id",
      "reference",
      "ref",
      "id",
    ],
    used,
  );

  return {
    dateColumn,
    merchantColumn,
    ...(amountColumn !== undefined ? { amountColumn } : {}),
    ...(debitColumn !== undefined ? { debitColumn } : {}),
    ...(creditColumn !== undefined ? { creditColumn } : {}),
    ...(idColumn !== undefined ? { idColumn } : {}),
    invertSign: false,
  };
}

function buildHeaderIndex(
  headerRow: ReadonlyArray<string>,
): Map<string, number> {
  const index = new Map<string, number>();
  for (let i = 0; i < headerRow.length; i++) {
    const raw = headerRow[i]!;
    if (!index.has(raw)) {
      index.set(raw, i);
    }
    const trimmed = raw.trim();
    if (!index.has(trimmed)) {
      index.set(trimmed, i);
    }
  }
  return index;
}

function resolveCsvAmount(
  row: ReadonlyArray<string>,
  amountIdx: number | undefined,
  debitIdx: number | undefined,
  creditIdx: number | undefined,
  invertSign: boolean,
): { readonly amountCents: number } | { readonly error: string } {
  if (amountIdx !== undefined) {
    const raw = row[amountIdx] ?? "";
    const parsed = parseImportAmountCents(raw);
    if (parsed === null) {
      return { error: `Invalid amount "${raw.trim()}"` };
    }
    const signed = invertSign ? -parsed : parsed;
    return { amountCents: signed === 0 ? 0 : signed };
  }

  const rawDebit = debitIdx !== undefined ? (row[debitIdx] ?? "").trim() : "";
  const rawCredit =
    creditIdx !== undefined ? (row[creditIdx] ?? "").trim() : "";

  if (rawDebit.length === 0 && rawCredit.length === 0) {
    return { error: "Missing debit or credit amount" };
  }

  const debitCents =
    rawDebit.length > 0 ? parseImportAmountCents(rawDebit) : 0;
  if (debitCents === null) {
    return { error: `Invalid debit amount "${rawDebit}"` };
  }

  const creditCents =
    rawCredit.length > 0 ? parseImportAmountCents(rawCredit) : 0;
  if (creditCents === null) {
    return { error: `Invalid credit amount "${rawCredit}"` };
  }

  if (debitCents !== 0 && creditCents !== 0) {
    return { error: "Row specifies both non-zero debit and credit amounts" };
  }

  if (debitCents !== 0) {
    return { amountCents: -Math.abs(debitCents) };
  }
  return { amountCents: Math.abs(creditCents) };
}

/** Parses CSV statement text according to a column mapping with row-level error reporting. */
export function parseCsvTransactions(
  content: string,
  mapping: CsvColumnMapping,
): ParsedImportBatch {
  const rows = parseCsvRaw(content);
  if (rows.length === 0) {
    return {
      transactions: [],
      errors: [{ rowNumber: 0, message: "CSV contains no rows" }],
    };
  }

  const headerIndex = buildHeaderIndex(rows[0]!);
  const dateIdx = headerIndex.get(mapping.dateColumn.trim());
  if (dateIdx === undefined) {
    return {
      transactions: [],
      errors: [
        {
          rowNumber: 1,
          message: `Date column "${mapping.dateColumn}" not found in CSV headers`,
        },
      ],
    };
  }

  const merchantIdx = headerIndex.get(mapping.merchantColumn.trim());
  if (merchantIdx === undefined) {
    return {
      transactions: [],
      errors: [
        {
          rowNumber: 1,
          message: `Merchant column "${mapping.merchantColumn}" not found in CSV headers`,
        },
      ],
    };
  }

  const hasAmountCol =
    mapping.amountColumn !== undefined && mapping.amountColumn.trim().length > 0;
  const hasDebitCol =
    mapping.debitColumn !== undefined && mapping.debitColumn.trim().length > 0;
  const hasCreditCol =
    mapping.creditColumn !== undefined && mapping.creditColumn.trim().length > 0;

  const amountIdx = hasAmountCol
    ? headerIndex.get(mapping.amountColumn!.trim())
    : undefined;
  const debitIdx = hasDebitCol
    ? headerIndex.get(mapping.debitColumn!.trim())
    : undefined;
  const creditIdx = hasCreditCol
    ? headerIndex.get(mapping.creditColumn!.trim())
    : undefined;

  if (hasAmountCol && amountIdx === undefined) {
    return {
      transactions: [],
      errors: [
        {
          rowNumber: 1,
          message: `Amount column "${mapping.amountColumn}" not found in CSV headers`,
        },
      ],
    };
  }
  if (!hasAmountCol && !hasDebitCol && !hasCreditCol) {
    return {
      transactions: [],
      errors: [
        {
          rowNumber: 1,
          message: "Specify an Amount column or Debit/Credit columns",
        },
      ],
    };
  }
  if (hasDebitCol && debitIdx === undefined) {
    return {
      transactions: [],
      errors: [
        {
          rowNumber: 1,
          message: `Debit column "${mapping.debitColumn}" not found in CSV headers`,
        },
      ],
    };
  }
  if (hasCreditCol && creditIdx === undefined) {
    return {
      transactions: [],
      errors: [
        {
          rowNumber: 1,
          message: `Credit column "${mapping.creditColumn}" not found in CSV headers`,
        },
      ],
    };
  }

  const idColName = mapping.idColumn?.trim() ?? "";
  const idIdx = idColName.length > 0 ? headerIndex.get(idColName) : undefined;
  if (idColName.length > 0 && idIdx === undefined) {
    return {
      transactions: [],
      errors: [
        {
          rowNumber: 1,
          message: `ID column "${mapping.idColumn}" not found in CSV headers`,
        },
      ],
    };
  }

  const transactions: ParsedImportTransaction[] = [];
  const errors: ImportRowError[] = [];
  const invertSign = mapping.invertSign === true;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]!;
    const rowNumber = i + 1;

    const rawDate = row[dateIdx] ?? "";
    const date = parseImportDate(rawDate);
    if (date === null) {
      errors.push({
        rowNumber,
        message: `Invalid date "${rawDate.trim()}"`,
      });
      continue;
    }

    const merchant = cleanMerchant(row[merchantIdx] ?? "");
    if (merchant.length === 0) {
      errors.push({
        rowNumber,
        message: "Merchant cannot be empty",
      });
      continue;
    }

    const resolvedAmount = resolveCsvAmount(
      row,
      amountIdx,
      debitIdx,
      creditIdx,
      invertSign,
    );
    if ("error" in resolvedAmount) {
      errors.push({ rowNumber, message: resolvedAmount.error });
      continue;
    }

    const rawId = idIdx !== undefined ? (row[idIdx] ?? "").trim() : "";
    transactions.push({
      rowNumber,
      date,
      merchant,
      amountCents: resolvedAmount.amountCents,
      providerTxId: rawId.length > 0 ? rawId : null,
    });
  }

  return { transactions, errors };
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    });
}

function extractOfxTag(block: string, tagName: string): string | null {
  const re = new RegExp(`<${tagName}>([^<]*)`, "i");
  const match = re.exec(block);
  if (!match) return null;
  const decoded = decodeXmlEntities(match[1]!).trim();
  return decoded.length > 0 ? decoded : null;
}

function parseOfxDate(raw: string): string | null {
  const match = OFX_DATE_PREFIX_RE.exec(raw.trim());
  if (!match) return null;
  return formatValidatedDate(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  );
}

/** Parses OFX 1.x SGML and OFX 2.x XML <STMTTRN> records with row-level error reporting. */
export function parseOfxTransactions(content: string): ParsedImportBatch {
  const upper = content.toUpperCase();
  const ofxIndex = upper.indexOf("<OFX");
  const firstStmtIndex = upper.indexOf("<STMTTRN>");

  if (ofxIndex === -1 && firstStmtIndex === -1) {
    return {
      transactions: [],
      errors: [
        { rowNumber: 0, message: "No OFX statement (<OFX>) content found" },
      ],
    };
  }

  const startOffset =
    firstStmtIndex !== -1 ? firstStmtIndex : Math.max(0, ofxIndex);
  const body = content.slice(startOffset);
  const upperBody = body.toUpperCase();

  const blocks: string[] = [];
  let cursor = 0;
  while (cursor < upperBody.length) {
    const openIdx = upperBody.indexOf("<STMTTRN>", cursor);
    if (openIdx === -1) break;
    const contentStart = openIdx + "<STMTTRN>".length;
    const closeIdx = upperBody.indexOf("</STMTTRN>", contentStart);
    const nextOpenIdx = upperBody.indexOf("<STMTTRN>", contentStart);
    const endIdx =
      closeIdx !== -1 && (nextOpenIdx === -1 || closeIdx < nextOpenIdx)
        ? closeIdx
        : nextOpenIdx !== -1
          ? nextOpenIdx
          : upperBody.length;
    blocks.push(body.slice(contentStart, endIdx));
    cursor =
      closeIdx !== -1 && closeIdx === endIdx
        ? closeIdx + "</STMTTRN>".length
        : endIdx;
  }

  const transactions: ParsedImportTransaction[] = [];
  const errors: ImportRowError[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    const rowNumber = i + 1;

    const rawDate = extractOfxTag(block, "DTPOSTED");
    if (rawDate === null) {
      errors.push({ rowNumber, message: "Missing DTPOSTED" });
      continue;
    }
    const date = parseOfxDate(rawDate);
    if (date === null) {
      errors.push({ rowNumber, message: `Invalid DTPOSTED "${rawDate}"` });
      continue;
    }

    const rawAmount = extractOfxTag(block, "TRNAMT");
    if (rawAmount === null) {
      errors.push({ rowNumber, message: "Missing TRNAMT" });
      continue;
    }
    const amountCents = parseImportAmountCents(rawAmount);
    if (amountCents === null) {
      errors.push({ rowNumber, message: `Invalid TRNAMT "${rawAmount}"` });
      continue;
    }

    const name = extractOfxTag(block, "NAME");
    const memo = extractOfxTag(block, "MEMO");
    const merchant = cleanMerchant(name ?? memo ?? "");
    if (merchant.length === 0) {
      errors.push({ rowNumber, message: "Missing NAME or MEMO" });
      continue;
    }

    const fitid = extractOfxTag(block, "FITID");
    transactions.push({
      rowNumber,
      date,
      merchant,
      amountCents,
      providerTxId: fitid,
    });
  }

  return { transactions, errors };
}
