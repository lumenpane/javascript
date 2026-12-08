import { hostname } from 'node:os';
import {
  Client,
  type ClientOptions,
  createFetchTransport,
  getClient,
  logsUrl,
  setCurrentClient,
} from '@lumenpane/core';

export * from '@lumenpane/core';

export interface NodeOptions extends ClientOptions {
  /** Report uncaught exceptions and unhandled rejections. Defaults to true. */
  globalHandlers?: boolean;
  /**
   * After an uncaught exception is reported, exit with code 1 as Node would have. Defaults to
   * true; set false only if something else decides when the process exits.
   */
  exitOnUncaught?: boolean;
  /** Milliseconds to wait for queued events when the process is exiting. Defaults to 2,000. */
  shutdownTimeout?: number;
}

/**
 * Starts the SDK: call once, before the app loads. Reports uncaught exceptions and unhandled
 * rejections; sends queued events before the process exits.
 */
export function init(options: NodeOptions): Client {
  const client = new Client({
    options,
    transport: createFetchTransport({ url: logsUrl(options.endpoint), apiKey: options.apiKey }),
    sdkName: '@lumenpane/node',
    resource: {
      'process.runtime.name': 'nodejs',
      'process.runtime.version': process.versions.node,
      'process.pid': String(process.pid),
      'host.name': hostname(),
    },
  });
  setCurrentClient(client);
  settings = {
    globalHandlers: options.globalHandlers !== false,
    exitOnUncaught: options.exitOnUncaught !== false,
    timeout: options.shutdownTimeout ?? 2_000,
  };
  if (client.enabled && settings.globalHandlers) installOnce();
  return client;
}

let installed = false;
let settings = { globalHandlers: true, exitOnUncaught: true, timeout: 2_000 };

/**
 * Process listeners go on once and report to the current client, so a second `init()` replaces
 * the client instead of stacking listeners.
 */
function installOnce(): void {
  if (installed) return;
  installed = true;
  const current = () => (settings.globalHandlers ? getClient() : undefined);

  process.on('uncaughtException', (error) => {
    const client = current();
    client?.captureException(error, { level: 'fatal', tags: { mechanism: 'uncaughtException' } });
    if (!settings.exitOnUncaught) return;
    // The app is in an unknown state: print it as Node would, send what we have, then exit.
    console.error(error);
    void (client?.flush(settings.timeout) ?? Promise.resolve()).finally(() => process.exit(1));
  });

  // Listening for this replaces Node's default crash with Node's `--unhandled-rejections=warn`
  // behaviour: the rejection is printed and reported, and the process keeps running.
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled promise rejection:', reason);
    current()?.captureException(reason, { tags: { mechanism: 'unhandledRejection' } });
  });

  // A normal exit or a SIGTERM from Docker: flush before going.
  process.once('beforeExit', () => void current()?.flush(settings.timeout));
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      // If the app handles the signal itself (e.g. Nest shutdown hooks), it decides when to exit.
      // Otherwise re-raise it once the queue is sent, so the default (exit) still happens.
      const appHandles = process.listenerCount(signal) > 0;
      void (current()?.flush(settings.timeout) ?? Promise.resolve()).finally(() => {
        if (!appHandles) process.kill(process.pid, signal);
      });
    });
  }
}
