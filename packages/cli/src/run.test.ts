import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discover } from './discover.js';
import { type Io, run } from './run.js';

const PROJECT = '0193c1d2-7a8b-7c3d-9e4f-0123456789ab';
// Long enough that an inline copy is far past any fixed tail window.
const MAP = JSON.stringify({
  version: 3,
  sources: ['a.ts'],
  sourcesContent: ['x'.repeat(20_000)],
  names: [],
  mappings: 'AAAA',
});

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'lumenpane-cli-'));
  await mkdir(join(dir, 'assets'));
  await mkdir(join(dir, 'node_modules/x'), { recursive: true });
  // External map through the comment.
  await writeFile(
    join(dir, 'assets/index-abc.js'),
    'x();\n//# sourceMappingURL=index-abc.js.map\n',
  );
  await writeFile(join(dir, 'assets/index-abc.js.map'), MAP);
  // Inline map.
  await writeFile(
    join(dir, 'assets/inline.mjs'),
    `y();\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(MAP).toString('base64')}`,
  );
  // No comment, but a map next to it (Next.js server chunks).
  await writeFile(join(dir, 'server.cjs'), 'z();');
  await writeFile(join(dir, 'server.cjs.map'), MAP);
  // No map at all, and a dependency that must be skipped.
  await writeFile(join(dir, 'plain.js'), 'w();');
  await writeFile(join(dir, 'node_modules/x/i.js'), 'v();\n//# sourceMappingURL=i.js.map');
  await writeFile(join(dir, 'node_modules/x/i.js.map'), MAP);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

interface Call {
  url: string;
  method: string | undefined;
  auth: string | null;
  fields: Record<string, string>;
  file: Buffer | null;
  json: unknown;
}

function io(responses: number[] = []) {
  const calls: Call[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const fake: Io = {
    env: {
      LUMENPANE_URL: 'https://lumenpane.example.com/',
      LUMENPANE_PROJECT: PROJECT,
      LUMENPANE_API_KEY: 'pk_test',
    },
    backoffMs: 0,
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      const call: Call = {
        url: String(input),
        method: init?.method,
        auth: headers.get('authorization'),
        fields: {},
        file: null,
        json: null,
      };
      if (init?.body instanceof FormData) {
        for (const [k, v] of init.body) {
          if (typeof v === 'string') call.fields[k] = v;
          else call.file = gunzipSync(Buffer.from(await v.arrayBuffer()));
        }
      } else if (typeof init?.body === 'string') {
        call.json = JSON.parse(init.body);
      }
      calls.push(call);
      const status = responses.shift() ?? 201;
      return new Response(status < 300 ? '{}' : JSON.stringify({ message: 'nope' }), { status });
    },
  };
  return { fake, calls, out, err };
}

describe('discover', () => {
  it('pairs scripts with external, inline and sibling maps, skipping node_modules', async () => {
    const found = await discover(dir);
    expect(found.maps.map((m) => [m.name, m.file !== null])).toEqual([
      ['assets/index-abc.js', true],
      ['assets/inline.mjs', false],
      ['server.cjs', true],
    ]);
    expect(found.maps.every((m) => m.map.toString() === MAP)).toBe(true);
    expect(found.skipped).toEqual(['plain.js']);
  });
});

describe('lumenpane sourcemaps upload', () => {
  it('uploads every map gzipped under its script name', async () => {
    const { fake, calls, out } = io();
    expect(await run(['sourcemaps', 'upload', dir, '--release', 'web@1'], fake)).toBe(0);
    expect(calls).toHaveLength(3);
    expect(calls.map((c) => c.fields.name).sort()).toEqual([
      'assets/index-abc.js',
      'assets/inline.mjs',
      'server.cjs',
    ]);
    for (const c of calls) {
      expect(c.url).toBe(`https://lumenpane.example.com/v1/projects/${PROJECT}/source-maps`);
      expect(c.auth).toBe('Bearer pk_test');
      expect(c.fields.release).toBe('web@1');
      expect(c.file?.toString()).toBe(MAP);
    }
    expect(out.at(-1)).toBe('Uploaded 3 source maps for release web@1 (1 scripts had none).');
  });

  it('retries server errors, and fails on client errors without retrying', async () => {
    const retried = io([503, 502]);
    expect(await run(['sourcemaps', 'upload', dir, '--release', 'r'], retried.fake)).toBe(0);
    expect(retried.calls).toHaveLength(5);

    const refused = io([403, 403, 403]);
    expect(await run(['sourcemaps', 'upload', dir, '--release', 'r'], refused.fake)).toBe(1);
    expect(refused.calls).toHaveLength(3);
    expect(refused.err.at(-1)).toBe('3 of 3 source maps failed to upload.');
    expect(refused.err[0]).toContain('403 nope');
  });

  it('deletes the local .map files after uploading when asked', async () => {
    const { fake } = io();
    await run(['sourcemaps', 'upload', dir, '--release', 'r', '--delete-after'], fake);
    expect(existsSync(join(dir, 'assets/index-abc.js.map'))).toBe(false);
    expect(existsSync(join(dir, 'server.cjs.map'))).toBe(false);
    expect(existsSync(join(dir, 'assets/index-abc.js'))).toBe(true);
  });

  it('only lists maps on a dry run, without needing credentials', async () => {
    const { fake, calls, out } = io();
    fake.env = {};
    expect(await run(['sourcemaps', 'upload', dir, '--release', 'r', '--dry-run'], fake)).toBe(0);
    expect(calls).toHaveLength(0);
    expect(out).toContain('would upload server.cjs');
  });

  it('explains missing configuration', async () => {
    const { fake, err } = io();
    fake.env = { LUMENPANE_URL: 'https://x', LUMENPANE_API_KEY: 'k' };
    expect(await run(['sourcemaps', 'upload', dir, '--release', 'r'], fake)).toBe(2);
    expect(err[0]).toBe('Missing --project (or LUMENPANE_PROJECT).');
    expect(await run(['sourcemaps', 'upload', dir], fake)).toBe(2);
  });
});

describe('lumenpane releases new', () => {
  it('creates the release with its commit and link', async () => {
    const { fake, calls } = io();
    const code = await run(
      ['releases', 'new', 'web@1', '--commit', 'abc123', '--release-url', 'https://ci/1'],
      fake,
    );
    expect(code).toBe(0);
    expect(calls[0]).toMatchObject({
      url: `https://lumenpane.example.com/v1/projects/${PROJECT}/releases`,
      method: 'POST',
      json: { version: 'web@1', commit: 'abc123', url: 'https://ci/1' },
    });
  });

  it('rejects unknown commands', async () => {
    const { fake } = io();
    expect(await run(['releases', 'delete', 'x'], fake)).toBe(2);
    expect(await run([], fake)).toBe(2);
    expect(await run(['--help'], fake)).toBe(0);
  });
});
