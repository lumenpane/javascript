import {
  type BreadcrumbInput,
  type BreadcrumbIntegrations,
  Client,
  type ClientOptions,
  createFetchTransport,
  getClient,
  httpLevel,
  instrumentConsole,
  instrumentFetch,
  isIngestUrl,
  logsUrl,
  safeUrl,
  setCurrentClient,
} from '@lumenpane/core';

export * from '@lumenpane/core';

export interface BrowserOptions extends ClientOptions {
  /** Report uncaught errors and unhandled promise rejections. Defaults to true. */
  globalHandlers?: boolean;
  /**
   * Automatic breadcrumbs: console, fetch, XHR, navigation and clicks, all on by default. Pass
   * `false` to turn them all off. Installed by the first `init()`.
   */
  breadcrumbs?: BreadcrumbIntegrations | false;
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
  if (typeof window !== 'undefined' && client.enabled) {
    installOnce();
    installBreadcrumbsOnce(options.breadcrumbs);
  }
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

let breadcrumbsInstalled = false;

function installBreadcrumbsOnce(options: BreadcrumbIntegrations | false | undefined): void {
  if (breadcrumbsInstalled || options === false) return;
  breadcrumbsInstalled = true;
  const on = (k: keyof BreadcrumbIntegrations) => options?.[k] !== false;
  if (on('console')) instrumentConsole();
  if (on('fetch')) instrumentFetch();
  if (on('xhr')) instrumentXhr();
  if (on('navigation')) instrumentNavigation();
  if (on('clicks')) instrumentClicks();
}

const add = (crumb: BreadcrumbInput) => getClient()?.addBreadcrumb(crumb);

function instrumentXhr(): void {
  if (typeof XMLHttpRequest === 'undefined') return;
  const proto = XMLHttpRequest.prototype;
  const open = proto.open;
  const send = proto.send;
  const info = new WeakMap<XMLHttpRequest, { method: string; url: string }>();
  proto.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    info.set(this, { method: String(method).toUpperCase(), url: String(url) });
    return (open as (...args: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof proto.open;
  proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const req = info.get(this);
    if (req && !isIngestUrl(req.url)) {
      const started = Date.now();
      this.addEventListener('loadend', () => {
        const status = this.status;
        add({
          category: 'xhr',
          level: httpLevel(status),
          message: `${req.method} ${safeUrl(req.url)} ${status === 0 ? 'failed' : status}`,
          data: { status: String(status), duration_ms: String(Date.now() - started) },
        });
      });
    }
    return send.call(this, body);
  };
}

/** Route changes in single-page apps (pushState, replaceState, back and forward). */
function instrumentNavigation(): void {
  let from = location.pathname;
  const record = () => {
    const to = location.pathname;
    if (to === from) return;
    add({ category: 'navigation', message: `${from} → ${to}`, data: { from, to } });
    from = to;
  };
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method];
    history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
      const result = original.apply(this, args);
      record();
      return result;
    };
  }
  window.addEventListener('popstate', record);
}

/**
 * What was clicked, as a short selector and label. Text only from controls (buttons, links,
 * labels): other elements can show personal data. Never input values.
 */
function describe(el: Element, withText: boolean): string {
  const tag = el.tagName.toLowerCase();
  const id = el.id ? `#${el.id}` : '';
  const classes =
    typeof el.className === 'string' && el.className.trim()
      ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}`
      : '';
  const label =
    el.getAttribute('aria-label') ??
    (tag === 'input' || tag === 'textarea' || tag === 'select'
      ? el.getAttribute('name')
      : withText
        ? el.textContent
        : null
    )?.trim();
  return `${tag}${id}${classes}${label ? ` "${label.replace(/\s+/g, ' ').slice(0, 60)}"` : ''}`;
}

function instrumentClicks(): void {
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const control = target.closest('button, a, [role="button"], input, select, textarea, label');
      add({ category: 'ui.click', message: describe(control ?? target, Boolean(control)) });
    },
    { capture: true, passive: true },
  );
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
