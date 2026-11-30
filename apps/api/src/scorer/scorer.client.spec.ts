import { HttpException, PayloadTooLargeException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { DEFAULT_FILE_TIMEOUT_MS, ScorerClient } from './scorer.client';

interface Received {
  method?: string;
  url?: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

const RESULT = {
  public: { verdict: 'medium', unverified: true, link: null, destination: null, reasons: [] },
  report: null,
};

/** A stand-in scorer on a local port that records what it receives. */
async function fakeScorer(
  answer: (req: Received) => { status: number; body: string; delayMs?: number },
) {
  const received: Received[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const entry = { method: req.method, url: req.url, headers: req.headers };
      const record = { ...entry, body: Buffer.concat(chunks) };
      received.push(record);
      const { status, body, delayMs = 0 } = answer(record);
      // Unrefed, so an answer still pending when a test ends does not keep the worker alive.
      setTimeout(() => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(body);
      }, delayMs).unref();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const client = new ScorerClient(
    new ConfigService({
      SCORER_URL: `http://127.0.0.1:${port}`,
      SCORER_TIMEOUT_MS: '300',
      FILE_TIMEOUT_MS: '900',
    }),
  );
  const close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return { client, received, close };
}

const ok = () => ({ status: 200, body: JSON.stringify(RESULT) });

async function statusOf(promise: Promise<unknown>): Promise<number> {
  const error: unknown = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(HttpException);
  return (error as HttpException).getStatus();
}

describe('ScorerClient', () => {
  it('sends a file to /v1/file as multipart, byte for byte', async () => {
    const scorer = await fakeScorer(ok);
    try {
      const data = Buffer.alloc(300_000);
      for (let i = 0; i < data.length; i++) data[i] = (i * 31) % 256;

      await expect(
        scorer.client.file({ data, name: 'Kargo Takip.apk', mime: 'application/zip' }),
      ).resolves.toEqual(RESULT);

      const [req] = scorer.received;
      expect(req.method).toBe('POST');
      expect(req.url).toBe('/v1/file');
      const boundary = /^multipart\/form-data; boundary=(\S+)$/.exec(
        req.headers['content-type'] ?? '',
      )?.[1];
      expect(boundary).toBeDefined();
      const head = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; ` +
          'filename="Kargo Takip.apk"\r\nContent-Type: application/zip\r\n\r\n',
      );
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
      expect(req.body.equals(Buffer.concat([head, data, tail]))).toBe(true);
    } finally {
      await scorer.close();
    }
  });

  it('sends a hash to /v1/hash as JSON', async () => {
    const scorer = await fakeScorer(ok);
    try {
      await expect(scorer.client.hash('ab'.repeat(32))).resolves.toEqual(RESULT);
      const [req] = scorer.received;
      expect(req.url).toBe('/v1/hash');
      expect(req.headers['content-type']).toBe('application/json');
      expect(JSON.parse(req.body.toString())).toEqual({ sha256: 'ab'.repeat(32) });
    } finally {
      await scorer.close();
    }
  });

  it('still sends checks to /v1/check', async () => {
    const scorer = await fakeScorer(ok);
    try {
      await expect(scorer.client.check('hello')).resolves.toEqual(RESULT);
      expect(scorer.received[0].url).toBe('/v1/check');
      expect(JSON.parse(scorer.received[0].body.toString())).toEqual({ input: 'hello' });
    } finally {
      await scorer.close();
    }
  });

  it('passes on 413 for a file the scorer finds too large', async () => {
    const scorer = await fakeScorer(() => ({ status: 413, body: '{"detail":"too large"}' }));
    try {
      const error: unknown = await scorer.client
        .file({ data: Buffer.alloc(10) })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PayloadTooLargeException);
      // Only the file route can be too large; elsewhere a 413 is a scorer failure.
      expect(await statusOf(scorer.client.hash('0'.repeat(64)))).toBe(503);
    } finally {
      await scorer.close();
    }
  });

  it.each([
    ['an error status', { status: 500, body: '{}' }],
    ['a busy scorer', { status: 503, body: '{}' }],
    ['a validation error', { status: 422, body: '{}' }],
    ['a body that is not JSON', { status: 200, body: '<html>' }],
    ['no answer within the timeout', { status: 200, body: '{}', delayMs: 2_000 }],
  ])('answers 503 on %s', async (_label, answer) => {
    const scorer = await fakeScorer(() => answer);
    try {
      expect(await statusOf(scorer.client.file({ data: Buffer.from('x') }))).toBe(503);
      expect(await statusOf(scorer.client.hash('0'.repeat(64)))).toBe(503);
    } finally {
      await scorer.close();
    }
  });

  it('answers 503 when the scorer cannot be reached', async () => {
    const scorer = await fakeScorer(ok);
    await scorer.close();
    expect(await statusOf(scorer.client.file({ data: Buffer.from('x') }))).toBe(503);
  });
  it('gives a file check longer than a link check', async () => {
    const scorer = await fakeScorer(() => ({ ...ok(), delayMs: 500 }));
    try {
      await expect(scorer.client.file({ data: Buffer.from('x') })).resolves.toEqual(RESULT);
      expect(await statusOf(scorer.client.hash('0'.repeat(64)))).toBe(503);
      expect(await statusOf(scorer.client.check('hello'))).toBe(503);
    } finally {
      await scorer.close();
    }
  });

  it.each([
    ['unset', {}, DEFAULT_FILE_TIMEOUT_MS],
    ['not a number', { FILE_TIMEOUT_MS: 'soon' }, DEFAULT_FILE_TIMEOUT_MS],
    ['zero', { FILE_TIMEOUT_MS: '0' }, DEFAULT_FILE_TIMEOUT_MS],
    ['below the link timeout', { FILE_TIMEOUT_MS: '1000' }, 200_000],
    ['set', { FILE_TIMEOUT_MS: '250000' }, 250_000],
  ])('takes the file timeout when it is %s', async (_label, env, expected) => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify(RESULT), { status: 200 }));
    try {
      const linkTimeout = expected === 200_000 ? '200000' : '75000';
      const client = new ScorerClient(
        new ConfigService({ SCORER_URL: 'http://scorer', SCORER_TIMEOUT_MS: linkTimeout, ...env }),
      );
      await client.file({ data: Buffer.from('x') });
      expect(timeout).toHaveBeenLastCalledWith(expected);
    } finally {
      fetchMock.mockRestore();
      timeout.mockRestore();
    }
  });
});
