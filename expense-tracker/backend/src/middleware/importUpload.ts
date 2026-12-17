import multer from "multer";
import { env } from "../config/env";
import { ValidationError } from "../utils/errors";

export const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.IMPORT_MAX_BYTES,
    files: 1,
  },
  fileFilter(_req, file, cb) {
    const name = file.originalname.toLowerCase();
    const mime = (file.mimetype || "").toLowerCase();
    const mimeOk =
      mime === "text/csv" ||
      mime === "application/csv" ||
      mime === "application/vnd.ms-excel" ||
      mime === "application/octet-stream" ||
      mime === "";
    if (!name.endsWith(".csv") || !mimeOk) {
      cb(new ValidationError("Only CSV files are supported"));
      return;
    }
    cb(null, true);
  },
}).single("file");
