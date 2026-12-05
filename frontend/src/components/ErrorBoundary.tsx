import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected UI error occurred.',
    };
  }

  public override componentDidCatch(_error: Error, _errorInfo: ErrorInfo): void {
    // Captured via ErrorBoundary fallback UI
  }

  public override render() {
    if (this.state.hasError) {
      return (
        <section className="page-section">
          <div className="summary-card" role="alert">
            <h1>Something went wrong</h1>
            <p className="error-text">{this.state.message}</p>
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
              }}
            >
              Try Again
            </button>
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}
