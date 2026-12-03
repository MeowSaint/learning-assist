import React, { useRef } from 'react';
import { CalendarCheck, FileText, Globe, Plus, X } from 'lucide-react';
import {
  BROWSER_TAB_ID,
  PLANNER_TAB_ID,
  useWorkspaceStore,
  type PaneId
} from '../../stores/useWorkspaceStore';
import { BrowserPane } from '../browser/BrowserPane';
import { LatexEditorPane } from '../editor/LatexEditorPane';
import { MarkdownEditorPane } from '../editor/MarkdownEditorPane';
import { PlannerPane } from '../planner/PlannerPane';
import { OfficeViewerPane } from '../viewer/OfficeViewerPane';
import { PdfViewerPane } from '../viewer/PdfViewerPane';
import { GapResizer } from './GapResizer';

interface PaneCardProps {
  paneId: PaneId;
  style?: React.CSSProperties;
}

const PaneCard: React.FC<PaneCardProps> = ({ paneId, style }) => {
  const {
    panes,
    activePane,
    dirtyFiles,
    setActivePane,
    openFile,
    closeTab,
    refreshTree,
    showToast
  } = useWorkspaceStore();

  const pane = panes[paneId];
  const isActive = activePane === paneId;
  const activeTab = pane.activeTab;

  const handleQuickCreateNote = async () => {
    const name = `新建笔记_${Date.now().toString().slice(-4)}.md`;
    try {
      const rel = await window.learningAssist.fs.createFile('', name, `# ${name.replace(/\.md$/, '')}\n\n`);
      await refreshTree();
      openFile(rel, { pane: paneId });
      showToast(`已新建 ${name}`);
    } catch (err) {
      showToast(`新建失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <section
      style={style}
      onMouseDown={() => setActivePane(paneId)}
      className={`island flex flex-col min-w-0 min-h-0 ${isActive ? 'active-card' : ''}`}
    >
      {/* Card Tab Header */}
      <div
        className="flex items-center justify-between gap-2 px-2.5 shrink-0 overflow-x-auto"
        style={{
          height: 38,
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface-alt)'
        }}
      >
        <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
          {pane.tabs.length === 0 ? (
            <span className="text-[12px] px-2" style={{ color: 'var(--text-soft)' }}>
              {paneId === 'left' ? '主卡片（空白）' : '分屏卡片（空白）'}
            </span>
          ) : (
            pane.tabs.map((tabPath) => {
              const selected = tabPath === activeTab;
              const isPlanner = tabPath === PLANNER_TAB_ID;
              const isBrowser = tabPath === BROWSER_TAB_ID;
              const fileName = isPlanner
                ? '学习规划'
                : isBrowser
                  ? '内置浏览器'
                  : tabPath.split('/').pop() ?? tabPath;
              const dirty = !isPlanner && !isBrowser && Boolean(dirtyFiles[tabPath]);
              return (
                <div
                  key={tabPath}
                  onClick={() => openFile(tabPath, { pane: paneId })}
                  title={
                    isPlanner
                      ? '学习计划、看板、甘特图与进度诊断'
                      : isBrowser
                        ? '内置学习浏览器与 Web Clipper 网页剪藏'
                        : tabPath
                  }
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-[12px] cursor-pointer shrink-0 transition-colors"
                  style={{
                    background: selected ? 'var(--surface)' : 'transparent',
                    color: selected ? 'var(--accent)' : 'var(--text-muted)',
                    fontWeight: selected ? 600 : 500,
                    border: selected ? '1px solid var(--border)' : '1px solid transparent',
                    boxShadow: selected ? '0 1px 3px rgba(0,0,0,0.06)' : 'none'
                  }}
                >
                  {isPlanner ? (
                    <CalendarCheck size={12} className="shrink-0" />
                  ) : isBrowser ? (
                    <Globe size={12} className="shrink-0" />
                  ) : (
                    <FileText size={12} className="shrink-0" />
                  )}
                  <span className="max-w-[140px] truncate">
                    {fileName}
                    {dirty ? ' •' : ''}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(paneId, tabPath);
                    }}
                    className="grid place-items-center w-[15px] h-[15px] rounded hover:bg-black/10 border-none bg-transparent cursor-pointer"
                    style={{ color: 'var(--text-soft)' }}
                  >
                    <X size={11} />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <button
          onClick={() => void handleQuickCreateNote()}
          title="在此卡片新建 Markdown 笔记"
          className="grid place-items-center w-[24px] h-[24px] rounded-[6px] shrink-0 cursor-pointer"
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <Plus size={13} />
        </button>
      </div>

      {/* Card Body */}
      {!activeTab ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 p-6 text-center">
          <p className="m-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
            从左侧文件树点击任意 `.md` / `.tex` / `.pdf` / `.docx` / `.pptx` 打开，或点击右上角 `+` 新建笔记
          </p>
        </div>
      ) : activeTab === PLANNER_TAB_ID ? (
        <PlannerPane paneId={paneId} />
      ) : activeTab === BROWSER_TAB_ID ? (
        <BrowserPane paneId={paneId} />
      ) : activeTab.toLowerCase().endsWith('.pdf') ? (
        <PdfViewerPane paneId={paneId} relPath={activeTab} />
      ) : activeTab.toLowerCase().endsWith('.tex') ? (
        <LatexEditorPane paneId={paneId} relPath={activeTab} />
      ) : /\.(docx|pptx|ppt)$/i.test(activeTab) ? (
        <OfficeViewerPane paneId={paneId} relPath={activeTab} />
      ) : (
        <MarkdownEditorPane paneId={paneId} relPath={activeTab} />
      )}
    </section>
  );
};

export const MainStage: React.FC = () => {
  const { splitEnabled, splitRatio, setSplitRatio } = useWorkspaceStore();
  const stageRef = useRef<HTMLElement | null>(null);

  return (
    <main ref={stageRef} className="flex-1 flex min-w-0 min-h-0 items-stretch">
      <PaneCard
        paneId="left"
        style={
          splitEnabled
            ? { flex: `0 0 calc(${(splitRatio * 100).toFixed(2)}% - var(--island-gap) / 2)` }
            : { flex: '1 1 0%' }
        }
      />

      {splitEnabled && (
        <>
          <GapResizer
            title="拖拽调整左右分屏比例"
            onDragStart={() => splitRatio}
            onDragDelta={(dx, startRatio) => {
              const totalW = stageRef.current?.clientWidth || 1000;
              const next = Math.min(0.78, Math.max(0.22, startRatio + dx / totalW));
              setSplitRatio(next);
            }}
          />
          <PaneCard paneId="right" style={{ flex: '1 1 0%' }} />
        </>
      )}
    </main>
  );
};
