import { afterEach, describe, expect, it, vi } from 'vitest';
import { getClient, init, setCurrentClient } from './index.js';

interface Body {
  resourceLogs: {
    resource: { attributes: { key: string; value: { stringValue: string } }[] };
    scopeLogs: {
      logRecords: {
        severityText: string;
        attributes: { key: string; value: { stringValue?: string } }[];
      }[];
    }[];
  }[];
}

function stubFetch() {
  const calls: { url: string; init: RequestInit; body: Body }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) });
    return new Response(null, { status: 200 });
  });
  vi.stubGlobal('fetch', fetch);
  return calls;
}

const attr = (body: Body | undefined, key: string) =>
  body?.resourceLogs[0]?.scopeLogs[0]?.logRecords[0]?.attributes.find((a) => a.key === key)?.value
    .stringValue;

afterEach(() => {
  setCurrentClient(undefined);
  vi.unstubAllGlobals();
});

describe('@lumenpane/browser', () => {
  it('reports uncaught errors and unhandled rejections to the ingest', async () => {
    const calls = stubFetch();
    const client = init({
      apiKey: 'pk_x',
      service: 'web',
      endpoint: 'https://ingest.example.test/',
    });
    expect(getClient()).toBe(client);

    window.dispatchEvent(
      new ErrorEvent('error', { error: new TypeError('boom'), message: 'boom' }),
    );
    const rejection = new Event('unhandledrejection') as Event & { reason: unknown };
    rejection.reason = new Error('nope');
    window.dispatchEvent(rejection);
    // A failed resource load fires `error` with neither: not an exception.
    window.dispatchEvent(new ErrorEvent('error'));
    await client.flush();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://ingest.example.test/v1/logs');
    expect(new Headers(calls[0]?.init.headers).get('authorization')).toBe('Bearer pk_x');
    const records = calls[0]?.body.resourceLogs[0]?.scopeLogs[0]?.logRecords ?? [];
    expect(records.map((r) => r.severityText)).toEqual(['FATAL', 'ERROR']);
    expect(attr(calls[0]?.body, 'exception.type')).toBe('TypeError');
    expect(attr(calls[0]?.body, 'mechanism')).toBe('onerror');
    const resource = calls[0]?.body.resourceLogs[0]?.resource.attributes ?? [];
    expect(resource.find((a) => a.key === 'telemetry.sdk.name')?.value.stringValue).toBe(
      '@lumenpane/browser',
    );
  });

  it('sends with keepalive when the page is hidden', async () => {
    const calls = stubFetch();
    const client = init({ apiKey: 'pk_x', service: 'web', globalHandlers: false });
    client.captureException(new Error('before unload'));
    window.dispatchEvent(new Event('pagehide'));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toBe('https://ingest.lumenpane.com/v1/logs');
    expect(calls[0]?.init.keepalive).toBe(true);
  });

  it('a second init replaces the client instead of stacking handlers', async () => {
    const calls = stubFetch();
    init({ apiKey: 'pk_old', service: 'web' });
    const client = init({ apiKey: 'pk_new', service: 'web' });
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('once'), message: 'once' }));
    await client.flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body.resourceLogs[0]?.scopeLogs[0]?.logRecords).toHaveLength(1);
    expect(new Headers(calls[0]?.init.headers).get('authorization')).toBe('Bearer pk_new');
  });
});
