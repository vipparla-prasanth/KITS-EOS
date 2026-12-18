import { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  attemptChunkErrorRecovery,
  forceCleanReload,
  isChunkLoadError,
} from '../utils/chunkRecovery';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * Institutional React ErrorBoundary to prevent blank screens on unhandled runtime or chunk errors.
 * Triggers at most one controlled cache-clearing reload for stale chunks, and renders a clear
 * manual recovery UI if recovery fails.
 */
export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('KITS-EOS Student Portal ErrorBoundary caught unhandled error:', error, errorInfo);

    if (isChunkLoadError(error) && typeof window !== 'undefined') {
      void attemptChunkErrorRecovery('ErrorBoundary', error);
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (typeof window !== 'undefined') {
      if (isChunkLoadError(this.state.error)) {
        void forceCleanReload();
      } else {
        window.location.assign('/');
      }
    }
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) {
        return this.props.fallback;
      }

      const isChunkOrLazyError = isChunkLoadError(this.state.error);

      return (
        <div className="min-h-screen bg-gray-50 flex flex-col justify-center items-center px-4 py-12">
          <div className="max-w-md w-full bg-white border border-gray-200 rounded-2xl p-8 shadow-sm text-center">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600">
              <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <h1 className="text-xl font-black text-gray-900 mb-2">
              {isChunkOrLazyError ? 'Application Update Required' : 'Student Portal Display Error'}
            </h1>
            <p className="text-xs text-gray-600 mb-4 leading-relaxed">
              {isChunkOrLazyError
                ? 'A newer version of KITS-EOS is available or an asset failed to load after refreshing. Clear the cached portal assets to reload cleanly.'
                : 'The application encountered an unexpected display or navigation issue.'}
            </p>
            {this.state.error && (
              <div className="bg-gray-100 rounded-xl p-3 mb-6 text-left overflow-x-auto text-[11px] font-mono text-gray-700">
                {this.state.error.message || 'Unknown runtime exception'}
              </div>
            )}
            <button
              type="button"
              onClick={this.handleReset}
              className="w-full inline-flex justify-center items-center px-4 py-2.5 bg-gray-900 hover:bg-black text-white text-xs font-bold rounded-xl transition shadow-sm cursor-pointer"
            >
              {isChunkOrLazyError ? 'Clear Cache & Retry' : 'Return to Student Portal Home'}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
