import './env';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { registerUploads } from './uploads.setup';

async function bootstrap() {
  // rawBody keeps the untouched request bytes (req.rawBody) alongside normal JSON parsing.
  // Razorpay webhook signature verification needs the exact bytes; no webhook route exists yet.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  configureApp(app);

  // Serve uploaded posters from the local storage directory at /uploads/*.
  registerUploads(app);

  await app.listen(process.env.PORT || 4000, '0.0.0.0');
}
bootstrap();
