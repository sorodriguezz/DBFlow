import { Component, type ReactNode } from "react";
import { translate } from "../../state/languageStore";
import { buttonClass } from "../common/Button";

/** Keeps a view that throws from taking the window with it — and with it, the open transactions. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-[var(--cf-surface)] p-6">
        <p className="text-title font-semibold">{translate("app.crash")}</p>
        <pre className="max-h-48 max-w-[640px] overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--cf-border)] bg-[var(--cf-sunken)] px-3 py-2 font-mono text-note text-[var(--cf-text-muted)]">
          {String(this.state.error)}
        </pre>
        <button type="button" onClick={() => this.setState({ error: null })} className={buttonClass({ variant: "primary" })}>
          {translate("app.retry")}
        </button>
      </div>
    );
  }
}
