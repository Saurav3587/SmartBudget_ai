import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    console.error('Kuberix UI ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-boundary-shell" role="alert">
          <div className="error-boundary-card">
            <h2>Something went wrong</h2>
            <p>
              We ran into an unexpected display issue. Your saved ledger data is safe—reload Kuberix to
              continue.
            </p>
            <button
              type="button"
              className="error-boundary-btn"
              onClick={() => window.location.reload()}
            >
              Reload Kuberix
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
