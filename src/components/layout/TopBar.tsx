import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Columns2,
  Command,
  FolderInput,
  FolderOpen,
  Home,
  Loader2,
  Minimize2,
  Minus,
  Settings,
  Sparkles,
  Square,
  X
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

export const TopBar: React.FC = () => {
  const {
    appInfo,
    workspaceRoot,
    loadingWorkspace,
    splitEnabled,
    zenMode,
    toggleSplit,
    toggleZenMode,
    openDirectoryDialog,
    openWorkspace,
    closeWorkspace,
    createSampleWorkspace,
    removeRecentWorkspace,
    setCommandPaletteOpen,
    setSettingsModalOpen
  } = useWorkspaceStore(
    useShallow((s) => ({
      appInfo: s.appInfo,
      workspaceRoot: s.workspaceRoot,
      loadingWorkspace: s.loadingWorkspace,
      splitEnabled: s.splitEnabled,
      zenMode: s.zenMode,
      toggleSplit: s.toggleSplit,
      toggleZenMode: s.toggleZenMode,
      openDirectoryDialog: s.openDirectoryDialog,
      openWorkspace: s.openWorkspace,
      closeWorkspace: s.closeWorkspace,
      createSampleWorkspace: s.createSampleWorkspace,
      removeRecentWorkspace: s.removeRecentWorkspace,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      setSettingsModalOpen: s.setSettingsModalOpen
    }))
  );

  const [isMaximized, setIsMaximized] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [quickPath, setQuickPath] = useState('');
  const [menuPos, setMenuPos] = useState<{ left: number; top: number }>({ left: 16, top: 62 });
  const wsBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void window.learningAssist.window.isMaximized().then(setIsMaximized);
    return window.learningAssist.window.onMaximizedChange(setIsMaximized);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wsBtnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const toggleMenu = () => {
    if (!menuOpen && wsBtnRef.current) {
      const rect = wsBtnRef.current.getBoundingClientRect();
      setMenuPos({ left: rect.left, top: rect.bottom + 8 });
    }
    setMenuOpen((v) => !v);
  };

  const workspaceName = workspaceRoot
    ? workspaceRoot.split(/[/\\]/).filter(Boolean).pop() ?? workspaceRoot
    : '未打开工作区';

  return (
    <header
      className="island drag-region flex shrink-0 items-center justify-between gap-3 px-3.5"
      style={{ height: 46 }}
    >
      {/* 左侧品牌 + 工作区切换 */}
      <div className="no-drag flex items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2 font-bold text-[14px] tracking-tight whitespace-nowrap">
          <span
            className="grid place-items-center w-[26px] h-[26px] rounded-[8px] text-white text-[13px] font-extrabold shrink-0"
            style={{
              background: 'linear-gradient(135deg, var(--accent), #6366f1)',
              boxShadow: '0 2px 8px var(--accent-glow)'
            }}
          >
            L
          </span>
          <span>learningAssist</span>
          <span
            className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            v0.1
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {workspaceRoot && (
            <button
              onClick={() => void closeWorkspace()}
              title="返回初始欢迎页"
              className="grid place-items-center w-[28px] h-[28px] rounded-[8px] cursor-pointer transition-colors"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)'
              }}
            >
              <Home size={13} />
            </button>
          )}

          <button
            ref={wsBtnRef}
            onClick={toggleMenu}
            title={workspaceRoot ?? '切换工作区或打开示例学习库'}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[12px] cursor-pointer transition-colors max-w-[230px]"
            style={{
              background: menuOpen ? 'var(--accent-soft)' : 'var(--surface-alt)',
              border: `1px solid ${menuOpen ? 'var(--accent)' : 'var(--border)'}`,
              color: menuOpen ? 'var(--accent)' : 'var(--text-muted)'
            }}
          >
            {loadingWorkspace ? (
              <Loader2 size={13} className="shrink-0 animate-spin" style={{ color: 'var(--accent)' }} />
            ) : (
              <FolderOpen size={13} className="shrink-0" style={{ color: 'var(--accent)' }} />
            )}
            <span className="truncate">{loadingWorkspace ? '打开中...' : workspaceName}</span>
            <ChevronDown size={12} className="shrink-0 opacity-75" />
          </button>
        </div>

        {menuOpen && (
          <div
            ref={menuRef}
            className="fixed z-50 w-[310px] p-1.5 rounded-[12px] flex flex-col gap-0.5 text-[12px]"
            style={{
              left: menuPos.left,
              top: menuPos.top,
              background: 'var(--surface)',
              border: '1px solid var(--border-strong)',
              boxShadow: '0 12px 32px rgba(15, 23, 42, 0.18)'
            }}
          >
            {workspaceRoot && (
              <button
                onClick={() => {
                  setMenuOpen(false);
                  void closeWorkspace();
                }}
                className="flex items-center gap-2 px-2.5 py-2 rounded-[8px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
                style={{ color: 'var(--text)' }}
              >
                <Home size={13} style={{ color: 'var(--accent)' }} />
                <span>返回初始欢迎页</span>
              </button>
            )}

            <button
              onClick={() => {
                setMenuOpen(false);
                void openDirectoryDialog();
              }}
              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
              style={{ color: 'var(--text)' }}
            >
              <span className="flex items-center gap-2">
                <FolderOpen size={13} style={{ color: 'var(--accent)' }} />
                <span>打开本地学习目录...</span>
              </span>
              <span className="text-[10.5px] font-mono" style={{ color: 'var(--text-soft)' }}>
                Ctrl+O
              </span>
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const target = quickPath.trim();
                if (!target) return;
                setMenuOpen(false);
                setQuickPath('');
                void openWorkspace(target);
              }}
              className="flex items-center gap-1.5 px-2 py-1.5 mx-0.5 my-0.5 rounded-[8px]"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)'
              }}
            >
              <FolderInput size={12} className="shrink-0" style={{ color: 'var(--text-soft)' }} />
              <input
                type="text"
                value={quickPath}
                onChange={(e) => setQuickPath(e.target.value)}
                placeholder="粘贴文件夹路径，回车直达..."
                className="flex-1 min-w-0 bg-transparent border-none outline-none text-[11.5px] font-mono"
                style={{ color: 'var(--text)' }}
              />
            </form>

            <button
              onClick={() => {
                setMenuOpen(false);
                void createSampleWorkspace();
              }}
              className="flex items-center gap-2 px-2.5 py-2 rounded-[8px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
              style={{ color: 'var(--accent)', fontWeight: 500 }}
            >
              <Sparkles size={13} />
              <span>一键生成示例学习工作区</span>
            </button>

            {appInfo.recentWorkspaces.length > 0 && (
              <>
                <div
                  className="my-1 mx-1.5"
                  style={{ borderTop: '1px solid var(--border)' }}
                />
                <div
                  className="px-2.5 py-1 text-[10.5px] font-semibold"
                  style={{ color: 'var(--text-soft)' }}
                >
                  最近打开的工作区
                </div>
                <div className="max-h-[180px] overflow-y-auto flex flex-col gap-0.5">
                  {appInfo.recentWorkspaces.map((dir) => {
                    const isCurrent = dir === workspaceRoot;
                    const shortName = dir.split(/[/\\]/).filter(Boolean).pop() ?? dir;
                    return (
                      <div
                        key={dir}
                        className="group flex items-center gap-1 rounded-[8px] px-1.5"
                        style={{
                          background: isCurrent ? 'var(--accent-soft)' : 'transparent'
                        }}
                      >
                        <button
                          onClick={() => {
                            setMenuOpen(false);
                            if (!isCurrent) void openWorkspace(dir);
                          }}
                          title={dir}
                          className="flex-1 min-w-0 flex items-center justify-between gap-2 px-1 py-1.5 text-left cursor-pointer border-none bg-transparent transition-colors"
                          style={{
                            color: isCurrent ? 'var(--accent)' : 'var(--text)'
                          }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">{shortName}</div>
                            <div
                              className="truncate text-[10.5px] font-mono"
                              style={{ color: 'var(--text-soft)' }}
                            >
                              {dir}
                            </div>
                          </div>
                          {isCurrent && <Check size={13} className="shrink-0" />}
                        </button>
                        {!isCurrent && (
                          <button
                            type="button"
                            title="移除此最近工作区"
                            onClick={(e) => {
                              e.stopPropagation();
                              void removeRecentWorkspace(dir);
                            }}
                            className="opacity-0 group-hover:opacity-100 grid place-items-center w-5 h-5 rounded cursor-pointer border-none bg-transparent hover:bg-black/10 transition-opacity shrink-0"
                            style={{ color: 'var(--text-soft)' }}
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* 中间：分屏切换 */}
      <div className="no-drag flex items-center gap-2">
        {workspaceRoot && (
          <button
            onClick={() => toggleSplit()}
            title="开启或关闭双卡片分屏对比"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[12px] font-medium cursor-pointer transition-all"
            style={{
              background: splitEnabled ? 'var(--accent-soft)' : 'var(--surface-alt)',
              color: splitEnabled ? 'var(--accent)' : 'var(--text-muted)',
              border: `1px solid ${splitEnabled ? 'var(--accent)' : 'var(--border)'}`
            }}
          >
            <Columns2 size={13} />
            <span>{splitEnabled ? '双屏卡片' : '单屏卡片'}</span>
          </button>
        )}
      </div>

      {/* 右侧：命令面板 + 专注 + 设置 + Windows 窗口控制 */}
      <div className="no-drag flex items-center gap-2">
        <button
          onClick={() => setCommandPaletteOpen(true)}
          title="全局命令面板 (Ctrl+K)"
          className="flex items-center gap-1 h-[30px] px-2.5 rounded-[8px] text-[12px] cursor-pointer"
          style={{
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <Command size={13} />
          <span>Ctrl+K</span>
        </button>

        {workspaceRoot && (
          <button
            onClick={() => toggleZenMode()}
            title="沉浸专注模式 (F11)"
            className="flex items-center gap-1 h-[30px] px-2.5 rounded-[8px] text-[12px] cursor-pointer"
            style={{
              background: zenMode ? 'var(--accent-soft)' : 'var(--surface-alt)',
              border: `1px solid ${zenMode ? 'var(--accent)' : 'var(--border)'}`,
              color: zenMode ? 'var(--accent)' : 'var(--text-muted)'
            }}
          >
            <Sparkles size={13} />
            <span>专注</span>
          </button>
        )}

        <button
          onClick={() => setSettingsModalOpen(true)}
          title="软件设置 (Ctrl+,)"
          className="flex items-center gap-1 h-[30px] px-2.5 rounded-[8px] text-[12px] cursor-pointer"
          style={{
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <Settings size={13} />
          <span>设置</span>
        </button>

        {/* Windows 原生窗口控制按钮 */}
        <div
          className="flex items-center gap-0.5 pl-1.5 ml-0.5"
          style={{ borderLeft: '1px solid var(--border)' }}
        >
          <button
            onClick={() => void window.learningAssist.window.minimize()}
            title="最小化"
            className="grid place-items-center w-[28px] h-[28px] rounded-[7px] cursor-pointer border-none bg-transparent hover:bg-black/5"
            style={{ color: 'var(--text-muted)' }}
          >
            <Minus size={14} />
          </button>
          <button
            onClick={() => void window.learningAssist.window.toggleMaximize().then(setIsMaximized)}
            title={isMaximized ? '还原' : '最大化'}
            className="grid place-items-center w-[28px] h-[28px] rounded-[7px] cursor-pointer border-none bg-transparent hover:bg-black/5"
            style={{ color: 'var(--text-muted)' }}
          >
            {isMaximized ? <Minimize2 size={13} /> : <Square size={12} />}
          </button>
          <button
            onClick={() => void window.learningAssist.window.close()}
            title="关闭"
            className="grid place-items-center w-[28px] h-[28px] rounded-[7px] cursor-pointer border-none bg-transparent hover:bg-red-500/15 hover:text-red-500"
            style={{ color: 'var(--text-muted)' }}
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </header>
  );
};
