import {
  LoggerService,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../app.setup';
import { createOpenApiDocument } from '../openapi';
import { PrismaService } from '../prisma/prisma.service';
import { FileToCheck, ScorerClient } from '../scorer/scorer.client';
import { CheckResult, ScorerResponse } from '../scorer/scorer.types';
import { MULTIPART_OVERHEAD_BYTES } from './file-upload';

const RESULT: CheckResult = {
  verdict: 'high',
  unverified: false,
  link: null,
  destination: null,
  preview: null,
  reasons: [{ group: 'evidence', message: { tr: 'Tehlikeli', en: 'Dangerous' } }],
  file: {
    name: 'Kargo.apk',
    type: { tr: 'Android uygulaması', en: 'Android app' },
    size: 1234,
    source: null,
    sha256: 'ab'.repeat(32),
    no_hash: null,
    lookups: [],
    archive: null,
    advice: { tr: 'Kurmayın.', en: 'Do not install it.' },
    checked: true,
    links_found: 0,
    qr_found: 0,
    apk: { package: 'com.example.kargo', label: 'Kargo', signer: 'CN=Android Debug' },
    ios: null,
  },
};
const ANSWER: ScorerResponse = { public: RESULT, report: null };

/** Records everything the app logs, through Nest's logger or straight to the console. */
class RecordingLogger implements LoggerService {
  readonly lines: string[] = [];
  log = (...args: unknown[]) => this.record(args);
  error = (...args: unknown[]) => this.record(args);
  warn = (...args: unknown[]) => this.record(args);
  debug = (...args: unknown[]) => this.record(args);
  verbose = (...args: unknown[]) => this.record(args);
  fatal = (...args: unknown[]) => this.record(args);

  record(args: unknown[]): void {
    this.lines.push(
      args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a))).join(' '),
    );
  }
}

function fakeScorer() {
  return {
    check: jest.fn().mockResolvedValue(ANSWER),
    file: jest.fn<Promise<ScorerResponse>, [FileToCheck]>().mockResolvedValue(ANSWER),
    hash: jest.fn<Promise<ScorerResponse>, [string]>().mockResolvedValue(ANSWER),
  };
}

function fakePrisma() {
  const fail = () => {
    throw new Error('the database must not be used');
  };
  return { report: { create: jest.fn(fail), findMany: jest.fn(fail), update: jest.fn(fail) } };
}

