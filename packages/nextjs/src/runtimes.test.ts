import type { CapturedEvent } from '@lumenpane/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as client from './client.js';
import * as edge from './edge.js';
import * as server from './server.js';

const request = { path: '/shop/42', method: 'GET', headers: {} };
const context = { routerKind: 'App Router', routePath: '/shop/[id]', routeType: 'render' };
const redirect = () =>
  Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;push;/;307;' });

/** Captured events, kept out of the network by `beforeSend`. */
function collect(): { events: CapturedEvent[]; beforeSend: (e: CapturedEvent) => null } {
  const events: CapturedEvent[] = [];
  const beforeSend = (e: CapturedEvent): null => {
    events.push(e);
    return null;
  };
  return { events, beforeSend };
}

afterEach(() => {
  vi.unstubAllGlobals();
  server.setCurrentClient(undefined);
});

describe('server build', () => {
  it('reports request errors with their route, never control flow', async () => {
    const { events, beforeSend } = collect();
    server.init({ apiKey: 'pk_test', service: 'web', globalHandlers: false, beforeSend });
    await server.captureRequestError(new Error('boom'), request, context);
    await server.captureRequestError(redirect(), request, context);
    expect(server.captureException(redirect())).toBeNull();
    expect(events.map((e) => [e.message, e.tags['next.route']])).toEqual([['boom', '/shop/[id]']]);
  });
});

describe('edge build', () => {
  it('sends the error before onRequestError resolves', async () => {
    const fetch = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    edge.init({ apiKey: 'pk_test', service: 'web' });
    await edge.captureRequestError(new Error('edge boom'), request, context);
    expect(fetch).toHaveBeenCalledOnce();
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const body = String(init.body);
    expect(body).toContain('edge boom');
    expect(body).toContain('"stringValue":"edge"');

    await edge.captureRequestError(redirect(), request, context);
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe('browser build', () => {
  it('skips server errors (they carry a digest) and reports its own', () => {
    const { events, beforeSend } = collect();
    client.init({ apiKey: 'pk_test', service: 'web', beforeSend });
    const fromServer = Object.assign(
      new Error('An error occurred in the Server Components render.'),
      {
        digest: '2649148591',
      },
    );
    expect(client.captureException(fromServer)).toBeNull();
    client.captureException(new Error('client boom'));
    expect(events.map((e) => e.message)).toEqual(['client boom']);
  });
});
