export interface ExceptionParts {
  type: string;
  message: string;
  stacktrace: string;
}

const MAX_MESSAGE = 8 * 1024;

/** JSON for display; falls back to String() for cycles and BigInts. */
export function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * An Error, including one from another realm (an iframe, a `vm` context, the Next.js edge sandbox),
 * where `instanceof Error` is false.
 */
function isError(value: unknown): value is Error {
  return value instanceof Error || Object.prototype.toString.call(value) === '[object Error]';
}

/**
 * Normalizes anything that can be thrown. Errors keep their name, message and stack (with the
 * `cause` chain appended); other values become a message with no stack.
 */
export function toException(value: unknown): ExceptionParts {
  if (isError(value)) {
    return {
      type: value.name || 'Error',
      message: value.message.slice(0, MAX_MESSAGE),
      stacktrace: withCauses(value),
    };
  }
  if (typeof value === 'string')
    return { type: 'Error', message: value.slice(0, MAX_MESSAGE), stacktrace: '' };
  const message = value !== null && typeof value === 'object' ? safeJson(value) : String(value);
  return { type: 'NonErrorThrown', message: message.slice(0, MAX_MESSAGE), stacktrace: '' };
}

/** The stack, then each `cause` as `Caused by: …`, as Java and Node's inspector print them. */
function withCauses(error: Error): string {
  let out = error.stack ?? `${error.name}: ${error.message}`;
  let cause: unknown = error.cause;
  for (let depth = 0; isError(cause) && depth < 5; depth++) {
    out += `\nCaused by: ${cause.stack ?? `${cause.name}: ${cause.message}`}`;
    cause = cause.cause;
  }
  return out;
}
