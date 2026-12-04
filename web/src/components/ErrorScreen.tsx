import { Component, type ErrorInfo, type ReactNode } from 'react';
import { resetSettings } from '../profile/wipe';

interface Props {
  children: ReactNode;
  /** Just one part of the page failed: the rest keeps working. */
  inline?: boolean;
}
interface State {
  error: Error | null;
  copied: boolean;
}

/** What to say instead of a blank page when something breaks. */
export class ErrorScreen extends Component<Props, State> {
  state: State = { error: null, copied: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  private copy = () => {
    const e = this.state.error!;
    const text = [`${e.name}: ${e.message}`, e.stack, `Page: ${location.pathname}${location.hash}`, `Browser: ${navigator.userAgent}`].join('\n');
    navigator.clipboard?.writeText(text).then(
      () => this.setState({ copied: true }),
      () => {},
    );
  };
  private reset = () => {
    try {
      resetSettings();
    } catch {
      /* storage unavailable: reloading is all there is */
    }
    location.href = location.pathname;
  };

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    return (
      <div className={`card error-screen ${this.props.inline ? '' : 'whole'}`} role="alert">
        <h2>{this.props.inline ? "This part didn't load" : 'Something went wrong'}</h2>
        <p>Your saved tests and progress are still here. Reloading usually fixes it.</p>
        <div className="actions">
          <button onClick={() => location.reload()}>Reload</button>
          <button className="secondary" onClick={this.copy}>
            {copied ? 'Copied' : 'Copy error details'}
          </button>
        </div>
        {!this.props.inline && (
          <p className="error-more">
            Still broken?{' '}
            <button className="link" onClick={this.reset}>
              Reset settings
            </button>{' '}
            (signs you out and forgets camera setup; tests and lessons are kept).
          </p>
        )}
        <details>
          <summary>Details</summary>
          <pre>{error.message}</pre>
        </details>
      </div>
    );
  }
}