async function boot(env: Record<string, string> = {}, logger: LoggerService | false = false) {
  const previous = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  const scorer = fakeScorer();
  const prisma = fakePrisma();
  try {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(ScorerClient)
      .useValue(scorer)
      .compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>({ logger });
    configureApp(app);
    await app.init();
    return { app, scorer, prisma };
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const upload = (app: NestExpressApplication, ip = '203.0.113.50') =>
  request(app.getHttpServer()).post('/v1/check/file').set('X-Forwarded-For', ip);

describe('POST /v1/check/file', () => {
  let app: NestExpressApplication;
  let scorer: ReturnType<typeof fakeScorer>;
  let prisma: ReturnType<typeof fakePrisma>;

  beforeEach(async () => {
    ({ app, scorer, prisma } = await boot({ FILE_MAX_BYTES: '4096' }));
  });

  afterEach(() => app.close());

  it('passes the file to the scorer and returns only the public part', async () => {
    const data = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0xff, 0x0d, 0x0a]);
    const res = await upload(app)
      .attach('file', data, {
        filename: 'Kargo Takip Ödeme.apk',
        contentType: 'application/vnd.android.package-archive',
      })
      .expect(200);

    expect(res.body).toEqual(RESULT);
    expect(scorer.file).toHaveBeenCalledTimes(1);
    const sent = scorer.file.mock.calls[0][0];
    expect(Buffer.from(sent.data).equals(data)).toBe(true);
    expect(sent.name).toBe('Kargo Takip Ödeme.apk');
    expect(sent.mime).toBe('application/vnd.android.package-archive');
    expect(prisma.report.create).not.toHaveBeenCalled();
  });

  it('accepts any type of file', async () => {
    const files: [Buffer, string, string][] = [
      [Buffer.from('MZ\x90\x00'), 'setup.exe', 'application/x-msdownload'],
      [Buffer.from('<?xml version="1.0"?><plist/>'), 'a.mobileconfig', 'text/xml'],
      [Buffer.from('%PDF-1.7'), 'fatura.pdf', 'application/pdf'],
      [Buffer.from('anything'), 'noextension', 'application/x-made-up'],
    ];
    for (const [data, filename, contentType] of files) {
      await upload(app).attach('file', data, { filename, contentType }).expect(200);
    }
    expect(scorer.file).toHaveBeenCalledTimes(files.length);
  });

  it('accepts a file up to the limit and refuses one byte more with 413', async () => {
    await upload(app).attach('file', Buffer.alloc(4096, 1), 'max.bin').expect(200);
    const res = await upload(app).attach('file', Buffer.alloc(4097, 1), 'big.bin').expect(413);
    expect(res.body).toMatchObject({ statusCode: 413 });
    expect(scorer.file).toHaveBeenCalledTimes(1);
  });

  it('refuses an upload by its declared length before reading it', async () => {
    const declared = 4096 + MULTIPART_OVERHEAD_BYTES + 1;
    await upload(app)
      .set('Content-Type', 'multipart/form-data; boundary=x')
      .set('Content-Length', String(declared))
      .send('--x\r\n')
      .expect(413);
    expect(scorer.file).not.toHaveBeenCalled();
  });

  it('answers 400 without a file in the "file" field or with an empty one', async () => {
    await upload(app).field('lang', 'tr').expect(400);
    await upload(app).attach('upload', Buffer.from('x'), 'a.pdf').expect(400);
    await upload(app)
      .attach('file', Buffer.from('a'), 'a.pdf')
      .attach('file', Buffer.from('b'), 'b.pdf')
      .expect(400);
    await upload(app).send({ file: 'not a file' }).expect(400);
    await upload(app).set('Content-Type', 'application/octet-stream').send('raw').expect(400);
    await upload(app).attach('file', Buffer.alloc(0), 'empty.pdf').expect(400);
    expect(scorer.file).not.toHaveBeenCalled();
  });

  it('ignores a small extra field such as the language', async () => {
    await upload(app).field('lang', 'de').attach('file', Buffer.from('x'), 'a.pdf').expect(200);
    expect(scorer.file).toHaveBeenCalledTimes(1);
  });

  it('answers 400 to a broken or truncated multipart body', async () => {
    const broken = [
      '--x\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n\r\nabc',
      'not multipart at all',
      '--x\r\nGarbage-Without-Colon\r\n\r\nabc\r\n--x--\r\n',
    ];
    for (const body of broken) {
      await upload(app)
        .set('Content-Type', 'multipart/form-data; boundary=x')
        .send(body)
        .expect(400);
    }
    expect(scorer.file).not.toHaveBeenCalled();
  });

  it('answers 503 when the scorer fails and 413 when it finds the file too large', async () => {
    scorer.file.mockRejectedValueOnce(new ServiceUnavailableException());
    await upload(app).attach('file', Buffer.from('x'), 'a.pdf').expect(503);
    scorer.file.mockRejectedValueOnce(new PayloadTooLargeException());
    await upload(app).attach('file', Buffer.from('x'), 'a.pdf').expect(413);
  });

  it('allows 10 files a minute per client, then answers 429 without reading the file', async () => {
    for (let i = 0; i < 10; i++) {
      await upload(app).attach('file', Buffer.from('x'), 'a.pdf').expect(200);
    }
    await upload(app).attach('file', Buffer.from('x'), 'a.pdf').expect(429);
    expect(scorer.file).toHaveBeenCalledTimes(10);
    // Another client, and the text check of the same client, are not affected.
    await upload(app, '198.51.100.9').attach('file', Buffer.from('x'), 'a.pdf').expect(200);
    await request(app.getHttpServer())
      .post('/v1/check')
      .set('X-Forwarded-For', '203.0.113.50')
      .send({ input: 'hi' })
      .expect(200);
  });

  it('writes nothing to the temporary directory', async () => {
    const before = readdirSync(tmpdir()).sort();
    await upload(app).attach('file', Buffer.alloc(4000, 9), 'temp-check.bin').expect(200);
    await upload(app).attach('file', Buffer.alloc(5000, 9), 'temp-check.bin').expect(413);
    const after = readdirSync(tmpdir()).sort();
    expect(after.filter((name) => !before.includes(name))).toEqual([]);
  });
});

describe('POST /v1/check/hash', () => {
  let app: NestExpressApplication;
  let scorer: ReturnType<typeof fakeScorer>;

  beforeEach(async () => {
    ({ app, scorer } = await boot());
  });

  afterEach(() => app.close());

  const lookup = (body: unknown, ip = '203.0.113.60') =>
    request(app.getHttpServer())
      .post('/v1/check/hash')
      .set('X-Forwarded-For', ip)
      .send(body as object);

  it('passes the hash, in lower case, to the scorer', async () => {
    const res = await lookup({ sha256: 'AB'.repeat(32) }).expect(200);
    expect(res.body).toEqual(RESULT);
    expect(scorer.hash).toHaveBeenCalledWith('ab'.repeat(32));
  });

  it('refuses anything but 64 hex digits', async () => {
    const bad: unknown[] = [
      {},
      { sha256: '' },
      { sha256: 'ab'.repeat(31) },
      { sha256: 'ab'.repeat(33) },
      { sha256: `${'ab'.repeat(31)}zz` },
      { sha256: ` ${'ab'.repeat(32)}` },
      { sha256: `${'ab'.repeat(32)}\n` },
      { sha256: 12345 },
      { sha256: ['ab'.repeat(32)] },
      { sha256: 'ab'.repeat(32), extra: 1 },
      { sha256: 'a'.repeat(100_000) },
    ];
    for (const body of bad) {
      await lookup(body, `198.51.100.${bad.indexOf(body)}`).expect(400);
    }
    expect(scorer.hash).not.toHaveBeenCalled();
  });

  it('answers 503 when the scorer fails', async () => {
    scorer.hash.mockRejectedValueOnce(new ServiceUnavailableException());
    await lookup({ sha256: '0'.repeat(64) }).expect(503);
  });

  it('allows 20 lookups a minute per client', async () => {
    for (let i = 0; i < 20; i++) {
      await lookup({ sha256: '0'.repeat(64) }).expect(200);
    }
    await lookup({ sha256: '0'.repeat(64) }).expect(429);
  });
});

