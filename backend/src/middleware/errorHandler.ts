import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';

import { AppError, ReferralVersionConflictError } from '../common/errors.js';
import { logger } from '../utils/logger.js';

export function errorHandler(error: Error, req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof ReferralVersionConflictError) {
    res.status(409).json({
      success: false,
      code: error.code,
      message: error.message,
      currentVersion: error.currentVersion,
      error: {
        code: error.code,
        message: error.message,
      },
    });
    return;
  }

  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
    return;
  }

  if (error instanceof multer.MulterError) {
    const code = error.code === 'LIMIT_FILE_SIZE' ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR';
    const message =
      error.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds the 10 MB maximum size limit'
        : error.message;
    const statusCode = error.code === 'LIMIT_FILE_SIZE' && req.apiKeyAuth ? 413 : 400;
    res.status(statusCode).json({
      error: {
        code,
        message,
      },
    });
    return;
  }

  logger.error(
    { err: error, method: req.method, path: req.originalUrl },
    'Unhandled request error',
  );

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}
