import { ApiError, type CheckResult } from '@isitfishy/api-client';
import {
  checkPickedFile,
  displayName,
  FILE_MAX_BYTES,
  type FileAccess,
  type FileApi,
  localUri,
  NAME_MAX,
  normalSha256,
  pickedAsset,
  sharedFile,
  tooLargeResult,
  withFileName,
} from '../files';
import { LANGS, t } from '../i18n';

const SHA = 'a'.repeat(64);

function serverResult(over: Partial<Record<string, unknown>> = {}): CheckResult {
  return {
    verdict: 'high',
    unverified: false,
    link: null,
    destination: null,
    preview: null,
    reasons: [],
    ...over,
  } as unknown as CheckResult;
}

function client(over: Partial<FileApi> = {}) {
  return {
    checkFile: jest.fn(async () => serverResult({ file: { name: 'server.apk', checked: true } })),
    checkHash: jest.fn(async () => serverResult({ verdict: 'medium', unverified: true })),
    ...over,
  };
}

function access(over: Partial<FileAccess> = {}) {
  return {
    sizeOf: jest.fn(() => 1000),
    sha256: jest.fn(async () => SHA),
    ...over,
  };
}

const file = (size: number | null, name: string | null = 'kargo.apk') => ({
  uri: 'file:///cache/DocumentPicker/x.apk',
  name,
  mimeType: 'application/vnd.android.package-archive',
  size,
});

