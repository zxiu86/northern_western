import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected application error.',
    };
  }

  public componentDidCatch(error: Error): void {
    console.error('Application ErrorBoundary caught error:', error);
  }

  public render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let displayDetail = this.state.errorMessage;
    try {
      const parsed = JSON.parse(this.state.errorMessage) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed && parsed.error) {
        displayDetail = `${parsed.operationType ?? 'firebase'} (${parsed.path ?? 'cloud'}): ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }

    return (
      <div className="h-full w-full bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-2xl border border-rose-800/70 bg-slate-900 p-6 shadow-2xl flex flex-col gap-4">
          <div className="flex items-center gap-3 text-rose-300">
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <h1 className="text-base font-semibold">
              حدث خطأ غير متوقع · Application Recovery
            </h1>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed font-mono-tabular break-words bg-slate-950 border border-slate-800 rounded-lg p-3">
            {displayDetail}
          </p>
          <p className="text-xs text-slate-400">
            تم حفظ بيانات السكان في التخزين السحابي والمحلي ولن تضيع عند إعادة التحميل.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-2 self-start"
          >
            <RotateCcw className="w-4 h-4" />
            <span>إعادة تحميل التطبيق · Reload App</span>
          </button>
        </div>
      </div>
    );
  }
}
