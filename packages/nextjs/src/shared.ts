import {
  type CaptureContext,
  type ClientOptions,
  captureException as captureUnfiltered,
} from '@lumenpane/core';

/** One config for every runtime: pass the same object in both instrumentation files. */
export interface NextjsOptions extends ClientOptions {
  /** Report uncaught errors and unhandled rejections (browser and Node.js). Defaults to true. */
  globalHandlers?: boolean;
}

/** The request Next.js passes to `onRequestError` in `instrumentation.ts`. */
export interface RequestInfo {
  path: string;
  method: string;
  headers: Record<string, string | string[] | undefined>;
}

/** Where the error happened, as Next.js passes it to `onRequestError`. */
export interface RequestErrorContext {
  routerKind: string;
  routePath: string;
  routeType: string;
  renderSource?: string;
  revalidateReason?: string;
  renderType?: string;
}

/**
 * Errors Next.js throws on purpose to steer rendering (`redirect()`, `notFound()`, `forbidden()`,
 * dynamic bailouts): not bugs, never reported. Recognised by their digest.
 */
const CONTROL_FLOW = [
  'NEXT_REDIRECT',
  'NEXT_NOT_FOUND',
  'NEXT_HTTP_ERROR_FALLBACK',
  'BAILOUT_TO_CLIENT_SIDE_RENDERING',
  'DYNAMIC_SERVER_USAGE',
  'NEXT_PRERENDER_INTERRUPTED',
  'HANGING_PROMISE_REJECTION',
];

export function digestOf(error: unknown): string | undefined {
  if (error === null || typeof error !== 'object') return undefined;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === 'string' ? digest : undefined;
}

export function isControlFlow(error: unknown): boolean {
  const digest = digestOf(error);
  return digest !== undefined && CONTROL_FLOW.some((prefix) => digest.startsWith(prefix));
}

/**
 * Route context for a server error. Headers are left out: they carry cookies and tokens. The
 * digest is the id Next.js shows in the browser, so a user's report can be matched to the event.
 */
export function requestErrorContext(
  error: unknown,
  request: RequestInfo,
  context: RequestErrorContext,
): CaptureContext {
  const digest = digestOf(error);
  return {
    tags: {
      mechanism: 'onRequestError',
      'next.router': context.routerKind,
      'next.route': context.routePath,
      'next.route_type': context.routeType,
      ...(context.renderSource ? { 'next.render_source': context.renderSource } : {}),
      'http.request.method': request.method,
      'url.path': request.path.split('?')[0] ?? request.path,
      ...(digest ? { 'next.digest': digest } : {}),
    },
  };
}

/** Reports an error, except Next.js control flow (`redirect()`, `notFound()`, …). */
export function captureException(error: unknown, context?: CaptureContext): string | null {
  return isControlFlow(error) ? null : captureUnfiltered(error, context);
}
