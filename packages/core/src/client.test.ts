import { describe, expect, it, vi } from 'vitest';
import { Client, randomId } from './client.js';
import type { SendResult, Transport } from './transport.js';
import type { ClientOptions } from './types.js';

interface Sent {
  body: {
    resourceLogs: {
      resource: { attributes: { key: string; value: { stringValue: string } }[] };
      scopeLogs: { logRecords: { attributes: { key: string; value: unknown }[] }[] }[];
    }[];
  };
}

function setup(options: Partial<ClientOptions> = {}, results: SendResult[] = []) {
  const sent: Sent[] = [];
  const transport: Transport = {
    send: vi.fn(async (body: string): Promise<SendResult> => {
      sent.push({ body: JSON.parse(body) });
      return results.shift() ?? { kind: 'sent' };
    }),
  };
  const client = new Client({
    options: { apiKey: 'pk_test', service: 'shop', release: '1.2.3', ...options },
    transport,
    sdkName: '@lumenpane/test',
    resource: { 'host.name': 'box' },
  });
  const records = () => sent.flatMap((s) => s.body.resourceLogs[0]?.scopeLogs[0]?.logRecords ?? []);
  const attr = (i: number, key: string) =>
    records()[i]?.attributes.find((a) => a.key === key)?.value;
  return { client, transport, sent, records, attr };
}

