---
"@lumenpane/nextjs": minor
"@lumenpane/core": minor
---

New package: `@lumenpane/nextjs` reports errors from the browser, Node.js and edge runtimes of a Next.js app with one config (`instrumentation.ts`, `instrumentation-client.ts`, `onRequestError`). Core adds `lastEventId()` and recognises errors thrown in another realm (the Next.js edge sandbox, `vm` contexts, iframes), which used to arrive as `NonErrorThrown`.