describe('displayName', () => {
  it('keeps an ordinary name', () => {
    expect(displayName('Fatura_Kasım.pdf')).toBe('Fatura_Kasım.pdf');
  });

  it('drops folders from both kinds of path', () => {
    expect(displayName('/storage/emulated/0/Download/a.apk')).toBe('a.apk');
    expect(displayName('C:\\Users\\x\\b.pdf')).toBe('b.pdf');
  });

  it('removes direction overrides that would disguise the extension', () => {
    // Shown as "invoiceapk.pdf" by a renderer that obeys the override.
    expect(displayName('invoice\u202Efdp.apk')).toBe('invoicefdp.apk');
    expect(displayName('a\u200b\u2066b\u2069\u061c\ufeff.zip')).toBe('ab.zip');
  });

  it('removes control characters and line breaks', () => {
    expect(displayName('a\u0000b\nc\r\u0085d\u2028.pdf')).toBe('abcd.pdf');
  });

  it('shortens a long name in the middle so the real extension stays visible', () => {
    const name = `${'belge'.repeat(40)}.pdf.apk`;
    const shown = displayName(name);
    expect(Array.from(shown)).toHaveLength(NAME_MAX);
    expect(shown.endsWith('.pdf.apk')).toBe(true);
    expect(shown).toContain('…');
  });

  it('never splits an emoji or other character outside the basic plane', () => {
    const shown = displayName(`${'😀'.repeat(200)}.apk`);
    expect(Array.from(shown)).toHaveLength(NAME_MAX);
    expect(shown).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it('is empty when nothing visible is left', () => {
    expect(displayName(null)).toBe('');
    expect(displayName(undefined)).toBe('');
    expect(displayName('  \u202e\u200b ')).toBe('');
    expect(displayName('folder/')).toBe('');
  });

  it('copes with a huge hostile name quickly', () => {
    const started = Date.now();
    const shown = displayName('\u202e'.repeat(500_000) + 'x'.repeat(500_000));
    expect(Array.from(shown)).toHaveLength(NAME_MAX);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('localUri', () => {
  it('accepts file and content addresses', () => {
    expect(localUri('file:///data/a.pdf')).toBe('file:///data/a.pdf');
    expect(localUri('content://com.android.providers/1')).toBe('content://com.android.providers/1');
  });

  it('turns a bare path into a file address', () => {
    expect(localUri('/private/var/group/a.pdf')).toBe('file:///private/var/group/a.pdf');
  });

  it('refuses web addresses, other schemes and broken input', () => {
    for (const bad of [
      'https://example.com/a.apk',
      'javascript:alert(1)',
      'data:application/pdf;base64,AAAA',
      'blob:abc',
      'relative/path.pdf',
      'file:///a\nb.pdf',
      '',
      '   ',
      null,
      undefined,
    ]) {
      expect(localUri(bad)).toBeNull();
    }
  });
});

describe('sharedFile', () => {
  it('reads the first file shared into the app', () => {
    const shared = {
      files: [
        {
          path: 'file:///storage/Download/kargo.apk',
          fileName: 'kargo.apk',
          mimeType: 'application/vnd.android.package-archive',
          size: 2048,
          width: null,
          height: null,
          duration: null,
        },
        { path: 'file:///second.pdf', fileName: 'second.pdf', mimeType: 'application/pdf', size: 1 },
      ],
    };
    expect(sharedFile(shared)).toEqual({
      uri: 'file:///storage/Download/kargo.apk',
      name: 'kargo.apk',
      mimeType: 'application/vnd.android.package-archive',
      size: 2048,
    });
  });

  it('accepts an iOS share extension path without a scheme', () => {
    const shared = { files: [{ path: '/group/x.mobileconfig', fileName: 'x.mobileconfig' }] };
    expect(sharedFile(shared)?.uri).toBe('file:///group/x.mobileconfig');
  });

  it('skips entries without a readable address and keeps looking', () => {
    const shared = {
      files: [null, 7, 'x', { path: null }, { path: 'https://evil.example/a.apk' }, { path: '/ok.pdf' }],
    };
    expect(sharedFile(shared)?.uri).toBe('file:///ok.pdf');
  });

  it('is null when only text was shared', () => {
    expect(sharedFile({ files: null })).toBeNull();
    expect(sharedFile({})).toBeNull();
    expect(sharedFile({ files: [] })).toBeNull();
  });

  it('treats a missing or nonsense size as unknown', () => {
    const one = (size: unknown) => sharedFile({ files: [{ path: '/a.pdf', size }] })?.size;
    expect(one(null)).toBeNull();
    expect(one(-1)).toBeNull();
    expect(one(Number.NaN)).toBeNull();
    expect(one(Number.POSITIVE_INFINITY)).toBeNull();
    expect(one('12')).toBe(12);
    expect(one('twelve')).toBeNull();
    expect(one({})).toBeNull();
  });
});

describe('pickedAsset', () => {
  it('reads a document picker asset', () => {
    const result = {
      canceled: false,
      assets: [{ uri: 'file:///cache/a.pdf', name: 'a.pdf', mimeType: 'application/pdf', size: 10 }],
    };
    expect(pickedAsset(result)).toEqual({
      uri: 'file:///cache/a.pdf',
      name: 'a.pdf',
      mimeType: 'application/pdf',
      size: 10,
    });
  });

  it('reads an image picker asset, which names its fields differently', () => {
    const result = {
      canceled: false,
      assets: [{ uri: 'file:///cache/qr.jpg', fileName: 'qr.jpg', mimeType: 'image/jpeg', fileSize: 99 }],
    };
    expect(pickedAsset(result)).toEqual({
      uri: 'file:///cache/qr.jpg',
      name: 'qr.jpg',
      mimeType: 'image/jpeg',
      size: 99,
    });
  });

  it('is null when the person cancelled or nothing usable came back', () => {
    expect(pickedAsset({ canceled: true, assets: null })).toBeNull();
    expect(pickedAsset({ canceled: false, assets: [] })).toBeNull();
    expect(pickedAsset({ canceled: false, assets: [{ uri: 'blob:x' }] })).toBeNull();
  });
});

describe('checkPickedFile', () => {
  it('uploads a file within the limit with its cleaned name and type', async () => {
    const api = client();
    const result = await checkPickedFile(file(1234, 'a\u202eb.apk'), api, access());
    expect(api.checkFile).toHaveBeenCalledWith({
      uri: 'file:///cache/DocumentPicker/x.apk',
      name: 'ab.apk',
      type: 'application/vnd.android.package-archive',
    });
    expect(api.checkHash).not.toHaveBeenCalled();
    expect(result.verdict).toBe('high');
  });

  it('uploads a file of exactly the limit', async () => {
    const api = client();
    await checkPickedFile(file(FILE_MAX_BYTES), api, access());
    expect(api.checkFile).toHaveBeenCalled();
  });

  it('sends a generic type and name when the picker gave none', async () => {
    const api = client();
    await checkPickedFile({ uri: 'file:///x', name: null, mimeType: null, size: 5 }, api, access());
    expect(api.checkFile).toHaveBeenCalledWith({
      uri: 'file:///x',
      name: 'file',
      type: 'application/octet-stream',
    });
  });

  it('keeps the name the server sent', async () => {
    const result = await checkPickedFile(file(10), client(), access());
    expect((result as unknown as { file: { name: string } }).file.name).toBe('server.apk');
  });

  it('asks the phone for the size when the source did not say', async () => {
    const api = client();
    const device = access({ sizeOf: jest.fn(() => FILE_MAX_BYTES + 1) });
    await checkPickedFile(file(null), api, device);
    expect(device.sizeOf).toHaveBeenCalledWith('file:///cache/DocumentPicker/x.apk');
    expect(api.checkFile).not.toHaveBeenCalled();
    expect(api.checkHash).toHaveBeenCalledWith(SHA);
  });

  it('still uploads when the size cannot be read at all', async () => {
    const api = client();
    const device = access({
      sizeOf: jest.fn(() => {
        throw new Error('no access');
      }),
    });
    await checkPickedFile(file(null), api, device);
    expect(api.checkFile).toHaveBeenCalled();
  });

  it('sends only the SHA-256 of a file over the limit, and names the result', async () => {
    const api = client();
    const device = access({ sha256: jest.fn(async () => SHA.toUpperCase()) });
    const result = await checkPickedFile(file(FILE_MAX_BYTES + 1), api, device);
    expect(api.checkFile).not.toHaveBeenCalled();
    expect(api.checkHash).toHaveBeenCalledWith(SHA);
    const card = (result as unknown as { file: Record<string, unknown> }).file;
    expect(card).toMatchObject({ name: 'kargo.apk', size: FILE_MAX_BYTES + 1, sha256: SHA });
    expect(result.verdict).toBe('medium');
  });

  it('falls back to the hash when the service says the upload is too large', async () => {
    const api = client({
      checkFile: jest.fn(async () => {
        throw new ApiError(413, null);
      }),
    });
    await checkPickedFile(file(null), api, access());
    expect(api.checkHash).toHaveBeenCalledWith(SHA);
  });

  it.each([
    ['the digest fails', async () => Promise.reject(new Error('io'))],
    ['the digest is not a SHA-256', async () => 'abc'],
    ['the digest is not text', async () => 42 as unknown as string],
  ])('says "too large to check", never safe, when %s', async (_why, sha256) => {
    const api = client();
    const result = await checkPickedFile(file(FILE_MAX_BYTES * 4), api, access({ sha256 }));
    expect(api.checkHash).not.toHaveBeenCalled();
    expect(result.verdict).toBe('medium');
    expect(result.unverified).toBe(true);
    expect(result.reasons[0].message.en).toBe(t('en').fileTooLarge);
  });

  it('leaves network and server errors to the caller', async () => {
    const api = client({
      checkFile: jest.fn(async () => {
        throw new ApiError(503, null);
      }),
    });
    await expect(checkPickedFile(file(10), api, access())).rejects.toBeInstanceOf(ApiError);
    const down = client({
      checkHash: jest.fn(async () => {
        throw new TypeError('Network request failed');
      }),
    });
    await expect(checkPickedFile(file(FILE_MAX_BYTES + 1), down, access())).rejects.toThrow(
      'Network request failed',
    );
  });
});

describe('tooLargeResult', () => {
  it('is suspicious and unverified, never low', () => {
    const result = tooLargeResult('big.zip', 99);
    expect(result.verdict).toBe('medium');
    expect(result.unverified).toBe(true);
    expect(result.link).toBeNull();
  });

  it('carries its reason and advice in every language', () => {
    const result = tooLargeResult('big.zip', 99) as unknown as {
      reasons: { group: string; message: Record<string, string> }[];
      file: { checked: boolean; advice: Record<string, string>; name: string; size: number };
    };
    expect(result.reasons).toHaveLength(1);
    expect(result.reasons[0].group).toBe('warning');
    for (const lang of LANGS) {
      expect(result.reasons[0].message[lang]).toBe(t(lang).fileTooLarge);
      expect(result.file.advice[lang]).toBe(t(lang).fileTooLargeAdvice);
    }
    expect(result.file).toMatchObject({ name: 'big.zip', size: 99, checked: false });
  });
});

describe('withFileName', () => {
  it('fills a missing or blank name on the server card and keeps the rest', () => {
    const named = withFileName(serverResult({ file: { name: '  ', links_found: 2 } }), 'a.pdf');
    expect((named as unknown as { file: unknown }).file).toEqual({ name: 'a.pdf', links_found: 2 });
  });

  it('adds a small card when the server sent none', () => {
    const named = withFileName(serverResult(), 'a.pdf', { size: 5, sha256: SHA });
    expect((named as unknown as { file: unknown }).file).toEqual({
      name: 'a.pdf',
      type: {},
      size: 5,
      source: null,
      sha256: SHA,
      no_hash: null,
      lookups: [],
    });
  });
});

describe('normalSha256', () => {
  it('accepts 64 hex characters in either case', () => {
    expect(normalSha256(` ${SHA.toUpperCase()} `)).toBe(SHA);
  });

  it('rejects anything else', () => {
    for (const bad of ['', 'g'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), null, 1, {}]) {
      expect(normalSha256(bad)).toBeNull();
    }
  });
});
