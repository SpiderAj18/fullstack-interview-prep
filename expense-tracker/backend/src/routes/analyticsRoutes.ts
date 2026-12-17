import { Router } from "express";
import { analyticsController } from "../controllers/analyticsController";
import { authenticate } from "../middleware/auth";
import { requireAuth } from "../middleware/requireAuth";

export const analyticsRouter = Router();

analyticsRouter.use(authenticate, requireAuth);
analyticsRouter.get("/summary", analyticsController.summary);
