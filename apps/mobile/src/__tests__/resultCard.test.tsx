import type { CheckResult } from '@isitfishy/api-client';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ResultCard } from '../components/ResultCard';
import { LANGS, t } from '../i18n';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const s = t('en');

function result(verdict: CheckResult['verdict'], unverified = false): CheckResult {
  return {
    verdict,
    unverified,
    link: 'https://ptt-kargo-teslimat.xyz/tr',
    destination: null,
    preview: null,
    reasons: [],
  } as unknown as CheckResult;
}

describe('stop panel', () => {
  it('asks for a decision on a high-risk result and hides "open anyway" once made', async () => {
    await render(<ResultCard result={result('high')} lang="en" />);
    expect(screen.getByText(s.stopTitle.high)).toBeTruthy();
    expect(screen.getByTestId('open')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('stop-cancel'));
    expect(screen.getByText(s.stopCancelled)).toBeTruthy();
    expect(screen.queryByTestId('stop-cancel')).toBeNull();
    expect(screen.queryByTestId('open')).toBeNull();
  });

  it('thanks the person for waiting on a suspicious result', async () => {
    await render(<ResultCard result={result('medium')} lang="en" />);
    expect(screen.getByText(s.stopTitle.medium)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('stop-later'));
    expect(screen.getByText(s.stopLaterDone)).toBeTruthy();
  });

  it('is not shown for low or unverified results', async () => {
    await render(<ResultCard result={result('low', true)} lang="en" />);
    expect(screen.queryByTestId('stop')).toBeNull();
    await render(<ResultCard result={result('low')} lang="en" />);
    expect(screen.queryByTestId('stop')).toBeNull();
  });

  it('tells a low result to go through the official channel', async () => {
    await render(<ResultCard result={result('low')} lang="en" />);
    expect(screen.getByTestId('low-verify')).toBeTruthy();
  });
});

describe('next step', () => {
  const step = { en: 'Check the link again tomorrow.', tr: 'Linki yarın yeniden kontrol et.' };
  const withStep = (verdict: CheckResult['verdict'], unverified: boolean) =>
    ({ ...result(verdict, unverified), next_step: step }) as CheckResult;

  it('ends an unverified result with the step the server chose, in the app language', async () => {
    await render(<ResultCard result={withStep('low', true)} lang="tr" />);
    expect(screen.getByTestId('next-step')).toBeTruthy();
    expect(screen.getByText(t('tr').nextStep)).toBeTruthy();
    expect(screen.getByText(step.tr)).toBeTruthy();
  });

  it('does not say the advice twice: the note beside a step only says why', async () => {
    await render(<ResultCard result={withStep('low', true)} lang="en" />);
    expect(screen.getByTestId('unverified-note').props.children).toBe(s.unverifiedWhy);
  });

  it.each(LANGS)('%s: the note beside a step does not claim there were no warning signs', (lang) => {
    // A step is often chosen from a warning sign that is listed just above the note.
    const noWarnings = t(lang).unverifiedNote.split(',')[0];
    expect(t(lang).unverifiedWhy).not.toContain(noWarnings);
  });

  it('keeps the full note when an older server sends no step', async () => {
    await render(<ResultCard result={result('low', true)} lang="en" />);
    expect(screen.getByTestId('unverified-note').props.children).toBe(s.unverifiedNote);
    expect(screen.queryByTestId('next-step')).toBeNull();
  });

  it('is not shown on low, suspicious or high-risk results', async () => {
    for (const verdict of ['low', 'medium', 'high'] as const) {
      await render(<ResultCard result={withStep(verdict, false)} lang="en" />);
      expect(screen.queryByTestId('next-step')).toBeNull();
    }
  });

  it('is left out for a file, whose card says what to do', async () => {
    const file = {
      name: 'ekstre.pdf',
      type: { en: 'PDF document' },
      size: 1000,
      source: null,
      sha256: null,
      no_hash: null,
      lookups: [],
      checked: true,
    };
    await render(<ResultCard result={{ ...withStep('low', true), file }} lang="en" />);
    expect(screen.queryByTestId('next-step')).toBeNull();
    expect(screen.getByTestId('unverified-note').props.children).toBe(s.fileUnverifiedNote);
  });
});

describe('a result without a picture of the page', () => {
  const why = {
    en: 'No picture: this link gives you a file, not a page.',
    tr: 'Bu link sayfa değil dosya verdiği için ekran görüntüsü yok.',
  };
  const without = (extra: object) => ({ ...result('low'), ...extra }) as unknown as CheckResult;

  it('says why in the language of the app, where the picture would be', async () => {
    await render(<ResultCard result={without({ no_preview: why })} lang="tr" />);
    expect(screen.getByTestId('no-preview')).toBeTruthy();
    expect(screen.getByText(why.tr)).toBeTruthy();
    expect(screen.queryByTestId('preview')).toBeNull();
  });

  it('falls back to English for a language the server did not send', async () => {
    await render(<ResultCard result={without({ no_preview: why })} lang="de" />);
    expect(screen.getByText(why.en)).toBeTruthy();
  });

  it('says nothing when the server gave no reason it can show', async () => {
    await render(<ResultCard result={result('low')} lang="en" />);
    expect(screen.queryByTestId('no-preview')).toBeNull();
    await render(<ResultCard result={without({ no_preview: 'bot_check' })} lang="en" />);
    expect(screen.queryByTestId('no-preview')).toBeNull();
    await render(<ResultCard result={without({ no_preview: { en: ' ' } })} lang="en" />);
    expect(screen.queryByTestId('no-preview')).toBeNull();
  });

  it('shows the picture and no reason when there is a picture', async () => {
    const pictured = without({ preview: 'aGVsbG8=', no_preview: why });
    await render(<ResultCard result={pictured} lang="en" />);
    expect(screen.getByTestId('preview')).toBeTruthy();
    expect(screen.queryByTestId('no-preview')).toBeNull();
  });
});
