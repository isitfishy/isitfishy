const mockDeleted: string[] = [];
const mockExisting = new Set<string>();
let mockShared: Record<string, { uri: string }> = {};
let mockListing: string[] = [];

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(mockUri: string) {
      this.uri = mockUri;
    }
    get exists() {
      return mockExisting.has(this.uri);
    }
    delete() {
      mockDeleted.push(this.uri);
    }
  }
  class Directory {
    uri: string;
    constructor(mockUri: string) {
      this.uri = mockUri;
    }
    list() {
      return mockListing.map((mockUri) => new File(mockUri));
    }
  }
  return {
    File,
    Directory,
    Paths: {
      cache: { uri: 'file:///data/user/0/app/cache/' },
      get appleSharedContainers() {
        return mockShared;
      },
    },
  };
});

import { discardPickerCopy, discardSharedCopy, sweepSharedCopies } from '../fileAccess';

const GROUP = 'file:///private/var/mobile/Containers/Shared/AppGroup/ABC';
const COPY = `${GROUP}/0F8FAD5B-D9CB-469F-A165-70867728950E.pdf`;

beforeEach(() => {
  mockDeleted.length = 0;
  mockExisting.clear();
  mockShared = { 'group.app': { uri: GROUP } };
  mockListing = [];
});

describe('discardSharedCopy', () => {
  it('deletes the copy the iOS share extension made in the app group', () => {
    mockExisting.add(COPY);
    discardSharedCopy(COPY);
    expect(mockDeleted).toEqual([COPY]);
  });

  it('deletes the copy Android made in the cache', () => {
    const copy = 'file:///data/user/0/app/cache/dekont.pdf';
    mockExisting.add(copy);
    discardSharedCopy(copy);
    expect(mockDeleted).toEqual([copy]);
  });

  it('touches nothing else', () => {
    const others = [
      'file:///storage/emulated/0/Download/dekont.pdf',
      `${GROUP}/Library/Preferences/group.app.plist`,
      `${GROUP}/notes.pdf`,
      `${GROUP}/sub/0F8FAD5B-D9CB-469F-A165-70867728950E.pdf`,
      `${GROUP}x/0F8FAD5B-D9CB-469F-A165-70867728950E.pdf`,
      'file:///data/user/0/app/cache/../files/history.json',
      'file:///data/user/0/app/cache/%2E%2E/files/history.json',
      'content://com.android.providers.downloads/document/12',
    ];
    for (const uri of others) {
      mockExisting.add(uri);
      discardSharedCopy(uri);
    }
    expect(mockDeleted).toEqual([]);
  });

  it('does nothing on a phone without an app group', () => {
    mockShared = {};
    mockExisting.add(COPY);
    discardSharedCopy(COPY);
    expect(mockDeleted).toEqual([]);
  });
});

describe('discardPickerCopy', () => {
  it('deletes only inside the cache', () => {
    const copy = 'file:///data/user/0/app/cache/DocumentPicker/a.pdf';
    mockExisting.add(copy);
    mockExisting.add(COPY);
    discardPickerCopy(copy);
    discardPickerCopy(COPY);
    discardPickerCopy('file:///data/user/0/app/cache/../a.pdf');
    expect(mockDeleted).toEqual([copy]);
  });
});

describe('sweepSharedCopies', () => {
  it('clears copies an earlier share left behind, and nothing else', () => {
    const other = `${GROUP}/settings.json`;
    const second = `${GROUP}/7C9E6679-7425-40DE-944B-E07FC1F90AE7.mobileconfig`;
    mockListing = [COPY, other, second];
    for (const uri of mockListing) mockExisting.add(uri);
    sweepSharedCopies();
    expect(mockDeleted).toEqual([COPY, second]);
  });
});
