import React from 'react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true };
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null, errorInfo: null });
    }
  }

  componentDidCatch(error, errorInfo) {
    this.setState({
      error: error,
      errorInfo: errorInfo
    });
    console.error('Error caught by error boundary:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.inline) {
        return (
          <div className="p-4 text-center border rounded bg-light my-2">
            <i className="fas fa-exclamation-triangle text-warning fa-2x mb-2"></i>
            <h6 className="fw-bold text-dark mb-1">
              Terjadi gangguan tampilan pada penampil materi
            </h6>
            <p className="text-muted small mb-3">
              Hal ini umumnya disebabkan oleh ekstensi browser (seperti Adobe Acrobat atau Auto-Translate) yang memodifikasi elemen halaman.
            </p>
            <div className="d-flex justify-content-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={this.handleReset}
                className="btn btn-sm btn-teal"
              >
                <i className="fas fa-redo me-1"></i>Muat Ulang Materi
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="btn btn-sm btn-outline-secondary"
              >
                Muat Ulang Halaman
              </button>
            </div>
          </div>
        );
      }

      return (
        <div className="error-boundary-container">
          <h2>Something went wrong</h2>
          <p>Please try refreshing the page</p>
          <button 
            onClick={() => window.location.reload()} 
            className="btn btn-primary"
          >
            Refresh Page
          </button>
          {process.env.NODE_ENV === 'development' && (
            <details style={{ whiteSpace: 'pre-wrap', marginTop: '20px' }}>
              {this.state.error && this.state.error.toString()}
              <br />
              {this.state.errorInfo && this.state.errorInfo.componentStack}
            </details>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;