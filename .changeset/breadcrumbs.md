---
"@lumenpane/core": minor
"@lumenpane/browser": minor
"@lumenpane/node": minor
---

Breadcrumbs: each error now carries the last 50 console lines, `fetch`/XHR requests, route changes and clicks (browser) or, opt-in with `breadcrumbs: true`, console lines and `fetch` calls (Node), sent as `lumenpane.breadcrumbs`. URLs lose query strings and fragments; clicks record text only for buttons, links and labels, never input values. New options `maxBreadcrumbs`, `beforeBreadcrumb` and `breadcrumbs`, and `addBreadcrumb()` for your own.
