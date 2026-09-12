import { Component, type ErrorInfo, type ReactNode } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { logError } from "@renderer/lib/log";

interface ErrorBoundaryFallbackProps {
  errorTitle: string;
  errorBody: string;
}

function ErrorBoundaryFallback({ errorTitle, errorBody }: ErrorBoundaryFallbackProps) {
  return (
    <div role="alert">
      <p>{errorTitle}</p>
      <p>{errorBody}</p>
    </div>
  );
}

interface ErrorBoundaryProps {
  children: ReactNode;
  errorTitle: string;
  errorBody: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * The renderer's last line of defence (spec 2026-09-12 §3.4, ADR-0013): a
 * React error a surface's own tree does not catch would otherwise leave that
 * window blank forever. This renders a plain, translated fallback instead
 * and reports the crash once through `logError`, tagged `"ErrorBoundary"` so
 * it reads unambiguously in the log next to any other `fn`.
 *
 * `componentStack` is passed as a field on purpose: it is a stack trace, so
 * it is truncated by the redactor exactly like `err.stack` is — that is
 * correct, not a bug, per the redaction contract (`MAX_STACK_CHARS`).
 *
 * A plain class component because `getDerivedStateFromError`/
 * `componentDidCatch` have no hook equivalent — this is the one place in the
 * renderer that is not a function component, and only because React leaves
 * no other way to catch a render error.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logError("ErrorBoundary", error, { componentStack: info.componentStack ?? "" });
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <ErrorBoundaryFallback
          errorTitle={this.props.errorTitle}
          errorBody={this.props.errorBody}
        />
      );
    }
    return this.props.children;
  }
}

/** Translated wrapper: `t()` is a hook, so the class above takes plain strings and this supplies them. */
export function TranslatedErrorBoundary({ children }: { children: ReactNode }) {
  const t = useTranslations();
  return (
    <ErrorBoundary errorTitle={t("app.errorTitle")} errorBody={t("app.errorBody")}>
      {children}
    </ErrorBoundary>
  );
}
