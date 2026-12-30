/**
 * Bank statement ingestion (OFX 1.x/2.x & Brazilian CSV), automatic labeling rules,
 * and cross-account internal transfer detection.
 */

import { z } from "zod";
import { parseBRLToCents, parseDateParts } from "./money";

export const ParsedBankTransactionSchema = z.object({
  externalId: z.string().min(1),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountCents: z.number().int(),
  type: z.enum(["income", "expense"]),
  bankDescription: z.string().min(1),
});

export type ParsedBankTransaction = z.infer<typeof ParsedBankTransactionSchema>;

export interface LabelRule {
  matchPattern: string;
  matchType: "contains" | "starts_with" | "exact";
  targetLabel: string;
  categoryId?: string | null;
  isActive: boolean;
}

export interface AppliedLabelResult {
  userLabel: string;
  categoryId: string | null;
}

export interface TransferCandidateTx {
  id: string;
  accountId: string;
  amountCents: number;
  type: string;
  occurredOn: string;
}

const MAX_TRANSFER_DAY_GAP = 2;

function extractOfxTag(block: string, tag: string): string | null {
  const xmlRegex = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i");
  const xmlMatch = xmlRegex.exec(block);
  if (xmlMatch) {
    return xmlMatch[1].trim();
  }

  const sgmlRegex = new RegExp(`<${tag}>([^<\\r\\n]+)`, "i");
  const sgmlMatch = sgmlRegex.exec(block);
  if (sgmlMatch) {
    return sgmlMatch[1].trim();
  }

  return null;
}

