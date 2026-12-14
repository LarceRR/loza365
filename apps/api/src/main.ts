import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { APP_ENV, AppEnvironment } from './config/env.js';
import { PinoLogger } from './common/pino-logger.js';
import { HttpRequestLoggingInterceptor } from './common/http-request-logging.interceptor.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const environment = app.get<AppEnvironment>(APP_ENV);
  app.useLogger(app.get(PinoLogger));
  app.useGlobalInterceptors(new HttpRequestLoggingInterceptor(app.get(PinoLogger)));
  app.enableCors({
    origin: environment.WEB_ORIGIN,
    credentials: true,
  });
  await app.listen(environment.PORT);
}
await bootstrap();
