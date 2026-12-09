# @lumenpane/cli

Create releases and upload source maps to Lumenpane from CI, so minified browser errors show
original files, lines and code, and group by them.

```bash
pnpm add -D @lumenpane/cli
```

```bash
export LUMENPANE_URL=https://lumenpane.example.com   # your Lumenpane address
export LUMENPANE_PROJECT=0193c1d2-…                  # project id, from the project's URL
export LUMENPANE_API_KEY=pk_…                        # a key with the "releases" scope (keep it a CI secret)

npx lumenpane releases new "$RELEASE" --commit "$GITHUB_SHA"
npx lumenpane sourcemaps upload dist --release "$RELEASE" --delete-after
# …then deploy
```

`$RELEASE` must be the same string you pass to the SDK's `release` option: maps are matched to
errors by release and by the script's path.

**Upload before the release goes live.** Errors are resolved and grouped with the maps that exist
when they arrive; an error that comes in first keeps its minified frames.

## Commands

| Command | |
|---|---|
| `releases new <version> [--commit <sha>] [--release-url <url>]` | Creates the release (or adds the commit and link to it). Optional: uploading maps creates the release too |
| `sourcemaps upload <dir> --release <version>` | Finds every `.js`, `.mjs` and `.cjs` under `dir` with a map (its `sourceMappingURL` comment, an inline map, or `<file>.map` next to it) and uploads the maps, gzipped, 4 at a time. `node_modules` is skipped |
| `--delete-after` | Deletes the local `.map` files after a successful upload, so they aren't deployed publicly |
| `--dry-run` | Lists what would be uploaded; needs no credentials |

`--url`, `--project` and `--api-key` override the environment variables. Prefer the environment
for the key, so it stays out of shell history and CI logs.

Failed requests are retried 3 times for server errors, rate limits and network errors. The exit
code is 0 on success, 1 when an upload failed, and 2 for a usage error.

## Bundlers

Upload the directory the bundler writes, so map names match the paths the browser loads:

- **Vite**: `build.sourcemap: true` (or `'hidden'`, which leaves out the comment; the `.map` next
  to each file is still found), then `sourcemaps upload dist`.
- **webpack**: `devtool: 'source-map'` (or `'hidden-source-map'`), then upload the output path.
- **Next.js**: `productionBrowserSourceMaps: true`, then `sourcemaps upload .next` (the bundler
  cache in `.next/cache` is skipped).
