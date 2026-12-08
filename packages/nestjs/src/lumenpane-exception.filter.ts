import { captureException } from '@lumenpane/node';
import { type ArgumentsHost, Catch, Inject } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { LUMENPANE_MODULE_OPTIONS, type LumenpaneModuleOptions } from './options.js';
import { defaultShouldReport, requestContext } from './request-context.js';

/**
 * Catches everything, including errors thrown in guards and middleware that the interceptor never
 * sees, reports it, then answers as Nest's default filter would. For apps without a catch-all
 * filter of their own; apps that have one call `captureException` in it instead.
 */
@Catch()
export class LumenpaneExceptionFilter extends BaseExceptionFilter {
  constructor(@Inject(LUMENPANE_MODULE_OPTIONS) private readonly options: LumenpaneModuleOptions) {
    super();
  }

  override catch(exception: unknown, host: ArgumentsHost): void {
    // The interceptor may have reported it already; the client sends one event per error object.
    if ((this.options.shouldReport ?? defaultShouldReport)(exception)) {
      captureException(exception, requestContext(host));
    }
    super.catch(exception, host);
  }
}
