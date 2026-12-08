# @lumenpane/browser

Lumenpane error tracking for browsers. Reports uncaught errors and unhandled promise rejections,
and sends what is queued when the page is hidden.

```bash
pnpm add @lumenpane/browser
```

```ts
// main.ts, before anything else
import { init } from '@lumenpane/browser';

init({
  apiKey: 'pk_…', // an `ingest` key: it can only send, so it is safe in the bundle
  service: 'shop-web',
  release: import.meta.env.VITE_RELEASE,
  environment: import.meta.env.MODE,
});
```

Report handled errors yourself:

```ts
import { captureException, setUser } from '@lumenpane/browser';

setUser({ id: user.id });
try {
  await pay();
} catch (err) {
  captureException(err, { tags: { step: 'payment' } });
  showError();
}
```

Options and the full API: [`@lumenpane/core`](../core). Using React? Use
[`@lumenpane/react`](../react), which includes this package.

Stack traces from minified bundles group correctly (build hashes are ignored), but show minified
names until source-map upload arrives.
