import './env';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { registerUploads } from './uploads.setup';

async function bootstrap() {
  // rawBody keeps the untouched request bytes (req.rawBody) alongside normal JSON parsing.
  // Razorpay webhook signature verification needs the exact bytes; no webhook route exists yet.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  configureApp(app);
  if (!process.env.TRUSTED_PROXIES?.trim()) {
    new Logger('Bootstrap').warn(
      'TRUSTED_PROXIES is empty: every client behind the web proxy shares the web server IP for rate limits. Set it to the web server address.',
    );
  }

  // Serve uploaded posters from the local storage directory at /uploads/*.
  registerUploads(app);

  await app.listen(process.env.PORT || 4000, '0.0.0.0');
}
bootstrap();
