import { NextFunction, Request, Response } from "express";
import { analyticsService } from "../services/analyticsService";
import { analyticsSummaryQuerySchema } from "../validators/analyticsSchemas";

export const analyticsController = {
  async summary(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = analyticsSummaryQuerySchema.parse(req.query);
      const summary = await analyticsService.summary(req.user!.userId, query);
      res.status(200).json({ summary });
    } catch (error) {
      next(error);
    }
  },
};
