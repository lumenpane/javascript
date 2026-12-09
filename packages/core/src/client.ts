import { toException } from './exception.js';
import { toLogsRequest } from './otlp.js';
import { Scope } from './scope.js';
import type { Transport } from './transport.js';
import type {
  Breadcrumb,
  BreadcrumbInput,
  CaptureContext,
  CapturedEvent,
  ClientOptions,
} from './types.js';
import { SDK_VERSION } from './version.js';

export const DEFAULT_ENDPOINT = 'https://ingest.lumenpane.com';

/** The OTLP logs URL for an ingest origin (`https://ingest.lumenpane.com` → `…/v1/logs`). */
export const logsUrl = (endpoint: string = DEFAULT_ENDPOINT): string =>
  `${endpoint.replace(/\/+$/, '')}/v1/logs`;

/** Events per request; the ingest takes up to 1,000, but small batches fail small. */
const MAX_BATCH = 50;
/** Events waiting to be sent; the oldest are dropped beyond this. */
const MAX_QUEUE = 200;
const FLUSH_DELAY_MS = 1_000;
const MAX_BACKOFF_MS = 60_000;
/** Failed sends in a row before the queue is dropped (backoff 1 s → 60 s: about 5 minutes). */
const MAX_FAILURES = 10;
const DEFAULT_BREADCRUMBS = 50;
const MAX_CRUMB_MESSAGE = 500;
const MAX_CRUMB_VALUE = 200;

const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export interface ClientSetup {
  options: ClientOptions;
  transport: Transport;
  /** Runtime-specific resource attributes (`process.runtime.name`, `host.name`, …). */
  resource?: Record<string, string>;
  /** `@lumenpane/browser`, `@lumenpane/node`, …: reported as the OTLP instrumentation scope. */
  sdkName: string;
}

/**
 * A v4 UUID. `crypto.randomUUID` needs a secure context (https or localhost); plain-http pages
 * still have `getRandomValues`. The server only keeps client ids that are UUIDs.
 */
export function randomId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Captures errors, batches them and sends them to the Lumenpane ingest as OTLP logs. Sending never
 * throws into the app: failures are retried with backoff, then dropped.
 */
export class Client {
  readonly scope = new Scope();
  private readonly options: ClientOptions;
  private readonly transport: Transport;
  private readonly resource: Record<string, string>;
  private readonly sdkName: string;
  /** Errors already reported, with their event id: one error object is one event. */
  private readonly seen = new WeakMap<object, string>();
  private queue: CapturedEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending: Promise<void> | undefined;
  private backoffMs = 0;
  private failures = 0;
  private pausedUntil = 0;
  private lastId: string | undefined;

  constructor(setup: ClientSetup) {
    this.options = setup.options;
    this.transport = setup.transport;
    this.sdkName = setup.sdkName;
    this.resource = {
      'service.name': setup.options.service,
      'deployment.environment.name': setup.options.environment || 'production',
      ...(setup.options.release ? { 'service.version': setup.options.release } : {}),
      'telemetry.sdk.name': setup.sdkName,
      'telemetry.sdk.language': 'javascript',
      'telemetry.sdk.version': SDK_VERSION,
      ...setup.resource,
    };
  }

  get enabled(): boolean {
    return this.options.enabled !== false && Boolean(this.options.apiKey);
  }

  /**
   * Records an error (or any thrown value). Returns the event id, or null if it was not sent. The
   * same Error object reaching two handlers (a boundary and a global handler) is one event: the
   * second call returns the first call's id and sends nothing.
   */
  captureException(error: unknown, context?: CaptureContext): string | null {
    if (!this.enabled) return null;
    try {
      return this.capture(error, context);
    } catch (err) {
      // Reporting must never break the app (a throwing `stack` getter, a bad beforeSend result…).
      this.log('could not capture an error', err);
      return null;
    }
  }

  private capture(error: unknown, context: CaptureContext | undefined): string | null {
    const isObject = error !== null && typeof error === 'object';
    if (isObject) {
      const earlier = this.seen.get(error);
      if (earlier) return earlier;
    }
    if (this.options.sampleRate !== undefined && Math.random() >= this.options.sampleRate)
      return null;

    const parts = toException(error);
    const merged = this.scope.merge(context);
    let event: CapturedEvent | null = {
      eventId: randomId(),
      timestamp: Date.now(),
      level: context?.level ?? 'error',
      ...parts,
      ...merged,
      fingerprint: context?.fingerprint,
    };
    if (this.options.beforeSend) {
      try {
        event = this.options.beforeSend(event);
      } catch (err) {
        this.log('beforeSend threw; sending the event unchanged', err);
      }
    }
    if (!event) return null;
    if (isObject) this.seen.set(error, event.eventId);
    this.lastId = event.eventId;

    this.queue.push(event);
    if (this.queue.length > MAX_QUEUE) {
      this.queue.splice(0, this.queue.length - MAX_QUEUE);
      this.log(`queue full: dropped the oldest events`);
    }
    this.schedule();
    return event.eventId;
  }

