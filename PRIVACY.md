# Privacy

IsItFishy checks messages that are, by nature, personal. It is designed to keep as little
as possible.

## Data flow at a glance

| What | Where it goes | Kept |
| --- | --- | --- |
| The text, link or QR content you check | Our API and our scoring service, in memory | No |
| The address of each link in it, without its query string | Security services we use | No |
| A file you check, or a file a link you check leads to | Our API and our scoring and analysis services, in memory | No |
| The SHA-256 fingerprint of that file | Malware lookup services | No |
| Links and QR codes found inside a file, without their query string | Security services we use, as for links you paste | No |
| A link you report as a scam, without its query string | The database | Yes, to spot campaigns |
| A link you say was wrongly flagged, without its query string | The database | Yes, to fix mistakes |
| Your check history | Only on your phone | Until you clear it |

Nothing in this table includes your phone number, sender, device identifier, location or
account: the app has no accounts.

## What happens when you check something

- The text you paste, the link you share or the QR content you scan is sent to the API
  and passed to our scoring service.
- It is checked in memory and the result is returned to you.
- The input is **not written** to the database, to logs or to analytics.
- Only the **address of each link**, without its query string and fragment, may be shared
  with security services we use. Your message never leaves our servers.
- Only the query string and fragment are removed before an address is shared: a link with
  personal details in its path, such as an invoice or tracking page, may still be shared.
- A result may include a preview of the page, which may show personal details from it. The
  preview is not saved in your history.

## What happens when you check a file

- The file you pick or share (an app, a configuration profile, a document, an archive or a
  picture with a QR code) is sent to the API and passed to our scoring service, which has
  our analysis service read it.
- It is analysed **in memory only** and discarded as soon as the result is ready. It is not
  written to disk, to the database, to logs, to analytics or to any cache. Its name and its
  contents are never logged.
- Nothing in the file is ever run: no app is installed, no macro or script is executed and
  no link in it is opened by the file reader.
- Only the file's **SHA-256** leaves our servers. This is a fingerprint that identifies the
  file but cannot be turned back into it. It is sent to malware lookup services to learn
  whether the file is known malware or known, ordinary software. The file itself, its name
  and its contents are never sent to them.
- To avoid asking these services twice about the same file, their answer may be kept in
  memory for a short time, under the fingerprint only.
- Links and QR codes found inside the file are handled like links you paste: only their
  address, without its query string and fragment, may be shared with security services we
  use.
- For a file too large to send, the app may work out the SHA-256 on your phone and send only
  that.
- On the phone, picking or sharing a file makes a temporary copy for the app (the system
  share sheet and the file picker do this). The app deletes that copy as soon as the check
  is done, together with any copy an earlier share left behind.
- Your check history on the phone keeps the file name and the result, never the file.

## What happens when you report a link

- Only the link is stored, together with the host, the registered domain, an optional
  category, whether you reported a scam or a wrong warning, and the score.
- The query string and fragment are removed first, because they often contain tracking
  tokens that identify the person who received the message.
- No message text, sender number, phone number, device identifier or location is stored.
- Reports are used to spot scam campaigns and to improve the service.
- A link a reviewer confirms as a scam may be reported, without its query string, to the
  national CERT and to the link shortener involved.

## Permissions

- **Camera:** used only while you are scanning a QR code. Images are not saved or sent.
- **Files and photos:** only the file or picture you choose is read, and only when you ask
  for it to be checked. It is handled as described above.
- The app does not read your SMS inbox. You decide what to paste or share.

## Third parties

- Security services we use may receive link addresses, without their query strings, as
  described above. They never receive your message or anything that identifies you.
- Malware lookup services receive the SHA-256 of files you check, and nothing else: never
  the file, its name or its contents.
- A link confirmed as a scam may be reported to the national CERT and to the link shortener
  involved.

## Contact

Open an issue in this repository for privacy questions.
