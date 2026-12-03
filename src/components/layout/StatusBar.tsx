import React, { useEffect, useMemo } from 'react';
import { CalendarCheck, CheckCircle2, Keyboard, RotateCcw, Sparkles, Timer } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { PLANNER_TAB_ID, useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { calculateProjectProgress, type ProgressHealthGrade } from '../../utils/progressEngine';

const HEALTH_STATUS_META: Record<
  ProgressHealthGrade,
  { label: string; bg: string; color: string }
> = {
  ahead: { label: '超前', bg: 'var(--green-soft)', color: 'var(--green)' },
  normal: { label: '正常', bg: 'var(--accent-soft)', color: 'var(--accent)' },
  behind: { label: '滞后', bg: 'var(--amber-soft)', color: 'var(--amber)' },
  danger: { label: '预警', bg: 'rgba(220,38,38,0.12)', color: '#dc2626' }
};

const CursorStatusBadge: React.FC = React.memo(() => {
  const cursorStatus = useWorkspaceStore((s) => s.cursorStatus);
  return (
    <span className="hidden md:inline shrink-0" style={{ color: 'var(--text-soft)' }}>
      行 {cursorStatus.line} · 列 {cursorStatus.col} · {cursorStatus.chars} 字符
    </span>
  );
});

const ProjectProgressBadge: React.FC = React.memo(() => {
  const { plannerSnapshot, activeProjectId, openPlanner } = useWorkspaceStore(
    useShallow((s) => ({
      plannerSnapshot: s.plannerSnapshot,
      activeProjectId: s.activeProjectId,
      openPlanner: s.openPlanner
    }))
  );

  const activeProject = useMemo(
    () =>
      plannerSnapshot.projects.find((p) => p.id === activeProjectId) ??
      plannerSnapshot.projects[0] ??
      null,
    [plannerSnapshot.projects, activeProjectId]
  );

  const projectReport = useMemo(() => {
    if (!activeProject) return null;
    const ms = plannerSnapshot.milestones.filter((m) => m.projectId === activeProject.id);
    const ts = plannerSnapshot.tasks.filter((t) => t.projectId === activeProject.id);
    const ssList = plannerSnapshot.sessions.filter((s) => s.projectId === activeProject.id);
    return calculateProjectProgress(activeProject, ms, ts, ssList);
  }, [activeProject, plannerSnapshot]);

  if (!activeProject || !projectReport) return null;

  return (
    <button
      onClick={() => openPlanner(undefined, 'dashboard')}
      title={`点击打开进度与诊断仪表盘（实际 ${projectReport.actualPct.toFixed(1)}% / 计划 ${projectReport.planPct.toFixed(1)}%）`}
      className="hidden sm:flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer shrink-0 transition-colors"
      style={{
        background: 'var(--surface-alt)',
        color: 'var(--text-muted)',
        border: '1px solid var(--border)'
      }}
    >
      <CalendarCheck size={11} style={{ color: 'var(--accent)' }} />
      <span className="max-w-[110px] truncate" style={{ color: 'var(--text)' }}>
        {activeProject.name}
      </span>
      <span
        className="w-12 h-1.5 rounded-full overflow-hidden shrink-0"
        style={{ background: 'var(--border)' }}
      >
        <span
          className="block h-full rounded-full"
          style={{
            width: `${Math.min(100, Math.max(0, projectReport.actualPct))}%`,
            background: HEALTH_STATUS_META[projectReport.grade].color
          }}
        />
      </span>
      <span className="font-mono text-[10.5px]">{Math.round(projectReport.actualPct)}%</span>
      <span
        className="px-1.5 py-[1px] rounded text-[10px] font-semibold"
        style={{
          background: HEALTH_STATUS_META[projectReport.grade].bg,
          color: HEALTH_STATUS_META[projectReport.grade].color
        }}
      >
        {HEALTH_STATUS_META[projectReport.grade].label}
      </span>
    </button>
  );
});

const FocusTimerWidget: React.FC = React.memo(() => {
  const {
    timerMode,
    pomoRunning,
    pomoSec,
    pomoElapsedSec,
    stopwatchSec,
    togglePomodoro,
    resetPomodoro,
    tickPomodoro,
    setTimerMode,
    commitFocusSession
  } = useWorkspaceStore(
    useShallow((s) => ({
      timerMode: s.timerMode,
      pomoRunning: s.pomoRunning,
      pomoSec: s.pomoSec,
      pomoElapsedSec: s.pomoElapsedSec,
      stopwatchSec: s.stopwatchSec,
      togglePomodoro: s.togglePomodoro,
      resetPomodoro: s.resetPomodoro,
      tickPomodoro: s.tickPomodoro,
      setTimerMode: s.setTimerMode,
      commitFocusSession: s.commitFocusSession
    }))
  );

  useEffect(() => {
    if (!pomoRunning) return;
    const id = setInterval(() => {
      tickPomodoro();
    }, 1000);
    return () => clearInterval(id);
  }, [pomoRunning, tickPomodoro]);

  const displaySec = timerMode === 'pomodoro' ? pomoSec : stopwatchSec;
  const mm = String(Math.floor(displaySec / 60)).padStart(2, '0');
  const ss = String(displaySec % 60).padStart(2, '0');
  const hasRecordedTime = pomoElapsedSec > 0 || stopwatchSec > 0;

  return (
    <div className="flex items-center gap-1">
      <button
        onClick={() => setTimerMode(timerMode === 'pomodoro' ? 'stopwatch' : 'pomodoro')}
        title="切换番茄钟 (25m 倒计时) / 正计时模式"
        className="px-1.5 py-0.5 rounded-[6px] text-[10.5px] cursor-pointer"
        style={{
          background: 'var(--surface-alt)',
          color: 'var(--text-muted)',
          border: '1px solid var(--border)'
        }}
      >
        {timerMode === 'pomodoro' ? '番茄' : '正计时'}
      </button>
      <button
        onClick={togglePomodoro}
        title={
          timerMode === 'pomodoro'
            ? '点击启动或暂停 25 分钟专注番茄钟'
            : '点击启动或暂停正计时学习秒表'
        }
        className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
        style={{
          background: pomoRunning ? 'var(--green-soft)' : 'var(--surface-alt)',
          color: pomoRunning ? 'var(--green)' : 'var(--text-muted)',
          border: '1px solid var(--border)'
        }}
      >
        <Timer size={12} />
        <span className="font-mono">
          {pomoRunning ? '专注中 ' : ''}
          {mm}:{ss}
        </span>
      </button>
      {hasRecordedTime && (
        <button
          onClick={() => void commitFocusSession()}
          title="将本次专注时长记录并累加到当前聚焦任务"
          className="flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] text-[10.5px] font-semibold cursor-pointer"
          style={{
            background: 'var(--green-soft)',
            color: 'var(--green)',
            border: '1px solid var(--green)'
          }}
        >
          <CheckCircle2 size={11} />
          <span>记录</span>
        </button>
      )}
      <button
        onClick={resetPomodoro}
        title="重置计时器"
        className="grid place-items-center w-[22px] h-[22px] rounded-[6px] cursor-pointer"
        style={{
          background: 'var(--surface-alt)',
          color: 'var(--text-muted)',
          border: '1px solid var(--border)'
        }}
      >
        <RotateCcw size={11} />
      </button>
    </div>
  );
});

export const StatusBar: React.FC = () => {
  const {
    activePane,
    activeFile,
    vimEnabled,
    vimMode,
    focusedTask,
    aiActiveProvider,
    aiModelLabel,
    aiStreaming,
    indexingWorkspace,
    setVimEnabled,
    openPlanner,
    setRightTab
  } = useWorkspaceStore(
    useShallow((s) => {
      const fTask = s.focusedTaskId
        ? s.plannerSnapshot.tasks.find((t) => t.id === s.focusedTaskId) ?? null
        : null;
      return {
        activePane: s.activePane,
        activeFile: s.panes[s.activePane].activeTab,
        vimEnabled: s.vimEnabled,
        vimMode: s.vimMode,
        focusedTask: fTask,
        aiActiveProvider: s.settings.ai.activeProvider,
        aiModelLabel:
          s.settings.ai.activeProvider === 'magpie'
            ? `Magpie · ${s.settings.ai.magpieModel || '网关'}`
            : s.settings.ai.deepseekModel,
        aiStreaming: Boolean(s.aiStreamingRequestId),
        indexingWorkspace: s.indexingWorkspace,
        setVimEnabled: s.setVimEnabled,
        openPlanner: s.openPlanner,
        setRightTab: s.setRightTab
      };
    })
  );

  const isPlanner = activeFile === PLANNER_TAB_ID;
  const activeFileName = isPlanner
    ? '学习规划'
    : activeFile
      ? activeFile.split('/').pop()
      : '无打开文件';

  return (
    <footer
      className="island flex shrink-0 items-center justify-between px-3.5 text-[11.5px] gap-2"
      style={{ height: 34, color: 'var(--text-muted)' }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="flex items-center gap-1.5 truncate">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ background: activeFile ? 'var(--green)' : 'var(--text-soft)' }}
          />
          <span className="truncate">
            焦点卡片 ({activePane === 'left' ? '左' : '右'}):{' '}
            <strong style={{ color: 'var(--text)' }}>{activeFileName}</strong>
          </span>
        </span>

        {indexingWorkspace && (
          <span
            title="正在后台扫描并更新 FTS5 全文检索索引，可直接浏览或编辑文件"
            className="flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] text-[10.5px] shrink-0"
            style={{
              background: 'var(--accent-soft)',
              color: 'var(--accent)',
              border: '1px solid var(--border)'
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full animate-pulse shrink-0"
              style={{ background: 'var(--accent)' }}
            />
            <span>后台索引中...</span>
          </span>
        )}

        {activeFile && !isPlanner && !activeFile.toLowerCase().endsWith('.pdf') && (
          <CursorStatusBadge />
        )}

        <ProjectProgressBadge />
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {focusedTask && (
          <button
            onClick={() => openPlanner(undefined, 'tree')}
            title={`当前聚焦学习任务：${focusedTask.title}（专注计时结束后可一键计入实际耗时）`}
            className="hidden lg:flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer max-w-[160px]"
            style={{
              background: 'var(--accent-soft)',
              color: 'var(--accent)',
              border: '1px solid var(--accent)'
            }}
          >
            <span className="truncate">聚焦: {focusedTask.title}</span>
          </button>
        )}

        <button
          onClick={() => setRightTab('ai')}
          title="点击打开右侧 AI 助手面板"
          className="hidden sm:flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-medium cursor-pointer transition-colors max-w-[155px]"
          style={{
            background: aiStreaming ? 'var(--accent-soft)' : 'var(--surface-alt)',
            color: aiStreaming ? 'var(--accent)' : 'var(--text-muted)',
            border: `1px solid ${aiStreaming ? 'var(--accent)' : 'var(--border)'}`
          }}
        >
          <Sparkles size={11} className={aiStreaming ? 'animate-pulse shrink-0' : 'shrink-0'} />
          <span className="truncate" data-provider={aiActiveProvider}>
            {aiModelLabel}
          </span>
        </button>

        <button
          onClick={() => setVimEnabled(!vimEnabled)}
          title="点击切换 Vim 键位模式 / 标准编辑模式"
          className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-semibold cursor-pointer transition-colors"
          style={{
            background: vimEnabled ? 'var(--accent-soft)' : 'var(--surface-alt)',
            color: vimEnabled ? 'var(--accent)' : 'var(--text-muted)',
            border: `1px solid ${vimEnabled ? 'var(--accent)' : 'var(--border)'}`
          }}
        >
          <Keyboard size={12} />
          <span>{vimEnabled ? `VIM: ${vimMode}` : '标准键位'}</span>
        </button>

        <FocusTimerWidget />
      </div>
    </footer>
  );
};
