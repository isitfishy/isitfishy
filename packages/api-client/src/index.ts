import type { components, paths } from './schema';

export type { components, paths };

type Schemas = components['schemas'];
export type CheckResult = Schemas['CheckResult'];
export type Reason = Schemas['Reason'];
export type Verdict = Schemas['Verdict'];
export type FileCard = Schemas['FileCard'];
export type FileLookup = Schemas['FileLookup'];
export type FileArchive = Schemas['FileArchive'];
export type FileApk = Schemas['FileApk'];
export type FileIos = Schemas['FileIos'];
export type IosKind = Schemas['IosKind'];
export type ReportCategory = Schemas['ReportCategory'];
export type ReportKind = Schemas['ReportKind'];
export type CreateReport = Schemas['CreateReportDto'];
export type Report = Schemas['ReportView'];

/**
 * Largest file the API accepts by default (32 MiB). For a larger file, send its SHA-256 to
 * checkHash instead; the server may be set to a different limit and then answers 413.
 */
export const MAX_FILE_BYTES = 32 * 1024 * 1024;

/**
 * A file to check: a Blob or File on the web, or on React Native the `{ uri, name, type }`
 * object its FormData takes for a file on the device.
 */
export type UploadFile = Blob | { uri: string; name: string; type?: string };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`isitfishy API returned ${status}`);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  fetch?: typeof fetch;
}

const SHA256 = /^[0-9a-f]{64}$/i;

function isBlob(file: UploadFile): file is Blob {
  return typeof Blob !== 'undefined' && file instanceof Blob;
}

/** A multipart body with the file in the field the API reads. */
export function fileForm(file: UploadFile, name?: string): FormData {
  const form = new FormData();
  if (isBlob(file)) {
    const fileName = name ?? (typeof File !== 'undefined' && file instanceof File ? file.name : '');
    form.append('file', file, fileName || 'file');
  } else {
    // React Native's FormData reads the file from `uri` itself; the DOM typings do not know it.
    const part = {
      uri: file.uri,
      name: name ?? file.name,
      type: file.type || 'application/octet-stream',
    };
    form.append('file', part as unknown as Blob);
  }
  return form;
}

export function createApiClient({ baseUrl, fetch: fetchImpl = fetch }: ApiClientOptions) {
  const root = baseUrl.replace(/\/+$/, '');

  async function send<T>(method: 'GET' | 'POST', path: keyof paths, init: RequestInit = {}) {
    const res = await fetchImpl(`${root}${path}`, { ...init, method });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiError(res.status, data);
    }
    return data as T;
  }

  function request<T>(method: 'GET' | 'POST', path: keyof paths, body?: unknown) {
    return send<T>(
      method,
      path,
      body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    );
  }

  return {
    /** Checks a link, QR payload or SMS body. The input is not stored. */
    check: (input: string) => request<CheckResult>('POST', '/v1/check', { input }),
    /**
     * Checks a file (an app, profile, document, archive, or an image with a QR code). It is
     * analysed in memory and not stored. Answers 413 (as ApiError) when it is too large.
     * The content type is left to fetch, which adds the multipart boundary.
     */
    checkFile: (file: UploadFile, name?: string) =>
      send<CheckResult>('POST', '/v1/check/file', { body: fileForm(file, name) }),
    /** Looks a file up by its SHA-256 (64 hex digits), for files too large to send. */
    checkHash: (sha256: string) => {
      if (!SHA256.test(sha256)) {
        return Promise.reject(new TypeError('sha256 must be 64 hexadecimal digits'));
      }
      return request<CheckResult>('POST', '/v1/check/hash', { sha256: sha256.toLowerCase() });
    },
    /** Reports a scam link. Only the link without its query string is stored. */
    report: (report: CreateReport) => request<Report>('POST', '/v1/reports', report),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
