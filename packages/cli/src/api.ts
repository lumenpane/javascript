import { gzipSync } from 'node:zlib';

export interface ApiConfig {
  /** Where the Lumenpane API is, e.g. `https://lumenpane.example.com`. */
  url: string;
  project: string;
  apiKey: string;
}

export type Fetch = typeof fetch;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

const RETRIES = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const retryable = (status: number) => status === 429 || status >= 500;

/** The Lumenpane API routes the CLI uses, with retries for 5xx, 429 and network errors. */
export class LumenpaneApi {
  constructor(
    private readonly config: ApiConfig,
    private readonly fetchFn: Fetch = fetch,
    private readonly backoffMs = 1000,
  ) {}

  private url(path: string): string {
    return `${this.config.url.replace(/\/+$/, '')}/v1/projects/${this.config.project}${path}`;
  }

  private async send(path: string, init: () => RequestInit): Promise<unknown> {
    let lastError: ApiError | null = null;
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
      if (attempt > 0) await sleep(this.backoffMs * 2 ** (attempt - 1));
      let res: Response;
      try {
        const req = init();
        res = await this.fetchFn(this.url(path), {
          ...req,
          headers: { authorization: `Bearer ${this.config.apiKey}`, ...req.headers },
        });
      } catch (err) {
        lastError = new ApiError(`network error: ${(err as Error).message}`, null);
        continue;
      }
      const body = await res.text();
      if (res.ok) return body ? JSON.parse(body) : null;
      const message = errorMessage(body) ?? res.statusText;
      lastError = new ApiError(`${res.status} ${message}`, res.status);
      if (!retryable(res.status)) break;
    }
    throw lastError ?? new ApiError('request failed', null);
  }

  createRelease(release: { version: string; commit?: string; url?: string }): Promise<unknown> {
    return this.send('/releases', () => ({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(release),
    }));
  }

  /** Uploads one map, gzipped, under its script's name. */
  uploadSourceMap(release: string, name: string, map: Buffer): Promise<unknown> {
    const gzipped = gzipSync(map);
    return this.send('/source-maps', () => {
      const form = new FormData();
      form.set('release', release);
      form.set('name', name);
      form.set(
        'file',
        new Blob([new Uint8Array(gzipped)]),
        `${name.split('/').pop() ?? 'source'}.map.gz`,
      );
      return { method: 'POST', body: form };
    });
  }
}

function errorMessage(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { message?: unknown };
    return typeof parsed.message === 'string' ? parsed.message : null;
  } catch {
    return body ? body.slice(0, 200) : null;
  }
}
