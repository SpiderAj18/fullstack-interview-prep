import { createHash } from "crypto";
import { parse } from "csv-parse/sync";
import { Prisma } from "@prisma/client";

export type ColumnMapping = {
  date: string;
  description: string;
  debit?: string;
  credit?: string;
  amount?: string;
  type?: string;
  reference?: string;
  merchant?: string;
};

export type ParsedCsvTable = {
  headers: string[];
  records: Record<string, string>[];
};

export type NormalizedRow = {
  rowNumber: number;
  raw: Record<string, string>;
  transactionDate: Date | null;
  description: string | null;
  merchant: string | null;
  amount: Prisma.Decimal | null;
  direction: "DEBIT" | "CREDIT" | null;
  externalRef: string | null;
  fingerprint: string | null;
  validationErrors: string[];
};

const HEADER_ALIASES: Record<keyof ColumnMapping, string[]> = {
  date: ["date", "txn date", "transaction date", "value date", "posting date", "txn dt"],
  description: [
    "description",
    "particulars",
    "narration",
    "details",
    "remarks",
    "transaction details",
  ],
  debit: ["debit", "withdrawal", "withdrawal amt", "dr", "debit amount", "withdrawals"],
  credit: ["credit", "deposit", "deposit amt", "cr", "credit amount", "deposits"],
  amount: ["amount", "txn amount", "transaction amount", "amt"],
  type: ["type", "dr cr", "dr/cr", "transaction type", "credit debit"],
  reference: ["ref", "reference", "cheque", "chq", "utr", "txn id", "transaction id"],
  merchant: ["merchant", "payee", "beneficiary"],
};

const MAX_CELL_LENGTH = 500;
const MAX_COLUMNS = 30;

export function sanitizeFilename(filename: string): string {
  const base = filename.replace(/\\/g, "/").split("/").pop() ?? "statement.csv";
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
  return cleaned.toLowerCase().endsWith(".csv") ? cleaned : `${cleaned}.csv`;
}

export function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export function assertUtf8(buffer: Buffer): void {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  decoder.decode(buffer);
}

function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findHeader(headers: string[], aliases: string[]): string | undefined {
  const normalized = headers.map((header) => ({ header, key: normalizeHeader(header) }));
  return normalized.find((item) => aliases.includes(item.key))?.header;
}

export function detectMapping(headers: string[]): ColumnMapping | null {
  const date = findHeader(headers, HEADER_ALIASES.date);
  const description = findHeader(headers, HEADER_ALIASES.description);
  if (!date || !description) {
    return null;
  }

  const mapping: ColumnMapping = { date, description };
  const debit = findHeader(headers, HEADER_ALIASES.debit);
  const credit = findHeader(headers, HEADER_ALIASES.credit);
  const amount = findHeader(headers, HEADER_ALIASES.amount);
  const type = findHeader(headers, HEADER_ALIASES.type);
  const reference = findHeader(headers, HEADER_ALIASES.reference);
  const merchant = findHeader(headers, HEADER_ALIASES.merchant);

  if (debit) mapping.debit = debit;
  if (credit) mapping.credit = credit;
  if (amount) mapping.amount = amount;
  if (type) mapping.type = type;
  if (reference) mapping.reference = reference;
  if (merchant) mapping.merchant = merchant;

  if (!isMappingComplete(mapping)) {
    return null;
  }
  return mapping;
}

export function isMappingComplete(mapping: ColumnMapping): boolean {
  if (!mapping.date || !mapping.description) {
    return false;
  }
  const hasDebitCredit = Boolean(mapping.debit && mapping.credit);
  const hasAmountType = Boolean(mapping.amount && mapping.type);
  const hasSignedAmount = Boolean(mapping.amount && !mapping.type);
  return hasDebitCredit || hasAmountType || hasSignedAmount;
}

export function parseCsvBuffer(buffer: Buffer, maxRows: number): ParsedCsvTable {
  assertUtf8(buffer);
  let records: Record<string, string>[];
  try {
    records = parse(buffer, {
      columns: true,
      skip_empty_lines: true,
      relax_quotes: false,
      trim: true,
      bom: true,
      max_record_size: 16_384,
      relax_column_count: false,
    }) as Record<string, string>[];
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to parse CSV";
    throw new Error(message);
  }

  if (records.length === 0) {
    throw new Error("CSV has no data rows");
  }
  if (records.length > maxRows) {
    throw new Error(`CSV exceeds the maximum of ${maxRows} rows`);
  }

  const headers = Object.keys(records[0] ?? {});
  if (headers.length === 0 || headers.length > MAX_COLUMNS) {
    throw new Error("CSV header row is missing or has too many columns");
  }

  const sanitized = records.map((record) => {
    const row: Record<string, string> = {};
    for (const header of headers) {
      const value = record[header] ?? "";
      row[header] = value.length > MAX_CELL_LENGTH ? value.slice(0, MAX_CELL_LENGTH) : value;
    }
    return row;
  });

  return { headers, records: sanitized };
}

