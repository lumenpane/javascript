# @lumenpane/node

Lumenpane error tracking for Node.js 22+. Reports uncaught exceptions and unhandled rejections,
and sends queued errors before the process exits.

```bash
pnpm add @lumenpane/node
```

```ts
// The first lines of your entry file
import { init } from '@lumenpane/node';

init({
  apiKey: process.env.LUMENPANE_KEY!,
  service: 'billing-worker',
  release: process.env.GIT_SHA,
  environment: process.env.NODE_ENV,
});
```

| Option | Default | |
|---|---|---|
| `globalHandlers` | `true` | Listen for `uncaughtException` and `unhandledRejection` |
| `exitOnUncaught` | `true` | After reporting an uncaught exception, exit with code 1 as Node would |
| `shutdownTimeout` | `2000` | Milliseconds to wait for queued errors when exiting |
| `breadcrumbs` | `false` | `true` sends console lines and `fetch` calls (without query strings) with each error. Off by default because they are process-wide: on a busy server an error would carry other requests' lines. Good for workers, scripts and CLIs |

Note: listening for `unhandledRejection` replaces Node's default of crashing on one; the rejection
is reported and the process keeps running. On `SIGTERM`/`SIGINT` queued errors are sent first; if
your app handles the signal itself, it still decides when to exit.

Options and the full API: [`@lumenpane/core`](../core). Using NestJS? Use
[`@lumenpane/nestjs`](../nestjs).
