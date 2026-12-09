# Wire contract

What the SDKs send and what the Lumenpane ingest does with it. The server (a separate, private
repository) parses stacks and groups errors; this file and `fixtures/` are the shared truth between
the two. The server's parser tests run against copies of the fixtures, so a change here that the
server doesn't follow fails its CI.

Any OpenTelemetry SDK that follows this contract works without a Lumenpane package.

## Transport

- `POST {endpoint}/v1/logs`, OTLP/HTTP. The SDKs send JSON (`content-type: application/json`);
  the ingest also accepts protobuf (`application/x-protobuf`) and `content-encoding: gzip`.
- Auth: `Authorization: Bearer pk_…` (or `x-api-key: pk_…`), an API key with the `ingest` scope.
  Ingest keys can only send, so they are safe in browser bundles.
- CORS allows any origin, without credentials.
- Default endpoint: `https://ingest.lumenpane.com`.

### Responses

| Status | Meaning | SDK behaviour |
|---|---|---|
| `200` `{}` | All accepted | Done |
| `200` `{ "partialSuccess": { "rejectedLogRecords": "n", "errorMessage": "…" } }` | Some records were malformed or over a limit | Done (not retried) |
| other `4xx` (`400`, `401`, `403`, `413`, `415`, …) | The request can never succeed | Drop the batch |
| `429` + `Retry-After: <seconds>` | Per-key rate limit | Keep the batch; wait at least `Retry-After` |
| `5xx`, network error | Storage or network trouble | Keep the batch; back off (1 s doubling to 60 s) |

### Limits

1 MB per request after decompression, 1,000 log records, `exception.message` 8 KB,
`exception.stacktrace` 64 KB, attribute values 2 KB, 64 attributes per map (record attributes and
resource attributes each). The SDKs send at
most 50 records per request and keep at most 200 waiting.

## Resource attributes

| Attribute | Required | Notes |
|---|---|---|
| `service.name` | yes | What is reporting, e.g. `shop-api` |
| `service.version` | no | The release: a git SHA or version. Used for "first seen in" and regressions |
| `deployment.environment.name` | no | Defaults to `production` |
| `telemetry.sdk.name` | no | `@lumenpane/browser`, `@lumenpane/node`, … |
| `telemetry.sdk.language`, `telemetry.sdk.version` | no | |
| `process.runtime.*`, `host.name`, `browser.*` | no | Context, shown on the event |

## Log record = one error

A log record is an error when it has `exception.type` or `exception.message` (OpenTelemetry's
exception semantic conventions). Other records are counted as ignored; log storage is a later
phase.

| Field | Notes |
|---|---|
| `timeUnixNano` | When it happened. More than 24 h ahead or 30 days old → the receive time |
| `severityNumber` / `severityText` | `fatal` 21 `FATAL`, `error` 17 `ERROR`, `warning` 13 `WARN`, `info` 9 `INFO` |
| `body` | The message, as a string (used when `exception.message` is missing) |
| `exception.type` | `TypeError`; `Error` for a thrown string; `NonErrorThrown` for other thrown non-errors |
| `exception.message` | |
| `exception.stacktrace` | The engine's `error.stack`, unchanged, then each cause as `\nCaused by: <cause.stack>` (up to 5) |
| `user.id`, `user.email`, `user.name` | Optional |
| `lumenpane.fingerprint` | Optional string array: replaces server grouping |
| `lumenpane.event_id` | Client-generated UUID, returned by `captureException`; the server stores the event under it |
| `lumenpane.extra.<key>` | Extra context, JSON-encoded when not a string |
| `lumenpane.breadcrumbs` | JSON array of what happened before, oldest first: `[{ t, category, level?, message, data? }]` (`t` in Unix ms, `data` string values). The server keeps it when it is an array of at most 32 KB (UTF-8), otherwise drops it; the SDKs send at most 30 KB, dropping the oldest |
| other string attributes | Tags, e.g. `mechanism`, `http.route`, `url.path` (never query strings) |

Tags may not start with `exception.` or `lumenpane.`; the SDKs drop such keys.

## Stack parsing

The server parses `exception.stacktrace` into frames, top of the stack first:

```ts
interface StackFrame {
  file: string;            // path or URL, query string kept
  function: string | null; // null for anonymous frames
  line: number | null;
  column: number | null;
  inApp: boolean;
}
```

- Formats: V8 (Node, Chrome, Edge, Deno, Bun), Gecko (Firefox) and JavaScriptCore (Safari).
- The `Type: message` header and blank lines are skipped. **Parsing stops at the first line that
  starts with `Caused by:`**: causes are shown on the event but don't change grouping.
- `async`/`new` prefixes (V8) and `async*`/`promise callback*` prefixes (Gecko) are dropped from
  function names. Frames inside `eval` become file `<eval>`.
- Not in app: files under `/node_modules/`, `node:` and `internal/` modules, `<anonymous>`,
  `<eval>`, `native`, `[native code]`, `index N` (`Promise.all`) and browser extension URLs.
  Bundled vendor chunks still count as in app until source maps are applied.
- At most 100 frames.

Each file in `fixtures/stacks/` holds a `stacktrace` and the `frames` the server must produce
for it.

## Grouping

The server's fingerprint is, in order of preference:

1. `lumenpane.fingerprint`, when sent;
2. `exception.type` plus up to 10 in-app frames as file and function, **without line numbers**,
   files normalized (scheme, host, query and build hashes such as `index-B3kd91xZ.js` removed).
   When every in-app frame is an `http(s)://` URL (browser code), the normalized message is added
   too: one bundle holds the whole app and handlers share names like `onClick`;
3. with no usable frames: `exception.type` plus the message with ids and numbers normalized.

So a deploy that only moves code around, or a new bundle hash, keeps an issue in one group.

## Changing the contract

A change here needs the server to follow in the same release: update the fixtures, copy them into
the server's `apps/server/src/modules/errors/domain/fixtures/`, and release both. The server's CI
fails while its copy differs from `main` here.
