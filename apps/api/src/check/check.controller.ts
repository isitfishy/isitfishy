import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiPayloadTooLargeResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ScorerClient } from '../scorer/scorer.client';
import { CheckResult } from '../scorer/scorer.types';
import { CheckDto, CheckHashDto } from './check.dto';
import { DeclaredSizeInterceptor, UploadSlotsInterceptor, UploadedFileData } from './file-upload';

@ApiTags('check')
@Controller('v1/check')
export class CheckController {
  constructor(private readonly scorer: ScorerClient) {}

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOkResponse({ type: CheckResult })
  @ApiServiceUnavailableResponse({ description: 'Temporarily unavailable.' })
  @ApiTooManyRequestsResponse()
  async check(@Body() dto: CheckDto): Promise<CheckResult> {
    return (await this.scorer.check(dto.input)).public;
  }

  /**
   * Checks a file: an app, a configuration profile, a document, an archive or an image with a
   * QR code. The file stays in memory, is passed on to the scorer and is then dropped; its
   * name and contents are never logged or stored.
   */
  @Post('file')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  // The declared size is checked first, so an oversized upload is refused before it is read;
  // then a slot is taken, so no more uploads are buffered at once than the API can hold.
  @UseInterceptors(DeclaredSizeInterceptor, UploadSlotsInterceptor, FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'The file to check, any type. Analysed in memory and never stored.',
        },
      },
    },
  })
  @ApiOkResponse({ type: CheckResult })
  @ApiBadRequestResponse({ description: 'No file in the "file" field, or an empty one.' })
  @ApiPayloadTooLargeResponse({
    description: 'The file is over the size limit (32 MiB by default).',
  })
  @ApiServiceUnavailableResponse({ description: 'Temporarily unavailable.' })
  @ApiTooManyRequestsResponse()
  async checkFile(@UploadedFile() file: UploadedFileData | undefined): Promise<CheckResult> {
    if (!file) {
      throw new BadRequestException('Send the file in a multipart field named "file".');
    }
    if (file.size === 0) {
      throw new BadRequestException('The file is empty.');
    }
    const result = await this.scorer.file({
      data: file.buffer,
      name: file.originalname,
      mime: file.mimetype,
    });
    return result.public;
  }

  /** Looks up a file by its SHA-256, for files too large to send. */
  @Post('hash')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOkResponse({ type: CheckResult })
  @ApiBadRequestResponse({ description: 'Not a SHA-256 in hex.' })
  @ApiServiceUnavailableResponse({ description: 'Temporarily unavailable.' })
  @ApiTooManyRequestsResponse()
  async checkHash(@Body() dto: CheckHashDto): Promise<CheckResult> {
    return (await this.scorer.hash(dto.sha256.toLowerCase())).public;
  }
}
