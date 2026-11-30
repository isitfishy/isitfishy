import type { CheckResult } from '@isitfishy/api-client';
import { render, screen } from '@testing-library/react-native';
import { ResultCard } from '../components/ResultCard';
import { fileView, formatSize, unescapeHtml } from '../fileCard';
import { tooLargeResult } from '../files';
import { familyMessage } from '../format';
import { LANGS, t } from '../i18n';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const s = t('en');
const SHA = 'ab'.repeat(32);

function msg(text: string) {
  return Object.fromEntries(LANGS.map((lang) => [lang, `${text} (${lang})`]));
}

function result(file: unknown, verdict: CheckResult['verdict'] = 'high', unverified = false) {
  return {
    verdict,
    unverified,
    link: null,
    destination: null,
    preview: null,
    reasons: [{ group: 'evidence', message: msg('Asks to read your SMS') }],
    file,
  } as unknown as CheckResult;
}

const apkCard = {
  name: 'PTT_Kargo_Takip.apk',
  type: msg('Android app'),
  size: 3 * 1024 * 1024,
  source: null,
  sha256: SHA,
  no_hash: null,
  lookups: [],
  archive: null,
  advice: msg('Do not install it'),
  links_found: 0,
  qr_found: 0,
  apk: { package: 'com.ptt.kargo.takip', label: 'PTT Kargo', signer: 'CN=Android Debug' },
  ios: null,
  checked: true,
};

const profileCard = {
  name: 'vpn.mobileconfig',
  type: msg('iPhone configuration profile'),
  size: 4000,
  sha256: SHA,
  advice: msg('Do not install it. To remove: Settings > General > VPN & Device Management'),
  links_found: 0,
  qr_found: 0,
  apk: null,
  ios: { kind: 'profile', organization: 'Acme &amp; Sons', display_name: 'Secure &lt;VPN&gt;' },
  checked: true,
};

const pdfCard = {
  name: 'Fatura.pdf',
  type: msg('PDF document'),
  size: 120_000,
  sha256: SHA,
  advice: msg('Do not open the links inside'),
  links_found: 3,
  qr_found: 1,
  apk: null,
  ios: null,
  checked: true,
};

