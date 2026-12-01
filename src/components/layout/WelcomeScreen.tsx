import React from 'react';
import { BookOpen, FolderOpen, Keyboard, Search, Sparkles } from 'lucide-react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

export const WelcomeScreen: React.FC = () => {
  const { appInfo, openDirectoryDialog, openWorkspace, createSampleWorkspace, loadingWorkspace } =
    useWorkspaceStore();

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div
        className="island w-full max-w-[740px] p-8 flex flex-col gap-6"
        style={{ background: 'var(--surface)' }}
      >
        <div className="flex items-center gap-3.5">
          <div
            className="grid place-items-center w-12 h-12 rounded-2xl text-white text-xl font-extrabold"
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
              本地优先（Local-First）一站式学习工作台 · 浮岛分屏 · Vim 笔记 · PDF 划词引用 · FTS5 检索
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <button
            disabled={loadingWorkspace}
            onClick={() => void openDirectoryDialog()}
            className="flex flex-col items-start gap-2 p-4 rounded-xl text-left cursor-pointer transition-all"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border-strong)'
            }}
          >
            <div className="flex items-center gap-2 font-semibold text-[14px]" style={{ color: 'var(--accent)' }}>
              <FolderOpen size={18} />
              <span>打开本地学习目录（Vault）</span>
            </div>
            <p className="m-0 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              直接选择你现有的笔记与课件文件夹，所有 `.md` / `.pdf` 均保持原样存储，无专有格式锁定。
            </p>
          </button>

          <button
            disabled={loadingWorkspace}
            onClick={() => void createSampleWorkspace()}
            className="flex flex-col items-start gap-2 p-4 rounded-xl text-left cursor-pointer transition-all"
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
            <div className="flex flex-col gap-1.5">
              {appInfo.recentWorkspaces.map((dir) => (
                <button
                  key={dir}
                  onClick={() => void openWorkspace(dir)}
                  className="flex items-center justify-between px-3 py-2 rounded-lg text-left text-[12px] cursor-pointer"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                >
                  <span className="truncate font-mono">{dir}</span>
                  <span className="text-[11px] shrink-0 ml-2" style={{ color: 'var(--accent)' }}>
                    打开 →
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
