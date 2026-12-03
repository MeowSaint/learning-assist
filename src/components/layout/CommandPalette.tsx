import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Search } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { THEME_LIST } from '../../styles/themes';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { FileNode } from '../../types/ipc';

interface CommandItem {
  id: string;
  label: string;
  badge: string;
  run: () => void;
}

function collectFiles(nodes: FileNode[]): FileNode[] {
  const res: FileNode[] = [];
  for (const n of nodes) {
    if (n.kind === 'file') res.push(n);
    if (n.children) res.push(...collectFiles(n.children));
  }
  return res;
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    workspaceRoot,
    tree,
    vimEnabled,
    setCommandPaletteOpen,
    setSettingsModalOpen,
    openFile,
    openPlanner,
    openBrowser,
    setRightTab,
    clipCurrentWebPage,
    updateSettings,
    openDirectoryDialog,
    closeWorkspace,
    createSampleWorkspace,
    setTheme,
    setDensity,
    setVimEnabled,
    toggleSplit,
    toggleZenMode,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      commandPaletteOpen: s.commandPaletteOpen,
      workspaceRoot: s.workspaceRoot,
      tree: s.tree,
      vimEnabled: s.vimEnabled,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      setSettingsModalOpen: s.setSettingsModalOpen,
      openFile: s.openFile,
      openPlanner: s.openPlanner,
      openBrowser: s.openBrowser,
      setRightTab: s.setRightTab,
      clipCurrentWebPage: s.clipCurrentWebPage,
      updateSettings: s.updateSettings,
      openDirectoryDialog: s.openDirectoryDialog,
      closeWorkspace: s.closeWorkspace,
      createSampleWorkspace: s.createSampleWorkspace,
      setTheme: s.setTheme,
      setDensity: s.setDensity,
      setVimEnabled: s.setVimEnabled,
      toggleSplit: s.toggleSplit,
      toggleZenMode: s.toggleZenMode,
      showToast: s.showToast
    }))
  );

  const [query, setQuery] = useState('');

  useEffect(() => {
    if (commandPaletteOpen) setQuery('');
  }, [commandPaletteOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const fileCommands: CommandItem[] = collectFiles(tree).map((f) => ({
      id: `file:${f.relPath}`,
      label: `打开文件：${f.relPath}`,
      badge: (f.ext || 'FILE').toUpperCase(),
      run: () => openFile(f.relPath)
    }));

    const themeCommands: CommandItem[] = THEME_LIST.map((t) => ({
      id: `theme:${t.id}`,
      label: `切换画布主题：${t.name}`,
      badge: '主题',
      run: () => setTheme(t.id)
    }));

    const actionCommands: CommandItem[] = [
      ...(workspaceRoot
        ? [
            {
              id: 'ws:home',
              label: '返回初始欢迎页（关闭当前工作区）',
              badge: '工作区',
              run: () => void closeWorkspace()
            }
          ]
        : []),
      {
        id: 'ws:open',
        label: '打开其他本地学习目录...',
        badge: '工作区',
        run: () => void openDirectoryDialog()
      },
      {
        id: 'ws:sample',
        label: '一键生成示例学习工作区',
        badge: '工作区',
        run: () => void createSampleWorkspace()
      },
      {
        id: 'planner:tree',
        label: '打开学习规划（大纲 / 看板 / 甘特图）',
        badge: '规划',
        run: () => openPlanner(undefined, 'tree')
      },
      {
        id: 'planner:dashboard',
        label: '打开学习进度与诊断仪表盘（燃尽图）',
        badge: '规划',
        run: () => openPlanner(undefined, 'dashboard')
      },
      {
        id: 'browser:open',
        label: '打开内置学习浏览器（WebContentsView）',
        badge: '浏览器',
        run: () => void openBrowser()
      },
      {
        id: 'browser:clip',
        label: '一键剪藏当前网页为 Markdown 笔记 (Web Clipper)',
        badge: '剪藏',
        run: () => void clipCurrentWebPage()
      },
      {
        id: 'ai:open',
        label: '打开右侧 AI 学习助手（DeepSeek / Magpie）',
        badge: 'AI',
        run: () => setRightTab('ai')
      },
      {
        id: 'ai:deepseek',
        label: '切换 AI 通道为 DeepSeek 官方',
        badge: 'AI',
        run: () => void updateSettings({ ai: { activeProvider: 'deepseek' } })
      },
      {
        id: 'ai:magpie',
        label: '切换 AI 通道为 Magpie 本地网关',
        badge: 'AI',
        run: () => void updateSettings({ ai: { activeProvider: 'magpie' } })
      },
      {
        id: 'app:settings',
        label: '打开软件设置中心 (Ctrl+,)',
        badge: '设置',
        run: () => setSettingsModalOpen(true)
      },
      {
        id: 'act:split',
        label: '切换单屏 / 双卡片分屏布局',
        badge: '布局',
        run: () => toggleSplit()
      },
      {
        id: 'act:vim',
        label: `切换编辑键位（当前：${vimEnabled ? 'Vim 模式' : '标准模式'}）`,
        badge: '编辑',
        run: () => setVimEnabled(!vimEnabled)
      },
      {
        id: 'act:zen',
        label: '进入 / 退出 专注模式 (F11)',
        badge: '视图',
        run: () => toggleZenMode()
      },
      {
        id: 'act:density-compact',
        label: '间距密度：紧凑模式',
        badge: '密度',
        run: () => setDensity('compact')
      },
      {
        id: 'act:density-comfortable',
        label: '间距密度：舒适模式',
        badge: '密度',
        run: () => setDensity('comfortable')
      },
      {
        id: 'act:density-spacious',
        label: '间距密度：宽松模式',
        badge: '密度',
        run: () => setDensity('spacious')
      },
      {
        id: 'act:reindex',
        label: '重建 SQLite FTS5 全文检索索引',
        badge: '索引',
        run: () => {
          void window.learningAssist.db.reindex().then((n) => showToast(`已索引 ${n} 个文件`));
        }
      }
    ];

    const all = [...fileCommands, ...actionCommands, ...themeCommands];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 18);
    return all.filter(
      (item) => item.label.toLowerCase().includes(q) || item.badge.toLowerCase().includes(q)
    );
  }, [
    workspaceRoot,
    tree,
    query,
    vimEnabled,
    openFile,
    setCommandPaletteOpen,
    setSettingsModalOpen,
    openFile,
    openPlanner,
    openBrowser,
    setRightTab,
    clipCurrentWebPage,
    updateSettings,
    openDirectoryDialog,
    setSettingsModalOpen,
    setTheme,
    setDensity,
    setVimEnabled,
    toggleSplit,
    toggleZenMode,
    showToast
  ]);

  if (!commandPaletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-start justify-center pt-[12vh] px-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="island w-full max-w-[540px] p-3 flex flex-col gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-soft)' }}
          />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setCommandPaletteOpen(false);
              if (e.key === 'Enter' && items[0]) {
                items[0].run();
                setCommandPaletteOpen(false);
              }
            }}
            placeholder="搜索文件、切换主题、切换 Vim 或布局命令..."
            className="w-full pl-9 pr-3 py-2 rounded-[9px] text-[13px] outline-none"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text)'
            }}
          />
        </div>

        <div className="max-h-[340px] overflow-y-auto flex flex-col gap-0.5">
          {items.length === 0 ? (
            <div className="py-6 text-center text-[12px]" style={{ color: 'var(--text-soft)' }}>
              没有匹配的命令或文件
            </div>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  item.run();
                  setCommandPaletteOpen(false);
                }}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-[8px] text-left text-[12.5px] cursor-pointer border-none bg-transparent hover:bg-black/5"
                style={{ color: 'var(--text)' }}
              >
                <span className="flex items-center gap-2 truncate">
                  <FileText size={13} style={{ color: 'var(--accent)' }} className="shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                <span
                  className="text-[10.5px] px-2 py-0.5 rounded shrink-0 font-semibold"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-muted)'
                  }}
                >
                  {item.badge}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
