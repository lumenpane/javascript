# @lumenpane/core

## 0.4.0

### Minor Changes

- e10efe0: New package: `@lumenpane/nextjs` reports errors from the browser, Node.js and edge runtimes of a Next.js app with one config (`instrumentation.ts`, `instrumentation-client.ts`, `onRequestError`). Core adds `lastEventId()` and recognises errors thrown in another realm (the Next.js edge sandbox, `vm` contexts, iframes), which used to arrive as `NonErrorThrown`.

## 0.3.0

No changes in this release.

## 0.2.0

### Minor Changes

- c5de33e: Breadcrumbs: each error now carries the last 50 console lines, `fetch`/XHR requests, route changes and clicks (browser) or, opt-in with `breadcrumbs: true`, console lines and `fetch` calls (Node), sent as `lumenpane.breadcrumbs`. URLs lose query strings and fragments; clicks record text only for buttons, links and labels, never input values. New options `maxBreadcrumbs`, `beforeBreadcrumb` and `breadcrumbs`, and `addBreadcrumb()` for your own.
