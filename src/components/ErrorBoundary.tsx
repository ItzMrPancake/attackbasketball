import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { AttackLogo } from './AttackLogo';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let displayMessage = error.message || 'An unexpected error occurred.';
    if (displayMessage.startsWith('{')) {
      try {
        const parsed = JSON.parse(displayMessage) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        if (parsed.error) {
          displayMessage = `${parsed.error}${
            parsed.path ? ` (${parsed.operationType ?? 'op'} on ${parsed.path})` : ''
          }`;
        }
      } catch {
        // Keep raw message if not JSON
      }
    }

    return {
      hasError: true,
      errorMessage: displayMessage,
    };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught error:', error, info);
  }

  override render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex flex-col bg-[#F4F6FA] text-slate-900">
        <header className="w-full bg-white border-b border-slate-200 px-6 py-4">
          <AttackLogo size="sm" tone="dark" />
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-7 shadow-sm text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" aria-hidden="true" />
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              Connection or Permission Issue
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed break-words">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#173B8F] hover:bg-[#112D70] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Reload App</span>
            </button>
          </div>
        </main>
      </div>
    );
  }
}
