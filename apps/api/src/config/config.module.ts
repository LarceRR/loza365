import { Global, Module } from '@nestjs/common';
import { APP_ENV, validateEnvironment } from './env.js';

@Global()
@Module({
  providers: [
    {
      provide: APP_ENV,
      useFactory: () => validateEnvironment(),
    },
  ],
  exports: [APP_ENV],
})
export class ConfigModule {}
