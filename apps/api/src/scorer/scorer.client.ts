import { Injectable, PayloadTooLargeException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { multipartFile } from './multipart';
import { ScorerResponse } from './scorer.types';

/** A file to check, held in memory only. */
export interface FileToCheck {
  data: Uint8Array;
  name?: string;
  mime?: string;
}

// fetch needs `duplex` to send a streamed body; the DOM typings do not know it yet.
type StreamInit = RequestInit & { duplex: 'half' };

/**
 * How long a file check may take by default. The scorer waits for the file analysis and then
 * checks the links found inside, so a file answer can take longer than a link answer.
 */
export const DEFAULT_FILE_TIMEOUT_MS = 120_000;

@Injectable()
export class ScorerClient {
  private readonly baseUrl: string;
  // Allow generous time for the scoring service.
  private readonly timeoutMs: number;
  private readonly fileTimeoutMs: number;

  constructor(config: ConfigService) {
    this.baseUrl = config.get<string>('SCORER_URL', 'http://localhost:8000');
    this.timeoutMs = Number(config.get<string>('SCORER_TIMEOUT_MS', '75000'));
    const fileTimeout = Number(config.get<string>('FILE_TIMEOUT_MS'));
    // A file check never gets less time than a link check.
    this.fileTimeoutMs = Math.max(
      this.timeoutMs,
      Number.isFinite(fileTimeout) && fileTimeout > 0 ? fileTimeout : DEFAULT_FILE_TIMEOUT_MS,
    );
  }

  async check(input: string): Promise<ScorerResponse> {
    return this.post('/v1/check', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input }),
    });
  }

  /**
   * Sends a file to the scorer as multipart/form-data, streamed from memory. A scorer that
   * finds it too large answers 413, which is passed on; any other failure is a 503.
   */
  async file(file: FileToCheck): Promise<ScorerResponse> {
    const form = multipartFile('file', file.data, file.name, file.mime);
    const init: StreamInit = {
      headers: { 'content-type': form.contentType },
      body: form.body,
      duplex: 'half',
    };
    return this.post('/v1/file', init, this.fileTimeoutMs, true);
  }

  /** Looks a SHA-256 up with the malware lookup services, for files too large to send. */
  async hash(sha256: string): Promise<ScorerResponse> {
    return this.post('/v1/hash', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sha256 }),
    });
  }

  private async post(
    path: string,
    init: RequestInit,
    timeoutMs = this.timeoutMs,
    sized = false,
  ): Promise<ScorerResponse> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw unavailable();
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw sized && res.status === 413
        ? new PayloadTooLargeException('File too large')
        : unavailable();
    }
    try {
      return (await res.json()) as ScorerResponse;
    } catch {
      throw unavailable();
    }
  }
}

function unavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException('Service temporarily unavailable');
}
