import {
  Category,
  CategoryType,
  ImportBatch,
  ImportBatchStatus,
  ImportRow,
  ImportRowStatus,
  Prisma,
} from "@prisma/client";
import { prisma } from "../config/database";
import { env } from "../config/env";
import { accountRepository } from "../repositories/accountRepository";
import { categoryRepository } from "../repositories/categoryRepository";
import { expenseRepository } from "../repositories/expenseRepository";
import { importRepository } from "../repositories/importRepository";
import { incomeRepository } from "../repositories/incomeRepository";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors";
import type {
  ColumnMappingBody,
  ListImportRowsQuery,
  ListImportsQuery,
  PatchImportRowBody,
} from "../validators/importSchemas";
import {
  ColumnMapping,
  detectMapping,
  isMappingComplete,
  normalizeRow,
  parseCsvBuffer,
  parseStatementDate,
  sanitizeFilename,
  sha256,
  suggestCategoryName,
} from "./csvImportParser";

const RETENTION_DAYS = 7;

export type PublicImportBatch = {
  id: string;
  accountId: string;
  originalFilename: string;
  storedFilename: string;
  sha256: string;
  byteSize: number;
  status: ImportBatchStatus;
  mapping: ColumnMapping | null;
  detectedHeaders: string[];
  rowCount: number;
  readyCount: number;
  invalidCount: number;
  skippedCount: number;
  duplicateCount: number;
  committedCount: number;
  committedAt: Date | null;
  expiresAt: Date;
  result: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
};

export type PublicImportRow = {
  id: string;
  rowNumber: number;
  transactionDate: Date | null;
  description: string | null;
  merchant: string | null;
  amount: string | null;
  direction: ImportRow["direction"];
  externalRef: string | null;
  categoryId: string | null;
  status: ImportRowStatus;
  reviewAction: string | null;
  validationErrors: string[];
  duplicateExpenseId: string | null;
  duplicateIncomeId: string | null;
  committedExpenseId: string | null;
  committedIncomeId: string | null;
};

function toPublicBatch(batch: ImportBatch): PublicImportBatch {
  return {
    id: batch.id,
    accountId: batch.accountId,
    originalFilename: batch.originalFilename,
    storedFilename: batch.storedFilename,
    sha256: batch.sha256,
    byteSize: batch.byteSize,
    status: batch.status,
    mapping: (batch.mapping as ColumnMapping | null) ?? null,
    detectedHeaders: batch.detectedHeaders,
    rowCount: batch.rowCount,
    readyCount: batch.readyCount,
    invalidCount: batch.invalidCount,
    skippedCount: batch.skippedCount,
    duplicateCount: batch.duplicateCount,
    committedCount: batch.committedCount,
    committedAt: batch.committedAt,
    expiresAt: batch.expiresAt,
    result: batch.result,
    createdAt: batch.createdAt,
    updatedAt: batch.updatedAt,
  };
}

function toPublicRow(row: ImportRow): PublicImportRow {
  const errors = Array.isArray(row.validationErrors)
    ? (row.validationErrors as string[])
    : [];
  return {
    id: row.id,
    rowNumber: row.rowNumber,
    transactionDate: row.transactionDate,
    description: row.description,
    merchant: row.merchant,
    amount: row.amount ? new Prisma.Decimal(row.amount).toFixed(2) : null,
    direction: row.direction,
    externalRef: row.externalRef,
    categoryId: row.categoryId,
    status: row.status,
    reviewAction: row.reviewAction,
    validationErrors: errors,
    duplicateExpenseId: row.duplicateExpenseId,
    duplicateIncomeId: row.duplicateIncomeId,
    committedExpenseId: row.committedExpenseId,
    committedIncomeId: row.committedIncomeId,
  };
}

