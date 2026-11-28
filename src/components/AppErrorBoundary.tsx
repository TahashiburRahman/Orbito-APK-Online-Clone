import React from 'react';
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react';
import { getRuntimeLabel } from '../utils/runtimeEnv.ts';

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      errorStack: '',
    };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
      errorStack: error.stack || '',
    };
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetStorageAndReload = () => {
    try {
      window.localStorage.removeItem('orbito_player_profile_v1');
      window.localStorage.removeItem('orbito_board_theme_v1');
    } catch {
      // ignore storage access issues
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const runtime = getRuntimeLabel();

    return (
      <div className="flex min-h-full w-full items-center justify-center bg-[#1A120E] p-5 text-[#FAF3EA]">
        <div className="wood-panel w-full max-w-md rounded-3xl border border-[#E05252]/45 p-6 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#E05252]/20 text-[#FF8A8A]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div>
              <span className="text-[11px] font-bold tracking-wider text-[#DDA35D] uppercase">
                {runtime} Error
              </span>
              <h1
                className="text-lg font-bold tracking-wide text-[#FAF3EA]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Something Went Wrong
              </h1>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-[#DFCBBB]">
            Orbito 3D encountered an unexpected problem and paused to prevent a blank
            screen.
          </p>

          <div className="mt-3 rounded-2xl border border-[#E05252]/30 bg-[#140D0A]/80 p-3.5 text-xs text-[#FF9D9D]">
            <div className="font-semibold text-[#FAF3EA]">Error Explanation</div>
            <p className="mt-1 break-words leading-relaxed">
              {this.state.errorMessage}
            </p>
          </div>

          {this.state.errorStack && (
            <details className="mt-3 rounded-xl border border-[#E8C8A0]/12 bg-[#140D0A]/60 px-3 py-2 text-[11px] text-[#B8A394]">
              <summary className="cursor-pointer font-medium text-[#DFCBBB]">
                Technical Details
              </summary>
              <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] text-[#B8A394]">
                {this.state.errorStack}
              </pre>
            </details>
          )}

          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] py-3 text-sm font-bold text-[#FAF3EA] shadow-lg transition active:scale-95"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reload App</span>
            </button>

            <button
              type="button"
              onClick={this.handleResetStorageAndReload}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E8C8A0]/15 bg-[#FAF3EA]/5 py-3 text-xs font-semibold text-[#DFCBBB] transition active:scale-95 hover:text-[#FAF3EA]"
            >
              <Trash2 className="h-4 w-4 text-[#DDA35D]" />
              <span>Clear Local Cache &amp; Reload</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
