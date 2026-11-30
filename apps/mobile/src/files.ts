import { ApiError, type CheckResult, MAX_FILE_BYTES } from '@isitfishy/api-client';
import { type Lang, LANGS, t } from './i18n';

/** The largest file the service accepts as an upload; bigger files are checked by hash only. */
export const FILE_MAX_BYTES = MAX_FILE_BYTES;

/** Longest file name shown or sent, in characters. */
export const NAME_MAX = 80;

/** A file the person chose or shared into the app. Lives only while it is being checked. */
export interface PickedFile {
  uri: string;
  name: string | null;
  mimeType: string | null;
  size: number | null;
}

/** What a multipart upload needs on React Native: the file's address, a name and a type. */
export interface UploadFile {
  uri: string;
  name: string;
  type: string;
}

/** The two API calls a file check uses. */
export interface FileApi {
  checkFile(file: UploadFile): Promise<CheckResult>;
  checkHash(sha256: string): Promise<CheckResult>;
}

/** Device access a file check needs, kept apart so the logic can be tested without a phone. */
export interface FileAccess {
  /** Size in bytes, or null when it cannot be read. */
  sizeOf(uri: string): number | null;
  /** Lowercase hex SHA-256 of the whole file, computed on the device. */
  sha256(uri: string): Promise<string>;
}

// Control characters, zero-width characters and direction overrides. An override can make
// "invoice\u202efdp.apk" look like "invoiceapk.pdf", so none of them is ever shown.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;

/** Text with every invisible or direction-changing character removed. */
export function visible(text: string): string {
  return text.replace(INVISIBLE, '');
}

/**
 * A file name safe to show: no folders, no invisible characters, at most `max` characters.
 * A long name is shortened in the middle so the real extension stays in view. Empty when there
 * is nothing left to show.
 */
export function displayName(name: string | null | undefined, max = NAME_MAX): string {
  const base = (name ?? '').split(/[\\/]/).pop() ?? '';
  const chars = Array.from(visible(base).trim());
  if (chars.length <= max) return chars.join('');
  const tail = Math.floor((max - 1) / 3);
  const head = max - 1 - tail;
  return `${chars.slice(0, head).join('')}…${chars.slice(chars.length - tail).join('')}`;
}

/**
 * A local address the app may read, or null. Only file and content addresses are accepted;
 * a bare path, as some share extensions hand over, becomes a file address.
 */
export function localUri(path: string | null | undefined): string | null {
  const text = path?.trim() ?? '';
  if (!text || /[\u0000-\u001f]/.test(text)) return null;
  if (text.startsWith('/')) return `file://${text}`;
  return /^(file|content):\/\//i.test(text) ? text : null;
}

/** A size in bytes, or null when it is missing or not a sane number. */
function byteCount(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** The shape every input source is reduced to, or null when it holds no readable file. */
function picked(uri: unknown, name: unknown, mimeType: unknown, size: unknown): PickedFile | null {
  const address = localUri(typeof uri === 'string' ? uri : null);
  if (!address) return null;
  return { uri: address, name: text(name), mimeType: text(mimeType), size: byteCount(size) };
}

/** The file shared into the app from another app, if any. Only the first one is checked. */
export function sharedFile(shared: { files?: readonly unknown[] | null }): PickedFile | null {
  for (const file of shared.files ?? []) {
    if (!file || typeof file !== 'object') continue;
    const f = file as Record<string, unknown>;
    const found = picked(f.path, f.fileName, f.mimeType, f.size ?? f.fileSize);
    if (found) return found;
  }
  return null;
}

/** The asset a document or image picker returned, or null when the person cancelled. */
export function pickedAsset(result: {
  canceled: boolean;
  assets?: readonly unknown[] | null;
}): PickedFile | null {
  if (result.canceled) return null;
  const asset = result.assets?.[0];
  if (!asset || typeof asset !== 'object') return null;
  const a = asset as Record<string, unknown>;
  return picked(a.uri, a.name ?? a.fileName, a.mimeType, a.size ?? a.fileSize);
}

/** One message in every language the app speaks. */
function everyLanguage(pick: (lang: Lang) => string): Record<Lang, string> {
  return Object.fromEntries(LANGS.map((lang) => [lang, pick(lang)])) as Record<Lang, string>;
}

/**
 * The result for a file too large to upload whose fingerprint could not be taken either.
 * It is never shown as safe: it is suspicious and unverified.
 */
export function tooLargeResult(name: string, size: number | null): CheckResult {
  const result = {
    verdict: 'medium',
    unverified: true,
    link: null,
    destination: null,
    preview: null,
    reasons: [{ group: 'warning', message: everyLanguage((lang) => t(lang).fileTooLarge) }],
    file: {
      ...plainCard(name, size, null),
      checked: false,
      advice: everyLanguage((lang) => t(lang).fileTooLargeAdvice),
    },
  };
  return result as unknown as CheckResult;
}

/** A file card that only says which file this is, in the shape the server's cards have. */
function plainCard(name: string, size: number | null, sha256: string | null) {
  return { name, type: {}, size, source: null, sha256, no_hash: null, lookups: [] };
}

/**
 * The server's result with the name the person sees. Only the hash was sent in a hash check,
 * so the server cannot know the name; a card is added when the server sent none.
 */
export function withFileName(
  result: CheckResult,
  name: string,
  extra: { size?: number | null; sha256?: string | null } = {},
): CheckResult {
  const card = (result as { file?: unknown }).file;
  const base = card && typeof card === 'object' ? (card as Record<string, unknown>) : null;
  const file = base
    ? { ...base, name: text(base.name) ?? name }
    : plainCard(name, extra.size ?? null, extra.sha256 ?? null);
  return { ...result, file } as CheckResult;
}

const SHA256 = /^[0-9a-f]{64}$/;

/** The digest in canonical form, or null when it is not a SHA-256. */
export function normalSha256(value: unknown): string | null {
  const digest = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return SHA256.test(digest) ? digest : null;
}

async function checkByHash(
  file: PickedFile,
  name: string,
  size: number | null,
  client: FileApi,
  access: FileAccess,
): Promise<CheckResult> {
  let sha256: string | null = null;
  try {
    sha256 = normalSha256(await access.sha256(file.uri));
  } catch {
    sha256 = null;
  }
  if (!sha256) return tooLargeResult(name, size);
  return withFileName(await client.checkHash(sha256), name, { size, sha256 });
}

/**
 * Checks a file the person chose. Files up to the upload limit are sent to the service, which
 * reads them in memory. Larger ones are fingerprinted on the phone and only the SHA-256 is
 * sent; when even that fails the result says the file could not be checked, never that it is
 * safe. Network errors are left to the caller.
 */
export async function checkPickedFile(
  file: PickedFile,
  client: FileApi,
  access: FileAccess,
): Promise<CheckResult> {
  const name = displayName(file.name);
  let size = file.size;
  if (size === null) {
    try {
      size = byteCount(access.sizeOf(file.uri));
    } catch {
      size = null;
    }
  }
  if (size !== null && size > FILE_MAX_BYTES) return checkByHash(file, name, size, client, access);
  try {
    const upload = {
      uri: file.uri,
      name: name || 'file',
      type: file.mimeType ?? 'application/octet-stream',
    };
    return withFileName(await client.checkFile(upload), name);
  } catch (error) {
    // The size was unknown or wrong and the service refused the upload: fall back to the hash.
    if (error instanceof ApiError && error.status === 413) {
      return checkByHash(file, name, size, client, access);
    }
    throw error;
  }
}
