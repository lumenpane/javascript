import {
  Client,
  type ClientOptions,
  createFetchTransport,
  getClient,
  logsUrl,
  setCurrentClient,
} from '@lumenpane/core';

export * from '@lumenpane/core';

export interface BrowserOptions extends ClientOptions {
  /** Report uncaught errors and unhandled promise rejections. Defaults to true. */
  globalHandlers?: boolean;
}

/**
 * Starts the SDK: call once, as early as possible. Uncaught errors and unhandled rejections are
 * reported automatically; queued events are sent when the page is hidden.
 */
export function init(options: BrowserOptions): Client {
  const client = new Client({
    options,
    transport: createFetchTransport({ url: logsUrl(options.endpoint), apiKey: options.apiKey }),
    sdkName: '@lumenpane/browser',
    resource: browserResource(),
  });
  setCurrentClient(client);
  globalHandlersOn = options.globalHandlers !== false;
  if (typeof window !== 'undefined' && client.enabled) installOnce();
  return client;
}

let installed = false;
let globalHandlersOn = true;

/**
 * Listeners go on once and always report to the current client, so calling `init()` again (hot
 * reload, tests) replaces the client instead of stacking handlers.
 */
function installOnce(): void {
  if (installed) return;
  installed = true;
  installGlobalHandlers();
  // `keepalive` lets the request outlive the page; `pagehide` also fires on bfcache and mobile.
  const flushOnHide = () => void getClient()?.flush(1_000, { keepalive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushOnHide();
  });
  window.addEventListener('pagehide', flushOnHide);
}

function browserResource(): Record<string, string> {
  if (typeof navigator === 'undefined') return {};
  return {
    'browser.user_agent': navigator.userAgent,
    ...(navigator.language ? { 'browser.language': navigator.language } : {}),
  };
}

// The path only: query strings and fragments often carry tokens.
function installGlobalHandlers(): void {
  window.addEventListener('error', (event: ErrorEvent) => {
    const client = globalHandlersOn ? getClient() : undefined;
    if (!client) return;
    // A failed <img>/<script> load also fires `error`, without an `error` object: not an exception.
    if (!event.error && !event.message) return;
    client.captureException(event.error ?? event.message, {
      level: 'fatal',
      tags: { mechanism: 'onerror', 'url.path': location.pathname },
    });
  });
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    const client = globalHandlersOn ? getClient() : undefined;
    if (!client) return;
    client.captureException(event.reason, {
      level: 'error',
      tags: { mechanism: 'onunhandledrejection', 'url.path': location.pathname },
    });
  });
}
