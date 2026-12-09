import { safeJson } from './exception.js';
import { getClient } from './hub.js';
import type { Breadcrumb } from './types.js';

/** Which automatic breadcrumbs an SDK records. Each defaults to on. */
export interface BreadcrumbIntegrations {
  console?: boolean;
  fetch?: boolean;
  /** Browser only. */
  xhr?: boolean;
  /** Browser only: history changes. */
  navigation?: boolean;
  /** Browser only. */
  clicks?: boolean;
}

/** A URL without its query string and fragment: they often carry tokens. Works on relative URLs. */
export function safeUrl(url: string): string {
  return url.replace(/[?#].*$/s, '');
}

const add = (crumb: Omit<Breadcrumb, 't'>): void => getClient()?.addBreadcrumb(crumb);

/** True for the current client's own sends, which must not become breadcrumbs. */
export const isIngestUrl = (url: string): boolean => {
  const ingest = getClient()?.ingestUrl;
  return Boolean(ingest && url.startsWith(ingest));
};

const LEVEL: Record<string, Breadcrumb['level']> = {
  error: 'error',
  warn: 'warning',
  info: 'info',
  log: 'info',
  debug: 'debug',
};

/** Console lines become breadcrumbs. The SDK's own `[lumenpane]` debug lines do not. */
export function instrumentConsole(): void {
  const target = globalThis.console as unknown as Record<string, (...args: unknown[]) => void>;
  if (!target || (target as { __lumenpane?: boolean }).__lumenpane) return;
  (target as { __lumenpane?: boolean }).__lumenpane = true;
  for (const method of Object.keys(LEVEL)) {
    const original = target[method];
    if (typeof original !== 'function') continue;
    target[method] = function (this: unknown, ...args: unknown[]) {
      const first = args[0];
      if (!(typeof first === 'string' && first.startsWith('[lumenpane]'))) {
        try {
          add({
            category: 'console',
            level: LEVEL[method],
            message: args
              .map((a) =>
                typeof a === 'string'
                  ? a
                  : a instanceof Error
                    ? `${a.name}: ${a.message}`
                    : safeJson(a),
              )
              .join(' '),
          });
        } catch {
          // never break logging
        }
      }
      return original.apply(this, args);
    };
  }
}

const requestUrl = (input: unknown): string =>
  typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : String((input as { url?: string })?.url ?? '');

/** A request's breadcrumb level: 0 (network failure) and 5xx are errors, 4xx warnings. */
export const httpLevel = (status: number): Breadcrumb['level'] =>
  status === 0 || status >= 500 ? 'error' : status >= 400 ? 'warning' : 'info';

/** `fetch` calls become breadcrumbs: method, URL without query, status. Sends to the ingest do not. */
export function instrumentFetch(): void {
  const g = globalThis as { fetch?: typeof fetch & { __lumenpane?: boolean } };
  const original = g.fetch;
  if (typeof original !== 'function' || original.__lumenpane) return;
  const wrapped = function (this: unknown, input: Parameters<typeof fetch>[0], init?: RequestInit) {
    const url = requestUrl(input);
    if (isIngestUrl(url)) return original.call(this, input, init);
    const method = (
      init?.method ??
      (input as { method?: string } | undefined)?.method ??
      'GET'
    ).toUpperCase();
    const started = Date.now();
    const message = `${method} ${safeUrl(url)}`;
    return original.call(this, input, init).then(
      (res: Response) => {
        add({
          category: 'fetch',
          level: httpLevel(res.status),
          message: `${message} ${res.status}`,
          data: { status: String(res.status), duration_ms: String(Date.now() - started) },
        });
        return res;
      },
      (err: unknown) => {
        add({
          category: 'fetch',
          level: 'error',
          message: `${message} failed`,
          data: { error: err instanceof Error ? err.message : String(err) },
        });
        throw err;
      },
    );
  } as typeof fetch & { __lumenpane?: boolean };
  wrapped.__lumenpane = true;
  g.fetch = wrapped;
}
