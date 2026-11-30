import appJson from '../../app.json';

type Plugin = string | [string, Record<string, unknown>];

function pluginOptions(name: string): Record<string, unknown> {
  const plugin = (appJson.expo.plugins as Plugin[]).find(
    (p) => (Array.isArray(p) ? p[0] : p) === name,
  );
  if (!Array.isArray(plugin)) throw new Error(`${name} has no options`);
  return plugin[1];
}

describe('share sheet configuration', () => {
  const share = pluginOptions('expo-share-intent');
  const filters = share.androidIntentFilters as string[];

  it.each([
    'text/*',
    'image/*',
    'application/vnd.android.package-archive',
    'application/pdf',
    'application/msword',
    'application/vnd.ms-excel',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/x-apple-aspen-config',
    'application/zip',
    'application/x-rar-compressed',
    'application/x-7z-compressed',
  ])('Android accepts %s', (mime) => {
    expect(filters).toContain(mime);
  });

  it('lists only patterns Android can match: a full type or "type/*"', () => {
    for (const mime of filters) {
      expect(mime).toMatch(/^[a-z]+\/(\*|[a-z0-9][a-z0-9.+-]*)$/i);
    }
    expect(new Set(filters).size).toBe(filters.length);
  });

  it('lets iOS share one file or one image, and still text and links', () => {
    expect(share.iosActivationRules).toEqual({
      NSExtensionActivationSupportsText: true,
      NSExtensionActivationSupportsWebURLWithMaxCount: 1,
      NSExtensionActivationSupportsWebPageWithMaxCount: 1,
      NSExtensionActivationSupportsFileWithMaxCount: 1,
      NSExtensionActivationSupportsImageWithMaxCount: 1,
    });
  });

  it('asks for photo access for QR images and never adds the microphone', () => {
    const picker = pluginOptions('expo-image-picker');
    expect(picker.photosPermission).toMatch(/QR/);
    expect(picker.microphonePermission).toBe(false);
    // false would block the camera permission the live QR scanner needs.
    expect(picker).not.toHaveProperty('cameraPermission');
  });
});
