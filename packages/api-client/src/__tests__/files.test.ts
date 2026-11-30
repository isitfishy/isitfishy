import { ApiError, createApiClient, fileForm, MAX_FILE_BYTES } from '../index';
import type { CheckResult, FileCard } from '../index';

const RESULT: CheckResult = {
  verdict: 'medium',
  unverified: true,
  link: null,
  destination: null,
  preview: null,
  reasons: [],
  file: {
    name: 'Fatura.pdf',
    type: { tr: 'PDF belgesi', en: 'PDF document' },
    size: 2048,
    source: null,
    sha256: 'ab'.repeat(32),
    no_hash: null,
    lookups: [{ source: 'Example registry', checked_at: '2026-11-22T10:00:00Z', message: {} }],
    archive: null,
    advice: null,
    checked: false,
    links_found: 2,
    qr_found: 1,
    apk: null,
    ios: { kind: 'profile', organization: 'Example', display_name: 'VPN' },
  },
};

function fakeFetch(status: number, body: unknown) {
  return jest.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
}

describe('checkFile', () => {
  it('posts a Blob as multipart to /v1/check/file and returns the result', async () => {
    const fetch = fakeFetch(200, RESULT);
    const api = createApiClient({ baseUrl: 'http://api.test/', fetch });
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'application/pdf' });

    await expect(api.checkFile(blob, 'Fatura.pdf')).resolves.toEqual(RESULT);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://api.test/v1/check/file');
    expect(init?.method).toBe('POST');
    // fetch sets the multipart content type with its boundary.
    expect(init?.headers).toBeUndefined();
    const form = init?.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    const part = form.get('file') as File;
    expect(part.name).toBe('Fatura.pdf');
    expect(part.type).toBe('application/pdf');
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('keeps the name of a File and names a bare Blob', () => {
    const file = new File(['x'], 'kargo.apk', { type: 'application/vnd.android.package-archive' });
    expect((fileForm(file).get('file') as File).name).toBe('kargo.apk');
    expect((fileForm(new Blob(['x'])).get('file') as File).name).toBe('file');
  });

  it('passes a React Native file object to FormData as it is', () => {
    const appended: [string, unknown][] = [];
    const original = globalThis.FormData;
    globalThis.FormData = class {
      append(name: string, value: unknown) {
        appended.push([name, value]);
      }
    } as unknown as typeof FormData;
    try {
      fileForm({ uri: 'file:///data/user/0/cache/Kargo.apk', name: 'Kargo.apk' });
      fileForm({ uri: 'content://media/1', name: 'qr.jpg', type: 'image/jpeg' }, 'Ekran.jpg');
    } finally {
      globalThis.FormData = original;
    }
    expect(appended).toEqual([
      [
        'file',
        {
          uri: 'file:///data/user/0/cache/Kargo.apk',
          name: 'Kargo.apk',
          type: 'application/octet-stream',
        },
      ],
      ['file', { uri: 'content://media/1', name: 'Ekran.jpg', type: 'image/jpeg' }],
    ]);
  });

  it('throws ApiError with 413 for a file that is too large', async () => {
    const body = { statusCode: 413, message: 'File too large' };
    const api = createApiClient({ baseUrl: 'http://api.test', fetch: fakeFetch(413, body) });

    const error: unknown = await api.checkFile(new Blob(['x'])).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 413, body });
  });

  it('states the default size limit', () => {
    expect(MAX_FILE_BYTES).toBe(33_554_432);
  });
});

describe('checkHash', () => {
  it('posts the hash in lower case to /v1/check/hash', async () => {
    const fetch = fakeFetch(200, RESULT);
    const api = createApiClient({ baseUrl: 'http://api.test', fetch });

    await expect(api.checkHash('AB'.repeat(32))).resolves.toEqual(RESULT);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://api.test/v1/check/hash');
    expect(init?.headers).toEqual({ 'content-type': 'application/json' });
    expect(init?.body).toBe(JSON.stringify({ sha256: 'ab'.repeat(32) }));
  });

  it('refuses a malformed hash without calling the API', async () => {
    const fetch = fakeFetch(200, RESULT);
    const api = createApiClient({ baseUrl: 'http://api.test', fetch });
    for (const bad of ['', 'ab'.repeat(31), 'zz'.repeat(32), ` ${'ab'.repeat(32)}`]) {
      await expect(api.checkHash(bad)).rejects.toBeInstanceOf(TypeError);
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('types', () => {
  it('describe the file card', () => {
    const card: FileCard | undefined = RESULT.file;
    expect(card?.ios?.kind).toBe('profile');
    expect(card?.links_found).toBe(2);
  });
});
