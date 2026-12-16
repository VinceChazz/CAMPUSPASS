import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';
import type { FileFilterCallback } from 'multer';

const ALLOWED_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export const MAX_POSTER_BYTES = Number(process.env.MAX_POSTER_BYTES || 5 * 1024 * 1024);

/**
 * Multer options for poster uploads: memory storage (the storage service
 * persists bytes), strict type whitelist and a configurable size ceiling.
 */
export const PosterUploadOptions = {
  limits() {
    return { fileSize: MAX_POSTER_BYTES };
  },
  fileFilter() {
    return (_req: Request, file: Express.Multer.File, cb: FileFilterCallback) => {
      if (!Object.keys(ALLOWED_TYPES).includes(file.mimetype)) {
        cb(
          new BadRequestException(
            `Unsupported poster type "${file.mimetype}". Allowed: PNG, JPEG or WebP.`,
          ),
        );
        return;
      }
      cb(null, true);
    };
  },
  allowedExtensions: ALLOWED_TYPES,
};
