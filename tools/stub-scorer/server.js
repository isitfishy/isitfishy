// A stand-in scorer for local development, CI and demos. It answers the same HTTP contract
// as the scorer the API talks to (see apps/api/src/scorer/scorer.types.ts), but every
// verdict comes from fixtures.json. It does not analyse links.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * @typedef {'low' | 'medium' | 'high'} Verdict
 * @typedef {'evidence' | 'warning' | 'reassurance'} ReasonGroup
 * @typedef {{ group: ReasonGroup, message: Record<string, string> }} Reason
 * @typedef {{
 *   name: string | null, type: Record<string, string>, size: number | null,
 *   source: string | null, sha256: string | null, no_hash: Record<string, string> | null,
 *   lookups: never[], archive: null, advice: null, links_found: number, qr_found: number,
 *   apk: null, ios: null, checked: boolean, note: null, unread_only: boolean
 * }} FileCard
 * @typedef {{
 *   verdict: Verdict, unverified: boolean, link: string | null,
 *   destination: string | null, preview: string | null, reasons: Reason[], file?: FileCard
 * }} CheckResult
 * @typedef {{ host: string, registered_domain: string, score: number }} ReportFacts
 * @typedef {{ public: CheckResult, report: ReportFacts | null }} ScorerResponse
 * @typedef {{ verdict: Verdict, unverified: boolean, score?: number, reasons: Reason[] }} Outcome
 * @typedef {{
 *   domains: (Outcome & { domain: string })[], unknown: Outcome, noLink: Outcome,
 *   file: Outcome, fileType: Record<string, string>
 * }} Fixtures
 */

/** Largest request body accepted, in bytes. */
export const MAX_BODY = 64 * 1024;

/** Largest file accepted by /v1/file, in bytes, like the real scorer's default. */
export const MAX_FILE = 32 * 1024 * 1024;

/** Room for the multipart boundaries and part headers around the file. */
const MULTIPART_OVERHEAD = 64 * 1024;

/** Longest header block of one multipart part. */
const MAX_PART_HEADERS = 8 * 1024;

/** Most multipart parts looked at before giving up. */
const MAX_PARTS = 8;

const SHA256_RE = /^[0-9a-f]{64}$/i;
const BOUNDARY_RE = /^multipart\/form-data\s*;.*?\bboundary=(?:"([^"]{1,70})"|([^\s;"]{1,70}))/i;
const FILE_PART_RE = /^content-disposition:\s*form-data\s*;[^\r\n]*\bname="file"/im;

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/i;
const HOST_RE =
  /\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}\b(?::\d{1,5})?(?:\/[^\s<>"']*)?/i;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+$/;

/**
 * Loads fixtures from a JSON file.
 * @param {string | URL} [path]
 * @returns {Fixtures}
 */
export function loadFixtures(path = new URL('./fixtures.json', import.meta.url)) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * Finds the first link in free text: a URL with a scheme, or else a bare host name.
 * @param {string} text
 * @returns {{ link: string, host: string } | null}
 */
export function extractLink(text) {
  const match = text.match(URL_RE) ?? text.match(HOST_RE);
  if (!match) return null;
  const raw = match[0].replace(TRAILING_PUNCTUATION, '');
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = url.hostname.replace(/\.$/, '').toLowerCase();
    if (!host) return null;
    return { link: url.href, host };
  } catch {
    return null;
  }
}

/**
 * The last two labels of a host name. Good enough for demo data; not a public suffix lookup.
 * @param {string} host
 */
export function registeredDomain(host) {
  if (isIP(host.replace(/^\[|\]$/g, ''))) return host;
  return host.split('.').slice(-2).join('.');
}

/**
 * Answers a check from the fixtures.
 * @param {string} input
 * @param {Fixtures} fixtures
 * @returns {ScorerResponse}
 */
export function check(input, fixtures) {
  const found = extractLink(input);
  if (!found) {
    return { public: result(fixtures.noLink, null), report: null };
  }
  const { link, host } = found;
  const outcome =
    fixtures.domains.find((d) => host === d.domain || host.endsWith(`.${d.domain}`)) ??
    fixtures.unknown;
  return {
    public: result(outcome, link),
    report: { host, registered_domain: registeredDomain(host), score: outcome.score ?? 0 },
  };
}

/**
 * Answers a file check from the fixtures. The file is not analysed: the answer says it could
 * not be verified, with its real size and SHA-256 and never its name or contents.
 * @param {Uint8Array} data
 * @param {Fixtures} fixtures
 * @returns {ScorerResponse}
 */
export function checkFile(data, fixtures) {
  const sha256 = createHash('sha256').update(data).digest('hex');
  return fileResponse(fixtures, sha256, data.length);
}

/**
 * Answers a check of a file too large to send, by its SHA-256 only.
 * @param {string} sha256
 * @param {Fixtures} fixtures
 * @returns {ScorerResponse}
 */
export function checkHash(sha256, fixtures) {
  return fileResponse(fixtures, sha256.toLowerCase(), null);
}

/**
 * @param {Fixtures} fixtures
 * @param {string} sha256
 * @param {number | null} size
 * @returns {ScorerResponse}
 */
function fileResponse(fixtures, sha256, size) {
  /** @type {FileCard} */
  const file = {
    name: null,
    type: fixtures.fileType,
    size,
    source: null,
    sha256,
    no_hash: null,
    lookups: [],
    archive: null,
    advice: null,
    links_found: 0,
    qr_found: 0,
    apk: null,
    ios: null,
    checked: false,
    note: null,
    // Nothing was found against the file; it is suspicious only because it was not read.
    unread_only: true,
  };
  return { public: { ...result(fixtures.file, null), file }, report: null };
}

/**
 * The bytes of the multipart part named `file`, or null when the body is not a well-formed
 * form holding one. Only plain searches over the bytes, so a hostile body costs linear time.
 * @param {Buffer} body
 * @param {string | undefined} contentType
 * @returns {Buffer | null}
 */
export function filePart(body, contentType) {
  const match = BOUNDARY_RE.exec(contentType ?? '');
  if (!match) return null;
  const boundary = match[1] ?? match[2];
  const delimiter = Buffer.from(`--${boundary}`);
  const next = Buffer.from(`\r\n--${boundary}`);
  let pos = body.indexOf(delimiter);
  for (let part = 0; pos !== -1 && part < MAX_PARTS; part++) {
    const start = pos + delimiter.length;
    if (body.subarray(start, start + 2).toString('latin1') !== '\r\n') return null;
    const headersEnd = body.indexOf('\r\n\r\n', start);
    if (headersEnd === -1 || headersEnd - start > MAX_PART_HEADERS) return null;
    const end = body.indexOf(next, headersEnd + 4);
    if (end === -1) return null;
    const headers = body.subarray(start + 2, headersEnd).toString('latin1');
    if (FILE_PART_RE.test(headers)) return body.subarray(headersEnd + 4, end);
    pos = end + 2;
  }
  return null;
}

/**
 * @param {Outcome} outcome
 * @param {string | null} link
 * @returns {CheckResult}
 */
function result(outcome, link) {
  return {
    verdict: outcome.verdict,
    unverified: outcome.unverified,
    link,
    destination: null,
    preview: null,
    reasons: outcome.reasons,
  };
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 */
function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(data),
  });
  res.end(data);
}

