import React, { useEffect, useState } from 'react';
import {
  Columns2,
  Command,
  FolderOpen,
  Minimize2,
  Minus,
  Sparkles,
  Square,
  X
} from 'lucide-react';
import { THEME_LIST } from '../../styles/themes';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { DensityMode } from '../../types/ipc';

const DENSITY_OPTIONS: Array<{ id: DensityMode; label: string }> = [
  { id: 'compact', label: '紧凑' },
  { id: 'comfortable', label: '舒适' },
  { id: 'spacious', label: '宽松' }
];

export const TopBar: React.FC = () => {
  const {
    workspaceRoot,
    themeId,
    customCanvasColor,
    density,
    splitEnabled,
    zenMode,
    setTheme,
    setCustomCanvasColor,
    setDensity,
    toggleSplit,
    toggleZenMode,
    openDirectoryDialog,
    setCommandPaletteOpen
  } = useWorkspaceStore();

  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    void window.learningAssist.window.isMaximized().then(setIsMaximized);
    return window.learningAssist.window.onMaximizedChange(setIsMaximized);
  }, []);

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

        <button
          onClick={() => void openDirectoryDialog()}
          title={workspaceRoot ?? '选择本地学习工作区目录'}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[12px] cursor-pointer transition-colors max-w-[210px]"
          style={{
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <FolderOpen size={13} className="shrink-0" style={{ color: 'var(--accent)' }} />
          <span className="truncate">{workspaceName}</span>
        </button>
      </div>

      {/* 中间：分屏与密度切换 */}
      <div className="no-drag flex items-center gap-2">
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

        <div
          className="flex items-center gap-0.5 p-[3px] rounded-[10px]"
          style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
        >
          {DENSITY_OPTIONS.map((opt) => {
            const active = density === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => setDensity(opt.id)}
                className="px-2 py-0.5 rounded-[7px] text-[11.5px] cursor-pointer transition-all border-none"
                style={{
                  background: active ? 'var(--surface)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                  fontWeight: active ? 600 : 500,
                  boxShadow: active ? '0 1px 4px rgba(0,0,0,0.08)' : 'none'
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 右侧：6 色背景卡 + 取色器 + 命令面板 + 专注 + Windows 窗口控制 */}
      <div className="no-drag flex items-center gap-2">
        <div
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full"
          style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
        >
          <span className="text-[11px] mr-0.5 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
            画布色
          </span>
          {THEME_LIST.map((t) => {
            const active = themeId === t.id && !customCanvasColor;
            return (
              <button
                key={t.id}
                onClick={() => setTheme(t.id)}
                title={t.name}
                className="w-[17px] h-[17px] rounded-full cursor-pointer transition-transform hover:scale-115"
                style={{
                  background: t.swatchColor,
                  border: active ? '2px solid var(--accent)' : '2px solid rgba(128,128,128,0.28)',
                  boxShadow: active ? '0 0 0 2px var(--accent-soft)' : 'none',
                  transform: active ? 'scale(1.12)' : undefined
                }}
              />
            );
          })}
          <label
            title="自定义画布背景色"
            className="flex items-center pl-1.5 ml-0.5 cursor-pointer"
            style={{ borderLeft: '1px solid var(--border-strong)' }}
          >
            <input
              type="color"
              value={customCanvasColor ?? THEME_LIST.find((t) => t.id === themeId)?.canvas ?? '#eaf0f7'}
              onChange={(e) => setCustomCanvasColor(e.target.value)}
              className="w-[18px] h-[18px] p-0 border-none bg-transparent cursor-pointer rounded-full"
            />
          </label>
        </div>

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