describe('file card in the result', () => {
  it('shows an app: name, type, size, label, package, signer, advice', async () => {
    await render(<ResultCard result={result(apkCard)} lang="en" />);
    expect(screen.getByTestId('file-card')).toBeTruthy();
    expect(screen.getByTestId('file-name')).toHaveTextContent('PTT_Kargo_Takip.apk');
    expect(screen.getByTestId('file-type')).toHaveTextContent('Android app (en) · 3 MB');
    expect(screen.getByTestId('file-apk-label')).toHaveTextContent(/PTT Kargo/);
    expect(screen.getByTestId('file-apk-package')).toHaveTextContent(/com\.ptt\.kargo\.takip/);
    expect(screen.getByTestId('file-apk-signer')).toHaveTextContent(/CN=Android Debug/);
    expect(screen.getByTestId('file-advice')).toHaveTextContent(/Do not install it \(en\)/);
    expect(screen.getByTestId('file-sha256')).toHaveTextContent(new RegExp(SHA));
    expect(screen.queryByTestId('file-unchecked')).toBeNull();
    expect(screen.queryByTestId('file-ios-organization')).toBeNull();
  });

  it('reads each fact as one labelled line for screen readers', async () => {
    await render(<ResultCard result={result(apkCard)} lang="en" />);
    expect(screen.getByLabelText(`${s.file.appPackage}: com.ptt.kargo.takip`)).toBeTruthy();
  });

  it('shows an iOS profile with its organisation, without HTML escapes', async () => {
    await render(<ResultCard result={result(profileCard)} lang="en" />);
    expect(screen.getByTestId('file-ios-organization')).toHaveTextContent(/Acme & Sons/);
    expect(screen.getByTestId('file-ios-name')).toHaveTextContent(/Secure <VPN>/);
    expect(screen.getByTestId('file-advice')).toHaveTextContent(/VPN & Device Management/);
    expect(screen.queryByTestId('file-apk-package')).toBeNull();
  });

  it('shows how many links and QR codes a document holds', async () => {
    await render(<ResultCard result={result(pdfCard, 'medium')} lang="en" />);
    expect(screen.getByTestId('file-links')).toHaveTextContent(`${s.file.linksFound}3`);
    expect(screen.getByTestId('file-qr')).toHaveTextContent(`${s.file.qrFound}1`);
  });

  it('hides link and QR counts of zero', async () => {
    await render(<ResultCard result={result(apkCard)} lang="en" />);
    expect(screen.queryByTestId('file-links')).toBeNull();
    expect(screen.queryByTestId('file-qr')).toBeNull();
  });

  it('says plainly when the file could not be verified', async () => {
    const card = { ...pdfCard, checked: false, links_found: 0, qr_found: 0 };
    await render(<ResultCard result={result(card, 'medium', true)} lang="tr" />);
    const banner = screen.getByTestId('file-unchecked');
    expect(banner).toHaveTextContent(new RegExp(t('tr').file.unchecked));
    expect(banner).toHaveTextContent(new RegExp(t('tr').file.uncheckedBody.slice(0, 30)));
    // An unreadable file is never shown with the low-risk wording.
    expect(screen.queryByTestId('low-verify')).toBeNull();
    expect(screen.getByTestId('verdict')).toHaveTextContent(t('tr').verdict.medium);
  });

  it('shows the on-device "too large" result as unverified and suspicious', async () => {
    await render(<ResultCard result={tooLargeResult('yedek.zip', 40 * 1024 * 1024)} lang="en" />);
    expect(screen.getByTestId('verdict')).toHaveTextContent(s.verdict.medium);
    expect(screen.getByTestId('file-unchecked')).toBeTruthy();
    expect(screen.getByTestId('file-name')).toHaveTextContent('yedek.zip');
    expect(screen.getByText(s.fileTooLarge)).toBeTruthy();
    expect(screen.getByText(s.fileTooLargeAdvice)).toBeTruthy();
  });

  it('talks about the file, not a site, in the headline and stop panel', async () => {
    await render(<ResultCard result={result(apkCard)} lang="en" />);
    expect(screen.getByTestId('headline')).toHaveTextContent(s.fileHeadline.high);
    expect(screen.getByText(s.fileStopBody)).toBeTruthy();
    expect(screen.queryByText(s.stopBody)).toBeNull();
  });

  it('uses the file wording for a low result too', async () => {
    await render(<ResultCard result={result(pdfCard, 'low')} lang="en" />);
    expect(screen.getByTestId('headline')).toHaveTextContent(s.fileHeadline.low);
    expect(screen.getByText(s.fileLowNote)).toBeTruthy();
  });

  it('shows no file card for a link check', async () => {
    await render(<ResultCard result={result(undefined)} lang="en" />);
    expect(screen.queryByTestId('file-card')).toBeNull();
    expect(screen.getByTestId('headline')).toHaveTextContent(s.headline.high);
  });

  it('shows a card with only a name, as a hash check returns it', async () => {
    await render(<ResultCard result={result({ name: 'big.apk', size: null, sha256: SHA })} lang="de" />);
    expect(screen.getByTestId('file-name')).toHaveTextContent('big.apk');
    expect(screen.queryByTestId('file-type')).toBeNull();
    expect(screen.queryByTestId('file-advice')).toBeNull();
  });

  it('falls back to "unnamed" when the name is missing or invisible', async () => {
    await render(<ResultCard result={result({ name: '\u202e\u200b' })} lang="fr" />);
    expect(screen.getByTestId('file-name')).toHaveTextContent(t('fr').file.unnamed);
  });

  it('puts the file headline in the message for family', () => {
    expect(familyMessage(result(apkCard), 'en')).toContain(s.fileHeadline.high);
    expect(familyMessage(result(undefined), 'en')).toContain(s.headline.high);
  });
});

describe('fileView', () => {
  it('drops a card that is not an object', () => {
    for (const bad of [null, undefined, 'x', 3, true, []]) {
      expect(fileView(result(bad), 'en')).toBeNull();
    }
  });

  it('ignores fields of the wrong type instead of showing them', () => {
    const view = fileView(
      result({
        name: 42,
        type: 'not a map',
        size: -5,
        sha256: 'not-a-hash',
        links_found: 2.5,
        qr_found: '3',
        apk: 'x',
        ios: ['x'],
        checked: 'false',
        advice: { en: 7 },
        no_hash: null,
      }),
      'en',
    );
    expect(view).toEqual({
      name: null,
      type: null,
      size: null,
      sha256: null,
      linksFound: null,
      qrFound: null,
      apk: null,
      ios: null,
      checked: null,
      advice: null,
      noHash: null,
      note: null,
    });
  });

  it('picks the language, then English, then Turkish', () => {
    expect(fileView(result({ type: { tr: 'Belge', en: 'Document' } }), 'de')?.type).toBe('Document');
    expect(fileView(result({ type: { tr: 'Belge' } }), 'it')?.type).toBe('Belge');
    expect(fileView(result({ type: { it: 'Documento', en: 'Document' } }), 'it')?.type).toBe('Documento');
  });

  it('removes invisible characters from every shown value', () => {
    const view = fileView(
      result({ apk: { label: 'Bank\u202eppa', package: 'com.\u200bbank', signer: null } }),
      'en',
    );
    expect(view?.apk).toEqual({ label: 'Bankppa', packageName: 'com.bank', signer: null });
  });

  it('cuts very long values', () => {
    const view = fileView(result({ apk: { signer: 'C'.repeat(100_000) } }), 'en');
    expect(Array.from(view?.apk?.signer ?? '')).toHaveLength(200);
  });

  it('drops app and profile facts that are all empty', () => {
    const view = fileView(
      result({ apk: { label: '', package: null }, ios: { kind: 'profile', organization: ' ' } }),
      'en',
    );
    expect(view?.apk).toBeNull();
    expect(view?.ios).toBeNull();
  });

  it('lowercases the SHA-256', () => {
    expect(fileView(result({ sha256: SHA.toUpperCase() }), 'en')?.sha256).toBe(SHA);
  });
});

