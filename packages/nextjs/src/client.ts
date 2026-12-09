import { init as initBrowser } from '@lumenpane/browser';
import {
  type CaptureContext,
  type Client,
  captureException as captureUnfiltered,
} from '@lumenpane/core';
import {
  digestOf,
  type NextjsOptions,
  type RequestErrorContext,
  type RequestInfo,
} from './shared.js';

export * from '@lumenpane/core';
export type { NextjsOptions, RequestErrorContext, RequestInfo } from './shared.js';

/** The browser build of `init()`: call it in `instrumentation-client.ts`. */
export function init(options: NextjsOptions): Client {
  return initBrowser(options);
}

/**
 * Reports an error from an error boundary (`error.tsx`, `global-error.tsx`) or your own code.
 * Errors that carry a `digest` came from the server, where `onRequestError` already reported them
 * with the full message and stack; the browser only sees a redacted copy, so it is skipped.
 * That also covers `redirect()` and `notFound()`: their errors always carry a digest.
 */
export function captureException(error: unknown, context?: CaptureContext): string | null {
  return digestOf(error) === undefined ? captureUnfiltered(error, context) : null;
}

/** Server-only; present so every build has the same exports. */
export async function captureRequestError(
  _error: unknown,
  _request: RequestInfo,
  _context: RequestErrorContext,
): Promise<void> {}