describe('Client', () => {
  it('sends an exception with resource, scope data and context', async () => {
    const { client, sent, attr } = setup();
    client.scope.setUser({ id: 'u1', email: 'a@b.c' });
    client.scope.setTag('tenant', 'acme');
    const id = client.captureException(new TypeError('boom'), {
      tags: { route: '/cart' },
      extra: { cart: { items: 2 } },
      fingerprint: ['cart', 'boom'],
    });
    expect(id).toBeTruthy();
    expect(await client.flush()).toBe(true);

    const resource = Object.fromEntries(
      (sent[0]?.body.resourceLogs[0]?.resource.attributes ?? []).map((a) => [
        a.key,
        a.value.stringValue,
      ]),
    );
    expect(resource).toMatchObject({
      'service.name': 'shop',
      'service.version': '1.2.3',
      'deployment.environment.name': 'production',
      'telemetry.sdk.name': '@lumenpane/test',
      'host.name': 'box',
    });
    expect(attr(0, 'exception.type')).toEqual({ stringValue: 'TypeError' });
    expect(attr(0, 'exception.message')).toEqual({ stringValue: 'boom' });
    expect((attr(0, 'exception.stacktrace') as { stringValue: string }).stringValue).toContain(
      'client.test',
    );
    expect(attr(0, 'user.id')).toEqual({ stringValue: 'u1' });
    expect(attr(0, 'tenant')).toEqual({ stringValue: 'acme' });
    expect(attr(0, 'route')).toEqual({ stringValue: '/cart' });
    expect(attr(0, 'lumenpane.extra.cart')).toEqual({ stringValue: '{"items":2}' });
    expect(attr(0, 'lumenpane.fingerprint')).toEqual({
      arrayValue: { values: [{ stringValue: 'cart' }, { stringValue: 'boom' }] },
    });
    expect(attr(0, 'lumenpane.event_id')).toEqual({ stringValue: id });
  });

  it('batches events into one request and reports the same Error object once', async () => {
    const { client, transport, records } = setup();
    const err = new Error('same');
    const id = client.captureException(err);
    expect(client.captureException(err)).toBe(id);
    client.captureException('a string');
    client.captureException({ code: 42 });
    await client.flush();
    expect(transport.send).toHaveBeenCalledTimes(1);
    expect(records()).toHaveLength(3);
  });

  it('is a no-op when disabled or without a key', async () => {
    const off = setup({ enabled: false });
    expect(off.client.captureException(new Error('x'))).toBeNull();
    const noKey = setup({ apiKey: '' });
    expect(noKey.client.captureException(new Error('x'))).toBeNull();
    await off.client.flush();
    expect(off.transport.send).not.toHaveBeenCalled();
  });

  it('remembers the last event queued, not one beforeSend dropped', () => {
    const { client } = setup({ beforeSend: (e) => (e.message === 'drop' ? null : e) });
    expect(client.lastEventId).toBeUndefined();
    const id = client.captureException(new Error('kept'));
    client.captureException(new Error('drop'));
    expect(client.lastEventId).toBe(id);
  });

  it('lets beforeSend change or drop events', async () => {
    const { client, records, attr } = setup({
      beforeSend: (e) => (e.message.includes('drop') ? null : { ...e, message: 'scrubbed' }),
    });
    client.captureException(new Error('drop me'));
    client.captureException(new Error('secret token abc'));
    await client.flush();
    expect(records()).toHaveLength(1);
    expect(attr(0, 'exception.message')).toEqual({ stringValue: 'scrubbed' });
  });

  it('keeps events on 429/5xx and sends them on the next flush; drops them on 4xx', async () => {
    const { client, transport, records } = setup({}, [
      { kind: 'retry', afterMs: 0 },
      { kind: 'sent' },
    ]);
    client.captureException(new Error('one'));
    expect(await client.flush()).toBe(false);
    expect(await client.flush()).toBe(true);
    expect(transport.send).toHaveBeenCalledTimes(2);
    expect(records()).toHaveLength(2); // the same event, sent twice: the first attempt failed

    const rejected = setup({}, [{ kind: 'rejected', status: 401 }]);
    rejected.client.captureException(new Error('two'));
    expect(await rejected.client.flush()).toBe(true);
    expect(await rejected.client.flush()).toBe(true);
    expect(rejected.transport.send).toHaveBeenCalledTimes(1);
  });

  it('samples events', async () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.7);
    const { client } = setup({ sampleRate: 0.5 });
    expect(client.captureException(new Error('x'))).toBeNull();
    random.mockReturnValue(0.2);
    expect(client.captureException(new Error('y'))).not.toBeNull();
    random.mockRestore();
  });

  it('sends on its own after a short delay', async () => {
    vi.useFakeTimers();
    const { client, transport } = setup();
    client.captureException(new Error('later'));
    expect(transport.send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_100);
    expect(transport.send).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('never throws into the app', () => {
    const { client } = setup({
      beforeSend: () => {
        throw new Error('bad hook');
      },
    });
    const hostile = new Error('x');
    Object.defineProperty(hostile, 'stack', {
      get() {
        throw new Error('stack getter');
      },
    });
    expect(client.captureException(hostile)).toBeNull();
    expect(client.captureException(new Error('fine'))).not.toBeNull();
  });

  it('flush waits for a batch already in flight and leaves nothing stranded', async () => {
    let release: (r: SendResult) => void = () => undefined;
    const { client, transport } = setup();
    vi.mocked(transport.send).mockImplementationOnce(
      () => new Promise<SendResult>((resolve) => (release = resolve)),
    );
    vi.useFakeTimers();
    client.captureException(new Error('first'));
    await vi.advanceTimersByTimeAsync(1_100); // the timer starts sending 'first'
    client.captureException(new Error('second'));
    vi.useRealTimers();
    const flushed = client.flush();
    release({ kind: 'sent' });
    expect(await flushed).toBe(true);
    expect(transport.send).toHaveBeenCalledTimes(2);
  });

  it('drops the queue after repeated failures', async () => {
    const { client, transport } = setup({}, Array(10).fill({ kind: 'retry', afterMs: 0 }));
    client.captureException(new Error('lost'));
    for (let i = 0; i < 10; i++) await client.flush();
    expect(transport.send).toHaveBeenCalledTimes(10);
    expect(await client.flush()).toBe(true);
    expect(transport.send).toHaveBeenCalledTimes(10);
  });

  it('makes v4 UUIDs without crypto.randomUUID', () => {
    const original = globalThis.crypto.randomUUID;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      value: undefined,
      configurable: true,
    });
    try {
      expect(randomId()).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    } finally {
      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: original,
        configurable: true,
      });
    }
  });
});
