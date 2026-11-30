import { MAX_NAME_CHARS, multipartFile, partType, quoteName } from './multipart';

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  return Buffer.from(await new Response(stream).arrayBuffer());
}

describe('quoteName', () => {
  it('keeps ordinary and non-Latin names as they are', () => {
    expect(quoteName('Fatura_Ekim.pdf')).toBe('Fatura_Ekim.pdf');
    expect(quoteName('kargo takip ÖĞŞİ.apk')).toBe('kargo takip ÖĞŞİ.apk');
  });

  it('cannot break out of the header', () => {
    const quoted = quoteName('a"; name="x\r\nContent-Type: text/html\r\n\r\nb.pdf');
    expect(quoted).not.toMatch(/["\r\n]/);
    expect(quoted).toBe('a%22; name=%22x%0D%0AContent-Type: text/html%0D%0A%0D%0Ab.pdf');
  });

  it('drops other control characters', () => {
    expect(quoteName('a\u0000b\u0007c\u001bd\u007fe.zip')).toBe('abcde.zip');
  });

  it('cuts very long names without splitting a character', () => {
    expect(Array.from(quoteName('x'.repeat(1_000_000)))).toHaveLength(MAX_NAME_CHARS);
    const emoji = quoteName('😀'.repeat(MAX_NAME_CHARS + 10));
    expect(Array.from(emoji)).toHaveLength(MAX_NAME_CHARS);
    expect(emoji).toBe('😀'.repeat(MAX_NAME_CHARS));
  });
});

describe('partType', () => {
  it('passes plain media types on, in lower case', () => {
    expect(partType('application/vnd.android.package-archive')).toBe(
      'application/vnd.android.package-archive',
    );
    expect(partType('Application/PDF')).toBe('application/pdf');
    expect(partType('application/x-apple-aspen-config')).toBe('application/x-apple-aspen-config');
  });

  it('falls back to octet-stream for anything else', () => {
    for (const value of [
      undefined,
      '',
      'pdf',
      'text/html; charset=utf-8',
      'text/html\r\nX-Evil: 1',
      'a/b/c',
      `${'a'.repeat(200)}/b`,
    ]) {
      expect(partType(value)).toBe('application/octet-stream');
    }
  });
});

describe('multipartFile', () => {
  it('wraps the bytes in one file part', async () => {
    const data = Buffer.from([0, 1, 2, 0xff, 0x0d, 0x0a, 0x2d, 0x2d]);
    const form = multipartFile(
      'file',
      data,
      'Ödeme.apk',
      'application/vnd.android.package-archive',
    );
    const boundary = /^multipart\/form-data; boundary=(\S+)$/.exec(form.contentType)?.[1];
    expect(boundary).toMatch(/^----isitfishy[0-9a-f]{32}$/);

    const body = await bytesOf(form.body);
    expect(body).toHaveLength(form.length);
    const head =
      `--${boundary}\r\n` +
      'Content-Disposition: form-data; name="file"; filename="Ödeme.apk"\r\n' +
      'Content-Type: application/vnd.android.package-archive\r\n\r\n';
    const tail = `\r\n--${boundary}--\r\n`;
    expect(body.equals(Buffer.concat([Buffer.from(head), data, Buffer.from(tail)]))).toBe(true);
  });

  it('streams the given buffer without copying it', async () => {
    const data = Buffer.alloc(1024, 7);
    const reader = multipartFile('file', data, 'x', undefined).body.getReader();
    await reader.read();
    const { value } = await reader.read();
    expect(value).toBe(data);
  });

  it('handles an empty file and a missing name', async () => {
    const form = multipartFile('file', Buffer.alloc(0), undefined, undefined);
    const text = (await bytesOf(form.body)).toString('utf8');
    expect(text).toContain('filename=""\r\nContent-Type: application/octet-stream\r\n\r\n\r\n--');
  });

  it('uses a fresh boundary every time', () => {
    const a = multipartFile('file', Buffer.alloc(1), 'a', undefined).contentType;
    const b = multipartFile('file', Buffer.alloc(1), 'a', undefined).contentType;
    expect(a).not.toBe(b);
  });
});