/**
 * Reads the whole body into memory. Past `max` bytes the rest is read and dropped, so the
 * client still gets an answer.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} max
 * @returns {Promise<Buffer | null>} the body, or null when it is larger than `max`
 */
function readBytes(req, max) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > max) {
        tooLarge = true;
        chunks.length = 0;
      } else chunks.push(chunk);
    });
    req.on('end', () => resolve(tooLarge ? null : Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<string | null>} the body, or null when it is larger than MAX_BODY
 */
async function readBody(req) {
  const body = await readBytes(req, MAX_BODY);
  return body === null ? null : body.toString('utf8');
}

/**
 * Reads a JSON body. Answers the error itself and returns undefined when there is one.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @returns {Promise<unknown>}
 */
async function readJson(req, res) {
  const body = await readBody(req);
  if (body === null) {
    send(res, 413, { detail: 'Request body too large' });
    return undefined;
  }
  try {
    return JSON.parse(body);
  } catch {
    send(res, 400, { detail: 'Body must be JSON' });
    return undefined;
  }
}

/**
 * Creates the HTTP server. Call listen() on the result.
 * @param {Fixtures} [fixtures]
 */
export function createScorer(fixtures = loadFixtures()) {
  return createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    try {
      if (path === '/healthz') {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          return send(res, 405, { detail: 'Method not allowed' });
        }
        return send(res, 200, { status: 'ok' });
      }
      if (path === '/v1/check') {
        if (req.method !== 'POST') return send(res, 405, { detail: 'Method not allowed' });
        const parsed = /** @type {any} */ (await readJson(req, res));
        if (res.headersSent) return;
        if (typeof parsed?.input !== 'string') {
          return send(res, 422, { detail: 'input must be a string' });
        }
        return send(res, 200, check(parsed.input, fixtures));
      }
      if (path === '/v1/file') {
        if (req.method !== 'POST') return send(res, 405, { detail: 'Method not allowed' });
        const body = await readBytes(req, MAX_FILE + MULTIPART_OVERHEAD);
        if (body === null) return send(res, 413, { detail: 'File too large' });
        const file = filePart(body, req.headers['content-type']);
        if (file === null || file.length === 0) {
          return send(res, 422, { detail: 'A non-empty multipart field named file is required' });
        }
        if (file.length > MAX_FILE) return send(res, 413, { detail: 'File too large' });
        return send(res, 200, checkFile(file, fixtures));
      }
      if (path === '/v1/hash') {
        if (req.method !== 'POST') return send(res, 405, { detail: 'Method not allowed' });
        const parsed = /** @type {any} */ (await readJson(req, res));
        if (res.headersSent) return;
        if (typeof parsed?.sha256 !== 'string' || !SHA256_RE.test(parsed.sha256)) {
          return send(res, 422, { detail: 'sha256 must be 64 hexadecimal digits' });
        }
        return send(res, 200, checkHash(parsed.sha256, fixtures));
      }
      return send(res, 404, { detail: 'Not found' });
    } catch {
      return send(res, 500, { detail: 'Internal error' });
    }
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const fixtures = loadFixtures(process.env.FIXTURES ?? fileURLToPath(new URL('./fixtures.json', import.meta.url)));
  const port = Number(process.env.PORT ?? 8000);
  const host = process.env.HOST ?? '0.0.0.0';
  const server = createScorer(fixtures);
  server.listen(port, host, () => console.log(`stub scorer listening on ${host}:${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.close(() => process.exit(0)));
  }
}
