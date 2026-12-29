import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { ALLOWED_ORIGINS } from './common/allowed-origins';
import { PrismaUniqueFilter } from './common/filters/prisma-unique.filter';
import { join } from 'path';
import { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Telling Nest to expose files from assets folder
  app.useStaticAssets(join(process.cwd(), 'assets'), {
    prefix: '/assets/',
  });

  //   Configuring CORS, allowing to receive frontend information
  app.enableCors({
    origin: ALLOWED_ORIGINS,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true, // Allows to receive confidential information from the browser
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  app.useGlobalFilters(
    new PrismaUniqueFilter(app.get(HttpAdapterHost).httpAdapter),
  );

  app.setGlobalPrefix('/api');
  app.use(cookieParser());

  await app.listen(process.env.BACKEND_PORT || 3000);
}
bootstrap().catch((err) => {
  new Logger('Bootstrap').error('Failed to start application', err);
  process.exit(1);
});
