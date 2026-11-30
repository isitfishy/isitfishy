import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { ScorerModule } from '../scorer/scorer.module';
import { CheckController } from './check.controller';
import {
  DeclaredSizeInterceptor,
  FILE_MAX_BYTES,
  FILE_UPLOAD_LIMITS,
  UploadSlotsInterceptor,
  fileMaxBytes,
  uploadLimits,
  uploadOptions,
} from './file-upload';

@Module({
  imports: [
    ScorerModule,
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        uploadOptions(fileMaxBytes(config.get<string>('FILE_MAX_BYTES'))),
    }),
  ],
  controllers: [CheckController],
  providers: [
    {
      provide: FILE_MAX_BYTES,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => fileMaxBytes(config.get<string>('FILE_MAX_BYTES')),
    },
    {
      provide: FILE_UPLOAD_LIMITS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        uploadLimits(
          config.get<string>('FILE_CONCURRENCY'),
          config.get<string>('FILE_UPLOAD_TIMEOUT_MS'),
        ),
    },
    DeclaredSizeInterceptor,
    UploadSlotsInterceptor,
  ],
})
export class CheckModule {}
