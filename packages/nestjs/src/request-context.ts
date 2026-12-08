import type { CaptureContext } from '@lumenpane/node';
import { type ArgumentsHost, HttpException } from '@nestjs/common';

interface HttpRequestLike {
  method?: string;
  url?: string;
  originalUrl?: string;
  route?: { path?: string };
  user?: { id?: unknown; sub?: unknown };
}

/** 5xx and non-HTTP errors are bugs; 4xx are the caller's mistakes and aren't reported. */
export const defaultShouldReport = (error: unknown): boolean =>
  !(error instanceof HttpException) || error.getStatus() >= 500;

/**
 * Where the error happened: route, method and user id. Never headers, bodies or query strings,
 * which carry credentials and personal data.
 */
export function requestContext(host: ArgumentsHost, handler?: string): CaptureContext {
  const tags: Record<string, string> = { 'nest.context': host.getType() };
  if (handler) tags['nest.handler'] = handler;
  let user: CaptureContext['user'];
  if (host.getType() === 'http') {
    const req = host.switchToHttp().getRequest<HttpRequestLike | undefined>();
    if (req?.method) tags['http.request.method'] = req.method;
    if (req?.route?.path) tags['http.route'] = req.route.path;
    const url = req?.originalUrl ?? req?.url;
    if (url) tags['url.path'] = url.split('?')[0] ?? url;
    const id = req?.user?.id ?? req?.user?.sub;
    if (typeof id === 'string' || typeof id === 'number') user = { id: String(id) };
  }
  return { tags, ...(user ? { user } : {}) };
}
