import React, { useEffect } from 'react';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import { TopBar } from './components/layout/TopBar';
import { ActivityBar } from './components/layout/ActivityBar';
import { LeftSidebar } from './components/layout/LeftSidebar';
import { MainStage } from './components/layout/MainStage';
import { RightSidebar } from './components/layout/RightSidebar';
import { StatusBar } from './components/layout/StatusBar';
import { GapResizer } from './components/layout/GapResizer';
import { CommandPalette } from './components/layout/CommandPalette';
import { SettingsModal } from './components/layout/SettingsModal';
import { WelcomeScreen } from './components/layout/WelcomeScreen';

export const App: React.FC = () => {
  const {
    workspaceRoot,
    leftSidebarWidth,
    rightSidebarWidth,
    leftCollapsed,
    rightCollapsed,
    zenMode,
    toastMessage,
    settingsModalOpen,
    initApp,
    applyFsChange,
    handleAiStreamChunk,
    applyBrowserTabs,
    applyBrowserDownload,
    handleBrowserSelectionAction,
    setLeftSidebarWidth,
    setRightSidebarWidth,
    setCommandPaletteOpen,
    setSettingsModalOpen,
    toggleZenMode
  } = useWorkspaceStore();

  useEffect(() => {
    void initApp();
    const unsubFs = window.learningAssist.workspace.onFsChanged((ev) => {
      applyFsChange(ev.tree, ev.tagsByFile);
    });
    const unsubAi = window.learningAssist.ai.onStreamChunk(handleAiStreamChunk);
    const unsubTabs = window.learningAssist.browser.onTabsChanged((payload) => {
      applyBrowserTabs(payload.tabs, payload.activeTabId);
    });
    const unsubDl = window.learningAssist.browser.onDownloadUpdated(applyBrowserDownload);
    const unsubSel = window.learningAssist.browser.onSelectionAction(handleBrowserSelectionAction);

    return () => {
      unsubFs();
      unsubAi();
      unsubTabs();
      unsubDl();
      unsubSel();
    };
  }, [
    initApp,
    applyFsChange,
    handleAiStreamChunk,
    applyBrowserTabs,
    applyBrowserDownload,
    handleBrowserSelectionAction
  ]);

  // Global keyboard shortcuts (Ctrl+K / Ctrl+P / Ctrl+, / F11 / Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p')) {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsModalOpen(!settingsModalOpen);
      } else if (e.key === 'F11') {
        e.preventDefault();
        toggleZenMode();
      } else if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
        setSettingsModalOpen(false);
        if (zenMode) toggleZenMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zenMode, settingsModalOpen, setCommandPaletteOpen, setSettingsModalOpen, toggleZenMode]);

  return (
    <div
      className="flex flex-col w-screen h-screen"
      style={{ padding: 'var(--canvas-pad)', gap: 'var(--island-gap)' }}
    >
      {!zenMode && <TopBar />}

      {!workspaceRoot ? (
        <WelcomeScreen />
      ) : (
        <div className="flex-1 flex min-h-0 items-stretch">
          {!zenMode && <ActivityBar />}

          {!zenMode && !leftCollapsed && (
            <>
              <LeftSidebar />
              <GapResizer
                title="拖拽调整左侧边栏宽度"
                onDragStart={() => leftSidebarWidth}
                onDragDelta={(dx, startW) => {
                  setLeftSidebarWidth(Math.max(190, Math.min(440, startW + dx)));
                }}
              />
            </>
          )}

          <MainStage />

          {!zenMode && !rightCollapsed && (
            <>
              <GapResizer
                title="拖拽调整右侧栏宽度"
                onDragStart={() => rightSidebarWidth}
                onDragDelta={(dx, startW) => {
                  setRightSidebarWidth(Math.max(230, Math.min(480, startW - dx)));
                }}
              />
              <RightSidebar />
            </>
          )}
        </div>
      )}

      {!zenMode && <StatusBar />}

      <CommandPalette />
      <SettingsModal />

      {toastMessage && (
        <div
          className="fixed bottom-12 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full text-[12px] font-medium text-white shadow-lg pointer-events-none"
          style={{ background: '#0f172a' }}
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
};

export default App;
