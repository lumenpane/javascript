# @lumenpane/nextjs

Lumenpane error tracking for Next.js 15.3 and later (App Router). One config
covers the browser, Node.js and edge runtimes: the same `import … from '@lumenpane/nextjs'`
resolves to the right build in each, through package `exports` conditions. ESM only, as
Next.js bundles it.

```bash
pnpm add @lumenpane/nextjs
```

## Setup

One config, shared by every runtime. Ingest keys can only send, so the key is safe in the browser
bundle:

```ts
// lumenpane.config.ts
import type { NextjsOptions } from '@lumenpane/nextjs';

export const lumenpane: NextjsOptions = {
  apiKey: process.env.NEXT_PUBLIC_LUMENPANE_KEY ?? '',
  service: 'shop-web',
  release: process.env.NEXT_PUBLIC_RELEASE,
  enabled: process.env.NODE_ENV === 'production',
};
```

Server and edge: errors in server components, route handlers, server actions and middleware,
with their route (`next.route`, `next.route_type`) and digest:

```ts
// instrumentation.ts
import { captureRequestError, init } from '@lumenpane/nextjs';
import { lumenpane } from './lumenpane.config';

export function register() {
  init(lumenpane);
}

export const onRequestError = captureRequestError;
```

Browser: uncaught errors, unhandled rejections and breadcrumbs:

```ts
// instrumentation-client.ts
import { init } from '@lumenpane/nextjs';
import { lumenpane } from './lumenpane.config';

init(lumenpane);
```

Error boundaries:

```tsx
// app/global-error.tsx (and any error.tsx)
'use client';
import { captureException } from '@lumenpane/nextjs';
import { useEffect } from 'react';

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    captureException(error);
  }, [error]);
  // …
}
```

## What is reported, and what isn't

- `redirect()`, `notFound()`, `forbidden()`, `unauthorized()` and dynamic-rendering bailouts are
  how Next.js steers rendering, not bugs: `captureException` and `onRequestError` skip them.
- A server error that reaches a client error boundary carries only a `digest` and a redacted
  message. The server already reported it with the full stack, so the browser skips it; the
  digest shown to the user is the `next.digest` tag on the server event.
- On Node.js, Next.js keeps serving after an uncaught exception, so the SDK reports it without
  exiting (`exitOnUncaught` is off).
- On the edge runtime, `onRequestError` sends the event before it resolves: an edge isolate may
  stop once the response is sent. With `next start`, Next.js runs edge routes in a sandbox inside
  the Node.js server and reports their errors through the Node.js `onRequestError`; both paths
  work.

`lastEventId()` returns the last event's id, e.g. to attach to a support request. For a server
error shown by a boundary there is no browser event: quote `error.digest` instead, and find the
event by its `next.digest` tag.

## Source maps

Turn on browser source maps, then upload `.next` from CI after `next build`, and delete the browser
maps before deploying so they aren't public:

```ts
// next.config.ts
const nextConfig = {
  productionBrowserSourceMaps: true,
  // Only with `next build --webpack`: Turbopack writes server maps already.
  experimental: { serverSourceMaps: true },
};
```

```bash
next build
lumenpane sourcemaps upload .next --release "$NEXT_PUBLIC_RELEASE"
find .next/static -name '*.map' -delete
```

Uploading all of `.next` covers browser chunks (`static/…`) and server chunks (`server/…`); the
build cache is skipped. Server maps stay on the server, which is private. The release must be the same value the app was built with. See
[`@lumenpane/cli`](../cli).