function recount(rows: Array<Pick<ImportRow, "status">>) {
  return {
    rowCount: rows.length,
    readyCount: rows.filter((row) => row.status === ImportRowStatus.READY).length,
    invalidCount: rows.filter((row) => row.status === ImportRowStatus.INVALID).length,
    skippedCount: rows.filter((row) => row.status === ImportRowStatus.SKIPPED).length,
    duplicateCount: rows.filter((row) => row.status === ImportRowStatus.DUPLICATE_CANDIDATE)
      .length,
    committedCount: rows.filter((row) => row.status === ImportRowStatus.COMMITTED).length,
  };
}

async function requireOwnedAccount(accountId: string, userId: string) {
  const account = await accountRepository.findByIdForUser(accountId, userId);
  if (!account) {
    throw new NotFoundError("Account not found");
  }
  if (account.archivedAt) {
    throw new ValidationError("Cannot import into an archived account");
  }
  return account;
}

async function requireBatch(id: string, userId: string): Promise<ImportBatch> {
  const batch = await importRepository.findBatchByIdForUser(id, userId);
  if (!batch) {
    throw new NotFoundError("Import batch not found");
  }
  if (
    batch.status !== ImportBatchStatus.COMMITTED &&
    batch.expiresAt.getTime() < Date.now()
  ) {
    if (batch.status !== ImportBatchStatus.CANCELLED) {
      await importRepository.updateBatch(batch.id, { status: ImportBatchStatus.CANCELLED });
    }
    throw new ValidationError("Import batch has expired");
  }
  return batch;
}

function parseMappingJson(raw: string | undefined): ColumnMapping | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    return JSON.parse(raw) as ColumnMapping;
  } catch {
    throw new ValidationError("mapping must be valid JSON");
  }
}

async function loadCategories(userId: string): Promise<Category[]> {
  return categoryRepository.findManyForUser({
    userId,
    includeArchived: false,
  });
}

function matchCategory(
  categories: Category[],
  direction: "DEBIT" | "CREDIT",
  description: string,
): string | null {
  const suggested = suggestCategoryName(description, direction);
  if (!suggested) {
    return null;
  }
  const type = suggested.type === "EXPENSE" ? CategoryType.EXPENSE : CategoryType.INCOME;
  const match = categories.find(
    (category) =>
      !category.archivedAt &&
      category.type === type &&
      category.name.toLowerCase() === suggested.name.toLowerCase() &&
      category.parentId === null,
  );
  return match?.id ?? null;
}

async function decorateRow(
  row: ReturnType<typeof normalizeRow>,
  input: { userId: string; accountId: string; categories: Category[] },
): Promise<{
  status: ImportRowStatus;
  categoryId: string | null;
  duplicateExpenseId: string | null;
  duplicateIncomeId: string | null;
  validationErrors: string[];
}> {
  const errors = [...row.validationErrors];
  if (errors.length > 0 || !row.direction || !row.amount || !row.transactionDate) {
    return {
      status: ImportRowStatus.INVALID,
      categoryId: null,
      duplicateExpenseId: null,
      duplicateIncomeId: null,
      validationErrors: errors,
    };
  }

  const categoryId = matchCategory(input.categories, row.direction, row.description ?? "");
  if (!categoryId) {
    errors.push("Category is required");
  }

  let duplicateExpenseId: string | null = null;
  let duplicateIncomeId: string | null = null;
  if (row.direction === "DEBIT") {
    const duplicate = await expenseRepository.findDuplicateCandidate({
      userId: input.userId,
      accountId: input.accountId,
      fingerprint: row.fingerprint,
      externalRef: row.externalRef,
    });
    duplicateExpenseId = duplicate?.id ?? null;
  } else {
    const duplicate = await incomeRepository.findDuplicateCandidate({
      userId: input.userId,
      accountId: input.accountId,
      fingerprint: row.fingerprint,
      externalRef: row.externalRef,
    });
    duplicateIncomeId = duplicate?.id ?? null;
  }

  if (duplicateExpenseId || duplicateIncomeId) {
    return {
      status: ImportRowStatus.DUPLICATE_CANDIDATE,
      categoryId,
      duplicateExpenseId,
      duplicateIncomeId,
      validationErrors: errors,
    };
  }

  if (errors.length > 0) {
    return {
      status: ImportRowStatus.INVALID,
      categoryId,
      duplicateExpenseId: null,
      duplicateIncomeId: null,
      validationErrors: errors,
    };
  }

  return {
    status: ImportRowStatus.READY,
    categoryId,
    duplicateExpenseId: null,
    duplicateIncomeId: null,
    validationErrors: [],
  };
}

