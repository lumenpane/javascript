import type { Breadcrumb, CaptureContext, User } from './types.js';

/** Data attached to every event the client sends: the current user, tags and extra context. */
export class Scope {
  private user: User | undefined;
  private tags: Record<string, string> = {};
  private extra: Record<string, unknown> = {};
  private breadcrumbs: Breadcrumb[] = [];

  setUser(user: User | null): void {
    this.user = user ?? undefined;
  }

  setTag(key: string, value: string): void {
    this.tags[key] = value;
  }

  setTags(tags: Record<string, string>): void {
    Object.assign(this.tags, tags);
  }

  setExtra(key: string, value: unknown): void {
    this.extra[key] = value;
  }

  /** Keeps the newest `max` breadcrumbs. */
  addBreadcrumb(breadcrumb: Breadcrumb, max: number): void {
    this.breadcrumbs.push(breadcrumb);
    if (this.breadcrumbs.length > max) this.breadcrumbs.splice(0, this.breadcrumbs.length - max);
  }

  /** This scope with one capture's context laid over it. */
  merge(context: CaptureContext | undefined): {
    user: User | undefined;
    tags: Record<string, string>;
    extra: Record<string, unknown>;
    breadcrumbs: Breadcrumb[];
  } {
    return {
      user: context?.user ?? this.user,
      tags: { ...this.tags, ...context?.tags },
      extra: { ...this.extra, ...context?.extra },
      breadcrumbs: [...this.breadcrumbs],
    };
  }
}
