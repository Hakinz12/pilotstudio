import { Component, type ReactNode } from "react";

/** Shows what went wrong in the preview instead of leaving a blank page. */
export class PreviewBoundary extends Component<{ children: ReactNode; resetKey: unknown }, { error?: Error; key?: unknown }> {
  override state: { error?: Error; key?: unknown } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  static getDerivedStateFromProps(props: { resetKey: unknown }, state: { error?: Error; key?: unknown }) {
    return state.key === props.resetKey ? null : { error: undefined, key: props.resetKey };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="card">
        <h3 className="font-semibold">The preview hit a problem</h3>
        <p className="mt-1 text-sm">{this.state.error.message}</p>
      </div>
    );
  }
}