export function parseStatementDate(raw: string): Date | null {
  const value = raw.trim();
  if (!value) {
    return null;
  }

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (iso) {
    return utcDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
  if (dmy) {
    return utcDate(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
  }

  const named = /^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/.exec(value);
  if (named) {
    const month = Date.parse(`1 ${named[2]} 2000`);
    if (!Number.isNaN(month)) {
      return utcDate(Number(named[3]), new Date(month).getUTCMonth() + 1, Number(named[1]));
    }
  }

  return null;
}

function utcDate(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function parseMoneyCell(raw: string): { amount: Prisma.Decimal; negative: boolean } | null {
  let value = raw.trim();
  if (!value) {
    return null;
  }
  const negative =
    (value.startsWith("(") && value.endsWith(")")) || value.startsWith("-");
  value = value
    .replace(/₹/g, "")
    .replace(/\bRs\.?/gi, "")
    .replace(/,/g, "")
    .replace(/[()\s]/g, "")
    .replace(/^-/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
    return null;
  }
  const amount = new Prisma.Decimal(value);
  if (amount.lte(0)) {
    return null;
  }
  return { amount, negative };
}

export function classifyDirection(input: {
  mapping: ColumnMapping;
  record: Record<string, string>;
}): { direction: "DEBIT" | "CREDIT"; amount: Prisma.Decimal } | { error: string } {
  const { mapping, record } = input;
  if (mapping.debit && mapping.credit) {
    const debit = parseMoneyCell(record[mapping.debit] ?? "");
    const credit = parseMoneyCell(record[mapping.credit] ?? "");
    if (debit && credit) {
      return { error: "Row has both debit and credit amounts" };
    }
    if (debit) {
      return { direction: "DEBIT", amount: debit.amount };
    }
    if (credit) {
      return { direction: "CREDIT", amount: credit.amount };
    }
    return { error: "Row is missing a debit or credit amount" };
  }

  if (!mapping.amount) {
    return { error: "Row is missing an amount" };
  }
  const parsed = parseMoneyCell(record[mapping.amount] ?? "");
  if (!parsed) {
    return { error: "Amount is invalid" };
  }

  if (mapping.type) {
    const type = (record[mapping.type] ?? "").trim().toLowerCase();
    if (["debit", "dr", "withdrawal", "w"].includes(type)) {
      return { direction: "DEBIT", amount: parsed.amount };
    }
    if (["credit", "cr", "deposit", "d"].includes(type)) {
      return { direction: "CREDIT", amount: parsed.amount };
    }
    return { error: "Transaction type must be debit or credit" };
  }

  return {
    direction: parsed.negative ? "DEBIT" : "CREDIT",
    amount: parsed.amount,
  };
}

export function normalizeDescription(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function buildFingerprint(input: {
  accountId: string;
  date: Date;
  amount: Prisma.Decimal;
  direction: "DEBIT" | "CREDIT";
  description: string;
}): string {
  const payload = [
    input.accountId,
    input.date.toISOString().slice(0, 10),
    input.amount.toFixed(2),
    input.direction,
    normalizeDescription(input.description),
  ].join("|");
  return createHash("sha256").update(payload).digest("hex");
}

export function normalizeRow(input: {
  rowNumber: number;
  record: Record<string, string>;
  mapping: ColumnMapping;
  accountId: string;
}): NormalizedRow {
  const errors: string[] = [];
  const dateRaw = input.record[input.mapping.date] ?? "";
  const descriptionRaw = (input.record[input.mapping.description] ?? "").trim();
  const transactionDate = parseStatementDate(dateRaw);
  if (!transactionDate) {
    errors.push("Invalid or missing date");
  }
  if (!descriptionRaw) {
    errors.push("Description is required");
  }

  const classified = classifyDirection({ mapping: input.mapping, record: input.record });
  let amount: Prisma.Decimal | null = null;
  let direction: "DEBIT" | "CREDIT" | null = null;
  if ("error" in classified) {
    errors.push(classified.error);
  } else {
    amount = classified.amount;
    direction = classified.direction;
    if (amount.gt(new Prisma.Decimal("9999999999.99"))) {
      errors.push("Amount exceeds the supported maximum");
    }
  }

  const merchant = input.mapping.merchant
    ? (input.record[input.mapping.merchant] ?? "").trim() || null
    : null;
  const externalRef = input.mapping.reference
    ? (input.record[input.mapping.reference] ?? "").trim() || null
    : null;

  const fingerprint =
    transactionDate && amount && direction && descriptionRaw
      ? buildFingerprint({
          accountId: input.accountId,
          date: transactionDate,
          amount,
          direction,
          description: descriptionRaw,
        })
      : null;

  return {
    rowNumber: input.rowNumber,
    raw: input.record,
    transactionDate,
    description: descriptionRaw || null,
    merchant,
    amount,
    direction,
    externalRef,
    fingerprint,
    validationErrors: errors,
  };
}

const CATEGORY_KEYWORDS: Array<{ type: "EXPENSE" | "INCOME"; category: string; keywords: string[] }> = [
  { type: "EXPENSE", category: "Food", keywords: ["swiggy", "zomato", "grocery", "restaurant", "cafe", "blinkit"] },
  { type: "EXPENSE", category: "Transport", keywords: ["uber", "ola", "fuel", "petrol", "metro", "irctc"] },
  { type: "EXPENSE", category: "Shopping", keywords: ["amazon", "flipkart", "myntra"] },
  { type: "EXPENSE", category: "Bills", keywords: ["airtel", "jio", "electricity", "wifi", "broadband"] },
  { type: "EXPENSE", category: "Subscriptions", keywords: ["netflix", "spotify", "prime"] },
  { type: "INCOME", category: "Salary", keywords: ["salary", "payroll"] },
  { type: "INCOME", category: "Interest", keywords: ["interest"] },
  { type: "INCOME", category: "Cashback", keywords: ["cashback", "refund"] },
];

export function suggestCategoryName(
  description: string,
  direction: "DEBIT" | "CREDIT",
): { type: "EXPENSE" | "INCOME"; name: string } | null {
  const haystack = normalizeDescription(description);
  const wantedType = direction === "DEBIT" ? "EXPENSE" : "INCOME";
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.type !== wantedType) {
      continue;
    }
    if (rule.keywords.some((keyword) => haystack.includes(keyword))) {
      return { type: rule.type, name: rule.category };
    }
  }
  return { type: wantedType, name: "Other" };
}
