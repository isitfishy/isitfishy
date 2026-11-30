import {
  ExecutionContext,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { of } from 'rxjs';
import {
  DEFAULT_FILE_CONCURRENCY,
  DEFAULT_FILE_MAX_BYTES,
  DEFAULT_FILE_UPLOAD_TIMEOUT_MS,
  DeclaredSizeInterceptor,
  MULTIPART_OVERHEAD_BYTES,
  UploadSlotsInterceptor,
  fileMaxBytes,
  uploadLimits,
  uploadOptions,
} from './file-upload';

describe('fileMaxBytes', () => {
  it('defaults to 32 MiB', () => {
    expect(DEFAULT_FILE_MAX_BYTES).toBe(33_554_432);
    expect(fileMaxBytes(undefined)).toBe(DEFAULT_FILE_MAX_BYTES);
    expect(fileMaxBytes('')).toBe(DEFAULT_FILE_MAX_BYTES);
    expect(fileMaxBytes('   ')).toBe(DEFAULT_FILE_MAX_BYTES);
  });

  it('reads a positive whole number of bytes', () => {
    expect(fileMaxBytes('1048576')).toBe(1_048_576);
    expect(fileMaxBytes(' 2048\n')).toBe(2048);
  });

  it('ignores values that would refuse every file or are not numbers', () => {
    for (const value of ['0', '-1', '1.5', 'lots', '32MiB', '1e400', '9007199254740993']) {
      expect(fileMaxBytes(value)).toBe(DEFAULT_FILE_MAX_BYTES);
    }
  });
});

describe('uploadOptions', () => {
  it('keeps the file in memory and allows one file of at most the limit', () => {
    const options = uploadOptions(1234);
    expect(options.storage).toBeUndefined();
    expect(options.dest).toBeUndefined();
    expect(options.limits).toMatchObject({ fileSize: 1234, files: 1, parts: 5 });
    expect(options.defParamCharset).toBe('utf8');
  });
});

describe('DeclaredSizeInterceptor', () => {
  const next = { handle: () => of('passed') };
  const contextWith = (headers: Record<string, string>) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ headers }) }),
    }) as unknown as ExecutionContext;

  it('refuses an upload whose declared length is over the limit', () => {
    const interceptor = new DeclaredSizeInterceptor(1000);
    const tooLong = String(1000 + MULTIPART_OVERHEAD_BYTES + 1);
    expect(() => interceptor.intercept(contextWith({ 'content-length': tooLong }), next)).toThrow(
      PayloadTooLargeException,
    );
  });

  it('lets through what fits and what declares no length (multer still counts the bytes)', () => {
    const interceptor = new DeclaredSizeInterceptor(1000);
    const fits = String(1000 + MULTIPART_OVERHEAD_BYTES);
    for (const headers of [{ 'content-length': fits }, {}, { 'content-length': 'abc' }] as Record<
      string,
      string
    >[]) {
      expect(() => interceptor.intercept(contextWith(headers), next)).not.toThrow();
    }
  });
});

describe('uploadLimits', () => {
  it('defaults to four uploads at once and a minute to arrive', () => {
    expect(uploadLimits()).toEqual({
      concurrency: DEFAULT_FILE_CONCURRENCY,
      timeoutMs: DEFAULT_FILE_UPLOAD_TIMEOUT_MS,
    });
    expect(DEFAULT_FILE_CONCURRENCY).toBe(4);
    expect(DEFAULT_FILE_UPLOAD_TIMEOUT_MS).toBe(60_000);
    expect(uploadLimits('0', 'soon')).toEqual(uploadLimits());
    expect(uploadLimits(' 6 ', '30000')).toEqual({ concurrency: 6, timeoutMs: 30_000 });
  });
});

describe('UploadSlotsInterceptor', () => {
  const next = { handle: () => of('passed') };

  function exchange() {
    const req = Object.assign(new EventEmitter(), { complete: false, destroy: jest.fn() });
    const res = new EventEmitter();
    const context = {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    } as unknown as ExecutionContext;
    return { req, res, context };
  }

  afterEach(() => jest.useRealTimers());

  it('holds no more uploads at once than allowed and answers 503 beyond', () => {
    const slots = new UploadSlotsInterceptor({ concurrency: 2, timeoutMs: 60_000 });
    const first = exchange();
    const second = exchange();
    slots.intercept(first.context, next);
    slots.intercept(second.context, next);
    expect(slots.inFlight).toBe(2);
    expect(() => slots.intercept(exchange().context, next)).toThrow(ServiceUnavailableException);
    // A finished response gives its slot back, once, however many events it sends.
    first.res.emit('finish');
    first.res.emit('close');
    expect(slots.inFlight).toBe(1);
    expect(() => slots.intercept(exchange().context, next)).not.toThrow();
    expect(slots.inFlight).toBe(2);
  });

  it('gives the slot back when the client goes away', () => {
    const slots = new UploadSlotsInterceptor({ concurrency: 1, timeoutMs: 60_000 });
    const { res, context } = exchange();
    slots.intercept(context, next);
    res.emit('close');
    expect(slots.inFlight).toBe(0);
  });

  it('drops an upload that has not arrived in time, and only such an upload', () => {
    jest.useFakeTimers();
    const slots = new UploadSlotsInterceptor({ concurrency: 4, timeoutMs: 1000 });
    const slow = exchange();
    const done = exchange();
    slots.intercept(slow.context, next);
    slots.intercept(done.context, next);
    done.req.complete = true;
    jest.advanceTimersByTime(999);
    expect(slow.req.destroy).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(slow.req.destroy).toHaveBeenCalledTimes(1);
    expect(done.req.destroy).not.toHaveBeenCalled();
  });

  it('stops the clock once the response has ended', () => {
    jest.useFakeTimers();
    const slots = new UploadSlotsInterceptor({ concurrency: 1, timeoutMs: 1000 });
    const { req, res, context } = exchange();
    slots.intercept(context, next);
    res.emit('finish');
    jest.advanceTimersByTime(5000);
    expect(req.destroy).not.toHaveBeenCalled();
  });
});
