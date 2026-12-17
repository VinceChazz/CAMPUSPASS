import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser = require('cookie-parser');
import helmet from 'helmet';
import { allowedOrigins, trustProxySetting } from './config/security-env';

/**
 * Shared HTTP configuration used by main.ts and by every test harness, so
 * tests exercise the same security middleware as production.
 */
export function configureApp(app: INestApplication): void {
  const express = app as NestExpressApplication;
  express.set('trust proxy', trustProxySetting());

  app.use(
    helmet({
      // The API only returns JSON and image bytes, so a locked-down CSP is safe here.
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      // Poster images are loaded by the web app from a different origin in some deployments.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(cookieParser());
  app.enableCors({ origin: allowedOrigins(), credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
}
