import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Error inesperado en la aplicación.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let readable = this.state.message;
    try {
      const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        readable = `Error de nube (${parsed.operationType || 'sync'} en ${parsed.path || 'Firestore'}): ${parsed.error}`;
      }
    } catch {
      // plain string
    }

    return (
      <div className="min-h-screen bg-[#FAF8F9] flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-3 text-rose-700">
            <AlertTriangle className="h-6 w-6 shrink-0" />
            <h2 className="text-base font-bold text-zinc-900">Se produjo una incidencia en la vista</h2>
          </div>
          <p className="text-xs text-zinc-600 break-words leading-relaxed">{readable}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="h-11 w-full rounded-xl bg-[#7C2D50] text-sm font-semibold text-white hover:bg-[#642340] inline-flex items-center justify-center gap-2"
          >
            <RotateCcw className="h-4 w-4" />
            Reintentar y continuar
          </button>
        </div>
      </div>
    );
  }
}
