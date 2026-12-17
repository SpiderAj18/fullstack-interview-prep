import {
  ImportBatch,
  ImportBatchStatus,
  ImportRow,
  ImportRowStatus,
  Prisma,
} from "@prisma/client";
import { prisma } from "../config/database";

export type CreateImportBatchInput = {
  userId: string;
  accountId: string;
  originalFilename: string;
  storedFilename: string;
  sha256: string;
  byteSize: number;
  status: ImportBatchStatus;
  mapping: Prisma.InputJsonValue | null;
  detectedHeaders: string[];
  expiresAt: Date;
};

export type CreateImportRowInput = {
  batchId: string;
  rowNumber: number;
  raw: Prisma.InputJsonValue;
  transactionDate: Date | null;
  description: string | null;
  merchant: string | null;
  amount: Prisma.Decimal | string | null;
  direction: ImportRow["direction"];
  externalRef: string | null;
  fingerprint: string | null;
  categoryId: string | null;
  status: ImportRowStatus;
  validationErrors: Prisma.InputJsonValue;
  duplicateExpenseId?: string | null;
  duplicateIncomeId?: string | null;
};

export const importRepository = {
  async findBatchByIdForUser(id: string, userId: string): Promise<ImportBatch | null> {
    return prisma.importBatch.findFirst({
      where: { id, userId },
    });
  },

  async findOpenBatchByHash(input: {
    userId: string;
    accountId: string;
    sha256: string;
  }): Promise<ImportBatch | null> {
    return prisma.importBatch.findFirst({
      where: {
        userId: input.userId,
        accountId: input.accountId,
        sha256: input.sha256,
        status: { in: [ImportBatchStatus.NEEDS_MAPPING, ImportBatchStatus.READY] },
      },
      orderBy: { createdAt: "desc" },
    });
  },

  async listBatchesForUser(input: {
    userId: string;
    skip: number;
    take: number;
  }): Promise<ImportBatch[]> {
    return prisma.importBatch.findMany({
      where: { userId: input.userId },
      orderBy: { createdAt: "desc" },
      skip: input.skip,
      take: input.take,
    });
  },

  async countBatchesForUser(userId: string): Promise<number> {
    return prisma.importBatch.count({ where: { userId } });
  },

  async createBatch(
    input: CreateImportBatchInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ImportBatch> {
    const client = tx ?? prisma;
    return client.importBatch.create({
      data: {
        userId: input.userId,
        accountId: input.accountId,
        originalFilename: input.originalFilename,
        storedFilename: input.storedFilename,
        sha256: input.sha256,
        byteSize: input.byteSize,
        status: input.status,
        mapping: input.mapping ?? Prisma.JsonNull,
        detectedHeaders: input.detectedHeaders,
        expiresAt: input.expiresAt,
      },
    });
  },

  async updateBatch(
    id: string,
    data: Prisma.ImportBatchUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ImportBatch> {
    const client = tx ?? prisma;
    return client.importBatch.update({
      where: { id },
      data,
    });
  },

  async createRows(
    rows: CreateImportRowInput[],
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? prisma;
    await client.importRow.createMany({ data: rows });
  },

  async deleteRowsForBatch(batchId: string, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx ?? prisma;
    await client.importRow.deleteMany({ where: { batchId } });
  },

  async findRowByIdForUser(
    rowId: string,
    batchId: string,
    userId: string,
  ): Promise<(ImportRow & { batch: ImportBatch }) | null> {
    return prisma.importRow.findFirst({
      where: {
        id: rowId,
        batchId,
        batch: { userId },
      },
      include: { batch: true },
    });
  },

  async listRows(input: {
    batchId: string;
    status?: ImportRowStatus;
    skip: number;
    take: number;
  }): Promise<ImportRow[]> {
    return prisma.importRow.findMany({
      where: {
        batchId: input.batchId,
        ...(input.status ? { status: input.status } : {}),
      },
      orderBy: { rowNumber: "asc" },
      skip: input.skip,
      take: input.take,
    });
  },

  async countRows(batchId: string, status?: ImportRowStatus): Promise<number> {
    return prisma.importRow.count({
      where: {
        batchId,
        ...(status ? { status } : {}),
      },
    });
  },

  async findRowsByBatch(
    batchId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ImportRow[]> {
    const client = tx ?? prisma;
    return client.importRow.findMany({
      where: { batchId },
      orderBy: { rowNumber: "asc" },
    });
  },

  async updateRow(
    id: string,
    data: Prisma.ImportRowUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ImportRow> {
    const client = tx ?? prisma;
    return client.importRow.update({
      where: { id },
      data,
    });
  },
};
