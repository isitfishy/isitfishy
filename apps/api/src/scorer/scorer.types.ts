import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const VERDICTS = ['low', 'medium', 'high'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const REASON_GROUPS = ['evidence', 'warning', 'reassurance'] as const;
export type ReasonGroup = (typeof REASON_GROUPS)[number];

export const IOS_KINDS = ['profile', 'ipa', 'manifest'] as const;
export type IosKind = (typeof IOS_KINDS)[number];

const BY_LANGUAGE = { type: 'object', additionalProperties: { type: 'string' } } as const;

export class Reason {
  @ApiProperty({ enum: REASON_GROUPS, enumName: 'ReasonGroup' })
  group!: ReasonGroup;

  @ApiProperty({
    description: 'Explanation keyed by language code.',
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  message!: Record<string, string>;
}

export class FileLookup {
  @ApiProperty({ description: 'Registry name, with its credit.' })
  source!: string;

  @ApiProperty({ description: 'When it was asked (UTC).' })
  checked_at!: string;

  @ApiProperty({ description: 'Its answer in plain words, by language.', ...BY_LANGUAGE })
  message!: Record<string, string>;

  @ApiPropertyOptional({ type: String, nullable: true })
  first_seen?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Malware family.' })
  family?: string | null;
}

export class FileArchive {
  @ApiProperty({ type: Number, nullable: true })
  entries!: number | null;

  @ApiProperty()
  has_program!: boolean;

  @ApiProperty()
  encrypted!: boolean;
}

export class FileApk {
  @ApiProperty({ type: String, nullable: true, description: 'Android package name.' })
  package!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'App name as shown on the phone.' })
  label!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Who signed the app.' })
  signer!: string | null;
}

export class FileIos {
  @ApiProperty({ enum: IOS_KINDS, enumName: 'IosKind', nullable: true })
  kind!: IosKind | null;

  @ApiProperty({ type: String, nullable: true })
  organization!: string | null;

  @ApiProperty({ type: String, nullable: true })
  display_name!: string | null;
}

/**
 * The file a check was about: one the user sent or one a link serves. Never the file itself,
 * a link to it or a preview of its contents. Text fields are already HTML-escaped.
 */
export class FileCard {
  @ApiProperty({ type: String, nullable: true, description: 'File name, sanitised.' })
  name!: string | null;

  @ApiProperty({ description: 'What the file really is, by language.', ...BY_LANGUAGE })
  type!: Record<string, string>;

  @ApiProperty({ type: Number, nullable: true, description: 'Size in bytes.' })
  size!: number | null;

  @ApiProperty({ type: String, nullable: true, description: 'Domain the file comes from.' })
  source!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'SHA-256 to copy, when taken.' })
  sha256!: string | null;

  @ApiProperty({
    nullable: true,
    description: 'Why no SHA-256 was taken, by language.',
    ...BY_LANGUAGE,
  })
  no_hash!: Record<string, string> | null;

  @ApiProperty({ type: [FileLookup] })
  lookups!: FileLookup[];

  @ApiPropertyOptional({ type: FileArchive, nullable: true })
  archive?: FileArchive | null;

  @ApiPropertyOptional({ nullable: true, description: 'What to do, by language.', ...BY_LANGUAGE })
  advice?: Record<string, string> | null;

  @ApiPropertyOptional({
    description: 'False when the file contents could not be read.',
  })
  checked?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    description: 'What the check could not do, by language (no QR code found in a picture).',
    ...BY_LANGUAGE,
  })
  note?: Record<string, string> | null;

  @ApiPropertyOptional({
    description:
      'True when the verdict is medium only because the file could not be read: nothing was found against it.',
  })
  unread_only?: boolean;

  @ApiPropertyOptional({ description: 'Links found inside the file.' })
  links_found?: number;

  @ApiPropertyOptional({ description: 'QR codes found inside the file.' })
  qr_found?: number;

  @ApiPropertyOptional({ type: FileApk, nullable: true })
  apk?: FileApk | null;

  @ApiPropertyOptional({ type: FileIos, nullable: true })
  ios?: FileIos | null;
}

export class CheckResult {
  @ApiProperty({ enum: VERDICTS, enumName: 'Verdict' })
  verdict!: Verdict;

  @ApiProperty({ description: 'True when the verdict is low but nothing speaks for the link.' })
  unverified!: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'The link the verdict is about.',
  })
  link!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Where it leads, if known.' })
  destination!: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Base64 JPEG of the page behind the link, when it could be opened.',
  })
  preview!: string | null;

  @ApiPropertyOptional({
    description:
      'Why there is no preview, by language. Absent when there is one or the reason is not known.',
    ...BY_LANGUAGE,
  })
  no_preview?: Record<string, string>;

  @ApiProperty({ type: [Reason] })
  reasons!: Reason[];

  @ApiPropertyOptional({
    type: FileCard,
    description: 'The file the check was about, when there was one. Absent otherwise.',
  })
  file?: FileCard;

  @ApiPropertyOptional({
    description:
      'The one thing to do now, by language, when a link could not be verified. Absent otherwise.',
    ...BY_LANGUAGE,
  })
  next_step?: Record<string, string>;
}

/** What is stored with a report. Never returned to clients. */
export interface ReportFacts {
  host: string;
  registered_domain: string;
  score: number;
}

export interface ScorerResponse {
  public: CheckResult;
  report: ReportFacts | null;
}
