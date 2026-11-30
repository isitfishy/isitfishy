import { createApiClient } from '@isitfishy/api-client';
import { checkPickedFile, FILE_MAX_BYTES } from '../files';

const SHA = 'c'.repeat(64);
const answer = { verdict: 'medium', unverified: true, link: null, destination: null, reasons: [] };

function fakeFetch(status = 200) {
  return jest.fn(async (_url: string, _init?: RequestInit) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => (status === 200 ? answer : null),
  })) as unknown as jest.Mock & typeof fetch;
}

const device = { sizeOf: () => null, sha256: async () => SHA };

describe('requests a file check sends', () => {
  it('posts a small file as multipart to /v1/check/file, with no JSON content type', async () => {
    const fetch = fakeFetch();
    const client = createApiClient({ baseUrl: 'https://api.example/', fetch });
    const file = { uri: 'file:///cache/a.pdf', name: 'a.pdf', mimeType: 'application/pdf', size: 9 };
    await checkPickedFile(file, client, device);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example/v1/check/file');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect(JSON.stringify(init.headers ?? {})).not.toMatch(/json/);
  });

  it('posts only the SHA-256 of a large file to /v1/check/hash', async () => {
    const fetch = fakeFetch();
    const client = createApiClient({ baseUrl: 'https://api.example', fetch });
    const file = { uri: 'file:///cache/big.zip', name: 'big.zip', mimeType: null, size: FILE_MAX_BYTES + 1 };
    await checkPickedFile(file, client, device);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example/v1/check/hash');
    expect(JSON.parse(String(init.body))).toEqual({ sha256: SHA });
    // Neither the name nor the address of the file leaves the phone in a hash check.
    expect(String(init.body)).not.toContain('big.zip');
    expect(String(init.body)).not.toContain('file://');
  });

  it('retries by hash when the server answers 413 to the upload', async () => {
    const fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 413, json: async () => null })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => answer });
    const client = createApiClient({ baseUrl: 'https://api.example', fetch });
    const file = { uri: 'file:///cache/a.apk', name: 'a.apk', mimeType: null, size: null };
    const result = await checkPickedFile(file, client, device);
    expect(fetch.mock.calls.map((call) => call[0])).toEqual([
      'https://api.example/v1/check/file',
      'https://api.example/v1/check/hash',
    ]);
    expect(result.verdict).toBe('medium');
  });
});