function parseOfxDate(rawDate: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(rawDate.trim());
  if (!match) return null;
  const [, year, month, day] = match;
  const m = Number.parseInt(month, 10);
  const d = Number.parseInt(day, 10);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${year}-${month}-${day}`;
}

function buildFallbackId(
  prefix: string,
  occurredOn: string,
  amountCents: number,
  description: string,
  index: number
): string {
  const slug = description
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 16);
  return `${prefix}-${occurredOn}-${amountCents}-${slug}-${index}`;
}

function parseOfxBlock(block: string, index: number): ParsedBankTransaction | null {
  const rawDate = extractOfxTag(block, "DTPOSTED");
  const rawAmount = extractOfxTag(block, "TRNAMT");
  if (!rawDate || !rawAmount) return null;

  const occurredOn = parseOfxDate(rawDate);
  if (!occurredOn) return null;

  const rawType = extractOfxTag(block, "TRNTYPE")?.toUpperCase() ?? "";
  const memo = extractOfxTag(block, "MEMO") ?? "";
  const name = extractOfxTag(block, "NAME") ?? "";
  const fitid = extractOfxTag(block, "FITID");

  let amountCents = parseBRLToCents(rawAmount);
  if ((rawType === "DEBIT" || rawType === "PAYMENT") && amountCents > 0) {
    amountCents = -amountCents;
  }

  const descriptionParts = [name, memo].filter(
    (part, idx, arr) =>
      part.length > 0 &&
      (idx === 0 || !arr[0].toLowerCase().includes(part.toLowerCase()))
  );
  const bankDescription =
    descriptionParts.join(" - ").trim() || "Transação bancária";
  const externalId =
    fitid && fitid.length > 0
      ? fitid
      : buildFallbackId("ofx", occurredOn, amountCents, bankDescription, index);

  const parsed = ParsedBankTransactionSchema.safeParse({
    externalId,
    occurredOn,
    amountCents,
    type: amountCents < 0 ? "expense" : "income",
    bankDescription,
  });

  return parsed.success ? parsed.data : null;
}

/**
 * Parses OFX 1.x (SGML) or 2.x (XML) bank statement content into validated transactions.
 */
export function parseOFX(content: string): ParsedBankTransaction[] {
  if (!content.trim()) {
    return [];
  }

  const blockRegex = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi;
  const results: ParsedBankTransaction[] = [];
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = blockRegex.exec(content)) !== null) {
    const tx = parseOfxBlock(match[1], index);
    if (tx) results.push(tx);
    index += 1;
  }

  return results;
}

function normalizeHeader(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function detectCsvDelimiter(headerLine: string): "," | ";" {
  const semicolons = (headerLine.match(/;/g) ?? []).length;
  const commas = (headerLine.match(/,/g) ?? []).length;
  return semicolons >= commas && semicolons > 0 ? ";" : ",";
}

function parseCsvLine(line: string, delimiter: "," | ";"): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];

    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      fields.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }

  fields.push(current.trim());
  return fields;
}

function parseFlexibleDate(raw: string): string | null {
  const trimmed = raw.trim();

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(trimmed);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = isoMatch[2].padStart(2, "0");
    const day = isoMatch[3].padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  const brMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/.exec(trimmed);
  if (brMatch) {
    const day = brMatch[1].padStart(2, "0");
    const month = brMatch[2].padStart(2, "0");
    const year = brMatch[3].length === 2 ? `20${brMatch[3]}` : brMatch[3];
    return `${year}-${month}-${day}`;
  }

  return null;
}

function findColumnIndex(
  headers: ReadonlyArray<string>,
  candidates: ReadonlyArray<string>
): number {
  for (const candidate of candidates) {
    const exact = headers.indexOf(candidate);
    if (exact !== -1) return exact;
  }
  for (const candidate of candidates) {
    const partial = headers.findIndex((h) => h.includes(candidate));
    if (partial !== -1) return partial;
  }
  return -1;
}

interface CsvColumnMap {
  dateCol: number;
  descCol: number;
  amountCol: number;
  debitCol: number;
  creditCol: number;
  idCol: number;
  typeCol: number;
}

function resolveCsvColumns(headers: ReadonlyArray<string>): CsvColumnMap {
  return {
    dateCol: findColumnIndex(headers, [
      "data",
      "date",
      "data lancamento",
      "data transacao",
      "data movimento",
      "dt",
    ]),
    descCol: findColumnIndex(headers, [
      "descricao",
      "title",
      "historico",
      "estabelecimento",
      "lancamento",
      "memo",
      "detalhes",
      "description",
    ]),
    amountCol: findColumnIndex(headers, ["valor", "amount", "quantia", "valor r"]),
    debitCol: findColumnIndex(headers, ["debito", "saida"]),
    creditCol: findColumnIndex(headers, ["credito", "entrada"]),
    idCol: findColumnIndex(headers, ["identificador", "fitid", "id"]),
    typeCol: findColumnIndex(headers, ["tipo", "natureza"]),
  };
}

function extractCsvAmountCents(cols: ReadonlyArray<string>, map: CsvColumnMap): number {
  let amountCents = 0;
  if (map.amountCol !== -1) {
    amountCents = parseBRLToCents(cols[map.amountCol] ?? "");
  } else {
    const creditVal = map.creditCol !== -1 ? parseBRLToCents(cols[map.creditCol] ?? "") : 0;
    const debitVal = map.debitCol !== -1 ? parseBRLToCents(cols[map.debitCol] ?? "") : 0;
    amountCents = creditVal > 0 ? creditVal : -Math.abs(debitVal);
  }

  if (map.typeCol !== -1) {
    const rawType = normalizeHeader(cols[map.typeCol] ?? "");
    if ((rawType === "d" || rawType.includes("debito") || rawType.includes("saida")) && amountCents > 0) {
      return -amountCents;
    }
    if ((rawType === "c" || rawType.includes("credito") || rawType.includes("entrada")) && amountCents < 0) {
      return Math.abs(amountCents);
    }
  }

  return amountCents;
}

function parseCsvRow(
  cols: ReadonlyArray<string>,
  map: CsvColumnMap,
  rowIndex: number
): ParsedBankTransaction | null {
  const occurredOn = parseFlexibleDate(cols[map.dateCol] ?? "");
  if (!occurredOn) return null;

  const amountCents = extractCsvAmountCents(cols, map);
  if (amountCents === 0) return null;

  const bankDescription =
    (map.descCol !== -1 ? cols[map.descCol]?.trim() : "") || "Transação CSV";
  const externalId =
    (map.idCol !== -1 ? cols[map.idCol]?.trim() : "") ||
    buildFallbackId("csv", occurredOn, amountCents, bankDescription, rowIndex);

  const parsed = ParsedBankTransactionSchema.safeParse({
    externalId,
    occurredOn,
    amountCents,
    type: amountCents < 0 ? "expense" : "income",
    bankDescription,
  });

  return parsed.success ? parsed.data : null;
}

/**
 * Parses Brazilian bank CSV exports (Nubank, Inter, Itaú, Bradesco, generic)
 * with auto-detected delimiter (`,` or `;`), BR/ISO dates, and BR/US decimals.
 */
export function parseCSV(content: string): ParsedBankTransaction[] {
  const cleanedContent = content.replace(/^\uFEFF/, "").trim();
  if (!cleanedContent) return [];

  const lines = cleanedContent
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) return [];

  const delimiter = detectCsvDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter).map(normalizeHeader);
  const colMap = resolveCsvColumns(headers);

  if (
    colMap.dateCol === -1 ||
    (colMap.amountCol === -1 && colMap.debitCol === -1 && colMap.creditCol === -1)
  ) {
    return [];
  }

  const results: ParsedBankTransaction[] = [];
  for (let rowIndex = 1; rowIndex < lines.length; rowIndex += 1) {
    const tx = parseCsvRow(parseCsvLine(lines[rowIndex], delimiter), colMap, rowIndex);
    if (tx) results.push(tx);
  }

  return results;
}

function normalizeForRule(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Applies active auto-labeling rules to a raw bank description (accent/case-insensitive).
 * Returns the first matching rule's target label and categoryId, or `null`.
 */
export function applyLabelRules(
  description: string,
  rules: ReadonlyArray<LabelRule>
): AppliedLabelResult | null {
  const normalizedDesc = normalizeForRule(description);
  if (!normalizedDesc) {
    return null;
  }

  for (const rule of rules) {
    if (!rule.isActive) continue;

    const pattern = normalizeForRule(rule.matchPattern);
    if (!pattern) continue;

    let matched = false;
    if (rule.matchType === "exact") {
      matched = normalizedDesc === pattern;
    } else if (rule.matchType === "starts_with") {
      matched = normalizedDesc.startsWith(pattern);
    } else {
      matched = normalizedDesc.includes(pattern);
    }

    if (matched) {
      return {
        userLabel: rule.targetLabel,
        categoryId: rule.categoryId ?? null,
      };
    }
  }

  return null;
}

function getDirection(tx: TransferCandidateTx): "in" | "out" | "unknown" {
  if (tx.amountCents > 0) {
    const t = tx.type.toLowerCase();
    if (t === "expense" || t === "debit") return "out";
    return "in";
  }
  if (tx.amountCents < 0) {
    return "out";
  }
  return "unknown";
}

function dayDifference(isoA: string, isoB: string): number {
  const a = parseDateParts(isoA);
  const b = parseDateParts(isoB);
  const utcA = Date.UTC(a.year, a.month - 1, a.day);
  const utcB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.abs(Math.round((utcA - utcB) / (24 * 60 * 60 * 1000)));
}

/**
 * Detects pairs of internal transfers across different accounts:
 * equal magnitude, opposite direction/sign, and within 2 calendar days.
 */
export function detectInternalTransferPairs(
  txs: ReadonlyArray<TransferCandidateTx>
): Array<[string, string]> {
  const candidates: Array<{
    i: number;
    j: number;
    dayGap: number;
  }> = [];

  for (let i = 0; i < txs.length; i += 1) {
    const a = txs[i];
    const absA = Math.abs(a.amountCents);
    const dirA = getDirection(a);
    if (absA === 0 || dirA === "unknown") continue;

    for (let j = i + 1; j < txs.length; j += 1) {
      const b = txs[j];
      if (a.accountId === b.accountId) continue;
      if (Math.abs(b.amountCents) !== absA) continue;

      const dirB = getDirection(b);
      if (dirB === "unknown" || dirA === dirB) continue;

      const dayGap = dayDifference(a.occurredOn, b.occurredOn);
      if (dayGap <= MAX_TRANSFER_DAY_GAP) {
        candidates.push({ i, j, dayGap });
      }
    }
  }

  candidates.sort((a, b) => a.dayGap - b.dayGap || a.i - b.i || a.j - b.j);

  const usedIndices = new Set<number>();
  const pairs: Array<[string, string]> = [];

  for (const candidate of candidates) {
    if (usedIndices.has(candidate.i) || usedIndices.has(candidate.j)) {
      continue;
    }
    usedIndices.add(candidate.i);
    usedIndices.add(candidate.j);
    pairs.push([txs[candidate.i].id, txs[candidate.j].id]);
  }

  return pairs;
}
