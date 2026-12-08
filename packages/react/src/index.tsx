import { type CaptureContext, captureException } from '@lumenpane/browser';
import { Component, type ErrorInfo, type ReactNode } from 'react';

export * from '@lumenpane/browser';

export interface ErrorBoundaryProps {
  children?: ReactNode;
  /** Shown instead of the children after an error; gets the error and a way to retry. */
  fallback?:
    | ReactNode
    | ((props: { error: unknown; eventId: string | null; reset: () => void }) => ReactNode);
  /** Extra context for errors caught here, e.g. `{ tags: { area: 'checkout' } }`. */
  context?: CaptureContext;
  onError?: (error: unknown, eventId: string | null) => void;
}

interface State {
  error: unknown;
  hasError: boolean;
  eventId: string | null;
}

/** Catches render errors below it, reports them with the component stack, and shows `fallback`. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  override state: State = { error: null, hasError: false, eventId: null };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error, hasError: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    const eventId = captureException(error, withComponentStack(this.props.context, info));
    this.setState({ eventId });
    this.props.onError?.(error, eventId);
  }

  reset = (): void => {
    this.setState({ error: null, hasError: false, eventId: null });
  };

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    const { fallback } = this.props;
    if (typeof fallback === 'function') {
      return fallback({ error: this.state.error, eventId: this.state.eventId, reset: this.reset });
    }
    return fallback ?? null;
  }
}

function withComponentStack(
  context: CaptureContext | undefined,
  info: { componentStack?: string | null },
): CaptureContext {
  return {
    ...context,
    extra: {
      ...context?.extra,
      ...(info.componentStack ? { componentStack: info.componentStack } : {}),
    },
  };
}

/**
 * Root options for React 19's `createRoot(el, reactErrorHandlers())`: reports errors React caught
 * (in boundaries) and errors no boundary caught. Errors React recovered from are left alone.
 */
export function reactErrorHandlers(context?: CaptureContext): {
  onCaughtError: (error: unknown, info: { componentStack?: string }) => void;
  onUncaughtError: (error: unknown, info: { componentStack?: string }) => void;
} {
  return {
    onCaughtError: (error, info) => {
      // React calls this before the boundary's componentDidCatch. Wait a tick, so an
      // <ErrorBoundary> reports first with its own context; this call then reuses its event.
      queueMicrotask(() => {
        captureException(
          error,
          withComponentStack(
            { ...context, tags: { mechanism: 'react.caught', ...context?.tags } },
            info,
          ),
        );
      });
      console.error(error);
    },
    onUncaughtError: (error, info) => {
      captureException(
        error,
        withComponentStack(
          { level: 'fatal', ...context, tags: { mechanism: 'react.uncaught', ...context?.tags } },
          info,
        ),
      );
      console.error(error);
    },
  };
}
