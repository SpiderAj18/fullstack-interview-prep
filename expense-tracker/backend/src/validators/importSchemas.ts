import { z } from "zod";

export const importIdParamSchema = z
  .object({
    id: z.string().cuid(),
  })
  .strict();

export const importRowParamsSchema = z
  .object({
    id: z.string().cuid(),
    rowId: z.string().cuid(),
  })
  .strict();

export const listImportsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(50).optional().default(20),
  })
  .strict();

export type ListImportsQuery = z.infer<typeof listImportsQuerySchema>;

export const listImportRowsQuerySchema = z
  .object({
    status: z
      .enum(["READY", "INVALID", "SKIPPED", "DUPLICATE_CANDIDATE", "COMMITTED", "PENDING"])
      .optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  })
  .strict();

export type ListImportRowsQuery = z.infer<typeof listImportRowsQuerySchema>;

export const columnMappingSchema = z
  .object({
    date: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(80),
    debit: z.string().trim().min(1).max(80).optional(),
    credit: z.string().trim().min(1).max(80).optional(),
    amount: z.string().trim().min(1).max(80).optional(),
    type: z.string().trim().min(1).max(80).optional(),
    reference: z.string().trim().min(1).max(80).optional(),
    merchant: z.string().trim().min(1).max(80).optional(),
  })
  .strict()
  .refine(
    (data) =>
      Boolean(data.debit && data.credit) ||
      Boolean(data.amount && data.type) ||
      Boolean(data.amount),
    { message: "Mapping must include debit+credit or amount" },
  );

export type ColumnMappingBody = z.infer<typeof columnMappingSchema>;

export const patchImportRowBodySchema = z
  .object({
    categoryId: z.string().cuid().optional().nullable(),
    action: z.enum(["SKIP", "KEEP", "UNSKIP"]).optional(),
    description: z.string().trim().min(1).max(500).optional(),
    merchant: z.string().trim().max(200).optional().nullable(),
    transactionDate: z
      .string()
      .trim()
      .refine((value) => !Number.isNaN(Date.parse(value)), { message: "Invalid transactionDate" })
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.categoryId !== undefined ||
      data.action !== undefined ||
      data.description !== undefined ||
      data.merchant !== undefined ||
      data.transactionDate !== undefined,
    { message: "At least one field is required" },
  );

export type PatchImportRowBody = z.infer<typeof patchImportRowBodySchema>;

export const idempotencyKeySchema = z.string().trim().min(1).max(128).optional();
