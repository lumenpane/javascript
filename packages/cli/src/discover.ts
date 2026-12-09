import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

/** A generated script and its source map, ready to upload. */
export interface FoundMap {
  /** The script's path relative to the uploaded directory, with `/`: the map's name. */
  name: string;
  /** The map as JSON bytes. */
  map: Buffer;
  /** The `.map` file on disk, or null for an inline map. */
  file: string | null;
}

export interface Discovery {
  maps: FoundMap[];
  /** Scripts without a map (or with one that can't be read). */
  skipped: string[];
}

const SCRIPT = /\.(?:m|c)?js$/;
/** The last `sourceMappingURL` comment of a script. */
const MAPPING_URL = /\/\/[#@]\s*sourceMappingURL=(\S+)\s*$/;

async function* scripts(root: string, dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      // Dependencies aren't part of the build; `.next/cache` holds bundler caches.
      if (entry.name === 'node_modules' || (dir === root && entry.name === 'cache')) continue;
      yield* scripts(root, path);
    } else if (entry.isFile() && SCRIPT.test(entry.name)) {
      yield path;
    }
  }
}

/** The URL in the script's last line; inline maps make that line as long as the map. */
function mappingUrl(code: string): string | null {
  const end = code.trimEnd();
  const lastLine = end.slice(end.lastIndexOf('\n') + 1);
  return MAPPING_URL.exec(lastLine)?.[1] ?? null;
}

function inlineMap(url: string): Buffer | null {
  const m = /^data:application\/json(?:;charset=[\w-]+)?(;base64)?,(.*)$/i.exec(url);
  if (!m?.[2]) return null;
  return m[1] ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]));
}

/**
 * Pairs every script under `root` with its map: the `sourceMappingURL` comment (a relative file
 * or an inline data URL), else `<script>.map` next to it (ADR 0019 in lumenpane/lumenpane).
 */
export async function discover(root: string): Promise<Discovery> {
  const base = resolve(root);
  const found: Discovery = { maps: [], skipped: [] };
  for await (const script of scripts(base, base)) {
    const name = relative(base, script).split(sep).join('/');
    const url = mappingUrl(await readFile(script, 'utf8'));
    let file: string | null = null;
    let map: Buffer | null = null;
    if (url?.startsWith('data:')) {
      map = inlineMap(url);
    } else if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) {
      file = resolve(dirname(script), decodeURI(url.split(/[?#]/)[0] as string));
    } else if (existsSync(`${script}.map`)) {
      file = `${script}.map`;
    }
    if (file && existsSync(file)) map = await readFile(file);
    if (map) found.maps.push({ name, map, file });
    else found.skipped.push(name);
  }
  found.maps.sort((a, b) => a.name.localeCompare(b.name));
  return found;
}
