import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Unexpected interface error',
    };
  }

  componentDidCatch(error: unknown): void {
    console.error('Kuberix UI ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', background: '#ede9e0', color: '#1f1b16' }}>
          <div style={{ maxWidth: '380px', background: '#fdfbf7', border: '1px solid rgba(31,27,22,0.12)', borderRadius: '16px', padding: '24px', textAlign: 'center' }}>
            <h2 style={{ marginBottom: '8px', fontSize: '18px' }}>Something went wrong</h2>
            <p style={{ fontSize: '13px', color: '#5e554a', marginBottom: '16px' }}>
              {this.state.message || 'An unexpected error occurred while rendering Kuberix.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ padding: '10px 18px', borderRadius: '8px', background: '#1f1b16', color: '#fdfbf7', border: 'none', cursor: 'pointer', fontSize: '13px', fontWeight: 500 }}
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
