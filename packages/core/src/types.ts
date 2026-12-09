/** How bad it was. Maps to OTLP severity numbers on the wire. */
export type Level = 'fatal' | 'error' | 'warning' | 'info';

export interface User {
  id?: string;
  email?: string;
  username?: string;
}

/**
 * Something that happened before an error: a console line, a request, a navigation, a click.
 * Sent with each event as `lumenpane.breadcrumbs` (CONTRACT.md).
 */
export interface Breadcrumb {
  /** Unix milliseconds. */
  t: number;
  /** `console`, `fetch`, `xhr`, `navigation`, `ui.click`, or your own. */
  category: string;
  level?: 'error' | 'warning' | 'info' | 'debug';
  message: string;
  data?: Record<string, string>;
}

/** A breadcrumb as integrations and app code pass it; `t` defaults to now. */
export type BreadcrumbInput = Omit<Breadcrumb, 't'> & { t?: number };

/** Extra data for one capture, merged over the client's scope. */
export interface CaptureContext {
  level?: Level;
  user?: User;
  /** Short, searchable key-value pairs, e.g. `{ route: '/checkout' }`. */
  tags?: Record<string, string>;
  /** Larger structured data, sent as JSON. */
  extra?: Record<string, unknown>;
  /** Replaces the server's grouping: events with the same fingerprint form one issue. */
  fingerprint?: string[];
}

/** One captured error, before it is encoded for the wire. */
export interface CapturedEvent {
  eventId: string;
  timestamp: number;
  level: Level;
  type: string;
  message: string;
  stacktrace: string;
  user: User | undefined;
  tags: Record<string, string>;
  extra: Record<string, unknown>;
  fingerprint: string[] | undefined;
  /** Oldest first. */
  breadcrumbs: Breadcrumb[];
}

export interface ClientOptions {
  /** An API key with the `ingest` scope. Safe to ship in browser code: it can only send. */
  apiKey: string;
  /** The Lumenpane ingest origin. Defaults to `https://ingest.lumenpane.com`. */
  endpoint?: string;
  /** What is reporting, e.g. `shop-api` or `shop-web`. Becomes `service.name`. */
  service: string;
  /** The deployed version, e.g. a git SHA or `1.4.2`. Becomes `service.version`. */
  release?: string;
  /** `production` unless set. Becomes `deployment.environment.name`. */
  environment?: string;
  /** Set false to turn the SDK into a no-op, e.g. in tests. */
  enabled?: boolean;
  /** Share of events to send, from 0 to 1. Defaults to 1. */
  sampleRate?: number;
  /** Breadcrumbs kept and sent with each event, newest last. Defaults to 50; 0 turns them off. */
  maxBreadcrumbs?: number;
  /** Change or drop (return null) a breadcrumb before it is recorded, e.g. to scrub URLs. */
  beforeBreadcrumb?: (breadcrumb: Breadcrumb) => Breadcrumb | null;
  /** Change or drop (return null) an event before it is sent. */
  beforeSend?: (event: CapturedEvent) => CapturedEvent | null;
  /** Log SDK problems (failed sends, dropped events) to the console. */
  debug?: boolean;
}
