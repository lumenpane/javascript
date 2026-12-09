# Lumenpane JavaScript SDKs

Error tracking for [Lumenpane](https://github.com/lumenpane), the self-hosted observability
platform. Errors are sent as standard OpenTelemetry logs (OTLP/HTTP), so the ingest also accepts
them from any OTel SDK; these packages make it a few lines of setup.

| Package | For |
|---|---|
| [`@lumenpane/browser`](packages/browser) | Any browser app: uncaught errors and unhandled rejections |
| [`@lumenpane/react`](packages/react) | React: error boundary and React 19 root error hooks |
| [`@lumenpane/node`](packages/node) | Node.js: uncaught exceptions, unhandled rejections, flush on exit |
| [`@lumenpane/nextjs`](packages/nextjs) | Next.js: browser, Node.js and edge runtimes from one config |
| [`@lumenpane/nestjs`](packages/nestjs) | NestJS: unexpected exceptions with route context |
| [`@lumenpane/core`](packages/core) | Shared client and transport (used by the others) |
| [`@lumenpane/cli`](packages/cli) | CI: create releases and upload source maps |

You need an API key with the `ingest` scope, created in Lumenpane under **API keys**. Ingest keys
can only send errors, so they are safe in browser bundles.

```ts
import { init } from '@lumenpane/browser';

init({ apiKey: 'pk_…', service: 'shop-web', release: import.meta.env.VITE_RELEASE });
```

What goes over the wire, and how the server groups errors: [CONTRACT.md](CONTRACT.md).

## Development

```bash
pnpm install
pnpm build | typecheck | test | lint
pnpm changeset   # describe a user-visible change; all packages share one version
```

Releases: merging to `main` opens a "Version packages" pull request from the pending changesets;
merging that publishes to npm with provenance.
