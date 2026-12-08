# @lumenpane/react

Lumenpane error tracking for React 18 and 19: everything in
[`@lumenpane/browser`](../browser), plus an error boundary and React 19 root error hooks.

```bash
pnpm add @lumenpane/react
```

```tsx
import { ErrorBoundary, init, reactErrorHandlers } from '@lumenpane/react';
import { createRoot } from 'react-dom/client';

init({ apiKey: 'pk_…', service: 'shop-web', release: import.meta.env.VITE_RELEASE });

// React 19: report errors React caught in boundaries and errors no boundary caught.
createRoot(document.getElementById('root')!, reactErrorHandlers()).render(
  <ErrorBoundary fallback={({ reset }) => <button onClick={reset}>Something went wrong. Retry</button>}>
    <App />
  </ErrorBoundary>,
);
```

`ErrorBoundary` props:

| Prop | |
|---|---|
| `fallback` | A node, or `({ error, eventId, reset }) => node` |
| `context` | Extra context for errors caught here, e.g. `{ tags: { area: 'checkout' } }` |
| `onError` | `(error, eventId) => void` |

The component stack is sent as `lumenpane.extra.componentStack`. An error seen by both a boundary
and the root hooks is reported once.