describe('unescapeHtml', () => {
  it('undoes the escapes the server adds, once', () => {
    expect(unescapeHtml('a &lt;b&gt; &quot;c&quot; &#x27;d&#39; &amp;amp;')).toBe(`a <b> "c" 'd' &amp;`);
  });

  it('leaves other entities alone', () => {
    expect(unescapeHtml('&nbsp;&copy;&#65;')).toBe('&nbsp;&copy;&#65;');
  });
});

describe('formatSize', () => {
  it('uses KB below a megabyte and MB above, in the person’s language', () => {
    expect(formatSize(0, 'en')).toBe('0 KB');
    expect(formatSize(10, 'en')).toBe('1 KB');
    expect(formatSize(840 * 1024, 'en')).toBe('840 KB');
    expect(formatSize(2.4 * 1024 * 1024, 'en')).toBe('2.4 MB');
    expect(formatSize(2.4 * 1024 * 1024, 'fr')).toMatch(/^2,4\s?Mo$/);
    expect(formatSize(2.4 * 1024 * 1024, 'tr')).toBe('2,4 MB');
  });
});

describe('a file that could not be read and nothing else', () => {
  const locked = {
    ...apkCard,
    name: 'hesap-ozeti.pdf',
    type: msg('PDF document'),
    apk: null,
    advice: null,
    checked: false,
    unread_only: true,
  };

  it('is shown as not verified, without warning-sign wording or the stop panel', async () => {
    await render(<ResultCard result={result(locked, 'medium', true)} lang="en" />);
    expect(screen.getByTestId('verdict').props.children).toBe(s.verdict.unverified);
    expect(screen.getByTestId('headline').props.children).toBe(s.fileHeadline.unverified);
    expect(screen.queryByTestId('stop')).toBeNull();
    expect(screen.getByTestId('unverified-note').props.children).toBe(s.fileUnverifiedNote);
    expect(screen.getByTestId('file-unchecked')).toBeTruthy();
  });

  it('keeps the warning when something was found as well', async () => {
    await render(
      <ResultCard result={result({ ...locked, unread_only: false }, 'medium', true)} lang="en" />,
    );
    expect(screen.getByTestId('verdict').props.children).toBe(s.verdict.medium);
    expect(screen.getByTestId('stop')).toBeTruthy();
  });
});

describe('file wording', () => {
  const clean = { ...apkCard, apk: null, advice: null };

  it('uses file wording, not link wording, for a low file', async () => {
    await render(<ResultCard result={result(clean, 'low')} lang="en" />);
    expect(screen.getByTestId('low-verify').props.children).toBe(s.fileLowVerify);
  });

  it('uses file wording, not link wording, for an unverified file', async () => {
    await render(<ResultCard result={result(clean, 'low', true)} lang="en" />);
    expect(screen.getByTestId('unverified-note').props.children).toBe(s.fileUnverifiedNote);
  });

  it('keeps link wording for links', async () => {
    await render(<ResultCard result={result(undefined, 'low', true)} lang="en" />);
    expect(screen.getByTestId('unverified-note').props.children).toBe(s.unverifiedNote);
  });

  it('shows the note the service sends, such as no QR code found', async () => {
    const picture = { ...apkCard, apk: null, advice: null, note: msg('No QR code found') };
    await render(<ResultCard result={result(picture, 'low', true)} lang="de" />);
    expect(screen.getByTestId('file-note').props.children).toBe('No QR code found (de)');
    expect(fileView(result({ ...picture, note: 42 }), 'en')?.note).toBeNull();
  });

  it('has the file wording in every language', () => {
    for (const lang of LANGS) {
      expect(t(lang).fileLowVerify.length).toBeGreaterThan(40);
      expect(t(lang).fileUnverifiedNote.length).toBeGreaterThan(80);
    }
  });
});
