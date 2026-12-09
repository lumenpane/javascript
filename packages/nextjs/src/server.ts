import type { Client } from '@lumenpane/core';
import { init as initNode } from '@lumenpane/node';
import {
  captureException,
  isControlFlow,
  type NextjsOptions,
  type RequestErrorContext,
  type RequestInfo,
  requestErrorContext,
} from './shared.js';

// Every build exports the same names, so one set of types fits all three.
export * from '@lumenpane/core';
export {
  captureException,
  type NextjsOptions,
  type RequestErrorContext,
  type RequestInfo,
} from './shared.js';

/**
 * Starts the SDK. Call it in `register()` in `instrumentation.ts` and in
 * `instrumentation-client.ts`, with the same options: this package resolves to the right build for
 * the browser, Node.js and edge runtimes.
 */
export function init(options: NextjsOptions): Client {
  // Next.js keeps serving after an uncaught exception (it has its own listener): so do we.
  return initNode({ ...options, exitOnUncaught: false });
}

/**
 * `export const onRequestError = captureRequestError` in `instrumentation.ts`: errors in server
 * components, route handlers, server actions and middleware, with their route.
 */
export async function captureRequestError(
  error: unknown,
  request: RequestInfo,
  context: RequestErrorContext,
): Promise<void> {
  if (isControlFlow(error)) return;
  captureException(error, requestErrorContext(error, request, context));
}
