import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createHash } from 'node:crypto';
import {
  MAX_BODY,
  MAX_FILE,
  check,
  checkFile,
  checkHash,
  createScorer,
  extractLink,
  filePart,
  loadFixtures,
  registeredDomain,
} from '../server.js';

const fixtures = loadFixtures();
const LANGUAGES = ['tr', 'en', 'de', 'es', 'fr', 'it'];

describe('extractLink', () => {
  it('finds a URL inside a message', () => {
    assert.deepEqual(extractLink('Your parcel is waiting: https://parcel.example-scam.test/track?id=1.'), {
      link: 'https://parcel.example-scam.test/track?id=1',
      host: 'parcel.example-scam.test',
    });
  });

  it('finds a bare host name', () => {
    assert.deepEqual(extractLink('see www.Example.com/about, thanks'), {
      link: 'https://www.example.com/about',
      host: 'www.example.com',
    });
  });

  it('returns null when there is no link', () => {
    assert.equal(extractLink('hello there. e.g. nothing here'), null);
    assert.equal(extractLink(''), null);
  });
});

describe('registeredDomain', () => {
  it('keeps the last two labels', () => {
    assert.equal(registeredDomain('a.b.example-scam.test'), 'example-scam.test');
    assert.equal(registeredDomain('example.com'), 'example.com');
  });

  it('leaves IP addresses alone', () => {
    assert.equal(registeredDomain('192.0.2.10'), '192.0.2.10');
  });
});

describe('check', () => {
  it('flags the scam sample domain as high', () => {
    const res = check('Pay now at https://pay.example-scam.test/x', fixtures);
    assert.equal(res.public.verdict, 'high');
    assert.equal(res.public.unverified, false);
    assert.equal(res.public.link, 'https://pay.example-scam.test/x');
    assert.deepEqual(res.public.reasons.map((r) => r.group), ['evidence']);
    assert.deepEqual(res.report, {
      host: 'pay.example-scam.test',
      registered_domain: 'example-scam.test',
      score: 90,
    });
  });

  it('marks the suspicious sample domain as medium', () => {
    const res = check('example-suspicious.test', fixtures);
    assert.equal(res.public.verdict, 'medium');
    assert.deepEqual(res.public.reasons.map((r) => r.group), ['warning']);
  });

  it('marks example.com as low and verified', () => {
    const res = check('https://www.example.com', fixtures);
    assert.equal(res.public.verdict, 'low');
    assert.equal(res.public.unverified, false);
    assert.deepEqual(res.public.reasons.map((r) => r.group), ['reassurance']);
  });

  it('does not match a host that only ends with the same letters', () => {
    const res = check('https://notexample.com', fixtures);
    assert.equal(res.public.verdict, 'low');
    assert.equal(res.public.unverified, true);
  });

  it('answers low and unverified for anything else', () => {
    const res = check('https://somewhere.invalid/path', fixtures);
    assert.equal(res.public.verdict, 'low');
    assert.equal(res.public.unverified, true);
    assert.equal(res.report?.host, 'somewhere.invalid');
    assert.equal(res.report?.score, 0);
  });

  it('answers without a report when there is no link', () => {
    const res = check('just some words', fixtures);
    assert.equal(res.public.link, null);
    assert.equal(res.public.unverified, true);
    assert.equal(res.report, null);
  });

  it('always fills the public fields', () => {
    const res = check('https://example.com', fixtures);
    assert.deepEqual(Object.keys(res.public).sort(), [
      'destination', 'link', 'preview', 'reasons', 'unverified', 'verdict',
    ]);
    assert.equal(res.public.destination, null);
    assert.equal(res.public.preview, null);
  });
});

/**
 * A multipart body as a browser would send it.
 * @param {{ name: string, filename?: string, data: Uint8Array | string }[]} parts
 * @param {string} [boundary]
 */
function form(parts, boundary = 'XyZ-boundary') {
  /** @type {Buffer[]} */
  const chunks = [];
  for (const part of parts) {
    const filename = part.filename === undefined ? '' : `; filename="${part.filename}"`;
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"${filename}\r\n` +
          'Content-Type: application/octet-stream\r\n\r\n',
      ),
      Buffer.from(part.data),
      Buffer.from('\r\n'),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), type: `multipart/form-data; boundary=${boundary}` };
}

