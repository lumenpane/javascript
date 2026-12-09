import type { Client } from './client.js';
import type { BreadcrumbInput, CaptureContext, User } from './types.js';

/**
 * The client `init()` created. One per runtime: the top-level functions below use it, so app code
 * can `import { captureException } from '@lumenpane/…'` anywhere without passing a client around.
 */
// Kept on globalThis, not in a module variable: if both the ESM and the CJS build of this package
// load (common in compiled Nest apps), they still share one client.
const KEY = Symbol.for('lumenpane.client');
const holder = globalThis as { [KEY]?: Client };

export function setCurrentClient(client: Client | undefined): void {
  holder[KEY] = client;
}

export function getClient(): Client | undefined {
  return holder[KEY];
}

/** Reports an error. A no-op before `init()`. Returns the event id, or null if nothing was sent. */
export function captureException(error: unknown, context?: CaptureContext): string | null {
  return getClient()?.captureException(error, context) ?? null;
}

export function captureMessage(message: string, context?: CaptureContext): string | null {
  return getClient()?.captureMessage(message, context) ?? null;
}

/** The id of the last event sent from this runtime, e.g. to quote in a support request. */
export function lastEventId(): string | undefined {
  return getClient()?.lastEventId;
}

/** The signed-in user, attached to later events; null clears it. */
export function setUser(user: User | null): void {
  getClient()?.scope.setUser(user);
}

export function setTag(key: string, value: string): void {
  getClient()?.scope.setTag(key, value);
}

export function setTags(tags: Record<string, string>): void {
  getClient()?.scope.setTags(tags);
}

export function setExtra(key: string, value: unknown): void {
  getClient()?.scope.setExtra(key, value);
}

/** Records a breadcrumb for later events, e.g. `addBreadcrumb({ category: 'cart', message: 'checkout started' })`. */
export function addBreadcrumb(breadcrumb: BreadcrumbInput): void {
  getClient()?.addBreadcrumb(breadcrumb);
}

/** Sends queued events; resolves true when everything went out within `timeoutMs`. */
export function flush(timeoutMs?: number): Promise<boolean> {
  return getClient()?.flush(timeoutMs) ?? Promise.resolve(true);
}
