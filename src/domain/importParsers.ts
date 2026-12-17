import { parseUsdToCents } from "./money.ts";
import type { CsvColumnMapping, ImportRowError } from "./schemas.ts";
import { isValidCalendarDate } from "./validation.ts";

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
  if (!isValidCalendarDate(year, month, day)) {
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

  // Trim trailing fractional zeros beyond 2 decimals (e.g. OFX -42.5000 -> -42.50)
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx !== -1) {
    const frac = trimmed.slice(dotIdx + 1);
    if (frac.length > 2 && /^\d{2}0+$/.test(frac)) {
      trimmed = `${trimmed.slice(0, dotIdx + 3)}`;
    }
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

interface CsvAmountColumns {
  readonly amountIdx: number | undefined;
  readonly debitIdx: number | undefined;
  readonly creditIdx: number | undefined;
  readonly invertSign: boolean;
}

function resolveCsvAmount(
  row: ReadonlyArray<string>,
  cols: CsvAmountColumns,
): { readonly amountCents: number } | { readonly error: string } {
  if (cols.amountIdx !== undefined) {
    const raw = row[cols.amountIdx] ?? "";
    const parsed = parseImportAmountCents(raw);
    if (parsed === null) {
      return { error: `Invalid amount "${raw.trim()}"` };
    }
    const signed = cols.invertSign ? -parsed : parsed;
    return { amountCents: signed === 0 ? 0 : signed };
  }

  const rawDebit =
    cols.debitIdx !== undefined ? (row[cols.debitIdx] ?? "").trim() : "";
  const rawCredit =
    cols.creditIdx !== undefined ? (row[cols.creditIdx] ?? "").trim() : "";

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

function resolveMappedHeader(
  headerIndex: ReadonlyMap<string, number>,
  columnName: string | undefined,
  label: string,
): { readonly idx: number | undefined } | { readonly error: string } {
  const trimmed = columnName?.trim() ?? "";
  if (trimmed.length === 0) return { idx: undefined };
  const idx = headerIndex.get(trimmed);
  if (idx === undefined) {
    return { error: `${label} column "${columnName}" not found in CSV headers` };
  }
  return { idx };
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
  const headerError = (message: string): ParsedImportBatch => ({
    transactions: [],
    errors: [{ rowNumber: 1, message }],
  });

  if (mapping.dateColumn.trim().length === 0) {
    return headerError("Date column mapping is required");
  }
  if (mapping.merchantColumn.trim().length === 0) {
    return headerError("Merchant column mapping is required");
  }

  const dateRes = resolveMappedHeader(headerIndex, mapping.dateColumn, "Date");
  if ("error" in dateRes) return headerError(dateRes.error);

  const merchantRes = resolveMappedHeader(
    headerIndex,
    mapping.merchantColumn,
    "Merchant",
  );
  if ("error" in merchantRes) return headerError(merchantRes.error);

  const amountRes = resolveMappedHeader(
    headerIndex,
    mapping.amountColumn,
    "Amount",
  );
  if ("error" in amountRes) return headerError(amountRes.error);

  const debitRes = resolveMappedHeader(
    headerIndex,
    mapping.debitColumn,
    "Debit",
  );
  if ("error" in debitRes) return headerError(debitRes.error);

  const creditRes = resolveMappedHeader(
    headerIndex,
    mapping.creditColumn,
    "Credit",
  );
  if ("error" in creditRes) return headerError(creditRes.error);

  const idRes = resolveMappedHeader(headerIndex, mapping.idColumn, "ID");
  if ("error" in idRes) return headerError(idRes.error);

  if (
    amountRes.idx === undefined &&
    debitRes.idx === undefined &&
    creditRes.idx === undefined
  ) {
    return headerError("Specify an Amount column or Debit/Credit columns");
  }

  const dateIdx = dateRes.idx!;
  const merchantIdx = merchantRes.idx!;
  const idIdx = idRes.idx;
  const amountCols: CsvAmountColumns = {
    amountIdx: amountRes.idx,
    debitIdx: debitRes.idx,
    creditIdx: creditRes.idx,
    invertSign: mapping.invertSign === true,
  };

  const transactions: ParsedImportTransaction[] = [];
  const errors: ImportRowError[] = [];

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

    const resolvedAmount = resolveCsvAmount(row, amountCols);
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

const XML_ENTITY_MAP: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeXmlEntities(raw: string): string {
  return raw.replace(
    /&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-fA-F]+));/g,
    (_, name: string, dec?: string, hex?: string) => {
      if (dec !== undefined) {
        const code = Number(dec);
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : "";
      }
      if (hex !== undefined) {
        const code = Number.parseInt(hex, 16);
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : "";
      }
      return XML_ENTITY_MAP[name] ?? "";
    },
  );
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
  const ofxMatch = /<OFX[\s>]/i.exec(content);
  const firstStmtMatch = /<STMTTRN>/i.exec(content);

  if (!ofxMatch && !firstStmtMatch) {
    return {
      transactions: [],
      errors: [
        { rowNumber: 0, message: "No OFX statement (<OFX>) content found" },
      ],
    };
  }

  const startOffset = firstStmtMatch
    ? firstStmtMatch.index
    : Math.max(0, ofxMatch!.index);
  const body = content.slice(startOffset);

  const blocks: string[] = [];
  const openTagRe = /<STMTTRN>/gi;
  const closeTagRe = /<\/STMTTRN>/gi;
  let cursor = 0;

  while (cursor < body.length) {
    openTagRe.lastIndex = cursor;
    const openMatch = openTagRe.exec(body);
    if (!openMatch) break;

    const contentStart = openMatch.index + openMatch[0].length;
    openTagRe.lastIndex = contentStart;
    const nextOpenMatch = openTagRe.exec(body);

    closeTagRe.lastIndex = contentStart;
    const closeMatch = closeTagRe.exec(body);

    const hasCloseBeforeNext =
      closeMatch !== null &&
      (nextOpenMatch === null || closeMatch.index < nextOpenMatch.index);

    const endIdx = hasCloseBeforeNext
      ? closeMatch!.index
      : nextOpenMatch !== null
        ? nextOpenMatch.index
        : body.length;

    blocks.push(body.slice(contentStart, endIdx));
    cursor = hasCloseBeforeNext
      ? closeMatch!.index + closeMatch![0].length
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
