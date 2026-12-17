import { NextFunction, Request, Response } from "express";
import multer from "multer";
import { importService } from "../services/importService";
import { ValidationError } from "../utils/errors";
import {
  columnMappingSchema,
  idempotencyKeySchema,
  importIdParamSchema,
  importRowParamsSchema,
  listImportRowsQuerySchema,
  listImportsQuerySchema,
  patchImportRowBodySchema,
} from "../validators/importSchemas";
import { idempotencyService } from "../services/idempotencyService";

function multerError(error: unknown): unknown {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return new ValidationError("File exceeds the maximum size");
    }
    return new ValidationError("Invalid file upload");
  }
  return error;
}

export const importController = {
  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = listImportsQuerySchema.parse(req.query);
      const result = await importService.list(req.user!.userId, query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.file) {
        throw new ValidationError("CSV file is required");
      }
      const accountId = zCuid(req.body?.accountId);
      const batch = await importService.createFromUpload({
        userId: req.user!.userId,
        accountId,
        file: {
          originalname: req.file.originalname,
          buffer: req.file.buffer,
          size: req.file.size,
        },
        mappingJson: typeof req.body?.mapping === "string" ? req.body.mapping : undefined,
      });
      res.status(201).json({ import: batch });
    } catch (error) {
      next(multerError(error));
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = importIdParamSchema.parse(req.params);
      const batch = await importService.getById(req.user!.userId, id);
      res.status(200).json({ import: batch });
    } catch (error) {
      next(error);
    }
  },

  async listRows(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = importIdParamSchema.parse(req.params);
      const query = listImportRowsQuerySchema.parse(req.query);
      const result = await importService.listRows(req.user!.userId, id, query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async applyMapping(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = importIdParamSchema.parse(req.params);
      const mapping = columnMappingSchema.parse(req.body);
      const batch = await importService.applyMapping(req.user!.userId, id, mapping);
      res.status(200).json({ import: batch });
    } catch (error) {
      next(error);
    }
  },

  async patchRow(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id, rowId } = importRowParamsSchema.parse(req.params);
      const body = patchImportRowBodySchema.parse(req.body);
      const row = await importService.patchRow(req.user!.userId, id, rowId, body);
      res.status(200).json({ row });
    } catch (error) {
      next(error);
    }
  },

  async commit(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = importIdParamSchema.parse(req.params);
      const idempotencyKey = idempotencyKeySchema.parse(
        req.header("Idempotency-Key") ?? undefined,
      );
      const replayBody = { id };
      if (idempotencyKey) {
        const replay = await idempotencyService.getReplay(
          req.user!.userId,
          idempotencyKey,
          replayBody,
        );
        if (replay) {
          res.status(replay.statusCode).json(replay.body);
          return;
        }
      }

      const batch = await importService.commit(req.user!.userId, id);
      const responseBody = { import: batch };
      if (idempotencyKey) {
        await idempotencyService.store(req.user!.userId, idempotencyKey, replayBody, {
          statusCode: 200,
          body: responseBody,
        });
      }
      res.status(200).json(responseBody);
    } catch (error) {
      next(error);
    }
  },

  async cancel(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = importIdParamSchema.parse(req.params);
      const batch = await importService.cancel(req.user!.userId, id);
      res.status(200).json({ import: batch });
    } catch (error) {
      next(error);
    }
  },
};

function zCuid(value: unknown): string {
  if (typeof value !== "string" || !/^c[a-z0-9]{24,}$/i.test(value)) {
    throw new ValidationError("accountId is required");
  }
  return value;
}
