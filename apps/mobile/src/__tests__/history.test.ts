import type { CheckResult } from '@isitfishy/api-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  addToHistory,
  fileEntry,
  type HistoryEntry,
  loadHistory,
  preview,
  saveHistory,
} from '../history';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const result: CheckResult = {
  verdict: 'low',
  unverified: false,
  link: null,
  destination: null,
  reasons: [],
};
const entry = (input: string, checkedAt: string): HistoryEntry => ({ input, checkedAt, result });

describe('addToHistory', () => {
  it('puts the newest check first and drops an older copy of the same input', () => {
    const list = [entry('a.example', '1'), entry('b.example', '2')];
    expect(addToHistory(list, entry('b.example', '3')).map((e) => e.checkedAt)).toEqual(['3', '1']);
  });

  it('keeps at most the limit', () => {
    const list = [entry('a', '1'), entry('b', '2')];
    expect(addToHistory(list, entry('c', '3'), 2).map((e) => e.input)).toEqual(['c', 'a']);
  });
});

describe('preview', () => {
  it('shows the first line, shortened', () => {
    expect(preview('PTT: kargo\nlink')).toBe('PTT: kargo');
    expect(preview('x'.repeat(100), 10)).toBe(`${'x'.repeat(9)}…`);
  });
});

describe('loadHistory', () => {
  it('removes history saved in the old format', async () => {
    await AsyncStorage.setItem('isitfishy.history.v1', '[{"input":"old message"}]');
    await expect(loadHistory()).resolves.toEqual([]);
    await expect(AsyncStorage.getItem('isitfishy.history.v1')).resolves.toBeNull();
  });
});

describe('files', () => {
  const fileResult = {
    ...result,
    file: { name: 'kargo.apk', sha256: 'a'.repeat(64), checked: true },
  } as CheckResult;

  it('keeps only the name, the time and the result', () => {
    const entry = fileEntry('kargo.apk', fileResult, '1');
    // Anything else handed in, such as where the file sits on the phone, is not kept.
    const sneaky = { ...entry, uri: 'file:///cache/kargo.apk', bytes: 'UEsDBA==' } as HistoryEntry;
    const [kept] = addToHistory([], sneaky);
    expect(Object.keys(kept).sort()).toEqual(['checkedAt', 'input', 'kind', 'result']);
    expect(kept).toEqual({
      input: 'kargo.apk',
      checkedAt: '1',
      result: { ...fileResult, preview: null },
      kind: 'file',
    });
  });

  it('never writes a file address or contents to storage', async () => {
    const entry = fileEntry('kargo.apk', fileResult, '1');
    const sneaky = { ...entry, uri: 'file:///cache/kargo.apk' } as HistoryEntry;
    await saveHistory(addToHistory([], sneaky));
    const raw = (await AsyncStorage.getItem('isitfishy.history.v2')) ?? '';
    expect(raw).toContain('kargo.apk');
    expect(raw).not.toContain('file://');
  });

  it('keeps a file and a text check with the same wording apart', () => {
    const list = addToHistory([entry('kargo.apk', '1')], fileEntry('kargo.apk', fileResult, '2'));
    expect(list.map((e) => e.kind ?? 'text')).toEqual(['file', 'text']);
  });

  it('replaces an older check of the same file name', () => {
    const list = addToHistory([fileEntry('a.pdf', fileResult, '1')], fileEntry('a.pdf', fileResult, '2'));
    expect(list.map((e) => e.checkedAt)).toEqual(['2']);
  });
});

describe('page image', () => {
  it('is not kept in history', () => {
    const withImage = { ...entry('a', '1'), result: { ...result, preview: 'aGVsbG8=' } };
    expect(addToHistory([], withImage)[0].result.preview).toBeNull();
  });

  it('does not keep why a picture was missing either', () => {
    const why = { en: 'Pictures of pages are not available right now.' };
    const without = { ...entry('a', '1'), result: { ...result, preview: null, no_preview: why } };
    expect(addToHistory([], without)[0].result).not.toHaveProperty('no_preview');
  });

  it('drops a reason that an earlier version of the app saved', async () => {
    const why = { en: 'Pictures of pages are not available right now.' };
    const saved = { ...entry('a', '1'), result: { ...result, preview: null, no_preview: why } };
    await AsyncStorage.setItem('isitfishy.history.v2', JSON.stringify([saved]));
    const [loaded] = await loadHistory();
    expect(loaded).toEqual({ ...entry('a', '1'), result: { ...result, preview: null } });
    expect(loaded.result).not.toHaveProperty('no_preview');
  });
});
