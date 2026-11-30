# Scoring service contract

The API does not score anything itself. It hands every check to a scoring service over
HTTP. Anything that implements `POST /v1/check` can be plugged in, in any language; the
two [file endpoints](#files) are optional.

## Request

```http
POST {SCORER_URL}/v1/check
Content-Type: application/json

{"input": "PTT: Your parcel is waiting: example.com/track"}
```

`input` is what the user checked: a link, the content of a QR code or the text of a
message, at most 4000 characters. The API also calls this endpoint with a single link,
without its query string, when someone files a report.

The API waits `SCORER_TIMEOUT_MS` (75 seconds by default). A timeout, a connection error or
any status other than 2xx makes the API answer `503` to the app.

## Response

```json
{
  "public": {
    "verdict": "medium",
    "unverified": false,
    "link": "https://example.com/track",
    "destination": null,
    "preview": null,
    "reasons": [
      {
        "group": "warning",
        "message": {
          "tr": "...",
          "en": "...",
          "de": "...",
          "es": "...",
          "fr": "...",
          "it": "..."
        }
      }
    ]
  },
  "report": {
    "host": "example.com",
    "registered_domain": "example.com",
    "score": 42
  }
}
```

### `public`: CheckResult { #checkresult }

Returned to the app as is.

| Field | Type | Meaning |
| --- | --- | --- |
| `verdict` | `"low"`, `"medium"` or `"high"` | The risk band |
| `unverified` | boolean | `true` when the verdict is low but nothing speaks for the link; the app then shows **Not verified** instead of **Low risk** |
| `link` | string or null | The link the verdict is about, if the input held one |
| `destination` | string or null | Where the link leads, when that is known and differs from `link` |
| `preview` | string or null | A base64 JPEG picture of the page, if your scorer makes one; the app shows it on the result screen |
| `no_preview` | object, optional | Why there is no `preview`, as one short sentence per language (the same shape as a reason's `message`); the app shows it where the picture would be. Leave it out when there is a picture or you have no reason to give |
| `reasons` | array | The reasons shown under the verdict, in order |
| `file` | object, optional | The file the check was about, when there was one (see [Files](#files)) |
| `next_step` | object, optional | The one thing to do now about a link that could not be verified, as text keyed by language like a reason's `message`. The app shows it under **What to do now** on a **Not verified** result; without it the app shows a general note. Leave it out on every other result and when there is a `file` |

Each reason has a `group` and a `message`:

| `group` | Shown as |
| --- | --- |
| `evidence` | Hard evidence |
| `warning` | Warning signs |
| `reassurance` | What lowers the risk |

`message` maps a language code to the text in that language. Provide all six languages the
app supports: `tr`, `en`, `de`, `es`, `fr` and `it`. Keep each message to one or two short
sentences; the app shows it as written.

### `report`: what a report stores

`null` when the input holds no link. Otherwise:

| Field | Type | Meaning |
| --- | --- | --- |
| `host` | string | Host name of the link |
| `registered_domain` | string | The registrable domain, used to show reviewers how many reports a domain has |
| `score` | number | Stored with the report for your own use; the API does not interpret it |

The API never returns `report` to the app. When a report is filed and `report` is `null`,
the API answers `400 Not a valid link`.

## Files

Two more endpoints check files. A scorer without them still works for links and messages;
the API then answers `503` to file checks.

- `POST {SCORER_URL}/v1/file` takes `multipart/form-data` with one part named `file`: the
  bytes the user sent, with their file name and declared type. Answer `413` when the file is
  too large for you; the API passes that on.
- `POST {SCORER_URL}/v1/hash` takes `{"sha256": "<64 hex digits>"}` for a file too large to
  send.

Both answer the same shape as `/v1/check`, usually with `report: null`, and add a `file`
object to `public`. The API waits `FILE_TIMEOUT_MS` (120 seconds by default) for a
file answer.

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | string or null | The file name as offered, cleaned and HTML-escaped |
| `type` | object | What the file really is, by language |
| `size` | number or null | Size in bytes |
| `source` | string or null | Domain the file came from, when a link served it |
| `sha256` | string or null | The SHA-256, when one was taken |
| `no_hash` | object or null | Why no SHA-256 was taken, by language |
| `lookups` | array | Answers from malware lookup services: `source`, `checked_at`, `message`, `first_seen`, `family` |
| `archive` | object or null | `entries`, `has_program`, `encrypted` |
| `advice` | object or null | What to do with the file, by language |
| `links_found`, `qr_found` | number | Links and QR codes with a link found inside |
| `apk` | object or null | Android app: `package`, `label`, `signer` |
| `ios` | object or null | iOS file: `kind` (`profile`, `ipa` or `manifest`), `organization`, `display_name` |
| `checked` | boolean | `false` when the contents could not be read, for example an encrypted or damaged file; set `unverified` too |
| `note` | object or null | Something the check could not do, by language, such as finding no QR code in a picture |
| `unread_only` | boolean | `true` when the verdict is `medium` only because the file could not be read and nothing was found against it; the app shows it as **Not verified** rather than with warning signs |

Never keep the file: hold it in memory, do not write it to disk and do not log its name or
contents.

## The stub scorer

`tools/stub-scorer` is a minimal scorer that implements this contract and nothing else. It
answers every check with a well-formed result that does not judge the input, so the app,
the API and reports can be run and tested end to end. It is what Docker Compose and the
Helm chart run by default, and a starting point for your own; its README says exactly what
it returns.

To write your own, copy the stub, keep the response shape, and make sure that:

- every reason has a message in all six languages;
- the endpoint answers well within `SCORER_TIMEOUT_MS`, or raise the timeout;
- the input is not stored or logged, since it can be a personal message (see
  [Privacy](privacy.md)).

The OpenAPI document of the API (`packages/api-client/openapi.json`) has the
`CheckResult` schema in machine-readable form, and
`apps/api/src/scorer/scorer.types.ts` has the TypeScript types the API uses.