describe('filePart', () => {
  it('finds the file among other fields', () => {
    const data = Buffer.from([0, 1, 2, 13, 10, 45, 45, 255]);
    const { body, type } = form([
      { name: 'lang', data: 'tr' },
      { name: 'file', filename: 'kargo.apk', data },
    ]);
    assert.deepEqual(filePart(body, type), data);
  });

  it('reads a quoted boundary', () => {
    const { body } = form([{ name: 'file', filename: 'a.pdf', data: 'abc' }], 'q b');
    assert.equal(filePart(body, 'multipart/form-data; boundary="q b"')?.toString(), 'abc');
  });

  it('does not take a field whose name only contains file', () => {
    const { body, type } = form([
      { name: 'profile', data: 'x' },
      { name: 'file2', data: 'y' },
    ]);
    assert.equal(filePart(body, type), null);
  });

  it('returns null for bodies that are not a well-formed form', () => {
    const { body, type } = form([{ name: 'file', filename: 'a', data: 'abc' }]);
    assert.equal(filePart(body, 'application/json'), null);
    assert.equal(filePart(body, undefined), null);
    assert.equal(filePart(body, 'multipart/form-data'), null);
    assert.equal(filePart(body, 'multipart/form-data; boundary=other'), null);
    assert.equal(filePart(body.subarray(0, body.length - 20), type), null);
    assert.equal(filePart(Buffer.alloc(0), type), null);
  });

  it('gives up on part headers that never end', () => {
    const body = Buffer.concat([
      Buffer.from('--b\r\nContent-Disposition: form-data; name="file"\r\nX: '),
      Buffer.alloc(100_000, 0x61),
    ]);
    assert.equal(filePart(body, 'multipart/form-data; boundary=b'), null);
  });

  it('stops after a few parts', () => {
    const parts = Array.from({ length: 20 }, (_, i) => ({ name: `f${i}`, data: 'x' }));
    const { body, type } = form([...parts, { name: 'file', data: 'late' }]);
    assert.equal(filePart(body, type), null);
  });

  it('is quick on a large hostile body', () => {
    const body = Buffer.alloc(8 * 1024 * 1024, '--b\r\n');
    const started = performance.now();
    assert.equal(filePart(body, 'multipart/form-data; boundary=b'), null);
    assert.ok(performance.now() - started < 2_000);
  });
});

describe('checkFile and checkHash', () => {
  it('say a file could not be verified and never call it low', () => {
    const data = Buffer.from('%PDF-1.7 demo');
    const res = checkFile(data, fixtures);
    assert.equal(res.public.verdict, 'medium');
    assert.equal(res.public.unverified, true);
    assert.equal(res.report, null);
    assert.equal(res.public.file?.checked, false);
    // Nothing was found against it: the app shows it as not verified, not as dangerous.
    assert.equal(res.public.file?.unread_only, true);
    assert.equal(res.public.file?.size, data.length);
    assert.equal(res.public.file?.sha256, createHash('sha256').update(data).digest('hex'));
    assert.equal(res.public.file?.name, null);
    assert.deepEqual(res.public.file?.type, fixtures.fileType);
  });

  it('answer a hash in lower case, without a size', () => {
    const res = checkHash('AB'.repeat(32), fixtures);
    assert.equal(res.public.verdict, 'medium');
    assert.equal(res.public.file?.sha256, 'ab'.repeat(32));
    assert.equal(res.public.file?.size, null);
  });

  it('fill every field of the file card', () => {
    const file = checkHash('0'.repeat(64), fixtures).public.file;
    assert.deepEqual(Object.keys(file ?? {}).sort(), [
      'advice', 'apk', 'archive', 'checked', 'ios', 'links_found', 'lookups', 'name',
      'no_hash', 'note', 'qr_found', 'sha256', 'size', 'source', 'type', 'unread_only',
    ]);
  });
});

