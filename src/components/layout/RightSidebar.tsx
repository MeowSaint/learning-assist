import React, { Suspense, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookMarked,
  CalendarCheck,
  Clock,
  Link2,
  ListTree,
  Play,
  Quote,
  Trash2
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  BROWSER_TAB_ID,
  PLANNER_TAB_ID,
  useWorkspaceStore
} from '../../stores/useWorkspaceStore';
import type { BacklinkItem, RightSidebarTab } from '../../types/ipc';
import {
  calculateProjectProgress,
  getTodayStr,
  type ProgressHealthGrade
} from '../../utils/progressEngine';

const AiAssistantPanel = React.lazy(() =>
  import('../ai/AiAssistantPanel').then((m) => ({ default: m.AiAssistantPanel }))
);

interface HeadingItem {
  level: number;
  text: string;
  line: number;
}

function parseHeadings(markdown: string): HeadingItem[] {
  const lines = markdown.split(/\r?\n/);
  const out: HeadingItem[] = [];
  let inCode = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = line.match(/^(#{1,4})\s+(.+?)\s*$/);
    if (m) {
      out.push({ level: m[1].length, text: m[2], line: i + 1 });
    }
  }
  return out;
}

export const RightSidebar: React.FC = () => {
  const {
    rightTab,
    rightSidebarWidth,
    activeFile,
    otherFile,
    tree,
    liveNoteContents,
    annotationsByPdf,
    plannerSnapshot,
    activeProjectId,
    setRightTab,
    toggleRightCollapsed,
    jumpToLine,
    openFile,
    openPlanner,
    openTaskWorkspace,
    insertQuoteIntoNote,
    deletePdfAnnotation,
    loadAnnotationsForPdf
  } = useWorkspaceStore(
    useShallow((s) => ({
      rightTab: s.rightTab,
      rightSidebarWidth: s.rightSidebarWidth,
      activeFile: s.panes[s.activePane].activeTab,
      otherFile: s.panes[s.activePane === 'left' ? 'right' : 'left'].activeTab,
      tree: s.tree,
      liveNoteContents: s.liveNoteContents,
      annotationsByPdf: s.annotationsByPdf,
      plannerSnapshot: s.plannerSnapshot,
      activeProjectId: s.activeProjectId,
      setRightTab: s.setRightTab,
      toggleRightCollapsed: s.toggleRightCollapsed,
      jumpToLine: s.jumpToLine,
      openFile: s.openFile,
      openPlanner: s.openPlanner,
      openTaskWorkspace: s.openTaskWorkspace,
      insertQuoteIntoNote: s.insertQuoteIntoNote,
      deletePdfAnnotation: s.deletePdfAnnotation,
      loadAnnotationsForPdf: s.loadAnnotationsForPdf
    }))
  );

  const isSpecialTab = (p: string | null) =>
    p === PLANNER_TAB_ID || p === BROWSER_TAB_ID;

  // Pick note for outline/backlinks (prefer active pane if note, else other pane)
  const noteFile =
    (activeFile && !isSpecialTab(activeFile) && !activeFile.toLowerCase().endsWith('.pdf')
      ? activeFile
      : null) ??
    (otherFile && !isSpecialTab(otherFile) && !otherFile.toLowerCase().endsWith('.pdf')
      ? otherFile
      : null);

  // Pick PDF for annotations panel
  const pdfFile =
    (activeFile && activeFile.toLowerCase().endsWith('.pdf') ? activeFile : null) ??
    (otherFile && otherFile.toLowerCase().endsWith('.pdf') ? otherFile : null);

  const [backlinks, setBacklinks] = useState<BacklinkItem[]>([]);

  const noteContent = noteFile ? liveNoteContents[noteFile] ?? '' : '';
  const headings = useMemo(
    () => (rightTab === 'outline' ? parseHeadings(noteContent) : []),
    [rightTab, noteContent]
  );

  useEffect(() => {
    if (rightTab !== 'backlinks') return;
    const target = activeFile ?? noteFile;
    if (!target) {
      setBacklinks([]);
      return;
    }
    void window.learningAssist.db.getBacklinks(target).then(setBacklinks);
  }, [rightTab, activeFile, noteFile, tree]);

  useEffect(() => {
    if (pdfFile && !annotationsByPdf[pdfFile]) {
      void loadAnnotationsForPdf(pdfFile);
    }
  }, [pdfFile, annotationsByPdf, loadAnnotationsForPdf]);

  const annotations = pdfFile ? annotationsByPdf[pdfFile] ?? [] : [];

  const activeProject = useMemo(
    () =>
      plannerSnapshot.projects.find((p) => p.id === activeProjectId) ??
      plannerSnapshot.projects[0] ??
      null,
    [plannerSnapshot.projects, activeProjectId]
  );

  const projectReport = useMemo(() => {
    if (rightTab !== 'progress' || !activeProject) return null;
    const ms = plannerSnapshot.milestones.filter((m) => m.projectId === activeProject.id);
    const ts = plannerSnapshot.tasks.filter((t) => t.projectId === activeProject.id);
    const ss = plannerSnapshot.sessions.filter((s) => s.projectId === activeProject.id);
    return calculateProjectProgress(activeProject, ms, ts, ss);
  }, [rightTab, activeProject, plannerSnapshot]);

  const todayStr = getTodayStr();

  const progressTasks = useMemo(() => {
    if (!activeProject) return [];
    return plannerSnapshot.tasks
      .filter((t) => t.projectId === activeProject.id && t.status !== 'done')
      .sort((a, b) => {
        const aOverdue = a.dueDate && a.dueDate < todayStr ? 0 : 1;
        const bOverdue = b.dueDate && b.dueDate < todayStr ? 0 : 1;
        if (aOverdue !== bOverdue) return aOverdue - bOverdue;
        return (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31');
      })
      .slice(0, 6);
  }, [activeProject, plannerSnapshot.tasks, todayStr]);

  const healthMeta: Record<ProgressHealthGrade, { label: string; color: string; bg: string }> = {
    ahead: { label: '进度超前', color: 'var(--green)', bg: 'var(--green-soft)' },
    normal: { label: '按计划推进', color: 'var(--accent)', bg: 'var(--accent-soft)' },
    behind: { label: '轻度滞后', color: 'var(--amber)', bg: 'var(--amber-soft)' },
    danger: { label: '风险预警', color: '#dc2626', bg: 'rgba(220,38,38,0.12)' }
  };

  const tabBtn = (tab: RightSidebarTab, label: string) => {
    const active = rightTab === tab;
    return (
      <button
        onClick={() => setRightTab(tab)}
        className="px-2 py-1 rounded-[6px] text-[11px] font-medium cursor-pointer transition-colors"
        style={{
          background: active ? 'var(--accent)' : 'var(--surface)',
          color: active ? '#fff' : 'var(--text-muted)',
          border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <aside className="island flex flex-col shrink-0" style={{ width: rightSidebarWidth }}>
      <div
        className="flex items-center justify-between px-3 shrink-0"
        style={{
          height: 38,
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface-alt)'
        }}
      >
        <div className="flex items-center gap-1">
          {tabBtn('outline', '大纲')}
          {tabBtn('backlinks', '双链')}
          {tabBtn('annotations', '批注')}
          {tabBtn('progress', '进度')}
          {tabBtn('ai', 'AI')}
        </div>

        <button
          onClick={() => toggleRightCollapsed(true)}
          className="px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          收起
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {rightTab === 'outline' && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-soft)' }}>
              <ListTree size={13} />
              <span className="truncate">{noteFile ? noteFile.split('/').pop() : '当前无打开笔记'}</span>
            </div>
            {headings.length === 0 ? (
              <div className="text-[12px] py-4 text-center" style={{ color: 'var(--text-soft)' }}>
                暂无 Markdown 标题大纲
              </div>
            ) : (
              headings.map((h, i) => (
                <button
                  key={`${h.line}-${i}`}
                  onClick={() => noteFile && jumpToLine(noteFile, h.line)}
                  className="text-left px-2 py-1.5 rounded-[7px] text-[12px] cursor-pointer border-none bg-transparent hover:bg-black/5 truncate"
                  style={{
                    paddingLeft: `${(h.level - 1) * 12 + 8}px`,
                    color: h.level === 1 ? 'var(--text)' : 'var(--text-muted)',
                    fontWeight: h.level <= 2 ? 600 : 400
                  }}
                >
                  {h.text}
                </button>
              ))
            )}
          </div>
        )}

        {rightTab === 'backlinks' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-soft)' }}>
              <Link2 size={13} />
              <span>反向链接 ({backlinks.length})</span>
            </div>
            {backlinks.length === 0 ? (
              <div className="text-[12px] py-4 text-center" style={{ color: 'var(--text-soft)' }}>
                暂无其他笔记引用当前文件
              </div>
            ) : (
              backlinks.map((b, idx) => (
                <button
                  key={`${b.sourcePath}-${idx}`}
                  onClick={() => openFile(b.sourcePath)}
                  className="text-left p-2.5 rounded-[9px] cursor-pointer"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)'
                  }}
                >
                  <div className="font-semibold text-[12px] truncate" style={{ color: 'var(--accent)' }}>
                    {b.sourceTitle}
                  </div>
                  <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    引用：{b.targetRaw}
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {rightTab === 'annotations' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-soft)' }}>
              <BookMarked size={13} />
              <span className="truncate">
                {pdfFile ? `${pdfFile.split('/').pop()} (${annotations.length})` : '当前未打开 PDF'}
              </span>
            </div>
            {annotations.length === 0 ? (
              <div className="text-[12px] py-4 text-center" style={{ color: 'var(--text-soft)' }}>
                在 PDF 中划词后点击「高亮批注」，批注会保存在 `.learningAssist/annotations/`
              </div>
            ) : (
              annotations.map((ann) => {
                const colorStyles =
                  ann.color === 'green'
                    ? { bg: 'rgba(34, 197, 94, 0.16)', fg: '#22c55e' }
                    : ann.color === 'blue'
                    ? { bg: 'rgba(59, 130, 246, 0.16)', fg: '#60a5fa' }
                    : ann.color === 'pink'
                    ? { bg: 'rgba(236, 72, 153, 0.16)', fg: '#f472b6' }
                    : { bg: 'var(--amber-soft)', fg: 'var(--amber)' };
                return (
                <div
                  key={ann.id}
                  className="p-2.5 rounded-[10px] flex flex-col gap-1.5"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)'
                  }}
                >
                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => pdfFile && openFile(pdfFile, { page: ann.page })}
                      className="text-[11px] font-semibold px-1.5 py-0.5 rounded cursor-pointer border-none"
                      style={{ background: colorStyles.bg, color: colorStyles.fg }}
                    >
                      第 {ann.page} 页
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          const fileName = pdfFile?.split('/').pop() ?? 'document.pdf';
                          insertQuoteIntoNote(
                            `\n> 摘自 [${fileName}#page=${ann.page}](${pdfFile}#page=${ann.page})：${ann.text}\n`
                          );
                        }}
                        title="插入到笔记"
                        className="grid place-items-center w-[22px] h-[22px] rounded cursor-pointer border-none bg-transparent"
                        style={{ color: 'var(--accent)' }}
                      >
                        <Quote size={12} />
                      </button>
                      <button
                        onClick={() => pdfFile && void deletePdfAnnotation(pdfFile, ann.id)}
                        title="删除批注"
                        className="grid place-items-center w-[22px] h-[22px] rounded cursor-pointer border-none bg-transparent text-red-500"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="text-[12px] leading-relaxed" style={{ color: 'var(--text)' }}>
                    “{ann.text}”
                  </div>
                  {ann.comment && (
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      批注：{ann.comment}
                    </div>
                  )}
                </div>
                );
              })
            )}
          </div>
        )}

        {rightTab === 'progress' && (
          <div className="flex flex-col gap-3">
            <div
              className="flex items-center justify-between text-[11px] font-semibold"
              style={{ color: 'var(--text-soft)' }}
            >
              <span className="flex items-center gap-1.5 truncate">
                <BarChart3 size={13} />
                <span className="truncate">{activeProject ? activeProject.name : '暂无学习项目'}</span>
              </span>
              {projectReport && (
                <span
                  className="px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0"
                  style={{
                    background: healthMeta[projectReport.grade].bg,
                    color: healthMeta[projectReport.grade].color
                  }}
                >
                  {healthMeta[projectReport.grade].label}
                </span>
              )}
            </div>

            {!activeProject || !projectReport ? (
              <div className="text-[12px] py-4 text-center flex flex-col items-center gap-2" style={{ color: 'var(--text-soft)' }}>
                <span>尚未创建学习项目或正在等待打开工作区</span>
                <button
                  onClick={() => openPlanner(undefined, 'tree')}
                  className="px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold cursor-pointer border-none text-white"
                  style={{ background: 'var(--accent)' }}
                >
                  打开学习规划新建项目
                </button>
              </div>
            ) : (
              <>
                <div
                  className="p-2.5 rounded-[10px] flex flex-col gap-2"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div className="flex items-center justify-between text-[12px]">
                    <span style={{ color: 'var(--text-muted)' }}>实际 vs 计划</span>
                    <span className="font-mono font-semibold" style={{ color: 'var(--text)' }}>
                      {projectReport.actualPct.toFixed(1)}% / {projectReport.planPct.toFixed(1)}%
                    </span>
                  </div>
                  <div
                    className="h-2 rounded-full overflow-hidden relative"
                    style={{ background: 'var(--border)' }}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, projectReport.actualPct)}%`,
                        background: healthMeta[projectReport.grade].color
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-soft)' }}>
                    <span>
                      偏差 ΔP:{' '}
                      <strong
                        style={{
                          color:
                            projectReport.deltaPct >= 0 ? 'var(--green)' : healthMeta[projectReport.grade].color
                        }}
                      >
                        {projectReport.deltaPct >= 0 ? '+' : ''}
                        {projectReport.deltaPct.toFixed(1)}%
                      </strong>
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock size={11} />
                      ETA: {projectReport.etaDate}
                    </span>
                  </div>
                  <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {projectReport.diagnosisSummary}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--text-soft)' }}>
                    优先推进任务 ({progressTasks.length})
                  </div>
                  {progressTasks.length === 0 ? (
                    <div className="text-[11.5px] py-2" style={{ color: 'var(--text-soft)' }}>
                      所有任务已完成 🎉
                    </div>
                  ) : (
                    progressTasks.map((t) => {
                      const overdue = Boolean(t.dueDate && t.dueDate < todayStr);
                      return (
                        <div
                          key={t.id}
                          className="p-2 rounded-[8px] flex items-center justify-between gap-2"
                          style={{
                            background: 'var(--surface-alt)',
                            border: `1px solid ${overdue ? 'rgba(220,38,38,0.4)' : 'var(--border)'}`
                          }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] font-medium truncate" style={{ color: 'var(--text)' }}>
                              {t.title}
                            </div>
                            <div
                              className="text-[10.5px]"
                              style={{ color: overdue ? '#dc2626' : 'var(--text-soft)' }}
                            >
                              {overdue ? `已逾期 (${t.dueDate})` : t.dueDate ? `截止 ${t.dueDate}` : '待排期'} ·{' '}
                              {Math.round(t.progress)}%
                            </div>
                          </div>
                          <button
                            onClick={() => openTaskWorkspace(t)}
                            title="联动打开任务课件与笔记"
                            className="grid place-items-center w-[24px] h-[24px] rounded-[6px] cursor-pointer shrink-0 border-none"
                            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            <Play size={11} />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                <button
                  onClick={() => openPlanner(undefined, 'dashboard')}
                  className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer border-none text-white"
                  style={{ background: 'var(--accent)' }}
                >
                  <CalendarCheck size={13} />
                  <span>在主工作区打开完整仪表盘</span>
                </button>
              </>
            )}
          </div>
        )}

        {rightTab === 'ai' && (
          <Suspense
            fallback={
              <div className="py-6 text-center text-[12px]" style={{ color: 'var(--text-soft)' }}>
                正在加载 AI 助手面板...
              </div>
            }
          >
            <AiAssistantPanel />
          </Suspense>
        )}
      </div>
    </aside>
  );
};
