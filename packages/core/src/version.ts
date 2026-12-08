import { version } from '../package.json' with { type: 'json' };

/** The SDK version, inlined from package.json at build time. */
export const SDK_VERSION: string = version;