  /**
   * Records something that happened, sent with the next errors. Integrations add console lines,
   * requests, navigations and clicks; call it for your own milestones (`checkout started`).
   */
  addBreadcrumb(breadcrumb: BreadcrumbInput): void {
    const max = this.options.maxBreadcrumbs ?? DEFAULT_BREADCRUMBS;
    if (!this.enabled || max <= 0) return;
    try {
      let crumb: Breadcrumb | null = {
        t: breadcrumb.t ?? Date.now(),
        category: clip(String(breadcrumb.category), 64),
        message: clip(String(breadcrumb.message), MAX_CRUMB_MESSAGE),
        ...(breadcrumb.level ? { level: breadcrumb.level } : {}),
        ...(breadcrumb.data
          ? {
              data: Object.fromEntries(
                Object.entries(breadcrumb.data)
                  .slice(0, 10)
                  .map(([k, v]) => [clip(k, 64), clip(String(v), MAX_CRUMB_VALUE)]),
              ),
            }
          : {}),
      };
      if (this.options.beforeBreadcrumb) crumb = this.options.beforeBreadcrumb(crumb);
      if (crumb) this.scope.addBreadcrumb(crumb, max);
    } catch (err) {
      this.log('could not record a breadcrumb', err);
    }
  }

  /** The ingest URL this client sends to: integrations must not record their own sends. */
  get ingestUrl(): string {
    return logsUrl(this.options.endpoint);
  }

  /** The id of the last event queued for sending, e.g. to quote in a support request. */
  get lastEventId(): string | undefined {
    return this.lastId;
  }

  /** Records a message as an error without a stack, e.g. an unexpected state. */
  captureMessage(message: string, context?: CaptureContext): string | null {
    return this.captureException(message, { level: 'info', ...context });
  }

  /**
   * Sends everything queued. Resolves true when the queue is empty, false on timeout. Call before
   * a process exits or a page unloads (`keepalive` lets the request outlive the page).
   */
  async flush(timeoutMs = 2_000, options?: { keepalive?: boolean }): Promise<boolean> {
    this.clearTimer();
    const drain = async () => {
      // A batch already in flight was taken off the queue: wait for it before measuring progress.
      if (this.sending) await this.sending;
      while (this.queue.length > 0) {
        const before = this.queue.length;
        await this.sendBatch(options);
        if (this.queue.length >= before) return; // could not send; keep for later
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs);
    });
    const result = await Promise.race([drain().then(() => 'done' as const), timeout]);
    clearTimeout(timer);
    // Whatever couldn't go now (backoff, timeout) goes on the normal schedule.
    if (this.queue.length > 0) this.schedule();
    return result === 'done' && this.queue.length === 0;
  }

  private schedule(delayMs = FLUSH_DELAY_MS): void {
    if (this.timer) return;
    const wait = Math.max(delayMs, this.pausedUntil - Date.now());
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.sendBatch().then(() => {
        if (this.queue.length > 0) this.schedule(this.backoffMs || FLUSH_DELAY_MS);
      });
    }, wait);
    // In Node, a pending flush must not keep the process alive.
    (this.timer as { unref?: () => void }).unref?.();
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Sends one batch; one send at a time. */
  private sendBatch(options?: { keepalive?: boolean }): Promise<void> {
    if (this.sending) return this.sending;
    if (this.queue.length === 0 || Date.now() < this.pausedUntil) return Promise.resolve();
    const batch = this.queue.splice(0, MAX_BATCH);
    const body = JSON.stringify(
      toLogsRequest(this.resource, { name: this.sdkName, version: SDK_VERSION }, batch),
    );
    this.sending = this.transport
      .send(body, options)
      .then((result) => {
        if (result.kind === 'sent') {
          this.backoffMs = 0;
          this.failures = 0;
          return;
        }
        if (result.kind === 'rejected') {
          this.log(`ingest rejected ${batch.length} events (HTTP ${result.status}); dropped`);
          return;
        }
        if (++this.failures >= MAX_FAILURES) {
          this.log(`ingest unreachable; dropped ${batch.length + this.queue.length} events`);
          this.queue = [];
          this.failures = 0;
          this.backoffMs = 0;
          return;
        }
        this.queue.unshift(...batch);
        this.backoffMs = Math.min(MAX_BACKOFF_MS, this.backoffMs ? this.backoffMs * 2 : 1_000);
        this.pausedUntil = Date.now() + (result.afterMs ?? this.backoffMs);
        this.log(`send failed; retrying in ${this.pausedUntil - Date.now()} ms`);
      })
      .finally(() => {
        this.sending = undefined;
      });
    return this.sending;
  }

  private log(message: string, err?: unknown): void {
    if (this.options.debug) console.warn(`[lumenpane] ${message}`, ...(err ? [err] : []));
  }
}
