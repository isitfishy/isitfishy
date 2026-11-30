import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MulterModuleOptions } from '@nestjs/platform-express';
import { Observable } from 'rxjs';

/** Largest file accepted by default: 32 MiB. */
export const DEFAULT_FILE_MAX_BYTES = 32 * 1024 * 1024;

/** Room for the multipart boundaries and part headers around the file itself. */
export const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

/** Injection token for the configured file size limit, in bytes. */
export const FILE_MAX_BYTES = Symbol('FILE_MAX_BYTES');

/** The parts of an upload the route reads. Memory storage fills `buffer`; nothing is on disk. */
export interface UploadedFileData {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

/**
 * File size limit from FILE_MAX_BYTES. An empty or malformed value falls back to the default
 * instead of 0, which would turn every upload away.
 */
export function fileMaxBytes(value: string | undefined): number {
  const bytes = Number(value?.trim() || NaN);
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : DEFAULT_FILE_MAX_BYTES;
}

/**
 * Multer settings for the file route. No `dest` and no `storage`, so multer keeps the file
 * in memory: it is never written to disk. The request may carry one file and a few small
 * text fields (which are ignored); anything more is refused before it is buffered.
 */
export function uploadOptions(maxBytes: number): MulterModuleOptions {
  return {
    limits: {
      fileSize: maxBytes,
      files: 1,
      fields: 4,
      fieldNameSize: 100,
      fieldSize: 1024,
      parts: 5,
      headerPairs: 20,
    },
    // Phones and browsers send the file name as raw UTF-8; multer would read it as latin1.
    defParamCharset: 'utf8',
  };
}

/** Uploads held in memory at once by default. */
export const DEFAULT_FILE_CONCURRENCY = 4;

/** How long the whole upload may take to arrive by default before it is dropped. */
export const DEFAULT_FILE_UPLOAD_TIMEOUT_MS = 60_000;

/** Injection token for the upload limits. */
export const FILE_UPLOAD_LIMITS = Symbol('FILE_UPLOAD_LIMITS');

/** How many uploads may be held at once, and how long one may take to arrive. */
export interface UploadLimits {
  concurrency: number;
  timeoutMs: number;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const n = Number(value?.trim() || NaN);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

/** Upload limits from FILE_CONCURRENCY and FILE_UPLOAD_TIMEOUT_MS, or their defaults. */
export function uploadLimits(concurrency?: string, timeoutMs?: string): UploadLimits {
  return {
    concurrency: positiveInteger(concurrency, DEFAULT_FILE_CONCURRENCY),
    timeoutMs: positiveInteger(timeoutMs, DEFAULT_FILE_UPLOAD_TIMEOUT_MS),
  };
}

interface Closable {
  once(event: 'close' | 'finish', listener: () => void): unknown;
}

/**
 * Caps how many uploads the API holds in memory at once, for the whole process. Each one is
 * buffered whole before it goes to the scorer, so without a cap a few large or deliberately
 * slow uploads could use up the API's memory. A request over the cap gets 503 before any of
 * its body is read. An upload that has not fully arrived within the time limit is dropped,
 * which frees its buffer; its slot is given back when the response ends either way.
 *
 * It must run before the multer interceptor, which reads the body.
 */
@Injectable()
export class UploadSlotsInterceptor implements NestInterceptor {
  private held = 0;

  constructor(@Inject(FILE_UPLOAD_LIMITS) private readonly limits: UploadLimits) {}

  /** Uploads being held right now. */
  get inFlight(): number {
    return this.held;
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (this.held >= this.limits.concurrency) {
      throw new ServiceUnavailableException('Too many files are being checked; try again shortly.');
    }
    const http = context.switchToHttp();
    const req = http.getRequest<{ complete?: boolean; destroy(): void }>();
    const res = http.getResponse<Closable>();
    this.held += 1;
    let released = false;
    const timer = setTimeout(() => {
      if (!req.complete) req.destroy();
    }, this.limits.timeoutMs);
    timer.unref?.();
    const release = () => {
      if (released) return;
      released = true;
      clearTimeout(timer);
      this.held -= 1;
    };
    res.once('finish', release);
    res.once('close', release);
    return next.handle();
  }
}

/**
 * Turns an upload away with 413 when its declared length is already too large, before any of
 * it is read. Multer still enforces the limit on the bytes actually received, so a request
 * with a false or missing Content-Length cannot get past it either.
 */
@Injectable()
export class DeclaredSizeInterceptor implements NestInterceptor {
  constructor(@Inject(FILE_MAX_BYTES) private readonly maxBytes: number) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<{ headers: Record<string, unknown> }>();
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > this.maxBytes + MULTIPART_OVERHEAD_BYTES) {
      throw new PayloadTooLargeException('File too large');
    }
    return next.handle();
  }
}
