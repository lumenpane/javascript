# @lumenpane/nestjs

Lumenpane error tracking for NestJS 11+: everything in [`@lumenpane/node`](../node), plus a module
that reports unexpected exceptions from controllers with the route and handler.

```bash
pnpm add @lumenpane/nestjs
```

```ts
// main.ts: init first, so errors during bootstrap are caught too
import { init } from '@lumenpane/nestjs';

init({ apiKey: process.env.LUMENPANE_KEY!, service: 'shop-api', release: process.env.GIT_SHA });

const app = await NestFactory.create(AppModule);
```

```ts
// app.module.ts
import { LumenpaneModule } from '@lumenpane/nestjs';

@Module({ imports: [LumenpaneModule.forRoot(), /* … */] })
export class AppModule {}
```

It registers a global interceptor that reports the error and rethrows it, so your own exception
filters still shape the response. By default it reports everything except `HttpException`s below
500 (a 404 or a validation error is the caller's mistake, not a bug):

```ts
LumenpaneModule.forRoot({ shouldReport: (err) => !(err instanceof NotFoundException) });
```

Sent with each error: `nest.handler` (`OrdersController.create`), `http.request.method`,
`http.route`, `url.path` (no query string) and `user.id` from `req.user.id` or `req.user.sub`.
Headers and bodies are never sent.

### Errors in guards and middleware

They happen before interceptors run. Two ways to report them:

- If the app has **no catch-all exception filter** of its own, let the module register one. It
  reports, then answers exactly as Nest's default filter would:

  ```ts
  LumenpaneModule.forRoot({ exceptionFilter: true });
  ```

- If it **has one**, call `captureException` in it (the same error is still sent once, even if
  the interceptor saw it too):

  ```ts
  import { captureException, defaultShouldReport, requestContext } from '@lumenpane/nestjs';

  catch(exception: unknown, host: ArgumentsHost) {
    if (defaultShouldReport(exception)) captureException(exception, requestContext(host));
    // … your response
  }
  ```
