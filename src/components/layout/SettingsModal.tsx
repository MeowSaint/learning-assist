import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Cpu,
  FileEdit,
  FolderCog,
  Palette,
  RefreshCw,
  RotateCcw,
  Settings,
  X,
  XCircle
} from 'lucide-react';
import { THEME_LIST } from '../../styles/themes';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type {
  DensityMode,
  EditorViewMode,
  HighlightColor,
  OfficeViewPreference,
  TexCompilerPreference,
  ToolchainStatus
} from '../../types/ipc';

type SettingsSection = 'appearance' | 'editor' | 'reader' | 'general' | 'future';

const DENSITY_OPTIONS: Array<{ id: DensityMode; label: string; desc: string }> = [
  { id: 'compact', label: '紧凑', desc: '6px 间距 · 10px 圆角' },
  { id: 'comfortable', label: '舒适', desc: '10px 间距 · 14px 圆角' },
  { id: 'spacious', label: '宽松', desc: '15px 间距 · 18px 圆角' }
];

const VIEW_MODES: Array<{ id: EditorViewMode; label: string }> = [
  { id: 'source', label: '纯源码' },
  { id: 'split', label: '双栏分屏' },
  { id: 'preview', label: '渲染预览' }
];

const HIGHLIGHT_OPTIONS: Array<{ id: HighlightColor; label: string; swatch: string }> = [
  { id: 'yellow', label: '琥珀黄', swatch: '#eab308' },
  { id: 'green', label: '翠绿', swatch: '#22c55e' },
  { id: 'blue', label: '晴空蓝', swatch: '#3b82f6' },
  { id: 'pink', label: '柔粉', swatch: '#ec4899' }
];

