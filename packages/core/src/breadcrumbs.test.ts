import { afterEach, describe, expect, it, vi } from 'vitest';
import { instrumentConsole, instrumentFetch, safeUrl } from './breadcrumbs.js';
import { Client } from './client.js';
import { setCurrentClient } from './hub.js';
import type { Transport } from './transport.js';
import type { Breadcrumb, ClientOptions } from './types.js';

function setup(options: Partial<ClientOptions> = {}) {
  const bodies: string[] = [];
  const transport: Transport = {
    send: vi.fn(async (body: string) => {
      bodies.push(body);
      return { kind: 'sent' as const };
    }),
  };
  const client = new Client({
    options: { apiKey: 'pk_test', service: 'shop', endpoint: 'https://ingest.test', ...options },
    transport,
    sdkName: '@lumenpane/test',
  });
  setCurrentClient(client);
  /** The breadcrumbs sent with the n-th event. */
  const crumbsOf = (n: number): Breadcrumb[] | undefined => {
    const records = bodies.flatMap(
      (b) =>
        JSON.parse(b).resourceLogs[0].scopeLogs[0].logRecords as {
          attributes: { key: string; value: { stringValue: string } }[];
        }[],
    );
    const attr = records[n]?.attributes.find((a) => a.key === 'lumenpane.breadcrumbs');
    return attr ? JSON.parse(attr.value.stringValue) : undefined;
  };
  return { client, crumbsOf };
}

afterEach(() => setCurrentClient(undefined));

describe('breadcrumbs', () => {
  it('sends the newest ones with each event, oldest first, and clips long values', async () => {
    const { client, crumbsOf } = setup({ maxBreadcrumbs: 3 });
    for (const n of [1, 2, 3, 4])
      client.addBreadcrumb({ category: 'step', message: `step ${n}`, t: n });
    client.addBreadcrumb({
      category: 'big',
      message: 'x'.repeat(2_000),
      data: { k: 'y'.repeat(500) },
    });
    client.captureException(new Error('boom'));
    await client.flush();
    const crumbs = crumbsOf(0) as Breadcrumb[];
    expect(crumbs.map((c) => c.message.slice(0, 6))).toEqual(['step 3', 'step 4', 'xxxxxx']);
    expect(crumbs[2]?.message.length).toBe(500);
    expect(crumbs[2]?.data?.k?.length).toBe(200);
  });

  it('lets beforeBreadcrumb change or drop them; 0 turns them off', async () => {
    const { client, crumbsOf } = setup({
      beforeBreadcrumb: (b) =>
        b.category === 'secret' ? null : { ...b, message: b.message.toUpperCase() },
    });
    client.addBreadcrumb({ category: 'secret', message: 'token' });
    client.addBreadcrumb({ category: 'ui', message: 'clicked' });
    client.captureException(new Error('a'));
    await client.flush();
    expect(crumbsOf(0)?.map((c) => c.message)).toEqual(['CLICKED']);

    const off = setup({ maxBreadcrumbs: 0 });
    off.client.addBreadcrumb({ category: 'ui', message: 'clicked' });
    off.client.captureException(new Error('b'));
    await off.client.flush();
    expect(off.crumbsOf(0)).toBeUndefined();
  });

  it('keeps the JSON under the ingest limit by dropping the oldest', async () => {
    const { client, crumbsOf } = setup({ maxBreadcrumbs: 100 });
    for (let n = 0; n < 100; n++)
      client.addBreadcrumb({ category: 'c', message: `${n} ${'z'.repeat(480)}` });
    client.captureException(new Error('boom'));
    await client.flush();
    const crumbs = crumbsOf(0) as Breadcrumb[];
    expect(JSON.stringify(crumbs).length).toBeLessThanOrEqual(30 * 1024);
    expect(crumbs.at(-1)?.message.startsWith('99 ')).toBe(true);
  });

  it('strips query strings and fragments from URLs', () => {
    expect(safeUrl('https://a.test/reset?token=abc#x')).toBe('https://a.test/reset');
    expect(safeUrl('/api/cart#top')).toBe('/api/cart');
  });

  it('records console lines and fetch calls, but not its own', async () => {
    const realFetch = globalThis.fetch;
    const realLog = console.log;
    const realWarn = console.warn;
    console.log = () => {};
    console.warn = () => {};
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('/fail')
        ? Promise.reject(new TypeError('network down'))
        : new Response(null, { status: String(input).includes('/missing') ? 404 : 200 }),
    ) as typeof fetch;
    try {
      instrumentConsole();
      instrumentFetch();
      const { client } = setup();
      console.log('cart loaded', { items: 2 });
      console.warn('[lumenpane] internal');
      await fetch('https://api.test/cart?session=s3cret', { method: 'post' });
      await fetch('https://api.test/missing');
      await expect(fetch('https://api.test/fail')).rejects.toThrow('network down');
      await fetch('https://ingest.test/v1/logs');
      const crumbs = client.scope.merge(undefined).breadcrumbs;
      expect(crumbs.map(({ category, level, message }) => ({ category, level, message }))).toEqual([
        { category: 'console', level: 'info', message: 'cart loaded {"items":2}' },
        { category: 'fetch', level: 'info', message: 'POST https://api.test/cart 200' },
        { category: 'fetch', level: 'warning', message: 'GET https://api.test/missing 404' },
        { category: 'fetch', level: 'error', message: 'GET https://api.test/fail failed' },
      ]);
    } finally {
      globalThis.fetch = realFetch;
      console.log = realLog;
      console.warn = realWarn;
    }
  });
});
