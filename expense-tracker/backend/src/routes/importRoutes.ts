import { NextFunction, Request, Response, Router } from "express";
import multer from "multer";
import { importController } from "../controllers/importController";
import { authenticate } from "../middleware/auth";
import { importRateLimit } from "../middleware/importRateLimit";
import { importUpload } from "../middleware/importUpload";
import { requireAuth } from "../middleware/requireAuth";
import { ValidationError } from "../utils/errors";

function handleCsvUpload(req: Request, res: Response, next: NextFunction): void {
  importUpload(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      next(new ValidationError("File exceeds the maximum size"));
      return;
    }
    next(error instanceof Error ? error : new ValidationError("Invalid file upload"));
  });
}

export const importRouter = Router();

importRouter.use(authenticate, requireAuth);

importRouter.get("/", importController.list);
importRouter.post("/", importRateLimit, handleCsvUpload, importController.create);
importRouter.get("/:id", importController.getById);
importRouter.get("/:id/rows", importController.listRows);
importRouter.post("/:id/mapping", importController.applyMapping);
importRouter.patch("/:id/rows/:rowId", importController.patchRow);
importRouter.post("/:id/commit", importRateLimit, importController.commit);
importRouter.post("/:id/cancel", importController.cancel);