async function persistNormalizedRows(
  batch: ImportBatch,
  records: Record<string, string>[],
  mapping: ColumnMapping,
  userId: string,
): Promise<ImportBatch> {
  const categories = await loadCategories(userId);
  const normalized = records.map((record, index) =>
    normalizeRow({
      rowNumber: index + 1,
      record,
      mapping,
      accountId: batch.accountId,
    }),
  );

  const decorated: Array<{
    normalized: ReturnType<typeof normalizeRow>;
    status: ImportRowStatus;
    categoryId: string | null;
    duplicateExpenseId: string | null;
    duplicateIncomeId: string | null;
    validationErrors: string[];
  }> = [];

  const seenFingerprints = new Set<string>();
  const seenRefs = new Set<string>();

  for (const row of normalized) {
    const extraErrors: string[] = [];
    if (row.fingerprint && seenFingerprints.has(row.fingerprint)) {
      extraErrors.push("Duplicate of another row in this file");
    }
    if (row.externalRef && seenRefs.has(row.externalRef)) {
      extraErrors.push("Duplicate reference in this file");
    }
    if (row.fingerprint) {
      seenFingerprints.add(row.fingerprint);
    }
    if (row.externalRef) {
      seenRefs.add(row.externalRef);
    }

    const decoratedRow = await decorateRow(
      { ...row, validationErrors: [...row.validationErrors, ...extraErrors] },
      { userId, accountId: batch.accountId, categories },
    );
    decorated.push({ normalized: row, ...decoratedRow });
  }

  await prisma.$transaction(async (tx) => {
    await importRepository.deleteRowsForBatch(batch.id, tx);
    await importRepository.createRows(
      decorated.map((row) => ({
        batchId: batch.id,
        rowNumber: row.normalized.rowNumber,
        raw: row.normalized.raw,
        transactionDate: row.normalized.transactionDate,
        description: row.normalized.description,
        merchant: row.normalized.merchant,
        amount: row.normalized.amount,
        direction: row.normalized.direction,
        externalRef: row.normalized.externalRef,
        fingerprint: row.normalized.fingerprint,
        categoryId: row.categoryId,
        status: row.status,
        validationErrors: row.validationErrors,
        duplicateExpenseId: row.duplicateExpenseId,
        duplicateIncomeId: row.duplicateIncomeId,
      })),
      tx,
    );
    const counts = recount(decorated.map((row) => ({ status: row.status })));
    await importRepository.updateBatch(
      batch.id,
      {
        mapping,
        status: ImportBatchStatus.READY,
        ...counts,
      },
      tx,
    );
  });

  const updated = await importRepository.findBatchByIdForUser(batch.id, userId);
  if (!updated) {
    throw new NotFoundError("Import batch not found");
  }
  return updated;
}

