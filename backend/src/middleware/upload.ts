import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { env } from '../config/env.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
    files: 20,
    fields: 10,
  },
});

export function uploadMany(field: string) {
  return upload.array(field, 20);
}

export function requireFiles(req: Request, res: Response, next: NextFunction) {
  const files = req.files as Express.Multer.File[] | undefined;
  if (!files || files.length === 0) {
    res.status(400).json({
      error: { code: 'NO_FILES', message: 'Attach at least one file in the "files" field.' },
    });
    return;
  }
  next();
}