describe('fixtures', () => {
  const outcomes = [...fixtures.domains, fixtures.unknown, fixtures.noLink, fixtures.file];

  it('name the file type in all app languages', () => {
    assert.deepEqual(Object.keys(fixtures.fileType).sort(), [...LANGUAGES].sort());
    for (const lang of LANGUAGES) assert.ok(fixtures.fileType[lang].length > 0);
  });

  it('never answer a file check with low', () => {
    assert.notEqual(fixtures.file.verdict, 'low');
  });

  it('translate every reason into all app languages', () => {
    for (const outcome of outcomes) {
      for (const reason of outcome.reasons) {
        assert.deepEqual(Object.keys(reason.message).sort(), [...LANGUAGES].sort());
        for (const lang of LANGUAGES) assert.ok(reason.message[lang].length > 0);
      }
    }
  });

  it('use only known verdicts and groups', () => {
    for (const outcome of outcomes) {
      assert.ok(['low', 'medium', 'high'].includes(outcome.verdict));
      for (const reason of outcome.reasons) {
        assert.ok(['evidence', 'warning', 'reassurance'].includes(reason.group));
      }
    }
  });
});

describe('HTTP server', () => {
  /** @type {import('node:http').Server} */
  let server;
  let base = '';

  before(async () => {
    server = createScorer(fixtures);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
    const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
    base = `http://127.0.0.1:${addr.port}`;
  });

  after(() => new Promise((resolve) => server.close(() => resolve(undefined))));

  /** @param {unknown} body */
  const post = (body) =>
    fetch(`${base}/v1/check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it('reports health', async () => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('answers a check', async () => {
    const res = await post({ input: 'https://login.example-scam.test' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    const body = await res.json();
    assert.equal(body.public.verdict, 'high');
    assert.equal(body.report.registered_domain, 'example-scam.test');
  });

  it('rejects a body that is not JSON', async () => {
    assert.equal((await post('not json')).status, 400);
  });

  it('rejects a missing or non-string input', async () => {
    assert.equal((await post({})).status, 422);
    assert.equal((await post({ input: 42 })).status, 422);
    assert.equal((await post(null)).status, 422);
  });

  it('rejects an oversized body', async () => {
    assert.equal((await post({ input: 'x'.repeat(MAX_BODY) })).status, 413);
  });

  it('rejects other methods and paths', async () => {
    assert.equal((await fetch(`${base}/v1/check`)).status, 405);
    assert.equal((await fetch(`${base}/v1/file`)).status, 405);
    assert.equal((await fetch(`${base}/v1/hash`)).status, 405);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  });

  it('answers a file sent as a browser form', async () => {
    const data = new Uint8Array([80, 75, 3, 4, 0, 255]);
    const body = new FormData();
    body.append('file', new Blob([data]), 'Kargo Takip.apk');
    const res = await fetch(`${base}/v1/file`, { method: 'POST', body });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.public.verdict, 'medium');
    assert.equal(json.public.file.size, data.length);
    assert.equal(json.public.file.sha256, createHash('sha256').update(data).digest('hex'));
    assert.equal(JSON.stringify(json).includes('Kargo'), false);
  });

  it('rejects a missing, empty or malformed file', async () => {
    /** @param {Buffer | string} body @param {string} type */
    const send = (body, type) =>
      fetch(`${base}/v1/file`, { method: 'POST', headers: { 'content-type': type }, body });
    const empty = form([{ name: 'file', filename: 'a', data: '' }]);
    const other = form([{ name: 'upload', filename: 'a', data: 'x' }]);
    assert.equal((await send(empty.body, empty.type)).status, 422);
    assert.equal((await send(other.body, other.type)).status, 422);
    assert.equal((await send('{}', 'application/json')).status, 422);
    assert.equal((await send('garbage', 'multipart/form-data; boundary=b')).status, 422);
  });

  it('rejects a file over the limit', async () => {
    const big = form([{ name: 'file', filename: 'a', data: Buffer.alloc(MAX_FILE + 1) }]);
    const res = await fetch(`${base}/v1/file`, {
      method: 'POST',
      headers: { 'content-type': big.type },
      body: big.body,
    });
    assert.equal(res.status, 413);
  });

  it('answers a hash and rejects a malformed one', async () => {
    /** @param {unknown} body */
    const send = (body) =>
      fetch(`${base}/v1/hash`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
    const ok = await send({ sha256: 'F'.repeat(64) });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).public.file.sha256, 'f'.repeat(64));
    for (const bad of [{}, { sha256: 'f'.repeat(63) }, { sha256: 'g'.repeat(64) }, { sha256: 1 }]) {
      assert.equal((await send(bad)).status, 422);
    }
    assert.equal((await send(`{"sha256":"${'a'.repeat(64)}\\n"}`)).status, 422);
    assert.equal((await send('not json')).status, 400);
  });
});
