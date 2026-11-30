# Changelog

All notable changes to this project are listed here. Versions follow
[Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-11-30

The app can now check files. As before, the scoring service stays private. The stub scorer
answers file checks, but it does not analyse files.

### App

- Check a file: an Android app (APK), an iOS configuration profile, a document (PDF, Word,
  Excel, PowerPoint, OpenDocument, RTF, including macro-enabled Office files), an archive
  (ZIP, RAR, 7z) or a picture with a QR code. Pick the file with **Choose file**, use
  **QR from image** for a picture, or share the file to the app from another app.
- File results show what the file really is, its size and SHA-256, how many links and QR
  codes are inside it, the name, package and signer of an app, the organisation and name of
  an iOS profile, and advice on what to do.
- A file that could not be read fully, for example because it is encrypted or damaged, is
  shown as "Could not be verified" and never as low risk.
- A file over 32 MB is checked by its SHA-256, which the phone works out, and is not
  uploaded. If even that fails, the result says the file could not be checked. It never says
  the file is safe.
- File names are cleaned before they are shown, so invisible or direction-changing
  characters cannot disguise the real extension.
- The app deletes the temporary copy that sharing or picking a file creates as soon as the
  check is done. It also clears copies that an earlier share left behind.
- History keeps only the file name and the result, never the file.
- A "Not verified" link can now come with one concrete step under **What to do now**, and
  the result can explain why there is no picture of the page.
- New permission for files and photos: the app reads only the file or picture you choose.

### API

- `POST /v1/check/file` (one file in a multipart field named `file`, up to 32 MiB,
  10 a minute) and `POST /v1/check/hash` (a SHA-256 for files too large to send, 20 a
  minute). The file is held in memory and then dropped. It is never written to disk, and
  its name and contents are never logged. A missing or empty file gets `400` and one that
  is too large gets `413`.
- New settings `FILE_MAX_BYTES`, `FILE_TIMEOUT_MS`, `FILE_CONCURRENCY` and
  `FILE_UPLOAD_TIMEOUT_MS`. JSON bodies are now limited to 100 kB.
- The result has a new `file` object (`FileCard`), plus optional `next_step` and
  `no_preview` fields. The OpenAPI document and the TypeScript client now cover them, and
  the client gains a file upload helper.
- Removed `GET /v1/reports/trending`. Reports are still stored and reviewed, but the
  most-reported domains are no longer published.
- The privacy policy now explains how files are handled: they are checked in memory and
  never run, and only their SHA-256 is sent to malware lookup services.

### Infrastructure

- Helm chart: new `api.fileTimeoutMs`, `api.fileMaxBytes`, `api.fileConcurrency` and
  `api.fileUploadTimeoutMs` values, with memory sizing guidance in `deploy/README.md`.
- The scorer contract adds `POST /v1/file` and `POST /v1/hash`. A scorer without them still
  works for links and messages, and file checks then answer `503`.
- The stub scorer answers file and hash checks with a medium, unverified result. Its file
  card holds the size and SHA-256 and says that the demo scorer does not analyse files.
- Release workflow: `PUBLIC_API_URL` must be an `https://` address, and an APK signed with
  the public Android debug key is never attached to a release. Release signing is not set up
  yet, so no APK is attached for now. See *Releases* in `CONTRIBUTING.md`.
- The API image build now includes the dependency patches in `patches/`. A patch for
  `expo-share-intent` stops it from logging the names of shared files.

## [0.1.0] - 2026-11-10

First public release of the source code. The scoring service stays private; this
repository includes a stub scorer for development.

### App

- Check a pasted SMS or link, a scanned QR code, or text shared to the app from SMS, a
  browser or a chat app.
- Results as a risk band, low, medium or high, with a one-line summary and the reasons
  behind it in plain language.
- "Not verified" instead of "Low risk" when nothing suspicious was found but nothing speaks
  for the link either.
- Shows the real address a link leads to, and a picture of the page without opening it.
- Open the checked link from the result. Risky and unverified links ask for confirmation
  first and remind you not to enter passwords, card details or codes.
- Stop screen for risky links, and an "I clicked it, what now?" guide.
- Send a warning to family with the summary and a defanged link, never the message.
- Report a link as a scam, or tell us a warning was wrong.
- Recent checks kept only on the phone, and a privacy summary in the app.
- Six languages (Turkish, English, German, Spanish, French, Italian), system, light and
  dark themes, and a large text mode.

### API

- `POST /v1/check`, `POST /v1/reports` (scam reports and disputed warnings, stored without
  the query string) and `GET /v1/reports/trending`.
- OpenAPI document and a typed TypeScript client, with a CI check for drift. API
  documentation is served only when `ENABLE_DOCS=1`.
- Per-client rate limiting and a token-guarded review page for reports.

### Infrastructure

- Docker Compose setup for local development.
- Helm chart for k3s with non-root pods, probes, resource limits and daily database
  backups. The scorer image is a required setting (`scorer.image.repository`), so the chart
  never picks a scorer on its own.
- The stub scorer image is published to `ghcr.io/isitfishy/isitfishy-stub-scorer` for every
  `vX.Y.Z` tag, as `X.Y.Z` and `latest`; the tag must match the chart's `appVersion`, which
  is the image tag the chart pulls by default. See *Releases* in `CONTRIBUTING.md`.
- CI for the API and the app, including Maestro end-to-end flows on an Android emulator,
  and weekly dependency and security checks.
