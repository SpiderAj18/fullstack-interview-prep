import { Prisma } from "@prisma/client";
import { analyticsRepository } from "../repositories/analyticsRepository";
import type { AnalyticsSummaryQuery } from "../validators/analyticsSchemas";

export type AnalyticsSummary = {
  totalExpenses: string;
  totalIncome: string;
  netCashFlow: string;
  transferVolume: string;
};

function money(value: Prisma.Decimal): string {
  return value.toFixed(2);
}

export const analyticsService = {
  async summary(userId: string, query: AnalyticsSummaryQuery): Promise<AnalyticsSummary> {
    const filters = {
      userId,
      from: query.from,
      to: query.to,
      accountId: query.accountId,
    };
    const [expenses, income, transfers] = await Promise.all([
      analyticsRepository.sumExpenses(filters),
      analyticsRepository.sumIncomes(filters),
      analyticsRepository.sumTransfers({
        userId,
        from: query.from,
        to: query.to,
      }),
    ]);

    return {
      totalExpenses: money(expenses),
      totalIncome: money(income),
      netCashFlow: money(income.minus(expenses)),
      transferVolume: money(transfers),
    };
  },
};