interface ToggleRowProps {
  title: string;
  desc: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({ title, desc, checked, onChange }) => (
  <div
    className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
    style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
  >
    <div className="min-w-0">
      <div className="text-[13px] font-medium" style={{ color: 'var(--text)' }}>
        {title}
      </div>
      <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
        {desc}
      </div>
    </div>
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className="relative w-10 h-5 rounded-full transition-colors cursor-pointer shrink-0 border-none"
      style={{ background: checked ? 'var(--accent)' : 'var(--border-strong)' }}
    >
      <span
        className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform"
        style={{ transform: checked ? 'translateX(20px)' : 'translateX(0)' }}
      />
    </button>
  </div>
);

export const SettingsModal: React.FC = () => {
  const {
    settings,
    settingsModalOpen,
    setSettingsModalOpen,
    updateSettings,
    resetSettings
  } = useWorkspaceStore();

  const [section, setSection] = useState<SettingsSection>('appearance');
  const [folderDraft, setFolderDraft] = useState(settings.editor.pasteImageFolder);
  const [texBinDraft, setTexBinDraft] = useState(settings.toolchain.customTexBinDir);
  const [sofficeDraft, setSofficeDraft] = useState(settings.toolchain.customSofficePath);
  const [toolchainStatus, setToolchainStatus] = useState<ToolchainStatus | null>(null);
  const [detectingToolchain, setDetectingToolchain] = useState(false);

  const runDetectToolchain = async () => {
    setDetectingToolchain(true);
    try {
      const status = await window.learningAssist.toolchain.detect();
      setToolchainStatus(status);
    } finally {
      setDetectingToolchain(false);
    }
  };

  useEffect(() => {
    setFolderDraft(settings.editor.pasteImageFolder);
    setTexBinDraft(settings.toolchain.customTexBinDir);
    setSofficeDraft(settings.toolchain.customSofficePath);
  }, [
    settings.editor.pasteImageFolder,
    settings.toolchain.customTexBinDir,
    settings.toolchain.customSofficePath,
    settingsModalOpen
  ]);

  useEffect(() => {
    if (settingsModalOpen && section === 'future') {
      void runDetectToolchain();
    }
  }, [settingsModalOpen, section]);

  useEffect(() => {
    if (!settingsModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSettingsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsModalOpen, setSettingsModalOpen]);

  if (!settingsModalOpen) return null;

  const navItems: Array<{ id: SettingsSection; label: string; Icon: React.FC<{ size?: number }> }> = [
    { id: 'appearance', label: '外观与主题', Icon: Palette },
    { id: 'editor', label: '编辑器与笔记', Icon: FileEdit },
    { id: 'reader', label: '阅读与专注', Icon: BookOpen },
    { id: 'general', label: '工作区与通用', Icon: FolderCog },
    { id: 'future', label: '工具链与 AI', Icon: Cpu }
  ];

  const currentPalette =
    THEME_LIST.find((t) => t.id === settings.appearance.themeId) ?? THEME_LIST[5];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[3px] flex items-center justify-center p-4"
      onClick={() => setSettingsModalOpen(false)}
    >
      <div
        className="island w-full max-w-[780px] h-[560px] max-h-[86vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 shrink-0"
          style={{
            height: 48,
            background: 'var(--surface-alt)',
            borderBottom: '1px solid var(--border)'
          }}
        >
          <div className="flex items-center gap-2 font-semibold text-[14px]">
            <Settings size={16} style={{ color: 'var(--accent)' }} />
            <span>软件设置中心</span>
            <span
              className="text-[11px] font-normal px-2 py-0.5 rounded-full"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              全局默认自动保存
            </span>
          </div>
          <button
            onClick={() => setSettingsModalOpen(false)}
            className="grid place-items-center w-7 h-7 rounded-[8px] border-none bg-transparent cursor-pointer hover:bg-black/10"
            style={{ color: 'var(--text-muted)' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 flex min-h-0">
          {/* Left Navigation */}
          <nav
            className="w-[180px] shrink-0 p-2.5 flex flex-col gap-1"
            style={{
              background: 'var(--surface-alt)',
              borderRight: '1px solid var(--border)'
            }}
          >
            {navItems.map(({ id, label, Icon }) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  onClick={() => setSection(id)}
                  className="flex items-center gap-2 px-3 py-2 rounded-[9px] text-left text-[12.5px] cursor-pointer border-none transition-colors"
                  style={{
                    background: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                    fontWeight: active ? 600 : 500
                  }}
                >
                  <Icon size={14} />
                  <span>{label}</span>
                </button>
              );
            })}

            <div className="mt-auto pt-2" style={{ borderTop: '1px solid var(--border)' }}>
              <button
                onClick={() => void resetSettings()}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[8px] text-[12px] cursor-pointer"
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                <RotateCcw size={13} />
                <span>恢复出厂默认</span>
              </button>
            </div>
          </nav>

          {/* Right Settings Content */}
          <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
            {section === 'appearance' && (
              <>
                <div>
                  <div className="text-[13px] font-semibold mb-2">主题配色（全局默认：暮光靛蓝）</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {THEME_LIST.map((t) => {
                      const active =
                        settings.appearance.themeId === t.id &&
                        !settings.appearance.customCanvasColor;
                      return (
                        <button
                          key={t.id}
                          onClick={() =>
                            void updateSettings({
                              appearance: { themeId: t.id, customCanvasColor: null }
                            })
                          }
                          className="flex items-center gap-2.5 p-2.5 rounded-[10px] text-left cursor-pointer transition-all"
                          style={{
                            background: active ? 'var(--accent-soft)' : 'var(--surface-alt)',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`
                          }}
                        >
                          <span
                            className="w-7 h-7 rounded-lg shrink-0 flex items-center justify-center"
                            style={{
                              background: t.canvas,
                              border: `2px solid ${t.accent}`
                            }}
                          >
                            <span
                              className="w-3 h-3 rounded-sm"
                              style={{ background: t.surface }}
                            />
                          </span>
                          <div className="min-w-0">
                            <div
                              className="text-[12.5px] font-semibold truncate"
                              style={{ color: active ? 'var(--accent)' : 'var(--text)' }}
                            >
                              {t.name}
                            </div>
                            <div className="text-[10.5px]" style={{ color: 'var(--text-soft)' }}>
                              {t.id === 'indigo' ? '默认主题' : t.isDark ? '暗色护眼' : '浅色护眼'}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">自定义画布背景色</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      覆盖当前主题的底层画布色（当前：
                      {settings.appearance.customCanvasColor ?? currentPalette.canvas}）
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={settings.appearance.customCanvasColor ?? currentPalette.canvas}
                      onChange={(e) =>
                        void updateSettings({
                          appearance: { customCanvasColor: e.target.value }
                        })
                      }
                      className="w-8 h-8 rounded cursor-pointer border-none bg-transparent"
                    />
                    {settings.appearance.customCanvasColor && (
                      <button
                        onClick={() =>
                          void updateSettings({ appearance: { customCanvasColor: null } })
                        }
                        className="px-2 py-1 rounded-[6px] text-[11.5px] cursor-pointer"
                        style={{
                          background: 'var(--surface)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-muted)'
                        }}
                      >
                        清除自定义
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <div className="text-[13px] font-semibold mb-2">浮岛间距密度</div>
                  <div className="grid grid-cols-3 gap-2">
                    {DENSITY_OPTIONS.map((opt) => {
                      const active = settings.appearance.density === opt.id;
                      return (
                        <button
                          key={opt.id}
                          onClick={() =>
                            void updateSettings({ appearance: { density: opt.id } })
                          }
                          className="p-2.5 rounded-[10px] text-left cursor-pointer"
                          style={{
                            background: active ? 'var(--accent-soft)' : 'var(--surface-alt)',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`
                          }}
                        >
                          <div
                            className="text-[12.5px] font-semibold"
                            style={{ color: active ? 'var(--accent)' : 'var(--text)' }}
                          >
                            {opt.label}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--text-soft)' }}>
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">
                      编辑器与预览字号（{settings.appearance.fontSize}px）
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      同时调节 CodeMirror 源码区与 Markdown 渲染预览的基础字体大小
                    </div>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={20}
                    step={1}
                    value={settings.appearance.fontSize}
                    onChange={(e) =>
                      void updateSettings({
                        appearance: { fontSize: Number(e.target.value) }
                      })
                    }
                    className="w-[140px] accent-[var(--accent)] cursor-pointer"
                  />
                </div>

                <ToggleRow
                  title="新建工作区默认开启双卡片分屏"
                  desc="打开未保存过布局的新目录时，默认展示左右双浮岛分屏"
                  checked={settings.appearance.defaultSplitEnabled}
                  onChange={(v) =>
                    void updateSettings({ appearance: { defaultSplitEnabled: v } })
                  }
                />
              </>
            )}

            {section === 'editor' && (
              <>
                <ToggleRow
                  title="启用内置 Vim 键位模式"
                  desc="在 CodeMirror 6 编辑器中启用 Normal / Insert / Visual 模式及 :w 命令"
                  checked={settings.editor.vimEnabled}
                  onChange={(v) => void updateSettings({ editor: { vimEnabled: v } })}
                />

                <div
                  className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">默认文档视图模式</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      打开笔记时的默认显示方式（可在卡片顶部随时切换）
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {VIEW_MODES.map((m) => {
                      const active = settings.editor.defaultViewMode === m.id;
                      return (
                        <button
                          key={m.id}
                          onClick={() =>
                            void updateSettings({ editor: { defaultViewMode: m.id } })
                          }
                          className="px-2.5 py-1 rounded-[7px] text-[12px] cursor-pointer"
                          style={{
                            background: active ? 'var(--accent)' : 'var(--surface)',
                            color: active ? '#fff' : 'var(--text-muted)',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`
                          }}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">自动保存防抖延迟</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      输入停顿后自动写入磁盘并更新 FTS5 索引（设为 0 则仅手动 Ctrl+S / :w 保存）
                    </div>
                  </div>
                  <select
                    value={settings.editor.autoSaveDelayMs}
                    onChange={(e) =>
                      void updateSettings({
                        editor: { autoSaveDelayMs: Number(e.target.value) }
                      })
                    }
                    className="px-2.5 py-1.5 rounded-[8px] text-[12px] outline-none cursor-pointer"
                    style={{
                      background: 'var(--surface)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text)'
                    }}
                  >
                    <option value={0}>关闭（仅手动保存）</option>
                    <option value={400}>快速 (400 ms)</option>
                    <option value={650}>标准 (650 ms)</option>
                    <option value={1500}>宽松 (1500 ms)</option>
                    <option value={3000}>长间隔 (3000 ms)</option>
                  </select>
                </div>

                <ToggleRow
                  title="源码自动折行（Word Wrap）"
                  desc="长段落或公式在编辑器内自动换行，避免横向滚动"
                  checked={settings.editor.wordWrap}
                  onChange={(v) => void updateSettings({ editor: { wordWrap: v } })}
                />

                <ToggleRow
                  title="显示源码行号"
                  desc="在编辑器左侧边槽显示行号与当前行高亮"
                  checked={settings.editor.lineNumbers}
                  onChange={(v) => void updateSettings({ editor: { lineNumbers: v } })}
                />

                <div
                  className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">剪贴板图片归档目录名</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      在笔记中粘贴截图时，自动保存到笔记同级的该子文件夹中
                    </div>
                  </div>
                  <input
                    value={folderDraft}
                    onChange={(e) => setFolderDraft(e.target.value)}
                    onBlur={() =>
                      void updateSettings({
                        editor: { pasteImageFolder: folderDraft || 'assets' }
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        void updateSettings({
                          editor: { pasteImageFolder: folderDraft || 'assets' }
                        });
                      }
                    }}
                    className="w-[130px] px-2.5 py-1.5 rounded-[8px] text-[12px] font-mono outline-none"
                    style={{
                      background: 'var(--surface)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text)'
                    }}
                  />
                </div>
              </>
            )}

            {section === 'reader' && (
              <>
                <div
                  className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">
                      PDF 默认缩放比例（{Math.round(settings.reader.defaultPdfScale * 100)}%）
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      新打开 PDF 课件时采用的初始渲染倍率
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={2.0}
                    step={0.05}
                    value={settings.reader.defaultPdfScale}
                    onChange={(e) =>
                      void updateSettings({
                        reader: { defaultPdfScale: Number(e.target.value) }
                      })
                    }
                    className="w-[140px] accent-[var(--accent)] cursor-pointer"
                  />
                </div>

                <div
                  className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">PDF 默认高亮批注颜色</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      划词点击「高亮批注」时使用的默认标记颜色
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {HIGHLIGHT_OPTIONS.map((opt) => {
                      const active = settings.reader.defaultHighlightColor === opt.id;
                      return (
                        <button
                          key={opt.id}
                          onClick={() =>
                            void updateSettings({ reader: { defaultHighlightColor: opt.id } })
                          }
                          className="flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11.5px] cursor-pointer"
                          style={{
                            background: active ? 'var(--accent-soft)' : 'var(--surface)',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                            color: active ? 'var(--accent)' : 'var(--text-muted)'
                          }}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ background: opt.swatch }}
                          />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">
                      番茄钟单轮专注时长（{settings.reader.pomodoroMinutes} 分钟）
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      修改后下次重置或空闲状态下立即同步状态栏计时器
                    </div>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={90}
                    step={5}
                    value={settings.reader.pomodoroMinutes}
                    onChange={(e) =>
                      void updateSettings({
                        reader: { pomodoroMinutes: Number(e.target.value) }
                      })
                    }
                    className="w-[140px] accent-[var(--accent)] cursor-pointer"
                  />
                </div>
              </>
            )}

            {section === 'general' && (
              <>
                <ToggleRow
                  title="启动时自动打开上次的工作区"
                  desc="关闭后每次启动软件都会停留在初始欢迎页，方便自由选择项目或示例库"
                  checked={settings.general.restoreLastWorkspace}
                  onChange={(v) =>
                    void updateSettings({ general: { restoreLastWorkspace: v } })
                  }
                />

                <ToggleRow
                  title="删除文件或文件夹前弹出二次确认"
                  desc="开启后在文件树点击删除时先弹出确认框，防止误删（默认直接移入系统回收站）"
                  checked={settings.general.confirmBeforeDelete}
                  onChange={(v) =>
                    void updateSettings({ general: { confirmBeforeDelete: v } })
                  }
                />
              </>
            )}

            {section === 'future' && (
              <div className="flex flex-col gap-3.5">
                <div
                  className="p-3.5 rounded-[10px] flex flex-col gap-2.5"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div className="flex items-center justify-between">
                    <div className="text-[13px] font-semibold" style={{ color: 'var(--accent)' }}>
                      本地工具链状态检测（LaTeX & LibreOffice）
                    </div>
                    <button
                      onClick={() => void runDetectToolchain()}
                      disabled={detectingToolchain}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] cursor-pointer"
                      style={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      <RefreshCw size={12} className={detectingToolchain ? 'animate-spin' : ''} />
                      <span>{detectingToolchain ? '检测中...' : '重新检测'}</span>
                    </button>
                  </div>

                  {toolchainStatus && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px]">
                      <div
                        className="p-2.5 rounded-[8px]"
                        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
                      >
                        <div className="flex items-center gap-1.5 font-semibold mb-1">
                          {toolchainStatus.tex.available ? (
                            <CheckCircle2 size={14} style={{ color: 'var(--green)' }} />
                          ) : (
                            <XCircle size={14} style={{ color: 'var(--amber)' }} />
                          )}
                          <span>TeX 工具链</span>
                        </div>
                        <div className="text-[11px] font-mono break-all" style={{ color: 'var(--text-muted)' }}>
                          {toolchainStatus.tex.available
                            ? `就绪 (${[
                                toolchainStatus.tex.compilers.xelatex && 'xelatex',
                                toolchainStatus.tex.compilers.latexmk && 'latexmk',
                                toolchainStatus.tex.compilers.tectonic && 'tectonic',
                                toolchainStatus.tex.synctex && 'synctex'
                              ]
                                .filter(Boolean)
                                .join(' / ')})`
                            : '未检测到（编辑 .tex 将自动使用前端草稿预览）'}
                        </div>
                      </div>

                      <div
                        className="p-2.5 rounded-[8px]"
                        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
                      >
                        <div className="flex items-center gap-1.5 font-semibold mb-1">
                          {toolchainStatus.libreoffice.available ? (
                            <CheckCircle2 size={14} style={{ color: 'var(--green)' }} />
                          ) : (
                            <XCircle size={14} style={{ color: 'var(--amber)' }} />
                          )}
                          <span>LibreOffice</span>
                        </div>
                        <div className="text-[11px] font-mono break-all" style={{ color: 'var(--text-muted)' }}>
                          {toolchainStatus.libreoffice.sofficePath ??
                            '未检测到（打开 .pptx/.docx 将使用纯前端预览）'}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div
                  className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">首选 LaTeX 编译器</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      自动模式下优先使用 XeLaTeX / Tectonic，支持 SyncTeX 双向定位
                    </div>
                  </div>
                  <select
                    value={settings.toolchain.texCompiler}
                    onChange={(e) =>
                      void updateSettings({
                        toolchain: { texCompiler: e.target.value as TexCompilerPreference }
                      })
                    }
                    className="px-2.5 py-1.5 rounded-[8px] text-[12px] outline-none cursor-pointer"
                    style={{
                      background: 'var(--surface)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text)'
                    }}
                  >
                    <option value="auto">自动探测优先</option>
                    <option value="xelatex">XeLaTeX</option>
                    <option value="latexmk">Latexmk (-xelatex)</option>
                    <option value="tectonic">Tectonic</option>
                    <option value="pdflatex">pdfLaTeX</option>
                  </select>
                </div>

                <div
                  className="flex items-center justify-between gap-4 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">Office 文档（DOCX / PPTX）默认视图</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      智能模式：DOCX 默认秒开，PPTX 有 LibreOffice 时优先高保真 PDF
                    </div>
                  </div>
                  <select
                    value={settings.toolchain.officeDefaultView}
                    onChange={(e) =>
                      void updateSettings({
                        toolchain: { officeDefaultView: e.target.value as OfficeViewPreference }
                      })
                    }
                    className="px-2.5 py-1.5 rounded-[8px] text-[12px] outline-none cursor-pointer"
                    style={{
                      background: 'var(--surface)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text)'
                    }}
                  >
                    <option value="auto">智能匹配（推荐）</option>
                    <option value="fast">纯前端极速视图</option>
                    <option value="pdf">优先 LibreOffice 高保真 PDF</option>
                  </select>
                </div>

                <div
                  className="flex flex-col gap-2 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div className="text-[13px] font-medium">自定义 TeX bin 目录（可选，留空自动探测）</div>
                  <div className="flex gap-2">
                    <input
                      value={texBinDraft}
                      onChange={(e) => setTexBinDraft(e.target.value)}
                      onBlur={() =>
                        void updateSettings({
                          toolchain: { customTexBinDir: texBinDraft }
                        }).then(runDetectToolchain)
                      }
                      placeholder="例如 C:\texlive\2026\bin\windows"
                      className="flex-1 px-2.5 py-1.5 rounded-[8px] text-[12px] font-mono outline-none"
                      style={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border-strong)',
                        color: 'var(--text)'
                      }}
                    />
                  </div>
                </div>

                <div
                  className="flex flex-col gap-2 p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div className="text-[13px] font-medium">自定义 LibreOffice soffice.exe 路径（可选）</div>
                  <input
                    value={sofficeDraft}
                    onChange={(e) => setSofficeDraft(e.target.value)}
                    onBlur={() =>
                      void updateSettings({
                        toolchain: { customSofficePath: sofficeDraft }
                      }).then(runDetectToolchain)
                    }
                    placeholder="例如 C:\Program Files\LibreOffice\program\soffice.exe"
                    className="w-full px-2.5 py-1.5 rounded-[8px] text-[12px] font-mono outline-none"
                    style={{
                      background: 'var(--surface)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text)'
                    }}
                  />
                </div>

                <div
                  className="p-3 rounded-[10px]"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div className="text-[12.5px] font-semibold mb-1" style={{ color: 'var(--text-soft)' }}>
                    Phase 4 AI 通道预留（DeepSeek / Magpie）
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    后续接入 DeepSeek API Key（系统加密凭据）与本地 Magpie 网关（默认端点 127.0.0.1:3425/v1）后也将统一归口于本页签配置。
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
