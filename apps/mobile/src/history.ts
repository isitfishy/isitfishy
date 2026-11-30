import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CheckResult } from '@isitfishy/api-client';

/**
 * A past check, kept only on this phone so it can be reopened without asking the server.
 * For a file, `input` is only the file's name: never its contents or where it is stored.
 */
export interface HistoryEntry {
  input: string;
  checkedAt: string;
  result: CheckResult;
  kind?: 'file';
}

const KEY = 'isitfishy.history.v2';
// Entries of the old result format: unreadable now, and they hold the checked text.
const OLD_KEY = 'isitfishy.history.v1';
export const HISTORY_LIMIT = 20;

/**
 * A result as history holds it. The page image is shown once and never kept. Why one was
 * missing is dropped with it: a reopened check has no picture either way, and the reason
 * was about that moment.
 */
function withoutPicture(result: CheckResult): CheckResult {
  const { no_preview: _then, ...rest } = result;
  return { ...rest, preview: null };
}

/** The newest check first, without an older copy of the same input, capped at `limit`. */
export function addToHistory(
  list: HistoryEntry[],
  entry: HistoryEntry,
  limit = HISTORY_LIMIT,
): HistoryEntry[] {
  const kept: HistoryEntry = {
    input: entry.input,
    checkedAt: entry.checkedAt,
    result: withoutPicture(entry.result),
    ...(entry.kind === 'file' ? { kind: 'file' as const } : {}),
  };
  const same = (e: HistoryEntry) => e.input === entry.input && e.kind === kept.kind;
  return [kept, ...list.filter((e) => !same(e))].slice(0, limit);
}

/** A history entry for a checked file: its name and the result, nothing else. */
export function fileEntry(name: string, result: CheckResult, checkedAt: string): HistoryEntry {
  return { input: name, checkedAt, result, kind: 'file' };
}

/** First line of the input, short enough for one row. */
export function preview(input: string, max = 70): string {
  const line = input.trim().split('\n')[0] ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export async function loadHistory(): Promise<HistoryEntry[]> {
  try {
    await AsyncStorage.removeItem(OLD_KEY);
    const raw = await AsyncStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as HistoryEntry[]) : [];
    // A version of the app from before the reason existed saved it with the result.
    return list.map((e) => ({ ...e, result: withoutPicture(e.result) }));
  } catch {
    return [];
  }
}

export async function saveHistory(list: HistoryEntry[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // History is a convenience; a failed write must not break a check.
  }
}
