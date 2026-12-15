
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });

  // Enable frontend & admin dashboard communication
  app.enableCors({
    origin: ['https://shopverse-website-ko8lbpaaj-gnt4.vercel.app', 'http://localhost:3000', 'http://localhost:5000'],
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