describe('JSON bodies', () => {
  it('are limited to 100 kB', async () => {
    const { app, scorer } = await boot();
    try {
      const big = { input: 'x'.repeat(101 * 1024) };
      await request(app.getHttpServer()).post('/v1/check').send(big).expect(413);
      await request(app.getHttpServer())
        .post('/v1/check/hash')
        .send({ sha256: '0'.repeat(64), pad: 'x'.repeat(101 * 1024) })
        .expect(413);
      expect(scorer.check).not.toHaveBeenCalled();
      expect(scorer.hash).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});

describe('logging', () => {
  it('never logs the file name or contents, whatever happens to the upload', async () => {
    const logger = new RecordingLogger();
    const consoleLines: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        consoleLines.push(args.map(String).join(' '));
      }),
    );
    const { app, scorer } = await boot({ FILE_MAX_BYTES: '1024' }, logger);
    const name = 'gizli-fatura-ÖZEL-5551234567.pdf';
    const content = Buffer.from('SECRET-CONTENT-MARKER');
    try {
      await upload(app).attach('file', content, name).expect(200);
      scorer.file.mockRejectedValueOnce(new ServiceUnavailableException());
      await upload(app).attach('file', content, name).expect(503);
      scorer.file.mockRejectedValueOnce(new Error('unexpected failure'));
      await upload(app).attach('file', content, name).expect(500);
      await upload(app)
        .attach('file', Buffer.concat([content, Buffer.alloc(2048)]), name)
        .expect(413);
      await upload(app).attach('wrong', content, name).expect(400);
      await upload(app)
        .set('Content-Type', 'multipart/form-data; boundary=x')
        .send(`--x\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\n\r\nab`)
        .expect(400);
    } finally {
      await app.close();
      spies.forEach((spy) => spy.mockRestore());
    }
    const everything = [...logger.lines, ...consoleLines].join('\n');
    // The unexpected failure is logged, which shows the recorder works.
    expect(everything).toContain('unexpected failure');
    expect(everything).not.toContain('gizli-fatura');
    expect(everything).not.toContain('5551234567');
    expect(everything).not.toContain('SECRET-CONTENT-MARKER');
  });
});

describe('API document', () => {
  it('describes the file and hash routes and the file card', async () => {
    const { app } = await boot();
    try {
      const doc = createOpenApiDocument(app);
      expect(Object.keys(doc.paths)).toEqual(
        expect.arrayContaining(['/v1/check/file', '/v1/check/hash']),
      );
      const fileRoute = doc.paths['/v1/check/file'].post;
      expect(Object.keys(fileRoute?.requestBody ?? {})).toContain('content');
      const schemas = doc.components?.schemas ?? {};
      expect(Object.keys(schemas)).toEqual(
        expect.arrayContaining(['FileCard', 'FileLookup', 'FileApk', 'FileIos', 'CheckHashDto']),
      );
      // The typed client is generated from this document; its copy must not fall behind.
      const published = JSON.parse(
        readFileSync(join(__dirname, '../../../../packages/api-client/openapi.json'), 'utf8'),
      ) as { components: { schemas: Record<string, unknown> } };
      expect(published.components.schemas.FileCard).toEqual(
        JSON.parse(JSON.stringify(schemas.FileCard)),
      );
    } finally {
      await app.close();
    }
  });
});

describe('POST /v1/check/file under load', () => {
  it('holds no more uploads at once than FILE_CONCURRENCY and frees the slot afterwards', async () => {
    const { app, scorer } = await boot({ FILE_CONCURRENCY: '1' });
    try {
      let finish: (answer: ScorerResponse) => void = () => undefined;
      scorer.file.mockImplementationOnce(
        () => new Promise<ScorerResponse>((resolve) => (finish = resolve)),
      );
      const first = upload(app, '203.0.113.60')
        .attach('file', Buffer.from('a'), 'a.pdf')
        .then((res) => res);
      while (scorer.file.mock.calls.length === 0) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      // Another client is turned away at once, before its upload is read.
      const busy = await upload(app, '203.0.113.61')
        .attach('file', Buffer.from('b'), 'b.pdf')
        .expect(503);
      expect(busy.body).toMatchObject({ statusCode: 503 });
      expect(scorer.file).toHaveBeenCalledTimes(1);
      finish(ANSWER);
      expect((await first).status).toBe(200);
      await upload(app, '203.0.113.62').attach('file', Buffer.from('c'), 'c.pdf').expect(200);
      expect(scorer.file).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });
});
