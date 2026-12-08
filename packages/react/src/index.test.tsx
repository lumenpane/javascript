import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Client,
  ErrorBoundary,
  reactErrorHandlers,
  setCurrentClient,
  type Transport,
} from './index.js';

function Boom(): never {
  throw new Error('render failed');
}

function fakeClient() {
  const transport: Transport = { send: vi.fn(async () => ({ kind: 'sent' as const })) };
  const client = new Client({
    options: { apiKey: 'pk_x', service: 'web' },
    transport,
    sdkName: 'test',
  });
  const capture = vi.spyOn(client, 'captureException');
  setCurrentClient(client);
  return { client, capture };
}

afterEach(() => setCurrentClient(undefined));

describe('@lumenpane/react', () => {
  it('ErrorBoundary reports the error with the component stack and renders the fallback', () => {
    const { capture } = fakeClient();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary
        context={{ tags: { area: 'cart' } }}
        fallback={({ eventId }) => <p>Something broke ({eventId ? 'reported' : 'not reported'})</p>}
      >
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Something broke (reported)')).toBeTruthy();
    expect(capture).toHaveBeenCalledTimes(1);
    const [error, context] = capture.mock.calls[0] ?? [];
    expect((error as Error).message).toBe('render failed');
    expect(context?.tags).toEqual({ area: 'cart' });
    expect(String(context?.extra?.componentStack)).toContain('Boom');
  });

  it('a boundary and the root handlers send one event, with the boundary context', async () => {
    const { capture } = fakeClient();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary
        context={{ tags: { area: 'cart' } }}
        fallback={({ eventId }) => <p>id {eventId}</p>}
      >
        <Boom />
      </ErrorBoundary>,
    );
    const [error] = capture.mock.calls[0] ?? [];
    // React's order: the root's onCaughtError runs first, then the boundary.
    reactErrorHandlers().onCaughtError(error, { componentStack: '\n    at Boom' });
    await Promise.resolve();
    expect(capture).toHaveBeenCalledTimes(2);
    expect(capture.mock.calls[0]?.[1]?.tags).toEqual({ area: 'cart' });
    const id = capture.mock.results[0]?.value;
    expect(id).toBeTruthy();
    expect(capture.mock.results[1]?.value).toBe(id);
    expect(screen.getByText(`id ${id}`)).toBeTruthy();
  });
});
