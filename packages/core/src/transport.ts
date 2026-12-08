/** What a send attempt came to. */
export type SendResult =
  | { kind: 'sent' }
  /** Worth trying again later (network error, 429, 5xx). */
  | { kind: 'retry'; afterMs: number | null }
  /** Never worth retrying (any other 4xx, e.g. 400, 401, 403, 413, 415): the batch is dropped. */
  | { kind: 'rejected'; status: number };

/** Sends an encoded OTLP request body. Runtime packages provide one; tests use a fake. */
export interface Transport {
  send(body: string, options?: { keepalive?: boolean }): Promise<SendResult>;
}

/** Browsers refuse `keepalive` bodies over 64 KB; stay under it. */
const KEEPALIVE_LIMIT = 60_000;

function retryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

/** OTLP/HTTP JSON over `fetch` (browsers, Node.js 20+, edge runtimes). */
export function createFetchTransport(options: {
  url: string;
  apiKey: string;
  fetch?: typeof fetch;
}): Transport {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  return {
    async send(body, sendOptions) {
      try {
        const res = await doFetch(options.url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${options.apiKey}`,
          },
          body,
          keepalive: Boolean(sendOptions?.keepalive) && body.length < KEEPALIVE_LIMIT,
        });
        if (res.ok) return { kind: 'sent' };
        if (res.status === 429 || res.status >= 500) {
          return { kind: 'retry', afterMs: retryAfterMs(res.headers.get('retry-after')) };
        }
        return { kind: 'rejected', status: res.status };
      } catch {
        return { kind: 'retry', afterMs: null };
      }
    },
  };
}
