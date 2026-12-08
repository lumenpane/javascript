import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureException, flush, init, setCurrentClient } from './index.js';

afterEach(() => {
  setCurrentClient(undefined);
  vi.unstubAllGlobals();
});

describe('@lumenpane/node', () => {
  it('sends with Node resource attributes', async () => {
    const bodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(String(init.body));
        return new Response(null, { status: 200 });
      }),
    );
    init({ apiKey: 'pk_x', service: 'api', release: 'abc123', globalHandlers: false });
    captureException(new Error('db down'));
    expect(await flush()).toBe(true);

    const body = JSON.parse(bodies[0] ?? '{}');
    const resource = Object.fromEntries(
      body.resourceLogs[0].resource.attributes.map(
        (a: { key: string; value: { stringValue: string } }) => [a.key, a.value.stringValue],
      ),
    );
    expect(resource).toMatchObject({
      'service.name': 'api',
      'service.version': 'abc123',
      'process.runtime.name': 'nodejs',
      'telemetry.sdk.name': '@lumenpane/node',
    });
    expect(resource['host.name']).toBeTruthy();
  });

  it('installs process handlers only when enabled', () => {
    const before = process.listenerCount('unhandledRejection');
    init({ apiKey: 'pk_x', service: 'api', enabled: false });
    expect(process.listenerCount('unhandledRejection')).toBe(before);
  });
});
