import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Bug,
  Download,
  FileDown,
  Globe,
  Home,
  Plus,
  RotateCw,
  Scissors,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { BROWSER_TAB_ID, useWorkspaceStore, type PaneId } from '../../stores/useWorkspaceStore';
import type { BrowserBounds, FileNode } from '../../types/ipc';

interface BrowserPaneProps {
  paneId: PaneId;
}

function collectFolders(nodes: FileNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.kind === 'folder') {
      out.push(n.relPath);
      if (n.children) out.push(...collectFolders(n.children));
    }
  }
  return out;
}

export const BrowserPane: React.FC<BrowserPaneProps> = ({ paneId }) => {
  const {
    panes,
    tree,
    settings,
    density,
    zenMode,
    leftCollapsed,
    rightCollapsed,
    leftSidebarWidth,
    rightSidebarWidth,
    splitEnabled,
    splitRatio,
    settingsModalOpen,
    commandPaletteOpen,
    workspaceMenuOpen,
    browserTabs,
    activeBrowserTabId,
    browserBookmarks,
    browserDownloads,
    clipCurrentWebPage,
    addBrowserBookmark,
    deleteBrowserBookmark,
    loadBrowserBookmarks,
    askAiWithSelection,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      panes: s.panes,
      tree: s.tree,
      settings: s.settings,
      density: s.density,
      zenMode: s.zenMode,
      leftCollapsed: s.leftCollapsed,
      rightCollapsed: s.rightCollapsed,
      leftSidebarWidth: s.leftSidebarWidth,
      rightSidebarWidth: s.rightSidebarWidth,
      splitEnabled: s.splitEnabled,
      splitRatio: s.splitRatio,
      settingsModalOpen: s.settingsModalOpen,
      commandPaletteOpen: s.commandPaletteOpen,
      workspaceMenuOpen: s.workspaceMenuOpen,
      browserTabs: s.browserTabs,
      activeBrowserTabId: s.activeBrowserTabId,
      browserBookmarks: s.browserBookmarks,
      browserDownloads: s.browserDownloads,
      clipCurrentWebPage: s.clipCurrentWebPage,
      addBrowserBookmark: s.addBrowserBookmark,
      deleteBrowserBookmark: s.deleteBrowserBookmark,
      loadBrowserBookmarks: s.loadBrowserBookmarks,
      askAiWithSelection: s.askAiWithSelection,
      showToast: s.showToast
    }))
  );

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const lastBoundsRef = useRef<BrowserBounds | null>(null);

  const activeTab = useMemo(
    () => browserTabs.find((t) => t.id === activeBrowserTabId) ?? browserTabs[0] ?? null,
    [browserTabs, activeBrowserTabId]
  );

  const [urlInput, setUrlInput] = useState(activeTab?.url ?? settings.browser.homeUrl);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [clipping, setClipping] = useState(false);
  const [downloadDir, setDownloadDir] = useState(settings.browser.downloadSubfolder);

  useEffect(() => {
    setDownloadDir(settings.browser.downloadSubfolder);
  }, [settings.browser.downloadSubfolder]);

  useEffect(() => {
    if (activeTab?.url) {
      setUrlInput(activeTab.url);
    }
  }, [activeTab?.id, activeTab?.url]);

  useEffect(() => {
    void loadBrowserBookmarks();
    void window.learningAssist.browser.getTabs().then((snap) => {
      useWorkspaceStore.getState().applyBrowserTabs(snap.tabs, snap.activeTabId);
      if (snap.tabs.length === 0) {
        void window.learningAssist.browser.createTab(settings.browser.homeUrl);
      }
    });
  }, [loadBrowserBookmarks, settings.browser.homeUrl]);

  const isVisibleInPane = panes[paneId].activeTab === BROWSER_TAB_ID;
  const overlayHidden =
    !isVisibleInPane ||
    settingsModalOpen ||
    commandPaletteOpen ||
    workspaceMenuOpen ||
    downloadsOpen;

  const syncBounds = useCallback(() => {
    const el = viewportRef.current;
    if (!el || overlayHidden) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    const radius = density === 'compact' ? 8 : density === 'spacious' ? 14 : 10;
    const nextBounds: BrowserBounds = {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      radius
    };
    const prev = lastBoundsRef.current;
    if (
      prev &&
      prev.x === nextBounds.x &&
      prev.y === nextBounds.y &&
      prev.width === nextBounds.width &&
      prev.height === nextBounds.height &&
      prev.radius === nextBounds.radius
    ) {
      return;
    }
    lastBoundsRef.current = nextBounds;
    void window.learningAssist.browser.setBounds(nextBounds);
  }, [overlayHidden, density]);

  useEffect(() => {
    if (overlayHidden) {
      lastBoundsRef.current = null;
    }
    void window.learningAssist.browser.setVisible(!overlayHidden);
    if (!overlayHidden) {
      const raf = requestAnimationFrame(syncBounds);
      return () => cancelAnimationFrame(raf);
    }
  }, [
    overlayHidden,
    syncBounds,
    zenMode,
    leftCollapsed,
    rightCollapsed,
    leftSidebarWidth,
    rightSidebarWidth,
    splitEnabled,
    splitRatio
  ]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => syncBounds());
    ro.observe(el);
    window.addEventListener('resize', syncBounds);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncBounds);
    };
  }, [syncBounds]);

  useEffect(() => {
    return () => {
      void window.learningAssist.browser.setVisible(false);
    };
  }, []);

  const folderOptions = useMemo(() => {
    const folders = collectFolders(tree);
    const set = new Set<string>([settings.browser.downloadSubfolder, ...folders]);
    return Array.from(set).filter(Boolean);
  }, [tree, settings.browser.downloadSubfolder]);

  const isBookmarked = Boolean(
    activeTab && browserBookmarks.some((bm) => bm.url === activeTab.url)
  );

  const handleToggleBookmark = () => {
    if (!activeTab?.url) return;
    const existing = browserBookmarks.find((bm) => bm.url === activeTab.url);
    if (existing) {
      void deleteBrowserBookmark(existing.id);
      showToast('已移除当前网页书签');
    } else {
      void addBrowserBookmark(activeTab.title || activeTab.url, activeTab.url);
    }
  };

  const handleClip = async () => {
    setClipping(true);
    try {
      await clipCurrentWebPage(settings.browser.clipsSubfolder);
    } catch (err) {
      showToast(`剪藏失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setClipping(false);
    }
  };

  const handleAskAiPage = async () => {
    try {
      const ctx = await window.learningAssist.browser.extractPageContext();
      if (!ctx || !ctx.text.trim()) {
        showToast('未能提取当前网页文本内容');
        return;
      }
      askAiWithSelection(
        ctx.text,
        `网页: ${ctx.title} (${ctx.url})`,
        '请帮我总结这篇网页的核心要点、关键结论与技术细节：'
      );
    } catch (err) {
      showToast(`提取网页失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const progressingCount = browserDownloads.filter((d) => d.state === 'progressing').length;

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
      {/* 浏览器多标签条 */}
      <div
        className="flex items-center gap-1 px-2.5 py-1.5 shrink-0 overflow-x-auto"
        style={{
          background: 'var(--surface-alt)',
          borderBottom: '1px solid var(--border)'
        }}
      >
        {browserTabs.map((t) => {
          const selected = t.id === (activeTab?.id ?? null);
          return (
            <div
              key={t.id}
              onClick={() => void window.learningAssist.browser.activateTab(t.id)}
              title={t.url}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-[11.5px] cursor-pointer max-w-[180px] shrink-0 transition-colors"
              style={{
                background: selected ? 'var(--surface)' : 'transparent',
                color: selected ? 'var(--accent)' : 'var(--text-muted)',
                border: selected ? '1px solid var(--border)' : '1px solid transparent',
                fontWeight: selected ? 600 : 500
              }}
            >
              <Globe size={11} className={t.isLoading ? 'animate-spin shrink-0' : 'shrink-0'} />
              <span className="truncate">{t.title || t.url || '新标签页'}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void window.learningAssist.browser.closeTab(t.id);
                }}
                className="grid place-items-center w-3.5 h-3.5 rounded hover:bg-black/10 border-none bg-transparent cursor-pointer shrink-0"
                style={{ color: 'var(--text-soft)' }}
              >
                <X size={10} />
              </button>
            </div>
          );
        })}

        <button
          onClick={() => void window.learningAssist.browser.createTab(settings.browser.homeUrl)}
          title="新建浏览器标签页"
          className="grid place-items-center w-6 h-6 rounded-[6px] cursor-pointer shrink-0"
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <Plus size={12} />
        </button>
      </div>

      {/* 地址栏与增强工具条 */}
      <div
        className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 shrink-0"
        style={{
          background: 'var(--surface)',
          borderBottom: '1px solid var(--border)'
        }}
      >
        <button
          onClick={() => void window.learningAssist.browser.goBack(activeTab?.id)}
          disabled={!activeTab?.canGoBack}
          title="后退"
          className="grid place-items-center w-7 h-7 rounded-[7px] cursor-pointer disabled:opacity-40"
          style={{
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <ArrowLeft size={13} />
        </button>
        <button
          onClick={() => void window.learningAssist.browser.goForward(activeTab?.id)}
          disabled={!activeTab?.canGoForward}
          title="前进"
          className="grid place-items-center w-7 h-7 rounded-[7px] cursor-pointer disabled:opacity-40"
          style={{
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <ArrowRight size={13} />
        </button>
        <button
          onClick={() => void window.learningAssist.browser.reload(activeTab?.id)}
          title="刷新当前页"
          className="grid place-items-center w-7 h-7 rounded-[7px] cursor-pointer"
          style={{
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <RotateCw size={12} className={activeTab?.isLoading ? 'animate-spin' : ''} />
        </button>
        <button
          onClick={() =>
            void window.learningAssist.browser.navigate(settings.browser.homeUrl, activeTab?.id)
          }
          title="返回主页"
          className="grid place-items-center w-7 h-7 rounded-[7px] cursor-pointer"
          style={{
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <Home size={12} />
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (activeTab) {
              void window.learningAssist.browser.navigate(urlInput, activeTab.id);
            } else {
              void window.learningAssist.browser.createTab(urlInput);
            }
          }}
          className="flex-1 min-w-[170px]"
        >
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="输入网址（如 arxiv.org）或搜索关键词..."
            className="w-full px-2.5 py-1 rounded-[7px] text-[12px] outline-none"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text)'
            }}
          />
        </form>

        <button
          onClick={handleToggleBookmark}
          title={isBookmarked ? '移除书签' : '添加到项目书签'}
          className="grid place-items-center w-7 h-7 rounded-[7px] cursor-pointer"
          style={{
            background: isBookmarked ? 'var(--amber-soft)' : 'var(--surface-alt)',
            border: `1px solid ${isBookmarked ? 'var(--amber)' : 'var(--border)'}`,
            color: isBookmarked ? 'var(--amber)' : 'var(--text-muted)'
          }}
        >
          <Bookmark size={12} />
        </button>

        <button
          onClick={() => {
            if (findOpen) {
              void window.learningAssist.browser.stopFindInPage(activeTab?.id);
            }
            setFindOpen((v) => !v);
          }}
          title="页内查找"
          className="grid place-items-center w-7 h-7 rounded-[7px] cursor-pointer"
          style={{
            background: findOpen ? 'var(--accent-soft)' : 'var(--surface-alt)',
            border: `1px solid ${findOpen ? 'var(--accent)' : 'var(--border)'}`,
            color: findOpen ? 'var(--accent)' : 'var(--text-muted)'
          }}
        >
          <Search size={12} />
        </button>

        <div className="hidden xl:flex items-center gap-0.5">
          <button
            onClick={() =>
              activeTab &&
              void window.learningAssist.browser.setZoom(activeTab.zoomFactor - 0.1, activeTab.id)
            }
            title="缩小页面"
            className="grid place-items-center w-6 h-7 rounded-[6px] cursor-pointer"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            <ZoomOut size={11} />
          </button>
          <span className="text-[10.5px] px-1 font-mono" style={{ color: 'var(--text-soft)' }}>
            {Math.round((activeTab?.zoomFactor ?? 1) * 100)}%
          </span>
          <button
            onClick={() =>
              activeTab &&
              void window.learningAssist.browser.setZoom(activeTab.zoomFactor + 0.1, activeTab.id)
            }
            title="放大页面"
            className="grid place-items-center w-6 h-7 rounded-[6px] cursor-pointer"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            <ZoomIn size={11} />
          </button>
        </div>

        <button
          onClick={() => void handleClip()}
          disabled={clipping || !activeTab}
          title={`一键网页剪藏为 Markdown 并存入 ${settings.browser.clipsSubfolder}/`}
          className="flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11.5px] font-semibold text-white cursor-pointer border-none disabled:opacity-50"
          style={{ background: 'var(--accent)' }}
        >
          <Scissors size={12} />
          <span>{clipping ? '剪藏中...' : '剪藏'}</span>
        </button>

        <button
          onClick={() => void handleAskAiPage()}
          disabled={!activeTab}
          title="提取当前网页正文并发送给右侧 AI 助手解读"
          className="flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11.5px] font-semibold cursor-pointer"
          style={{
            background: 'var(--accent-soft)',
            color: 'var(--accent)',
            border: '1px solid var(--accent)'
          }}
        >
          <Sparkles size={12} />
          <span>问 AI</span>
        </button>

        <button
          onClick={() => setDownloadsOpen((v) => !v)}
          title="项目定向下载目录与下载记录"
          className="relative flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11px] cursor-pointer"
          style={{
            background: downloadsOpen ? 'var(--accent-soft)' : 'var(--surface-alt)',
            border: `1px solid ${downloadsOpen ? 'var(--accent)' : 'var(--border)'}`,
            color: downloadsOpen ? 'var(--accent)' : 'var(--text-muted)'
          }}
        >
          <Download size={12} />
          <span className="hidden md:inline max-w-[80px] truncate">{downloadDir}</span>
          {(progressingCount > 0 || browserDownloads.length > 0) && (
            <span
              className="px-1 rounded-full text-[9.5px] font-mono"
              style={{
                background: progressingCount > 0 ? 'var(--green)' : 'var(--border-strong)',
                color: progressingCount > 0 ? '#fff' : 'var(--text)'
              }}
            >
              {progressingCount > 0 ? progressingCount : browserDownloads.length}
            </span>
          )}
        </button>

        <button
          onClick={() => void window.learningAssist.browser.toggleDevTools(activeTab?.id)}
          title="开启 / 关闭网页开发者工具 (DevTools)"
          className="grid place-items-center w-7 h-7 rounded-[7px] cursor-pointer"
          style={{
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <Bug size={12} />
        </button>
      </div>

      {/* 书签快捷条 */}
      {browserBookmarks.length > 0 && (
        <div
          className="flex items-center gap-1.5 px-2.5 py-1 overflow-x-auto shrink-0"
          style={{
            background: 'var(--surface-alt)',
            borderBottom: '1px solid var(--border)'
          }}
        >
          <span className="text-[10.5px] shrink-0" style={{ color: 'var(--text-soft)' }}>
            书签:
          </span>
          {browserBookmarks.map((bm) => (
            <div
              key={bm.id}
              onClick={() => {
                if (activeTab) {
                  void window.learningAssist.browser.navigate(bm.url, activeTab.id);
                } else {
                  void window.learningAssist.browser.createTab(bm.url);
                }
              }}
              title={bm.url}
              className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] cursor-pointer shrink-0"
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)'
              }}
            >
              <span className="max-w-[110px] truncate">{bm.title}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void deleteBrowserBookmark(bm.id);
                }}
                className="border-none bg-transparent cursor-pointer p-0 text-[10px]"
                style={{ color: 'var(--text-soft)' }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 页内查找条 */}
      {findOpen && (
        <div
          className="flex items-center gap-2 px-3 py-1.5 shrink-0"
          style={{
            background: 'var(--surface-alt)',
            borderBottom: '1px solid var(--border)'
          }}
        >
          <Search size={12} style={{ color: 'var(--text-soft)' }} />
          <input
            autoFocus
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              void window.learningAssist.browser.findInPage(e.target.value, true, activeTab?.id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                void window.learningAssist.browser.findInPage(
                  findQuery,
                  !e.shiftKey,
                  activeTab?.id
                );
              } else if (e.key === 'Escape') {
                setFindOpen(false);
                void window.learningAssist.browser.stopFindInPage(activeTab?.id);
              }
            }}
            placeholder="在当前网页中查找（Enter 下一个 / Shift+Enter 上一个）"
            className="flex-1 px-2 py-0.5 rounded text-[12px] outline-none"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              color: 'var(--text)'
            }}
          />
          <button
            onClick={() => {
              setFindOpen(false);
              void window.learningAssist.browser.stopFindInPage(activeTab?.id);
            }}
            className="px-2 py-0.5 rounded text-[11px] cursor-pointer"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            关闭
          </button>
        </div>
      )}

      {/* WebContentsView 宿主容器 */}
      <div
        ref={viewportRef}
        className="flex-1 min-h-0 relative flex items-center justify-center"
        style={{ background: 'var(--surface-alt)' }}
      >
        {overlayHidden && !downloadsOpen && (
          <div className="text-[12px] px-4 py-2 rounded-[10px]" style={{ color: 'var(--text-soft)' }}>
            已临时隐藏原生网页层，关闭上方弹窗后自动恢复显示
          </div>
        )}

        {downloadsOpen && (
          <div
            className="w-full max-w-[440px] max-h-[85%] overflow-y-auto p-4 rounded-[12px] flex flex-col gap-3 shadow-xl"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border-strong)'
            }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-[13px]">
                <FileDown size={15} style={{ color: 'var(--accent)' }} />
                <span>项目定向下载管理</span>
              </div>
              <button
                onClick={() => setDownloadsOpen(false)}
                className="px-2 py-0.5 rounded text-[11px] cursor-pointer"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                返回网页
              </button>
            </div>

            <div className="flex items-center gap-2 text-[12px]">
              <span style={{ color: 'var(--text-muted)' }}>保存到工作区目录：</span>
              <select
                value={downloadDir}
                onChange={(e) => {
                  const val = e.target.value;
                  setDownloadDir(val);
                  void window.learningAssist.browser.setDownloadTargetDir(val);
                  showToast(`浏览器后续下载将自动存入 ${val}/`);
                }}
                className="flex-1 px-2 py-1 rounded-[7px] text-[12px] outline-none"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)'
                }}
              >
                {folderOptions.map((f) => (
                  <option key={f} value={f}>
                    {f}/
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              {browserDownloads.length === 0 ? (
                <div className="text-[12px] py-4 text-center" style={{ color: 'var(--text-soft)' }}>
                  暂无下载记录。在网页点击任意 PDF/课件链接将自动拦截保存至工作区。
                </div>
              ) : (
                browserDownloads.map((dl) => {
                  const pct =
                    dl.totalBytes > 0
                      ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100))
                      : dl.state === 'completed'
                      ? 100
                      : 0;
                  return (
                    <div
                      key={dl.id}
                      className="p-2.5 rounded-[8px] flex flex-col gap-1"
                      style={{
                        background: 'var(--surface-alt)',
                        border: '1px solid var(--border)'
                      }}
                    >
                      <div className="flex items-center justify-between text-[12px] font-medium">
                        <span className="truncate">{dl.filename}</span>
                        <span
                          className="text-[10.5px] shrink-0"
                          style={{
                            color:
                              dl.state === 'completed'
                                ? 'var(--green)'
                                : dl.state === 'progressing'
                                ? 'var(--accent)'
                                : '#dc2626'
                          }}
                        >
                          {dl.state === 'completed'
                            ? '已完成'
                            : dl.state === 'progressing'
                            ? `${pct}%`
                            : '已中断'}
                        </span>
                      </div>
                      <div className="text-[10.5px] font-mono truncate" style={{ color: 'var(--text-soft)' }}>
                        → {dl.saveRelPath}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
