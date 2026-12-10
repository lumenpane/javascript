# @lumenpane/browser

## 0.4.0

### Patch Changes

- Updated dependencies [e10efe0]
  - @lumenpane/core@0.4.0

## 0.3.0

### Patch Changes

- @lumenpane/core@0.3.0

## 0.2.0

### Minor Changes

- c5de33e: Breadcrumbs: each error now carries the last 50 console lines, `fetch`/XHR requests, route changes and clicks (browser) or, opt-in with `breadcrumbs: true`, console lines and `fetch` calls (Node), sent as `lumenpane.breadcrumbs`. URLs lose query strings and fragments; clicks record text only for buttons, links and labels, never input values. New options `maxBreadcrumbs`, `beforeBreadcrumb` and `breadcrumbs`, and `addBreadcrumb()` for your own.

### Patch Changes

- Updated dependencies [c5de33e]
  - @lumenpane/core@0.2.0
