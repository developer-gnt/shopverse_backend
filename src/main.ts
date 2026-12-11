
import 'dotenv/config';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
    rawBody: true,
  });

  app.useStaticAssets(path.resolve(process.cwd(), 'public', 'uploads'), {
    prefix: '/uploads',
  });

  app.useBodyParser('json', { limit: '10mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '10mb' });

  const defaultOrigins = ['http://localhost:3000', 'http://localhost:5000'];
  const configuredOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const allowedOrigins = configuredOrigins.length > 0 ? configuredOrigins : defaultOrigins;

  // Enable frontend & admin dashboard communication
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });

  // API prefix
  app.setGlobalPrefix('api');

  // Backend port
  const port = process.env.PORT || 4000;

  await app.listen(port);

  console.log(`ShopVerse Backend running at http://localhost:${port}`);
}

await bootstrap();
