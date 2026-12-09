#!/usr/bin/env node
import { run } from './run.js';

const code = await run(process.argv.slice(2), {
  env: process.env,
  fetch,
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
process.exitCode = code;
