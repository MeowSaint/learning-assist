import React, { useEffect } from 'react';
import { Keyboard, RotateCcw, Timer } from 'lucide-react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

export const StatusBar: React.FC = () => {
  const {
    activePane,
    panes,
    vimEnabled,
    vimMode,
    cursorStatus,
    pomoRunning,
    pomoSec,
    setVimEnabled,
    togglePomodoro,
    resetPomodoro,
    tickPomodoro
  } = useWorkspaceStore();

  useEffect(() => {
    if (!pomoRunning) return;
    const id = setInterval(() => {
      tickPomodoro();
    }, 1000);
    return () => clearInterval(id);
  }, [pomoRunning, tickPomodoro]);

  const activeFile = panes[activePane].activeTab;
  const activeFileName = activeFile ? activeFile.split('/').pop() : '无打开文件';
  const mm = String(Math.floor(pomoSec / 60)).padStart(2, '0');
  const ss = String(pomoSec % 60).padStart(2, '0');

  return (
    <footer
      className="island flex shrink-0 items-center justify-between px-3.5 text-[11.5px]"
      style={{ height: 34, color: 'var(--text-muted)' }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="flex items-center gap-1.5 truncate">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ background: activeFile ? 'var(--green)' : 'var(--text-soft)' }}
          />
          <span>
            焦点卡片 ({activePane === 'left' ? '左' : '右'}):{' '}
            <strong style={{ color: 'var(--text)' }}>{activeFileName}</strong>
          </span>
        </span>

        {activeFile && !activeFile.toLowerCase().endsWith('.pdf') && (
          <span className="hidden sm:inline" style={{ color: 'var(--text-soft)' }}>
            行 {cursorStatus.line} · 列 {cursorStatus.col} · {cursorStatus.chars} 字符
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={() => setVimEnabled(!vimEnabled)}
          title="点击切换 Vim 键位模式 / 标准编辑模式"
          className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-semibold cursor-pointer transition-colors"
          style={{
            background: vimEnabled ? 'var(--accent-soft)' : 'var(--surface-alt)',
            color: vimEnabled ? 'var(--accent)' : 'var(--text-muted)',
            border: `1px solid ${vimEnabled ? 'var(--accent)' : 'var(--border)'}`
          }}
        >
          <Keyboard size={12} />
          <span>{vimEnabled ? `VIM: ${vimMode}` : '标准键位'}</span>
        </button>

        <div className="flex items-center gap-1">
          <button
            onClick={togglePomodoro}
            title="点击启动或暂停 25 分钟专注番茄钟"
            className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
            style={{
              background: pomoRunning ? 'var(--green-soft)' : 'var(--surface-alt)',
              color: pomoRunning ? 'var(--green)' : 'var(--text-muted)',
              border: '1px solid var(--border)'
            }}
          >
            <Timer size={12} />
            <span className="font-mono">
              {pomoRunning ? '专注中 ' : ''}
              {mm}:{ss}
            </span>
          </button>
          <button
            onClick={resetPomodoro}
            title="重置番茄钟"
            className="grid place-items-center w-[22px] h-[22px] rounded-[6px] cursor-pointer"
            style={{
              background: 'var(--surface-alt)',
              color: 'var(--text-muted)',
              border: '1px solid var(--border)'
            }}
          >
            <RotateCcw size={11} />
          </button>
        </div>
      </div>
    </footer>
  );
};
