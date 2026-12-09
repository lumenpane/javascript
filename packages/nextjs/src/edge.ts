import { Client, createFetchTransport, flush, logsUrl, setCurrentClient } from '@lumenpane/core';
import {
  captureException,
  isControlFlow,
  type NextjsOptions,
  type RequestErrorContext,
  type RequestInfo,
  requestErrorContext,
} from './shared.js';

export * from '@lumenpane/core';
export {
  captureException,
  type NextjsOptions,
  type RequestErrorContext,
  type RequestInfo,
} from './shared.js';

/** How long an edge request waits for its error to be sent. */
const FLUSH_TIMEOUT_MS = 2_000;

/** The edge build of `init()`: no process to hook into, so errors come from `onRequestError`. */
export function init(options: NextjsOptions): Client {
  const client = new Client({
    options,
    transport: createFetchTransport({ url: logsUrl(options.endpoint), apiKey: options.apiKey }),
    sdkName: '@lumenpane/nextjs',
    resource: { 'process.runtime.name': 'edge' },
  });
  setCurrentClient(client);
  return client;
}

/**
 * An edge isolate may stop as soon as the response is sent, so the error is sent before
 * returning instead of on the usual one-second batch timer.
 */
export async function captureRequestError(
  error: unknown,
  request: RequestInfo,
  context: RequestErrorContext,
): Promise<void> {
  if (isControlFlow(error)) return;
  if (captureException(error, requestErrorContext(error, request, context))) {
    await flush(FLUSH_TIMEOUT_MS);
  }
}
