import { Ionicons } from '@expo/vector-icons';
import { useMemo } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { type FileView, formatSize } from '../fileCard';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { FONTS, type Theme, useTheme } from '../theme';

type IconName = keyof typeof Ionicons.glyphMap;

/** A labelled value, read by screen readers as one line: "Package name: com.example". */
function Fact(props: { label: string; value: string; testID: string; mono?: boolean }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <View
      testID={props.testID}
      style={styles.fact}
      accessible
      accessibilityLabel={`${props.label}: ${props.value}`}
    >
      <Text style={styles.factLabel}>{props.label}</Text>
      <Text style={props.mono ? styles.mono : styles.factValue} selectable={props.mono}>
        {props.value}
      </Text>
    </View>
  );
}

function icon(view: FileView): IconName {
  if (view.apk || view.ios) return 'phone-portrait-outline';
  return 'document-text-outline';
}

/**
 * What the checked file is and what was found in it. The verdict and the reasons stay in the
 * result card above; this only describes the file, and says plainly when it could not be read.
 */
export function FileCard({ view, lang }: { view: FileView; lang: Lang }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const s = t(lang).file;
  const details = [view.type, view.size !== null ? formatSize(view.size, lang) : null]
    .filter((part): part is string => part !== null)
    .join(' · ');
  return (
    <View testID="file-card" style={styles.card}>
      <View style={styles.head}>
        <Ionicons name={icon(view)} size={24} color={theme.text} style={styles.headIcon} />
        <View style={styles.grow}>
          <Text style={styles.label}>{s.title}</Text>
          <Text testID="file-name" style={styles.name}>
            {view.name ?? s.unnamed}
          </Text>
          {details !== '' && (
            <Text testID="file-type" style={styles.details}>
              {details}
            </Text>
          )}
        </View>
      </View>

      {view.checked === false && (
        <View
          testID="file-unchecked"
          style={[
            styles.unchecked,
            { borderColor: theme.verdict.unverified, backgroundColor: theme.tint.unverified },
          ]}
          accessible
          accessibilityRole="alert"
          accessibilityLabel={`${s.unchecked}. ${s.uncheckedBody}`}
        >
          <View style={styles.row}>
            <Ionicons name="help-circle" size={20} color={theme.verdict.unverified} />
            <Text style={[styles.uncheckedTitle, { color: theme.verdict.unverified }]}>
              {s.unchecked}
            </Text>
          </View>
          <Text style={styles.body}>{s.uncheckedBody}</Text>
        </View>
      )}

      {view.note && (
        <Text testID="file-note" style={styles.body}>
          {view.note}
        </Text>
      )}

      {view.apk?.label && <Fact testID="file-apk-label" label={s.appName} value={view.apk.label} />}
      {view.apk?.packageName && (
        <Fact testID="file-apk-package" label={s.appPackage} value={view.apk.packageName} mono />
      )}
      {view.apk?.signer && (
        <Fact testID="file-apk-signer" label={s.appSigner} value={view.apk.signer} />
      )}
      {view.ios?.displayName && (
        <Fact testID="file-ios-name" label={s.profileName} value={view.ios.displayName} />
      )}
      {view.ios?.organization && (
        <Fact
          testID="file-ios-organization"
          label={s.profileOrganization}
          value={view.ios.organization}
        />
      )}
      {view.linksFound !== null && view.linksFound > 0 && (
        <Fact testID="file-links" label={s.linksFound} value={String(view.linksFound)} />
      )}
      {view.qrFound !== null && view.qrFound > 0 && (
        <Fact testID="file-qr" label={s.qrFound} value={String(view.qrFound)} />
      )}
      {view.sha256 && <Fact testID="file-sha256" label={s.sha256} value={view.sha256} mono />}
      {view.noHash && <Text style={styles.note}>{view.noHash}</Text>}

      {view.advice && (
        <View testID="file-advice" style={styles.advice}>
          <Text style={styles.adviceTitle} accessibilityRole="header">
            {s.advice}
          </Text>
          <Text style={styles.body}>{view.advice}</Text>
        </View>
      )}
    </View>
  );
}

function makeStyles(c: Theme) {
  return StyleSheet.create({
    card: { borderRadius: 6, backgroundColor: c.chip, padding: 14, gap: 12 },
    head: { flexDirection: 'row', gap: 10 },
    headIcon: { marginTop: 2 },
    grow: { flex: 1 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    label: { color: c.muted, fontFamily: FONTS.semibold, fontSize: c.font(12) },
    name: { color: c.text, fontFamily: FONTS.bold, fontSize: c.font(16), lineHeight: c.font(22) },
    details: { color: c.muted, fontFamily: FONTS.regular, fontSize: c.font(13) },
    unchecked: { borderWidth: 1.5, borderRadius: 6, padding: 12, gap: 6 },
    uncheckedTitle: { fontFamily: FONTS.bold, fontSize: c.font(15) },
    fact: { gap: 2 },
    factLabel: { color: c.muted, fontFamily: FONTS.semibold, fontSize: c.font(12) },
    factValue: { color: c.text, fontFamily: FONTS.regular, fontSize: c.font(15) },
    mono: {
      color: c.text,
      fontSize: c.font(13),
      fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    },
    body: {
      color: c.text,
      fontFamily: FONTS.regular,
      fontSize: c.font(15),
      lineHeight: c.font(22),
    },
    note: { color: c.muted, fontFamily: FONTS.regular, fontSize: c.font(13), lineHeight: c.font(19) },
    advice: { borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12, gap: 6 },
    adviceTitle: { color: c.text, fontFamily: FONTS.bold, fontSize: c.font(15) },
  });
}
