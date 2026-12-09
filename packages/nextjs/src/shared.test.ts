import { describe, expect, it } from 'vitest';
import { isControlFlow, requestErrorContext } from './shared.js';

const withDigest = (digest: unknown) => Object.assign(new Error('x'), { digest });

describe('isControlFlow', () => {
  it('recognises redirect(), notFound() and the other control-flow digests', () => {
    expect(isControlFlow(withDigest('NEXT_REDIRECT;replace;/login;307;'))).toBe(true);
    expect(isControlFlow(withDigest('NEXT_HTTP_ERROR_FALLBACK;404'))).toBe(true);
    expect(isControlFlow(withDigest('BAILOUT_TO_CLIENT_SIDE_RENDERING'))).toBe(true);
  });

  it('reports everything else', () => {
    expect(isControlFlow(withDigest('2649148591'))).toBe(false);
    expect(isControlFlow(withDigest(42))).toBe(false);
    expect(isControlFlow(new Error('NEXT_REDIRECT'))).toBe(false);
    expect(isControlFlow('NEXT_REDIRECT')).toBe(false);
    expect(isControlFlow(null)).toBe(false);
  });
});

describe('requestErrorContext', () => {
  it('tags the route and digest, drops the query string and leaves headers out', () => {
    const context = requestErrorContext(
      withDigest('2649148591'),
      { path: '/shop/42?token=secret', method: 'POST', headers: { cookie: 'session=abc' } },
      {
        routerKind: 'App Router',
        routePath: '/shop/[id]',
        routeType: 'action',
        renderSource: 'react-server-components',
      },
    );
    expect(context).toEqual({
      tags: {
        mechanism: 'onRequestError',
        'next.router': 'App Router',
        'next.route': '/shop/[id]',
        'next.route_type': 'action',
        'next.render_source': 'react-server-components',
        'http.request.method': 'POST',
        'url.path': '/shop/42',
        'next.digest': '2649148591',
      },
    });
  });
});
