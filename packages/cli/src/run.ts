import { rm } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { type ApiConfig, type Fetch, LumenpaneApi } from './api.js';
import { discover } from './discover.js';

export interface Io {
  env: Record<string, string | undefined>;
  fetch: Fetch;
  out: (line: string) => void;
  err: (line: string) => void;
  /** Base delay between retries; tests set it to 0. */
  backoffMs?: number;
}

const USAGE = `Usage:
  lumenpane releases new <version> [--commit <sha>] [--release-url <url>]
  lumenpane sourcemaps upload <dir> --release <version> [--delete-after] [--dry-run]

Options (or environment):
  --url <url>          Lumenpane address, e.g. https://lumenpane.example.com  (LUMENPANE_URL)
  --project <id>       Project id                                            (LUMENPANE_PROJECT)
  --api-key <key>      API key with the "releases" scope                     (LUMENPANE_API_KEY)

Upload maps before the release goes live: errors are grouped with the maps they arrive with.`;

const UPLOAD_CONCURRENCY = 4;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class UsageError extends Error {}

function config(values: Record<string, unknown>, env: Io['env']): ApiConfig {
  const pick = (flag: string, name: string) => {
    const v = (values[flag] as string | undefined) ?? env[name];
    if (!v) throw new UsageError(`Missing --${flag} (or ${name}).`);
    return v;
  };
  const url = pick('url', 'LUMENPANE_URL');
  if (!/^https?:\/\//.test(url)) throw new UsageError('--url must start with http:// or https://');
  const project = pick('project', 'LUMENPANE_PROJECT');
  if (!UUID.test(project)) throw new UsageError('--project must be a project id (a UUID).');
  return { url, project, apiKey: pick('api-key', 'LUMENPANE_API_KEY') };
}

/** Runs one command; returns the exit code (0 ok, 1 failed, 2 usage). */
export async function run(argv: string[], io: Io): Promise<number> {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (err) {
    io.err((err as Error).message);
    io.err(USAGE);
    return 2;
  }
  const { values, positionals } = parsed;
  const [group, command, arg] = positionals;
  if (values.help || !group) {
    io.out(USAGE);
    return values.help ? 0 : 2;
  }
  try {
    if (group === 'releases' && command === 'new') return await releasesNew(arg, values, io);
    if (group === 'sourcemaps' && command === 'upload') return await upload(arg, values, io);
    throw new UsageError(`Unknown command: ${positionals.join(' ')}`);
  } catch (err) {
    if (err instanceof UsageError) {
      io.err(err.message);
      io.err(USAGE);
      return 2;
    }
    io.err(`error: ${(err as Error).message}`);
    return 1;
  }
}

function parse(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      url: { type: 'string' },
      project: { type: 'string' },
      'api-key': { type: 'string' },
      release: { type: 'string' },
      commit: { type: 'string' },
      'release-url': { type: 'string' },
      'delete-after': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
}

type Values = ReturnType<typeof parse>['values'];

async function releasesNew(version: string | undefined, values: Values, io: Io): Promise<number> {
  if (!version) throw new UsageError('releases new needs a version.');
  const api = new LumenpaneApi(config(values, io.env), io.fetch, io.backoffMs);
  await api.createRelease({
    version,
    ...(values.commit ? { commit: values.commit } : {}),
    ...(values['release-url'] ? { url: values['release-url'] } : {}),
  });
  io.out(`Release ${version} created.`);
  return 0;
}

async function upload(dir: string | undefined, values: Values, io: Io): Promise<number> {
  if (!dir) throw new UsageError('sourcemaps upload needs a directory.');
  const release = values.release;
  if (!release) throw new UsageError('Missing --release.');
  const dryRun = values['dry-run'] ?? false;
  const api = dryRun ? null : new LumenpaneApi(config(values, io.env), io.fetch, io.backoffMs);

  const { maps, skipped } = await discover(dir);
  if (maps.length === 0) {
    io.err(`No source maps found in ${dir}. Is your bundler emitting them?`);
    return 1;
  }
  for (const m of maps) io.out(`${dryRun ? 'would upload' : 'upload'} ${m.name}`);

  if (api) {
    const queue = [...maps];
    const failures: string[] = [];
    await Promise.all(
      Array.from({ length: Math.min(UPLOAD_CONCURRENCY, queue.length) }, async () => {
        for (let m = queue.shift(); m; m = queue.shift()) {
          try {
            await api.uploadSourceMap(release, m.name, m.map);
          } catch (err) {
            failures.push(`${m.name}: ${(err as Error).message}`);
          }
        }
      }),
    );
    if (failures.length) {
      for (const f of failures) io.err(`failed ${f}`);
      io.err(`${failures.length} of ${maps.length} source maps failed to upload.`);
      return 1;
    }
  }

  if (values['delete-after'] && !dryRun) {
    const files = maps.flatMap((m) => (m.file ? [m.file] : []));
    await Promise.all(files.map((f) => rm(f, { force: true })));
    io.out(`Deleted ${files.length} .map files.`);
  }
  io.out(
    `${dryRun ? 'Found' : 'Uploaded'} ${maps.length} source maps for release ${release}` +
      (skipped.length ? ` (${skipped.length} scripts had none).` : '.'),
  );
  return 0;
}
