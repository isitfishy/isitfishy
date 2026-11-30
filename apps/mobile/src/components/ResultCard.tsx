import { Ionicons } from '@expo/vector-icons';
import type { CheckResult, ReportKind } from '@isitfishy/api-client';
import { useMemo, useState } from 'react';
import { Alert, Image, Linking, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { api } from '../api';
import {
  evidence,
  familyMessage,
  nextStep,
  openable,
  reasons,
  reassurances,
  shown,
} from '../format';
import { fileView, localized } from '../fileCard';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { FileCard } from './FileCard';
import { HelpSheet } from './Panels';
import { FONTS, type Theme, useTheme, verdictIcon } from '../theme';

// How many of the five modules light up for each band: a picture of the band, not a measurement.
const METER = { low: 1, unverified: 2, medium: 3, high: 5 } as const;
const MODULES = [0, 1, 2, 3, 4];

type Send = 'idle' | 'sending' | 'done' | 'failed';
type IconName = keyof typeof Ionicons.glyphMap;

export function ResultCard({ result, lang }: { result: CheckResult; lang: Lang }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const s = t(lang);
  const view = shown(result);
  const color = theme.verdict[view];
  const proof = evidence(result, lang);
  const warnings = reasons(result, lang);
  const favour = reassurances(result, lang);
  const leadsTo = result.destination;
  const link = result.link;
  // A checked file gets its own card and wording about the file instead of a site.
  const file = fileView(result, lang);
  const headline = file ? s.fileHeadline[view] : s.headline[view];
  // Why there is no picture of the page. A server that predates the reason sends none.
  const noPicture = result.preview ? null : localized(result.no_preview, lang);
  const [sent, setSent] = useState<{ kind: ReportKind; state: Send } | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [showPage, setShowPage] = useState(false);
  const [largePage, setLargePage] = useState(false);
  // What the person chose on the stop panel. Kept only while this result is on screen.
  const [stop, setStop] = useState<'cancel' | 'later' | null>(null);
  const risky = view !== 'low';
  // Asking for a decision only fits a result with warning signs, not an unknown site.
  const alarm = view === 'high' || view === 'medium' ? view : null;
  const target = link ? openable(link) : null;
  // What to do about a link that could not be verified. A file has its own advice on its card.
  // With a step on screen the note above it only says why, so the advice is not said twice.
  const step = view === 'unverified' && !file ? nextStep(result, lang) : null;

  function shareWithFamily() {
    // The share sheet only ever gets the summary and the defanged link, never the message.
    Share.share({ message: familyMessage(result, lang) }).catch(() => undefined);
  }

  function openSite() {
    if (!target) return;
    const go = () => void Linking.openURL(target).catch(() => undefined);
    if (!risky) return go();
    // Opening a link the check flagged always takes a second, deliberate tap.
    if (Platform.OS === 'web') {
      const confirm = (globalThis as { confirm?: (message: string) => boolean }).confirm;
      if (confirm?.(`${s.openTitle}\n\n${s.openBody}\n\n${s.stopPressure}`)) go();
      return;
    }
    Alert.alert(s.openTitle, `${s.openBody}\n\n${s.stopPressure}`, [
      { text: s.cancel, style: 'cancel' },
      { text: s.openAnyway, style: 'destructive', onPress: go },
    ]);
  }

  async function send(kind: ReportKind) {
    if (!link) return;
    setSent({ kind, state: 'sending' });
    try {
      await api.report({ url: link, kind });
      setSent({ kind, state: 'done' });
    } catch {
      setSent({ kind, state: 'failed' });
    }
  }

  function Section(props: {
    title: string;
    lines: string[];
    icon: IconName;
    tint: string;
    testID?: string;
  }) {
    if (props.lines.length === 0) return null;
    return (
      <View testID={props.testID} style={styles.section}>
        <Text style={styles.sectionTitle}>{props.title}</Text>
        {props.lines.map((line) => (
          <View key={line} style={styles.line}>
            <Ionicons name={props.icon} size={18} color={props.tint} style={styles.lineIcon} />
            <Text style={styles.lineText}>{line}</Text>
          </View>
        ))}
      </View>
    );
  }

  const done = sent?.state === 'done';
  return (
    <View style={[styles.card, { borderColor: color }]}>
      <View style={[styles.header, { backgroundColor: theme.tint[view] }]}>
        <Ionicons name={verdictIcon[view]} size={40} color={color} />
        <View style={styles.grow}>
          <Text testID="verdict" style={[styles.verdict, { color }]}>
            {s.verdict[view]}
          </Text>
          <Text testID="headline" style={styles.headline}>
            {headline}
          </Text>
        </View>
      </View>
      <View style={[styles.meter, { backgroundColor: theme.tint[view] }]} accessibilityLabel={s.verdict[view]}>
        {MODULES.map((i) => (
          <View
            key={i}
            style={[styles.module, { backgroundColor: i < METER[view] ? color : theme.chip }]}
          />
        ))}
      </View>

      <View style={styles.body}>
        {alarm && (
          <View testID="stop" style={[styles.stop, { borderColor: color }]}>
            <Text style={[styles.stopTitle, { color }]}>{s.stopTitle[alarm]}</Text>
            <Text style={styles.lineText}>{file ? s.fileStopBody : s.stopBody}</Text>
            {stop === null ? (
              <>
                <Text style={styles.lineText}>{s.stopPressure}</Text>
                <Pressable
                  testID="stop-cancel"
                  style={[styles.action, styles.primary, { backgroundColor: theme.primaryFill }]}
                  accessibilityRole="button"
                  onPress={() => setStop('cancel')}
                >
                  <Ionicons name="hand-left-outline" size={16} color={theme.onPrimary} />
                  <Text style={[styles.actionText, { color: theme.onPrimary }]}>{s.stopCancel}</Text>
                </Pressable>
                <Pressable
                  testID="stop-later"
                  style={[styles.action, { borderColor: theme.primary }]}
                  accessibilityRole="button"
                  onPress={() => setStop('later')}
                >
                  <Ionicons name="time-outline" size={16} color={theme.primary} />
                  <Text style={[styles.actionText, { color: theme.primary }]}>{s.stopLater}</Text>
                </Pressable>
              </>
            ) : (
              <Text testID="stop-done" style={styles.stopDone} accessibilityLiveRegion="polite">
                {stop === 'cancel' ? s.stopCancelled : s.stopLaterDone}
              </Text>
            )}
          </View>
        )}
        {file && <FileCard view={file} lang={lang} />}
        {leadsTo && (
          <View style={styles.address}>
            <Ionicons name="link" size={16} color={theme.muted} />
            <View style={styles.grow}>
              <Text style={styles.addressLabel}>{s.leadsTo}</Text>
              <Text style={styles.addressText} selectable>
                {leadsTo}
              </Text>
            </View>
          </View>
        )}
        <Section title={s.evidence} lines={proof} icon="alert-circle" tint={theme.verdict.high} />
        <Section title={s.why} lines={warnings} icon="warning-outline" tint={theme.verdict.medium} />
        {proof.length === 0 && warnings.length === 0 && (
          <Text style={styles.lineText}>{s.noReasons}</Text>
        )}
        <Section
          title={s.inFavour}
          lines={favour}
          icon="checkmark-circle-outline"
          tint={theme.verdict.low}
        />
        {result.preview && !showPage && (
          <View style={styles.section}>
            <Pressable
              testID="preview"
              style={[styles.action, { borderColor: theme.border }]}
              accessibilityRole="button"
              onPress={() => setShowPage(true)}
            >
              <Ionicons name="image-outline" size={16} color={theme.text} />
              <Text style={[styles.actionText, { color: theme.text }]}>{s.previewShow}</Text>
            </Pressable>
            <Text style={styles.note}>{s.previewHint}</Text>
          </View>
        )}
        {result.preview && showPage && (
          <View style={styles.section}>
            <Text style={styles.previewNote}>{s.previewNote}</Text>
            <Pressable accessibilityRole="imagebutton" onPress={() => setLargePage(!largePage)}>
              <Image
                testID="preview-image"
                accessibilityLabel={s.previewShow}
                source={{ uri: `data:image/jpeg;base64,${result.preview}` }}
                resizeMode="contain"
                style={largePage ? styles.previewLarge : styles.preview}
              />
            </Pressable>
          </View>
        )}
        {noPicture && (
          <View testID="no-preview" style={styles.line}>
            <Ionicons name="image-outline" size={18} color={theme.muted} style={styles.lineIcon} />
            <Text style={[styles.note, styles.grow]}>{noPicture}</Text>
          </View>
        )}
        {view === 'low' && (
          <Text testID="low-verify" style={styles.lineText}>
            {file ? s.fileLowVerify : s.lowVerify}
          </Text>
        )}
        {view === 'low' && <Text style={styles.note}>{file ? s.fileLowNote : s.lowNote}</Text>}
        {view === 'unverified' && (
          <Text testID="unverified-note" style={styles.note}>
            {file ? s.fileUnverifiedNote : step ? s.unverifiedWhy : s.unverifiedNote}
          </Text>
        )}
        <Section
          testID="next-step"
          title={s.nextStep}
          lines={step ? [step] : []}
          icon="arrow-forward-circle-outline"
          tint={color}
        />

        {risky && (
          <Pressable
            testID="help"
            style={[styles.helpButton, { backgroundColor: theme.tint[view] }]}
            accessibilityRole="button"
            onPress={() => setShowHelp(true)}
          >
            <Ionicons name="help-buoy-outline" size={20} color={color} />
            <Text style={[styles.helpText, styles.grow]}>{s.help}</Text>
            <Ionicons name="chevron-forward" size={18} color={theme.muted} />
          </Pressable>
        )}
        {target && !risky && (
          <Pressable
            testID="open"
            style={[styles.action, styles.primary, { backgroundColor: theme.primaryFill }]}
            accessibilityRole="link"
            onPress={openSite}
          >
            <Ionicons name="open-outline" size={16} color={theme.onPrimary} />
            <Text style={[styles.actionText, { color: theme.onPrimary }]}>{s.open}</Text>
          </Pressable>
        )}
        <Pressable
          testID="share"
          style={[styles.action, { borderColor: theme.primary }]}
          accessibilityRole="button"
          onPress={shareWithFamily}
        >
          <Ionicons name="people-outline" size={16} color={theme.primary} />
          <Text style={[styles.actionText, { color: theme.primary }]}>{s.share}</Text>
        </Pressable>

        {link && !done && (
          <View style={styles.actions}>
            <Pressable
              testID="report"
              style={[styles.action, { borderColor: theme.verdict.high }]}
              disabled={sent?.state === 'sending'}
              onPress={() => void send('SCAM')}
            >
              <Ionicons name="flag-outline" size={16} color={theme.verdict.high} />
              <Text style={[styles.actionText, { color: theme.verdict.high }]}>
                {sent?.kind === 'SCAM' && sent.state === 'sending' ? s.reporting : s.report}
              </Text>
            </Pressable>
            {result.verdict !== 'low' && (
              <Pressable
                testID="wrong"
                style={styles.textAction}
                disabled={sent?.state === 'sending'}
                onPress={() => void send('NOT_SCAM')}
              >
                <Text style={styles.textActionText}>
                  {sent?.kind === 'NOT_SCAM' && sent.state === 'sending' ? s.reporting : s.wrong}
                </Text>
              </Pressable>
            )}
          </View>
        )}
        {done && (
          <Text style={styles.note}>{sent?.kind === 'SCAM' ? s.reported : s.wrongDone}</Text>
        )}
        {sent?.state === 'failed' && <Text style={styles.error}>{s.reportFailed}</Text>}
        {target && risky && stop === null && (
          <Pressable
            testID="open"
            style={styles.textAction}
            accessibilityRole="link"
            onPress={openSite}
          >
            <Text style={styles.textActionText}>{s.openAnyway}</Text>
          </Pressable>
        )}
      </View>
      <HelpSheet lang={lang} visible={showHelp} onClose={() => setShowHelp(false)} />
    </View>
  );
}

function makeStyles(c: Theme) {
  return StyleSheet.create({
    card: {
      borderWidth: 2,
      borderRadius: 8,
      overflow: 'hidden',
      backgroundColor: c.surface,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 },
    grow: { flex: 1 },
    verdict: { fontFamily: FONTS.bold, fontSize: c.font(22), letterSpacing: -0.3 },
    headline: {
      color: c.text,
      fontFamily: FONTS.regular,
      fontSize: c.font(15),
      lineHeight: c.font(21),
      marginTop: 2,
    },
    // Five square modules, like a row of a QR code.
    meter: { flexDirection: 'row', gap: 4, paddingHorizontal: 18, paddingBottom: 16 },
    module: { flex: 1, height: 8, borderRadius: 1 },
    body: { padding: 18, gap: 18 },
    stop: { borderWidth: 2, borderRadius: 6, padding: 16, gap: 10 },
    stopTitle: { fontFamily: FONTS.bold, fontSize: c.font(19) },
    stopDone: { color: c.text, fontFamily: FONTS.semibold, fontSize: c.font(15), lineHeight: c.font(22) },
    address: {
      flexDirection: 'row',
      gap: 8,
      padding: 12,
      borderRadius: 6,
      backgroundColor: c.chip,
    },
    addressLabel: { color: c.muted, fontFamily: FONTS.semibold, fontSize: c.font(12) },
    addressText: {
      color: c.text,
      fontSize: c.font(13),
      fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    },
    section: { gap: 10 },
    // Small by default, so the verdict and the warning stay in view next to the page's pixels.
    preview: {
      width: '100%',
      height: 320,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.chip,
    },
    previewLarge: {
      width: '100%',
      maxWidth: 390,
      alignSelf: 'center',
      aspectRatio: 390 / 844,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: c.border,
    },
    sectionTitle: { color: c.text, fontFamily: FONTS.bold, fontSize: c.font(16) },
    previewNote: { color: c.text, fontFamily: FONTS.semibold, fontSize: c.font(13), lineHeight: c.font(18) },
    line: { flexDirection: 'row', gap: 10 },
    lineIcon: { marginTop: 2 },
    lineText: {
      color: c.text,
      fontFamily: FONTS.regular,
      fontSize: c.font(15),
      lineHeight: c.font(22),
      flex: 1,
    },
    note: { color: c.muted, fontFamily: FONTS.regular, fontSize: c.font(13), lineHeight: c.font(19) },
    error: { color: c.verdict.high, fontFamily: FONTS.regular, fontSize: c.font(14) },
    actions: { gap: 4 },
    action: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      gap: 8,
      borderWidth: 1.5,
      borderRadius: 8,
      paddingVertical: 13,
    },
    actionText: { fontFamily: FONTS.semibold, fontSize: c.font(15) },
    primary: { borderWidth: 0 },
    helpButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderRadius: 6,
      padding: 14,
    },
    helpText: { color: c.text, fontFamily: FONTS.bold, fontSize: c.font(15) },
    textAction: { alignItems: 'center', paddingVertical: 8 },
    textActionText: {
      color: c.muted,
      fontFamily: FONTS.regular,
      fontSize: c.font(14),
      textDecorationLine: 'underline',
    },
  });
}
