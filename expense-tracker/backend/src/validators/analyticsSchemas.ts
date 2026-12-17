import { z } from "zod";

export const analyticsSummaryQuerySchema = z
  .object({
    from: z
      .string()
      .trim()
      .optional()
      .refine((value) => value === undefined || !Number.isNaN(Date.parse(value)), {
        message: "Invalid from date",
      })
      .transform((value) => (value ? new Date(value) : undefined)),
    to: z
      .string()
      .trim()
      .optional()
      .refine((value) => value === undefined || !Number.isNaN(Date.parse(value)), {
        message: "Invalid to date",
      })
      .transform((value) => (value ? new Date(value) : undefined)),
    accountId: z.string().cuid().optional(),
  })
  .strict();

export type AnalyticsSummaryQuery = z.infer<typeof analyticsSummaryQuerySchema>;
