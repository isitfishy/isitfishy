import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ComponentType } from 'react';

// The first render of the whole app is slow on shared CI runners.
jest.setTimeout(20000);

const mockShare = {
  hasShareIntent: false,
  shareIntent: {} as Record<string, unknown>,
  resetShareIntent: jest.fn(),
};
const mockApi = { check: jest.fn(), report: jest.fn() };
const mockFileApi = { checkFile: jest.fn(), checkHash: jest.fn() };
const mockDiscard = jest.fn();
const mockDiscardShared = jest.fn();
const mockSweep = jest.fn();
const mockGetDocument = jest.fn();
const mockPickImage = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@expo-google-fonts/lexend', () => ({
  useFonts: () => [true],
  Lexend_400Regular: 1,
  Lexend_600SemiBold: 2,
  Lexend_700Bold: 3,
}));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-camera', () => ({
  CameraView: () => null,
  useCameraPermissions: () => [null, jest.fn()],
}));
jest.mock('expo-share-intent', () => ({ useShareIntent: () => mockShare }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: () => mockGetDocument() }));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: (options: unknown) => mockPickImage(options),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));
jest.mock('../api', () => ({ api: mockApi, fileApi: mockFileApi }));
jest.mock('../fileAccess', () => ({
  deviceFileAccess: { sizeOf: () => null, sha256: async () => 'a'.repeat(64) },
  discardPickerCopy: (uri: string) => mockDiscard(uri),
  discardSharedCopy: (uri: string) => mockDiscardShared(uri),
  sweepSharedCopies: () => mockSweep(),
}));

// Required after the mocks above exist, since the app reads them as soon as it loads.
function App() {
  const Real = (require('../../App') as { default: ComponentType }).default;
  return <Real />;
}

const highFile = {
  verdict: 'high',
  unverified: false,
  link: null,
  destination: null,
  preview: null,
  reasons: [],
  file: { name: 'kargo.apk', checked: true, apk: { package: 'com.fake.kargo' } },
};

beforeEach(async () => {
  jest.clearAllMocks();
  mockShare.hasShareIntent = false;
  mockShare.shareIntent = {};
  mockFileApi.checkFile.mockResolvedValue(highFile);
  await AsyncStorage.clear();
});

describe('a file shared into the app', () => {
  it('is uploaded and shown, and history keeps only its name', async () => {
    mockShare.hasShareIntent = true;
    mockShare.shareIntent = {
      type: 'file',
      text: null,
      webUrl: null,
      files: [
        {
          path: 'file:///storage/emulated/0/Download/kargo.apk',
          fileName: 'kargo.apk',
          mimeType: 'application/vnd.android.package-archive',
          size: 4096,
        },
      ],
    };
    await render(<App />);
    await waitFor(() => expect(screen.getByTestId('file-card')).toBeTruthy());
    expect(mockFileApi.checkFile).toHaveBeenCalledWith({
      uri: 'file:///storage/emulated/0/Download/kargo.apk',
      name: 'kargo.apk',
      type: 'application/vnd.android.package-archive',
    });
    expect(mockApi.check).not.toHaveBeenCalled();
    expect(mockShare.resetShareIntent).toHaveBeenCalled();
    // A shared file belongs to the other app and is never deleted.
    expect(mockDiscard).not.toHaveBeenCalled();
    await waitFor(async () => {
      const raw = (await AsyncStorage.getItem('isitfishy.history.v2')) ?? '';
      expect(raw).toContain('"input":"kargo.apk"');
      expect(raw).not.toContain('file://');
      expect(raw).not.toContain('/storage/');
    });
  });

  it('checks shared text as before when no file came with it', async () => {
    mockApi.check.mockResolvedValue({ ...highFile, file: undefined });
    mockShare.hasShareIntent = true;
    mockShare.shareIntent = { type: 'text', text: 'ptt-kargo.xyz', webUrl: null, files: null };
    await render(<App />);
    await waitFor(() => expect(mockApi.check).toHaveBeenCalledWith('ptt-kargo.xyz'));
    expect(mockFileApi.checkFile).not.toHaveBeenCalled();
  });
});

