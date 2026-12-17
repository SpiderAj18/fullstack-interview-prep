import { NextFunction, Request, Response } from "express";
import { redis } from "../config/redis";
import { TooManyRequestsError } from "../utils/errors";

const WINDOW_SECONDS = 60 * 60;
const MAX_REQUESTS = 20;

export async function importRateLimit(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      next();
      return;
    }

    const hour = new Date().toISOString().slice(0, 13);
    const key = `rl:imports:${userId}:${hour}`;
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, WINDOW_SECONDS);
    }
    if (count > MAX_REQUESTS) {
      throw new TooManyRequestsError("Import rate limit exceeded. Try again later.");
    }
    next();
  } catch (error) {
    next(error);
  }
}
