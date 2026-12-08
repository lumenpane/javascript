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
