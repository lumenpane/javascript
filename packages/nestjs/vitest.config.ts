import { defineConfig } from 'vitest/config';

// Vitest's default transform drops decorator metadata; Nest needs legacy decorators.
export default defineConfig({
  oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
});
