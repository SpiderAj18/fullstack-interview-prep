import { Prisma } from "@prisma/client";
import { prisma } from "../config/database";

export const analyticsRepository = {
  async sumExpenses(input: {
    userId: string;
    from?: Date;
    to?: Date;
    accountId?: string;
  }): Promise<Prisma.Decimal> {
    const result = await prisma.expense.aggregate({
      _sum: { amount: true },
      where: {
        userId: input.userId,
        archivedAt: null,
        ...(input.accountId ? { accountId: input.accountId } : {}),
        ...(input.from || input.to
          ? {
              transactionDate: {
                ...(input.from ? { gte: input.from } : {}),
                ...(input.to ? { lte: input.to } : {}),
              },
            }
          : {}),
      },
    });
    return result._sum.amount ?? new Prisma.Decimal(0);
  },

  async sumIncomes(input: {
    userId: string;
    from?: Date;
    to?: Date;
    accountId?: string;
  }): Promise<Prisma.Decimal> {
    const result = await prisma.income.aggregate({
      _sum: { amount: true },
      where: {
        userId: input.userId,
        archivedAt: null,
        ...(input.accountId ? { accountId: input.accountId } : {}),
        ...(input.from || input.to
          ? {
              transactionDate: {
                ...(input.from ? { gte: input.from } : {}),
                ...(input.to ? { lte: input.to } : {}),
              },
            }
          : {}),
      },
    });
    return result._sum.amount ?? new Prisma.Decimal(0);
  },

  async sumTransfers(input: {
    userId: string;
    from?: Date;
    to?: Date;
  }): Promise<Prisma.Decimal> {
    const result = await prisma.transfer.aggregate({
      _sum: { amount: true },
      where: {
        userId: input.userId,
        archivedAt: null,
        ...(input.from || input.to
          ? {
              transactionDate: {
                ...(input.from ? { gte: input.from } : {}),
                ...(input.to ? { lte: input.to } : {}),
              },
            }
          : {}),
      },
    });
    return result._sum.amount ?? new Prisma.Decimal(0);
  },
};
