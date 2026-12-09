import { defineConfig } from 'tsdown';

// One build per Next.js runtime; package.json `exports` conditions pick the right one.
export default defineConfig({
  entry: ['src/server.ts', 'src/edge.ts', 'src/client.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2022',
});
