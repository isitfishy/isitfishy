import { Directory, File, Paths } from 'expo-file-system';
import type { FileAccess } from './files';

/**
 * Reads files on the phone for a check. The SHA-256 is computed natively by the file system
 * module, which reads the file in chunks, so even a large file is never held in memory.
 */
export const deviceFileAccess: FileAccess = {
  sizeOf(uri) {
    const file = new File(uri);
    return file.exists ? file.size : null;
  },
  sha256(uri) {
    return new File(uri).digest('SHA-256');
  },
};

/** A folder's address with exactly one slash at the end. */
function folder(uri: string): string {
  return uri.replace(/\/*$/, '/');
}

/** Whether an address tries to climb out of the folder it starts in. */
function climbs(uri: string): boolean {
  let path = uri;
  try {
    path = decodeURIComponent(uri);
  } catch {
    return true;
  }
  return /(^|\/)\.\.?(\/|$)/.test(path) || path.includes('\\');
}

/**
 * The app group folders the iOS share extension copies shared files into. Empty on Android,
 * where shared files are copied into the cache instead.
 */
function sharedFolders(): string[] {
  try {
    return Object.values(Paths.appleSharedContainers ?? {}).map((dir) => folder(dir.uri));
  } catch {
    return [];
  }
}

// What the share extension names its copies: a random UUID and the file's extension.
const SHARED_COPY = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}(\.[A-Za-z0-9]{1,16})?$/i;

/** Whether ``uri`` is a share extension copy lying directly in one of the app group folders. */
function sharedCopy(uri: string): boolean {
  return sharedFolders().some((root) => {
    if (!uri.startsWith(root)) return false;
    const rest = uri.slice(root.length);
    return !rest.includes('/') && SHARED_COPY.test(rest);
  });
}

function remove(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Clearing a copy is a courtesy; a copy left in the cache is cleared by the system anyway.
  }
}

/**
 * Deletes the copy a picker made in this app's cache once the check is done. Only files inside
 * the cache are touched, so a file shared from another app or chosen in place is never deleted.
 */
export function discardPickerCopy(uri: string): void {
  if (climbs(uri) || !uri.startsWith(folder(Paths.cache.uri))) return;
  remove(uri);
}

/**
 * Deletes the copy made of a file shared into the app, once it has been checked. Android
 * copies shared files into the app's cache; the iOS share extension copies them into the app
 * group folder, which the system never clears and device backups include. Nothing outside
 * those copies is touched: the original in the other app stays where it was.
 */
export function discardSharedCopy(uri: string): void {
  if (climbs(uri)) return;
  if (uri.startsWith(folder(Paths.cache.uri)) || sharedCopy(uri)) remove(uri);
}

/**
 * Deletes every copy the iOS share extension left in the app group folder, for example when
 * the app was closed before a shared file was checked. Run only when no shared file is
 * waiting to be checked.
 */
export function sweepSharedCopies(): void {
  for (const root of sharedFolders()) {
    try {
      for (const entry of new Directory(root).list()) {
        if (entry instanceof File && sharedCopy(entry.uri)) remove(entry.uri);
      }
    } catch {
      // A folder that cannot be listed has nothing this app put there.
    }
  }
}
