import type { CheckResult } from '@isitfishy/api-client';
import { displayName, visible } from './files';
import { type Lang, t } from './i18n';

/** Facts about an Android app, as the card shows them. */
export interface ApkView {
  label: string | null;
  packageName: string | null;
  signer: string | null;
}

/** Facts about an iOS profile or app, as the card shows them. */
export interface IosView {
  kind: string | null;
  organization: string | null;
  displayName: string | null;
}

/** The file card in one language, with every field checked and cleaned for display. */
export interface FileView {
  name: string | null;
  type: string | null;
  size: number | null;
  sha256: string | null;
  linksFound: number | null;
  qrFound: number | null;
  apk: ApkView | null;
  ios: IosView | null;
  /** False when the file could not be read, so nothing in it can be vouched for. */
  checked: boolean | null;
  advice: string | null;
  noHash: string | null;
  /** What the check could not do, such as finding no QR code in a picture. */
  note: string | null;
}

/** Longest single value shown on the card, such as a signer's name. */
const VALUE_MAX = 200;

const ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
  '&amp;': '&',
};

/** The server escapes text for HTML; the app shows plain text, so the escapes are undone. */
export function unescapeHtml(text: string): string {
  return text.replace(/&(?:lt|gt|quot|amp|#x27|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}

/** A server string ready to show, or null when it is missing or empty. */
function plain(value: unknown, max = VALUE_MAX): string | null {
  if (typeof value !== 'string') return null;
  const chars = Array.from(visible(unescapeHtml(value)).trim());
  if (chars.length === 0) return null;
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
}

/** The text for `lang` from a map keyed by language, falling back to English, then Turkish. */
export function localized(value: unknown, lang: Lang): string | null {
  if (!value || typeof value !== 'object') return null;
  const map = value as Record<string, unknown>;
  return plain(map[lang]) ?? plain(map.en) ?? plain(map.tr);
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function apkView(value: unknown): ApkView | null {
  const apk = record(value);
  if (!apk) return null;
  const view = { label: plain(apk.label), packageName: plain(apk.package), signer: plain(apk.signer) };
  return view.label || view.packageName || view.signer ? view : null;
}

function iosView(value: unknown): IosView | null {
  const ios = record(value);
  if (!ios) return null;
  const view = {
    kind: plain(ios.kind),
    organization: plain(ios.organization),
    displayName: plain(ios.display_name),
  };
  return view.organization || view.displayName ? view : null;
}

/**
 * The file card of a result, or null when the result is not about a file. Anything that does
 * not have the expected shape is dropped rather than shown.
 */
export function fileView(result: CheckResult, lang: Lang): FileView | null {
  const card = record((result as { file?: unknown }).file);
  if (!card) return null;
  const name = typeof card.name === 'string' ? displayName(unescapeHtml(card.name)) : '';
  const sha256 = typeof card.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(card.sha256);
  return {
    name: name || null,
    type: localized(card.type, lang),
    size: count(card.size),
    sha256: sha256 ? (card.sha256 as string).toLowerCase() : null,
    linksFound: count(card.links_found),
    qrFound: count(card.qr_found),
    apk: apkView(card.apk),
    ios: iosView(card.ios),
    checked: typeof card.checked === 'boolean' ? card.checked : null,
    advice: localized(card.advice, lang),
    noHash: localized(card.no_hash, lang),
    note: localized(card.note, lang),
  };
}

/** A size in the person's language: "840 KB", "2.4 MB" (or "2,4 Mo" in French). */
export function formatSize(bytes: number, lang: Lang): string {
  const s = t(lang).file;
  const format = (n: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n);
  if (bytes < 1024 * 1024) {
    // A tiny file still reads "1 KB", not "0 KB", unless it is really empty.
    const kb = bytes === 0 ? 0 : Math.max(1, Math.round(bytes / 1024));
    return `${format(kb)} ${s.kb}`;
  }
  return `${format(bytes / (1024 * 1024))} ${s.mb}`;
}
