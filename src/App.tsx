import React, { Suspense, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import { TopBar } from './components/layout/TopBar';
import { ActivityBar } from './components/layout/ActivityBar';
import { LeftSidebar } from './components/layout/LeftSidebar';
import { MainStage } from './components/layout/MainStage';
import { RightSidebar } from './components/layout/RightSidebar';
import { StatusBar } from './components/layout/StatusBar';
import { GapResizer } from './components/layout/GapResizer';
import { WelcomeScreen } from './components/layout/WelcomeScreen';

const CommandPalette = React.lazy(() =>
  import('./components/layout/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const SettingsModal = React.lazy(() =>
  import('./components/layout/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);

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
    commandPaletteOpen,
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
  } = useWorkspaceStore(
    useShallow((s) => ({
      workspaceRoot: s.workspaceRoot,
      leftSidebarWidth: s.leftSidebarWidth,
      rightSidebarWidth: s.rightSidebarWidth,
      leftCollapsed: s.leftCollapsed,
      rightCollapsed: s.rightCollapsed,
      zenMode: s.zenMode,
      toastMessage: s.toastMessage,
      settingsModalOpen: s.settingsModalOpen,
      commandPaletteOpen: s.commandPaletteOpen,
      initApp: s.initApp,
      applyFsChange: s.applyFsChange,
      handleAiStreamChunk: s.handleAiStreamChunk,
      applyBrowserTabs: s.applyBrowserTabs,
      applyBrowserDownload: s.applyBrowserDownload,
      handleBrowserSelectionAction: s.handleBrowserSelectionAction,
      setLeftSidebarWidth: s.setLeftSidebarWidth,
      setRightSidebarWidth: s.setRightSidebarWidth,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      setSettingsModalOpen: s.setSettingsModalOpen,
      toggleZenMode: s.toggleZenMode
    }))
  );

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

      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      )}
      {settingsModalOpen && (
        <Suspense fallback={null}>
          <SettingsModal />
        </Suspense>
      )}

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
