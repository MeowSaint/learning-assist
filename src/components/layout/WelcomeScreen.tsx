import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  FolderInput,
  FolderOpen,
  Keyboard,
  Loader2,
  Search,
  Sparkles,
  Upload,
  X
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

function extractDroppedPath(e: React.DragEvent<HTMLDivElement>): string {
  const file = e.dataTransfer.files?.[0];
  if (file) {
    const nativePath = window.learningAssist.utils.getPathForFile(file);
    if (nativePath) return nativePath;
  }
  const text = e.dataTransfer.getData('text/plain')?.trim() ?? '';
  if (!text) return '';
  if (text.startsWith('file:///')) {
    return decodeURIComponent(text.replace(/^file:\/\/\//, '').replace(/\//g, '\\'));
  }
  return text;
}

export const WelcomeScreen: React.FC = () => {
  const {
    appInfo,
    loadingWorkspace,
    workspaceError,
    openDirectoryDialog,
    openWorkspace,
    createSampleWorkspace,
    removeRecentWorkspace,
    clearWorkspaceError
  } = useWorkspaceStore(
    useShallow((s) => ({
      appInfo: s.appInfo,
      loadingWorkspace: s.loadingWorkspace,
      workspaceError: s.workspaceError,
      openDirectoryDialog: s.openDirectoryDialog,
      openWorkspace: s.openWorkspace,
      createSampleWorkspace: s.createSampleWorkspace,
      removeRecentWorkspace: s.removeRecentWorkspace,
      clearWorkspaceError: s.clearWorkspaceError
    }))
  );

  const [pathInput, setPathInput] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const handlePathSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pathInput.trim() || loadingWorkspace) return;
    void openWorkspace(pathInput);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDragOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (loadingWorkspace) return;
    const dropped = extractDroppedPath(e);
    if (dropped) {
      setPathInput(dropped);
      void openWorkspace(dropped);
    }
  };

  return (
    <div
      className="flex-1 flex items-center justify-center p-6 overflow-y-auto"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div
        className="island relative w-full max-w-[760px] p-8 flex flex-col gap-5 transition-all"
        style={{
          background: 'var(--surface)',
          border: dragOver ? '2px dashed var(--accent)' : undefined,
          boxShadow: dragOver ? '0 0 0 4px var(--accent-soft)' : undefined
        }}
      >
        {dragOver && (
          <div
            className="absolute inset-3 z-20 rounded-xl flex flex-col items-center justify-center gap-2 pointer-events-none backdrop-blur-[2px]"
            style={{
              background: 'var(--accent-soft)',
              border: '2px dashed var(--accent)',
              color: 'var(--accent)'
            }}
          >
            <Upload size={28} />
            <div className="text-[15px] font-bold">松开鼠标即可打开该本地文件夹</div>
            <div className="text-[12px] opacity-85">如果拖入的是文件，将自动打开其所在目录</div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div
              className="grid place-items-center w-12 h-12 rounded-2xl text-white text-xl font-extrabold shrink-0"
              style={{
                background: 'linear-gradient(135deg, var(--accent), #6366f1)',
                boxShadow: '0 6px 20px var(--accent-glow)'
              }}
            >
              L
            </div>
            <div>
              <h1 className="m-0 text-[22px] font-bold" style={{ color: 'var(--text)' }}>
                欢迎使用 learningAssist（第 1 版 v0.1）
              </h1>
              <p className="m-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                本地优先（Local-First）一站式学习工作台 · Ctrl+O 快速选择目录 · 支持直接拖拽文件夹到此处
              </p>
            </div>
          </div>

          {loadingWorkspace && (
            <div
              className="flex items-center gap-2 px-3 py-1.5 rounded-full text-[12px] font-medium shrink-0"
              style={{
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
                border: '1px solid var(--accent)'
              }}
            >
              <Loader2 size={14} className="animate-spin" />
              <span>正在打开本地目录...</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <button
            disabled={loadingWorkspace}
            onClick={() => void openDirectoryDialog()}
            className="flex flex-col items-start gap-2 p-4 rounded-xl text-left cursor-pointer transition-all disabled:opacity-65"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border-strong)'
            }}
          >
            <div className="flex items-center justify-between w-full">
              <div className="flex items-center gap-2 font-semibold text-[14px]" style={{ color: 'var(--accent)' }}>
                <FolderOpen size={18} />
                <span>打开本地学习目录（Vault）</span>
              </div>
              <span
                className="text-[10.5px] font-mono px-1.5 py-0.5 rounded"
                style={{ background: 'var(--surface)', color: 'var(--text-soft)', border: '1px solid var(--border)' }}
              >
                Ctrl+O
              </span>
            </div>
            <p className="m-0 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              直接选择你现有的笔记与课件文件夹，所有 `.md` / `.pdf` 均保持原样存储，打开后后台异步索引。
            </p>
          </button>

          <button
            disabled={loadingWorkspace}
            onClick={() => void createSampleWorkspace()}
            className="flex flex-col items-start gap-2 p-4 rounded-xl text-left cursor-pointer transition-all disabled:opacity-65"
            style={{
              background: 'var(--accent-soft)',
              border: '1px solid var(--accent)'
            }}
          >
            <div className="flex items-center gap-2 font-semibold text-[14px]" style={{ color: 'var(--accent)' }}>
              <Sparkles size={18} />
              <span>一键生成示例学习工作区</span>
            </div>
            <p className="m-0 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              自动创建包含《线性代数第3章.pdf》与带 KaTeX/Mermaid/双链的示例笔记，开箱体验左右分屏联动。
            </p>
          </button>
        </div>

        <form onSubmit={handlePathSubmit} className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <div
              className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl"
              style={{
                background: 'var(--surface-alt)',
                border: `1px solid ${workspaceError ? '#dc2626' : 'var(--border)'}`
              }}
            >
              <FolderInput size={15} className="shrink-0" style={{ color: 'var(--text-soft)' }} />
              <input
                type="text"
                value={pathInput}
                disabled={loadingWorkspace}
                onChange={(e) => {
                  setPathInput(e.target.value);
                  if (workspaceError) clearWorkspaceError();
                }}
                placeholder="粘贴或输入本地文件夹路径（如 D:\学习资料，支持带引号复制路径），回车打开"
                className="flex-1 bg-transparent border-none outline-none text-[12.5px] font-mono"
                style={{ color: 'var(--text)' }}
              />
              {pathInput && (
                <button
                  type="button"
                  onClick={() => {
                    setPathInput('');
                    clearWorkspaceError();
                  }}
                  title="清空输入"
                  className="grid place-items-center w-5 h-5 rounded cursor-pointer border-none bg-transparent"
                  style={{ color: 'var(--text-soft)' }}
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={loadingWorkspace || !pathInput.trim()}
              className="px-4 py-2 rounded-xl text-[12.5px] font-semibold cursor-pointer border-none transition-opacity disabled:opacity-45"
              style={{
                background: 'var(--accent)',
                color: '#fff'
              }}
            >
              {loadingWorkspace ? '打开中...' : '打开路径'}
            </button>
          </div>

          {workspaceError && (
            <div
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[12px]"
              style={{
                background: 'rgba(220, 38, 38, 0.1)',
                border: '1px solid rgba(220, 38, 38, 0.35)',
                color: '#ef4444'
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle size={14} className="shrink-0" />
                <span className="truncate">{workspaceError}</span>
              </div>
              <button
                type="button"
                onClick={() => clearWorkspaceError()}
                className="grid place-items-center w-5 h-5 rounded cursor-pointer border-none bg-transparent shrink-0"
                style={{ color: '#ef4444' }}
              >
                <X size={13} />
              </button>
            </div>
          )}
        </form>

        <div className="grid grid-cols-3 gap-3 text-[12px]" style={{ color: 'var(--text-muted)' }}>
          <div className="p-3 rounded-lg" style={{ background: 'var(--surface-alt)' }}>
            <div className="flex items-center gap-1.5 font-semibold mb-1" style={{ color: 'var(--text)' }}>
              <Keyboard size={14} style={{ color: 'var(--accent)' }} />
              <span>内置 Vim 键位</span>
            </div>
            CodeMirror 6 原生 Vim，支持 Normal/Visual/Ex 命令与即时公式渲染。
          </div>
          <div className="p-3 rounded-lg" style={{ background: 'var(--surface-alt)' }}>
            <div className="flex items-center gap-1.5 font-semibold mb-1" style={{ color: 'var(--text)' }}>
              <BookOpen size={14} style={{ color: 'var(--accent)' }} />
              <span>PDF 划词锚点引用</span>
            </div>
            选中 PDF 文本一键插入带 `#page=N` 链接的笔记引用，批注存侧车 JSON。
          </div>
          <div className="p-3 rounded-lg" style={{ background: 'var(--surface-alt)' }}>
            <div className="flex items-center gap-1.5 font-semibold mb-1" style={{ color: 'var(--text)' }}>
              <Search size={14} style={{ color: 'var(--accent)' }} />
              <span>SQLite FTS5 秒搜</span>
            </div>
            内置 trigram 分词索引，支持中英文子串全文检索、标签筛选与双向链接。
          </div>
        </div>

        {appInfo.recentWorkspaces.length > 0 && (
          <div>
            <div className="text-[11.5px] font-semibold mb-2" style={{ color: 'var(--text-soft)' }}>
              最近打开的工作区
            </div>
            <div className="flex flex-col gap-1.5 max-h-[190px] overflow-y-auto">
              {appInfo.recentWorkspaces.map((dir) => {
                const baseName = dir.split(/[/\\]/).filter(Boolean).pop() ?? dir;
                return (
                  <div
                    key={dir}
                    className="group flex items-center gap-2 px-3 py-2 rounded-lg text-[12px]"
                    style={{
                      background: 'var(--surface-alt)',
                      border: '1px solid var(--border)',
                      color: 'var(--text)'
                    }}
                  >
                    <button
                      type="button"
                      disabled={loadingWorkspace}
                      onClick={() => void openWorkspace(dir)}
                      className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer border-none bg-transparent p-0"
                      style={{ color: 'var(--text)' }}
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{baseName}</div>
                        <div className="truncate font-mono text-[10.5px]" style={{ color: 'var(--text-soft)' }}>
                          {dir}
                        </div>
                      </div>
                      <span className="text-[11px] shrink-0" style={{ color: 'var(--accent)' }}>
                        打开 →
                      </span>
                    </button>
                    <button
                      type="button"
                      title="从最近记录中移除"
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeRecentWorkspace(dir);
                      }}
                      className="opacity-0 group-hover:opacity-100 grid place-items-center w-6 h-6 rounded cursor-pointer border-none bg-transparent hover:bg-black/10 transition-opacity shrink-0"
                      style={{ color: 'var(--text-soft)' }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