export const importService = {
  async list(userId: string, query: ListImportsQuery) {
    const skip = (query.page - 1) * query.limit;
    const [batches, total] = await Promise.all([
      importRepository.listBatchesForUser({ userId, skip, take: query.limit }),
      importRepository.countBatchesForUser(userId),
    ]);
    return {
      imports: batches.map(toPublicBatch),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  },

  async getById(userId: string, id: string): Promise<PublicImportBatch> {
    const batch = await requireBatch(id, userId);
    return toPublicBatch(batch);
  },

  async listRows(userId: string, id: string, query: ListImportRowsQuery) {
    await requireBatch(id, userId);
    const skip = (query.page - 1) * query.limit;
    const status = query.status as ImportRowStatus | undefined;
    const [rows, total] = await Promise.all([
      importRepository.listRows({ batchId: id, status, skip, take: query.limit }),
      importRepository.countRows(id, status),
    ]);
    return {
      rows: rows.map(toPublicRow),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  },

  async createFromUpload(input: {
    userId: string;
    accountId: string;
    file: { originalname: string; buffer: Buffer; size: number };
    mappingJson?: string;
  }): Promise<PublicImportBatch> {
    await requireOwnedAccount(input.accountId, input.userId);
    if (input.file.size > env.IMPORT_MAX_BYTES) {
      throw new ValidationError("File exceeds the maximum size");
    }

    const digest = sha256(input.file.buffer);
    const existing = await importRepository.findOpenBatchByHash({
      userId: input.userId,
      accountId: input.accountId,
      sha256: digest,
    });
    if (existing) {
      return toPublicBatch(existing);
    }

    let table;
    try {
      table = parseCsvBuffer(input.file.buffer, env.IMPORT_MAX_ROWS);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to parse CSV";
      if (message.toLowerCase().includes("utf")) {
        throw new ValidationError("CSV must be valid UTF-8");
      }
      throw new ValidationError(message);
    }

    const provided = parseMappingJson(input.mappingJson);
    const mapping =
      provided && isMappingComplete(provided) ? provided : detectMapping(table.headers);
    const storedFilename = sanitizeFilename(input.file.originalname);
    const expiresAt = new Date(Date.now() + RETENTION_DAYS * 24 * 60 * 60 * 1000);

    const batch = await importRepository.createBatch({
      userId: input.userId,
      accountId: input.accountId,
      originalFilename: input.file.originalname.slice(0, 200),
      storedFilename,
      sha256: digest,
      byteSize: input.file.size,
      status: mapping ? ImportBatchStatus.READY : ImportBatchStatus.NEEDS_MAPPING,
      mapping: mapping ?? null,
      detectedHeaders: table.headers,
      expiresAt,
    });

    if (!mapping) {
      await importRepository.createRows(
        table.records.map((record, index) => ({
          batchId: batch.id,
          rowNumber: index + 1,
          raw: record,
          transactionDate: null,
          description: null,
          merchant: null,
          amount: null,
          direction: null,
          externalRef: null,
          fingerprint: null,
          categoryId: null,
          status: ImportRowStatus.PENDING,
          validationErrors: ["Column mapping required"],
        })),
      );
      await importRepository.updateBatch(batch.id, { rowCount: table.records.length });
      const created = await importRepository.findBatchByIdForUser(batch.id, input.userId);
      return toPublicBatch(created!);
    }

    const updated = await persistNormalizedRows(batch, table.records, mapping, input.userId);
    return toPublicBatch(updated);
  },

  async applyMapping(
    userId: string,
    id: string,
    mapping: ColumnMappingBody,
  ): Promise<PublicImportBatch> {
    const batch = await requireBatch(id, userId);
    if (
      batch.status === ImportBatchStatus.COMMITTED ||
      batch.status === ImportBatchStatus.COMMITTING
    ) {
      throw new ValidationError("Cannot remap a committed import");
    }
    if (!isMappingComplete(mapping)) {
      throw new ValidationError("Incomplete column mapping");
    }

    const rows = await importRepository.findRowsByBatch(batch.id);
    const records = rows.map((row) => row.raw as Record<string, string>);
    const updated = await persistNormalizedRows(batch, records, mapping, userId);
    return toPublicBatch(updated);
  },

  async patchRow(
    userId: string,
    batchId: string,
    rowId: string,
    input: PatchImportRowBody,
  ): Promise<PublicImportRow> {
    const batch = await requireBatch(batchId, userId);
    if (batch.status !== ImportBatchStatus.READY) {
      throw new ValidationError("Import is not editable");
    }
    const row = await importRepository.findRowByIdForUser(rowId, batchId, userId);
    if (!row) {
      throw new NotFoundError("Import row not found");
    }

    if (input.action === "SKIP") {
      const updated = await importRepository.updateRow(row.id, {
        status: ImportRowStatus.SKIPPED,
        reviewAction: "SKIP",
      });
      await refreshCounts(batch.id);
      return toPublicRow(updated);
    }

    if (input.action === "UNSKIP" || input.action === "KEEP" || input.categoryId !== undefined) {
      let categoryId = input.categoryId === undefined ? row.categoryId : input.categoryId;
      if (categoryId) {
        const category = await categoryRepository.findByIdForUser(categoryId, userId);
        if (!category || category.archivedAt) {
          throw new NotFoundError("Category not found");
        }
        const expected =
          (input.action === "KEEP" ? row.direction : row.direction) === "CREDIT"
            ? CategoryType.INCOME
            : CategoryType.EXPENSE;
        if (row.direction === "CREDIT" && category.type !== CategoryType.INCOME) {
          throw new ValidationError("Income rows require an INCOME category");
        }
        if (row.direction === "DEBIT" && category.type !== CategoryType.EXPENSE) {
          throw new ValidationError("Expense rows require an EXPENSE category");
        }
        void expected;
      }

      const description = input.description ?? row.description;
      const transactionDate = input.transactionDate
        ? parseStatementDate(input.transactionDate) ?? new Date(input.transactionDate)
        : row.transactionDate;

      const nextStatus =
        input.action === "KEEP"
          ? ImportRowStatus.READY
          : categoryId && description && transactionDate && row.amount && row.direction
            ? ImportRowStatus.READY
            : row.status === ImportRowStatus.SKIPPED
              ? ImportRowStatus.READY
              : row.status;

      const updated = await importRepository.updateRow(row.id, {
        categoryId,
        description,
        merchant: input.merchant === undefined ? row.merchant : input.merchant,
        transactionDate,
        status:
          input.action === "KEEP"
            ? ImportRowStatus.READY
            : nextStatus === ImportRowStatus.SKIPPED
              ? ImportRowStatus.READY
              : nextStatus,
        reviewAction: input.action === "KEEP" ? "KEEP" : row.reviewAction,
        validationErrors:
          categoryId && description && transactionDate ? [] : row.validationErrors,
      });
      await refreshCounts(batch.id);
      return toPublicRow(updated);
    }

    const updated = await importRepository.updateRow(row.id, {
      description: input.description ?? row.description,
      merchant: input.merchant === undefined ? row.merchant : input.merchant,
      transactionDate: input.transactionDate
        ? new Date(input.transactionDate)
        : row.transactionDate,
    });
    return toPublicRow(updated);
  },

  async commit(userId: string, id: string): Promise<PublicImportBatch> {
    const batch = await requireBatch(id, userId);
    if (batch.status === ImportBatchStatus.COMMITTED) {
      return toPublicBatch(batch);
    }
    if (batch.status === ImportBatchStatus.COMMITTING) {
      throw new ConflictError("Import commit is already in progress");
    }
    if (batch.status !== ImportBatchStatus.READY) {
      throw new ValidationError("Import is not ready to commit");
    }

    const claimed = await prisma.importBatch.updateMany({
      where: { id: batch.id, userId, status: ImportBatchStatus.READY },
      data: { status: ImportBatchStatus.COMMITTING },
    });
    if (claimed.count === 0) {
      const latest = await requireBatch(id, userId);
      if (latest.status === ImportBatchStatus.COMMITTED) {
        return toPublicBatch(latest);
      }
      throw new ConflictError("Import commit is already in progress");
    }

    try {
      const committed = await prisma.$transaction(
        async (tx) => {
          const rows = await importRepository.findRowsByBatch(batch.id, tx);
          const eligible = rows.filter(
            (row) =>
              row.status === ImportRowStatus.READY ||
              (row.status === ImportRowStatus.DUPLICATE_CANDIDATE &&
                row.reviewAction === "KEEP"),
          );
          if (eligible.length === 0) {
            throw new ValidationError("No eligible rows to commit");
          }
          for (const row of eligible) {
            if (!row.categoryId || !row.amount || !row.direction || !row.transactionDate) {
              throw new ValidationError(`Row ${row.rowNumber} is missing required fields`);
            }
          }

          let expenseTotal = new Prisma.Decimal(0);
          let incomeTotal = new Prisma.Decimal(0);

          for (const row of eligible) {
            if (row.direction === "DEBIT") {
              const expense = await expenseRepository.create(
                {
                  userId,
                  accountId: batch.accountId,
                  categoryId: row.categoryId!,
                  amount: row.amount!,
                  merchant: row.merchant,
                  description: row.description,
                  transactionDate: row.transactionDate!,
                  importRowId: row.id,
                  externalRef: row.externalRef,
                  importFingerprint: row.fingerprint,
                },
                tx,
              );
              expenseTotal = expenseTotal.plus(row.amount!);
              await tx.importRow.update({
                where: { id: row.id },
                data: {
                  status: ImportRowStatus.COMMITTED,
                  committedExpenseId: expense.id,
                },
              });
            } else {
              const income = await incomeRepository.create(
                {
                  userId,
                  accountId: batch.accountId,
                  categoryId: row.categoryId!,
                  amount: row.amount!,
                  source: row.merchant,
                  description: row.description,
                  transactionDate: row.transactionDate!,
                  importRowId: row.id,
                  externalRef: row.externalRef,
                  importFingerprint: row.fingerprint,
                },
                tx,
              );
              incomeTotal = incomeTotal.plus(row.amount!);
              await tx.importRow.update({
                where: { id: row.id },
                data: {
                  status: ImportRowStatus.COMMITTED,
                  committedIncomeId: income.id,
                },
              });
            }
          }

          const net = incomeTotal.minus(expenseTotal);
          await accountRepository.adjustBalance(batch.accountId, net, tx);

          const refreshed = await tx.importRow.findMany({ where: { batchId: batch.id } });
          const counts = recount(refreshed);
          const result = {
            committed: eligible.length,
            skipped: counts.skippedCount,
            invalid: counts.invalidCount,
            duplicatesKept: eligible.filter((row) => row.reviewAction === "KEEP").length,
          };

          return tx.importBatch.update({
            where: { id: batch.id },
            data: {
              status: ImportBatchStatus.COMMITTED,
              committedAt: new Date(),
              result,
              ...counts,
              committedCount: eligible.length,
            },
          });
        },
        { timeout: 30_000 },
      );
      return toPublicBatch(committed);
    } catch (error) {
      await prisma.importBatch.updateMany({
        where: { id: batch.id, status: ImportBatchStatus.COMMITTING },
        data: { status: ImportBatchStatus.READY },
      });
      throw error;
    }
  },

  async cancel(userId: string, id: string): Promise<PublicImportBatch> {
    const batch = await requireBatch(id, userId);
    if (batch.status === ImportBatchStatus.COMMITTED) {
      throw new ValidationError("Cannot cancel a committed import");
    }
    if (batch.status === ImportBatchStatus.COMMITTING) {
      throw new ConflictError("Cannot cancel a commit in progress");
    }
    const updated = await importRepository.updateBatch(batch.id, {
      status: ImportBatchStatus.CANCELLED,
    });
    return toPublicBatch(updated);
  },
};

async function refreshCounts(batchId: string): Promise<void> {
  const rows = await importRepository.findRowsByBatch(batchId);
  await importRepository.updateBatch(batchId, recount(rows));
}
