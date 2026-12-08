import { captureException } from '@lumenpane/node';
import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { type Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { LUMENPANE_MODULE_OPTIONS, type LumenpaneModuleOptions } from './options.js';
import { defaultShouldReport, requestContext } from './request-context.js';

/**
 * Reports errors thrown by handlers (and by interceptors and pipes after this one), then
 * rethrows them so the app's own exception filters still shape the response.
 */
@Injectable()
export class LumenpaneInterceptor implements NestInterceptor {
  constructor(@Inject(LUMENPANE_MODULE_OPTIONS) private readonly options: LumenpaneModuleOptions) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        if ((this.options.shouldReport ?? defaultShouldReport)(error)) {
          const handler = `${context.getClass().name}.${context.getHandler().name}`;
          captureException(error, requestContext(context, handler));
        }
        return throwError(() => error);
      }),
    );
  }
}