describe('choosing a file', () => {
  it('uploads the chosen document and then deletes the picker copy', async () => {
    mockGetDocument.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/DocumentPicker/f.pdf', name: 'f.pdf', size: 10, mimeType: 'application/pdf' }],
    });
    await render(<App />);
    await fireEvent.press(screen.getByTestId('pick-file'));
    await waitFor(() => expect(screen.getByTestId('file-card')).toBeTruthy());
    expect(mockFileApi.checkFile).toHaveBeenCalledWith({
      uri: 'file:///cache/DocumentPicker/f.pdf',
      name: 'f.pdf',
      type: 'application/pdf',
    });
    expect(mockDiscard).toHaveBeenCalledWith('file:///cache/DocumentPicker/f.pdf');
  });

  it('does nothing when the person cancels', async () => {
    mockGetDocument.mockResolvedValue({ canceled: true, assets: null });
    await render(<App />);
    await fireEvent.press(screen.getByTestId('pick-file'));
    expect(mockFileApi.checkFile).not.toHaveBeenCalled();
  });

  it('uploads an image for its QR code', async () => {
    mockPickImage.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/ImagePicker/q.jpg', fileName: 'q.jpg', fileSize: 50, mimeType: 'image/jpeg' }],
    });
    await render(<App />);
    await fireEvent.press(screen.getByTestId('qr-image'));
    await waitFor(() =>
      expect(mockFileApi.checkFile).toHaveBeenCalledWith({
        uri: 'file:///cache/ImagePicker/q.jpg',
        name: 'q.jpg',
        type: 'image/jpeg',
      }),
    );
  });

  it('shows the service error and still deletes the copy when the check fails', async () => {
    mockFileApi.checkFile.mockRejectedValue(new Error('down'));
    mockGetDocument.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/DocumentPicker/f.pdf', name: 'f.pdf', size: 10 }],
    });
    await render(<App />);
    await fireEvent.press(screen.getByTestId('pick-file'));
    await waitFor(() => expect(screen.getByText('Could not reach the service. Try again.')).toBeTruthy());
    expect(mockDiscard).toHaveBeenCalled();
    expect(screen.queryByTestId('file-card')).toBeNull();
  });

  it('says the file could not be opened when the picker fails', async () => {
    mockGetDocument.mockRejectedValue(new Error('picker'));
    await render(<App />);
    await fireEvent.press(screen.getByTestId('pick-file'));
    await waitFor(() =>
      expect(screen.getByText('Could not open that file. Try choosing it again.')).toBeTruthy(),
    );
  });
});

describe('copies made for a check', () => {
  it('deletes the copy the share sheet made once a shared file is checked', async () => {
    mockShare.hasShareIntent = true;
    const copy = 'file:///private/var/mobile/Containers/Shared/AppGroup/G/1B2C.pdf';
    mockShare.shareIntent = {
      type: 'file',
      files: [{ path: copy, fileName: 'dekont.pdf', mimeType: 'application/pdf', size: 10 }],
    };
    await render(<App />);
    await waitFor(() => expect(mockDiscardShared).toHaveBeenCalledWith(copy));
    expect(mockSweep).toHaveBeenCalled();
    expect(mockDiscard).not.toHaveBeenCalled();
  });

  it('deletes the shared copy even when the check fails', async () => {
    mockFileApi.checkFile.mockRejectedValue(new Error('down'));
    mockShare.hasShareIntent = true;
    mockShare.shareIntent = {
      type: 'file',
      files: [{ path: '/data/user/0/app/cache/a.pdf', fileName: 'a.pdf', size: 10 }],
    };
    await render(<App />);
    await waitFor(() =>
      expect(mockDiscardShared).toHaveBeenCalledWith('file:///data/user/0/app/cache/a.pdf'),
    );
  });

  it('asks iOS for a JPEG copy of the picture, which the service can decode', async () => {
    mockPickImage.mockResolvedValue({ canceled: true, assets: null });
    await render(<App />);
    await fireEvent.press(screen.getByTestId('qr-image'));
    await waitFor(() => expect(mockPickImage).toHaveBeenCalled());
    expect(mockPickImage.mock.calls[0][0]).toMatchObject({
      preferredAssetRepresentationMode: 'compatible',
    });
  });
});
