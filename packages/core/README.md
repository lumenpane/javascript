# @lumenpane/core

The runtime-independent part of the Lumenpane SDKs: the client, scope, OTLP encoding and fetch
transport. Apps don't install this directly; use [`@lumenpane/browser`](../browser),
[`@lumenpane/node`](../node), [`@lumenpane/react`](../react) or [`@lumenpane/nestjs`](../nestjs),
which re-export everything here.

## API (available from every package)

```ts
captureException(error, { level, user, tags, extra, fingerprint }) // → event id or null
captureMessage('payment provider returned an unknown status', { level: 'warning' })
setUser({ id: '42', email: 'a@example.com' }) // null clears it
setTag('tenant', 'acme'); setTags({ … }); setExtra('cart', cart)
addBreadcrumb({ category: 'checkout', message: 'payment started' }) // sent with later errors
await flush(2000) // → true when everything was sent
lastEventId() // the last event's id, e.g. to quote in a support request
```

## Options (`init`)

| Option | Default | |
|---|---|---|
| `apiKey` | required | An API key with the `ingest` scope |
| `service` | required | What is reporting, e.g. `shop-api`; becomes `service.name` |
| `release` | | Git SHA or version; enables "first seen in" and regressions |
| `environment` | `production` | |
| `endpoint` | `https://ingest.lumenpane.com` | Your ingest origin |
| `enabled` | `true` | `false` makes every call a no-op |
| `sampleRate` | `1` | Share of errors to send |
| `beforeSend` | | `(event) => event \| null`: scrub or drop |
| `maxBreadcrumbs` | `50` | Breadcrumbs sent with each error; `0` turns them off |
| `beforeBreadcrumb` | | `(breadcrumb) => breadcrumb \| null`: scrub or drop |
| `debug` | `false` | Log SDK problems to the console |

Events are batched (sent a second after the first one, up to 50 per request) and never throw into
your app. On `429` and `5xx` they are kept and retried with backoff (1 s doubling to 60 s); after
10 failures in a row, about five minutes, the queue is dropped. On other `4xx` they are dropped. The same `Error` object is reported once, even if two handlers see it.
