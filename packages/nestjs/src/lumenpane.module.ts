import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { LumenpaneInterceptor } from './lumenpane.interceptor.js';
import { LumenpaneExceptionFilter } from './lumenpane-exception.filter.js';
import { LUMENPANE_MODULE_OPTIONS, type LumenpaneModuleOptions } from './options.js';

/**
 * Reports unexpected errors from every controller. Call `init()` from `@lumenpane/nestjs` first,
 * at the top of `main.ts`, so errors during bootstrap are caught too.
 */
@Global()
@Module({})
export class LumenpaneModule {
  static forRoot(options: LumenpaneModuleOptions = {}): DynamicModule {
    return {
      module: LumenpaneModule,
      providers: [
        { provide: LUMENPANE_MODULE_OPTIONS, useValue: options },
        { provide: APP_INTERCEPTOR, useClass: LumenpaneInterceptor },
        ...(options.exceptionFilter
          ? [{ provide: APP_FILTER, useClass: LumenpaneExceptionFilter }]
          : []),
      ],
    };
  }
}
