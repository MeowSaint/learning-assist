import React from 'react';
import {
  CalendarCheck,
  Columns2,
  Files,
  FolderOpen,
  Globe,
  PanelRight,
  Search,
  Settings,
  Sparkles,
  Tags
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type { LeftSidebarTab } from '../../types/ipc';
import { BROWSER_TAB_ID, useWorkspaceStore } from '../../stores/useWorkspaceStore';

export const ActivityBar: React.FC = () => {
  const {
    leftTab,
    leftCollapsed,
    rightTab,
    rightCollapsed,
    splitEnabled,
    activePaneTab,
    setLeftTab,
    setRightTab,
    toggleLeftCollapsed,
    toggleRightCollapsed,
    toggleSplit,
    openBrowser,
    openDirectoryDialog,
    setSettingsModalOpen
  } = useWorkspaceStore(
    useShallow((s) => ({
      leftTab: s.leftTab,
      leftCollapsed: s.leftCollapsed,
      rightTab: s.rightTab,
      rightCollapsed: s.rightCollapsed,
      splitEnabled: s.splitEnabled,
      activePaneTab: s.panes[s.activePane].activeTab,
      setLeftTab: s.setLeftTab,
      setRightTab: s.setRightTab,
      toggleLeftCollapsed: s.toggleLeftCollapsed,
      toggleRightCollapsed: s.toggleRightCollapsed,
      toggleSplit: s.toggleSplit,
      openBrowser: s.openBrowser,
      openDirectoryDialog: s.openDirectoryDialog,
      setSettingsModalOpen: s.setSettingsModalOpen
    }))
  );

  const btnStyle = (active: boolean): React.CSSProperties => ({
    background: active ? 'var(--accent-soft)' : 'transparent',
    color: active ? 'var(--accent)' : 'var(--text-muted)'
  });

  const handleLeftClick = (tab: LeftSidebarTab) => {
    if (!leftCollapsed && leftTab === tab) {
      toggleLeftCollapsed(true);
    } else {
      setLeftTab(tab);
    }
  };

  return (
    <aside
      className="island flex flex-col items-center shrink-0 py-2.5 px-1.5 gap-2"
      style={{ width: 50, marginRight: 'var(--island-gap)' }}
    >
      <button
        onClick={() => handleLeftClick('files')}
        title="文件资源树"
        className="grid place-items-center w-[36px] h-[36px] rounded-[10px] border-none cursor-pointer transition-colors"
        style={btnStyle(!leftCollapsed && leftTab === 'files')}
      >
        <Files size={18} />
      </button>

      <button
        onClick={() => handleLeftClick('planner')}
        title="学习项目与规划"
        className="grid place-items-center w-[36px] h-[36px] rounded-[10px] border-none cursor-pointer transition-colors"
        style={btnStyle(!leftCollapsed && leftTab === 'planner')}
      >
        <CalendarCheck size={18} />
      </button>

      <button
        onClick={() => handleLeftClick('search')}
        title="SQLite FTS5 全文搜索"
        className="grid place-items-center w-[36px] h-[36px] rounded-[10px] border-none cursor-pointer transition-colors"
        style={btnStyle(!leftCollapsed && leftTab === 'search')}
      >
        <Search size={18} />
      </button>

      <button
        onClick={() => handleLeftClick('tags')}
        title="标签与分类"
        className="grid place-items-center w-[36px] h-[36px] rounded-[10px] border-none cursor-pointer transition-colors"
        style={btnStyle(!leftCollapsed && leftTab === 'tags')}
      >
        <Tags size={18} />
      </button>

      <button
        onClick={() => void openBrowser()}
        title="内置学习浏览器与 Web Clipper"
        className="grid place-items-center w-[36px] h-[36px] rounded-[10px] border-none cursor-pointer transition-colors"
        style={btnStyle(activePaneTab === BROWSER_TAB_ID)}
      >
        <Globe size={18} />
      </button>

      <button
        onClick={() => {
          if (!rightCollapsed && rightTab === 'ai') {
            toggleRightCollapsed(true);
          } else {
            setRightTab('ai');
          }
        }}
        title="AI 学习助手（DeepSeek / Magpie）"
        className="grid place-items-center w-[36px] h-[36px] rounded-[10px] border-none cursor-pointer transition-colors"
        style={btnStyle(!rightCollapsed && rightTab === 'ai')}
      >
        <Sparkles size={18} />
      </button>

      <div className="flex-1" />

      <button
        onClick={() => toggleSplit()}
        title="切换单屏 / 双卡片分屏"
        className="grid place-items-center w-[36px] h-[36px] rounded-[10px] border-none cursor-pointer transition-colors"
        style={btnStyle(splitEnabled)}
      >
        <Columns2 size={18} />
      </button>

      <button
        onClick={() => toggleRightCollapsed()}
        title="显示 / 收起右侧大纲与批注面板"
        className="grid place-items-center w-[36px] h-[36px] rounded-[10px] border-none cursor-pointer transition-colors"
        style={btnStyle(!rightCollapsed)}
      >
        <PanelRight size={18} />
      </button>

      <button
        onClick={() => void openDirectoryDialog()}
        title="切换工作区文件夹"
        className="grid place-items-center w-[36px] h-[36px] rounded-[10px] border-none cursor-pointer transition-colors"
        style={{ background: 'transparent', color: 'var(--text-muted)' }}
      >
        <FolderOpen size={18} />
      </button>

      <button
        onClick={() => setSettingsModalOpen(true)}
        title="软件设置 (Ctrl+,)"
        className="grid place-items-center w-[36px] h-[36px] rounded-[10px] border-none cursor-pointer transition-colors"
        style={{ background: 'transparent', color: 'var(--text-muted)' }}
      >
        <Settings size={18} />
      </button>
    </aside>
  );
};
