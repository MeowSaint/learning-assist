import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary] Uncaught render error:', error, info.componentStack);
  }

  private handleReturnWelcome = async () => {
    try {
      await window.learningAssist?.workspace?.close();
    } catch {
      // Ignore close failure during recovery
    }
    window.location.reload();
  };

  private handleReload = () => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div
        className="w-screen h-screen flex items-center justify-center p-6"
        style={{ background: 'var(--bg, #131629)', color: 'var(--text, #e2e8f0)' }}
      >
        <div
          className="w-full max-w-[540px] rounded-2xl p-6 flex flex-col gap-4"
          style={{
            background: 'var(--surface, #1c2038)',
            border: '1px solid var(--border, rgba(255,255,255,0.12))',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.28)'
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="grid place-items-center w-10 h-10 rounded-xl shrink-0"
              style={{ background: 'rgba(220, 38, 38, 0.14)', color: '#ef4444' }}
            >
              <AlertTriangle size={20} />
            </div>
            <div>
              <h2 className="m-0 text-[16px] font-bold">界面渲染出现异常</h2>
              <p className="m-0 text-[12px]" style={{ color: 'var(--text-muted, #94a3b8)' }}>
                已拦截错误以防止白屏，可尝试返回欢迎页或重新加载工作台。
              </p>
            </div>
          </div>

          <div
            className="p-3 rounded-xl text-[12px] font-mono break-all max-h-[140px] overflow-y-auto"
            style={{
              background: 'var(--surface-alt, rgba(0,0,0,0.22))',
              border: '1px solid var(--border, rgba(255,255,255,0.1))',
              color: '#fca5a5'
            }}
          >
            {this.state.error.message || String(this.state.error)}
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void this.handleReturnWelcome()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-medium cursor-pointer"
              style={{
                background: 'var(--surface-alt, rgba(255,255,255,0.06))',
                color: 'var(--text, #e2e8f0)',
                border: '1px solid var(--border, rgba(255,255,255,0.12))'
              }}
            >
              <Home size={14} />
              <span>返回欢迎页</span>
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12.5px] font-semibold text-white cursor-pointer border-none"
              style={{ background: 'var(--accent, #6366f1)' }}
            >
              <RotateCcw size={14} />
              <span>重新加载</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
