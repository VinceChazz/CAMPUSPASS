import type { NestExpressApplication } from '@nestjs/platform-express';
import { resolve } from 'node:path';

/**
 * Serves the local poster storage directory at /uploads/*.
 * Used by main.ts and by the integration test harness so both behave identically.
 */
export function registerUploads(app: NestExpressApplication): string {
  const uploadsDir = resolve(process.env.UPLOAD_DIR || 'uploads');
  app.useStaticAssets(uploadsDir, { prefix: '/uploads' });
  return uploadsDir;
}
