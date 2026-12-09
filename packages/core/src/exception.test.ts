import { describe, expect, it } from 'vitest';
import { toException } from './exception.js';

describe('toException', () => {
  it('keeps name, message and stack of errors, and appends causes', () => {
    const root = new RangeError('db down');
    const err = new Error('checkout failed', { cause: root });
    const parts = toException(err);
    expect(parts.type).toBe('Error');
    expect(parts.message).toBe('checkout failed');
    expect(parts.stacktrace).toMatch(/^Error: checkout failed\n\s+at /);
    expect(parts.stacktrace).toContain('\nCaused by: RangeError: db down\n');
  });

  it('recognises errors from another realm (vm contexts, the Next.js edge sandbox)', () => {
    // What an error from another realm looks like here: Error-tagged, but not an `instanceof Error`.
    const foreignError = (name: string, message: string, cause?: unknown) => ({
      [Symbol.toStringTag]: 'Error',
      name,
      message,
      stack: `${name}: ${message}\n    at handler (edge.js:1:173)`,
      cause,
    });
    const foreign = foreignError(
      'RangeError',
      'edge quota exceeded',
      foreignError('Error', 'root'),
    );
    expect(foreign instanceof Error).toBe(false);
    const parts = toException(foreign);
    expect(parts.type).toBe('RangeError');
    expect(parts.message).toBe('edge quota exceeded');
    expect(parts.stacktrace).toMatch(/^RangeError: edge quota exceeded\n/);
    expect(parts.stacktrace).toContain('Caused by: Error: root');
  });

  it('handles thrown non-errors', () => {
    expect(toException('plain')).toEqual({ type: 'Error', message: 'plain', stacktrace: '' });
    expect(toException({ code: 1 })).toEqual({
      type: 'NonErrorThrown',
      message: '{"code":1}',
      stacktrace: '',
    });
    expect(toException(undefined).message).toBe('undefined');
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(toException(circular).message).toBe('[object Object]');
  });
});
