import { randomBytes } from 'node:crypto';

/** Longest file name passed on, in characters. The scorer cleans and shortens it again. */
export const MAX_NAME_CHARS = 255;

const FALLBACK_TYPE = 'application/octet-stream';
const ESCAPES: Record<string, string> = { '\r': '%0D', '\n': '%0A', '"': '%22' };
// type/subtype with the token characters of RFC 9110, no parameters.
const MEDIA_TYPE = /^[A-Za-z0-9][\w!#$&^.+-]{0,126}\/[A-Za-z0-9][\w!#$&^.+-]{0,126}$/;

export interface MultipartBody {
  body: ReadableStream<Uint8Array>;
  contentType: string;
  length: number;
}

/**
 * The file name as a quoted header value: escaped the way browsers do it (CR, LF and the
 * double quote percent-encoded), other control characters dropped, cut to MAX_NAME_CHARS.
 */
export function quoteName(name: string): string {
  return Array.from(name)
    .slice(0, MAX_NAME_CHARS)
    .map((char) => ESCAPES[char] ?? (isControl(char) ? '' : char))
    .join('');
}

function isControl(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return code < 0x20 || code === 0x7f;
}

/** The declared media type when it is a plain type/subtype, else application/octet-stream. */
export function partType(mime: string | undefined): string {
  const value = mime?.trim() ?? '';
  return MEDIA_TYPE.test(value) ? value.toLowerCase() : FALLBACK_TYPE;
}

/**
 * A multipart/form-data body with one file part, streamed straight from the bytes already in
 * memory: the file is neither copied nor written anywhere on the way.
 */
export function multipartFile(
  field: string,
  data: Uint8Array,
  name: string | undefined,
  mime: string | undefined,
): MultipartBody {
  const boundary = `----isitfishy${randomBytes(16).toString('hex')}`;
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${field}"; filename="${quoteName(name ?? '')}"\r\n` +
      `Content-Type: ${partType(mime)}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(head);
      if (data.byteLength > 0) controller.enqueue(data);
      controller.enqueue(tail);
      controller.close();
    },
  });
  return {
    body,
    contentType: `multipart/form-data; boundary=${boundary}`,
    length: head.byteLength + data.byteLength + tail.byteLength,
  };
}
