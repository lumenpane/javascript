export const LUMENPANE_MODULE_OPTIONS = Symbol('LUMENPANE_MODULE_OPTIONS');

export interface LumenpaneModuleOptions {
  /** Which errors to report. Defaults to everything except `HttpException`s below 500. */
  shouldReport?: (error: unknown) => boolean;
  /**
   * Also register `LumenpaneExceptionFilter` as a global filter, so errors in guards and
   * middleware are reported. Leave off if the app has its own catch-all filter. Defaults to false.
   */
  exceptionFilter?: boolean;
}
