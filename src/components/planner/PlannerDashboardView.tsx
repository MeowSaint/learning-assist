import React, { useState } from 'react';
import { Activity, CalendarClock, PlusCircle, Sparkles } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { StudyMilestone, StudyProject, StudySession, StudyTask } from '../../types/ipc';
import { calculateProjectProgress, getTodayStr } from '../../utils/progressEngine';

interface PlannerDashboardViewProps {
  project: StudyProject;
  milestones: StudyMilestone[];
  tasks: StudyTask[];
  sessions: StudySession[];
}

export const PlannerDashboardView: React.FC<PlannerDashboardViewProps> = ({
  project,
  milestones,
  tasks,
  sessions
}) => {
  const { rescheduleOverdue, rebalanceByVelocity, logStudySession, openTaskWorkspace, showToast } =
    useWorkspaceStore(
      useShallow((s) => ({
        rescheduleOverdue: s.rescheduleOverdue,
        rebalanceByVelocity: s.rebalanceByVelocity,
        logStudySession: s.logStudySession,
        openTaskWorkspace: s.openTaskWorkspace,
        showToast: s.showToast
      }))
    );

  const [chartKind, setChartKind] = useState<'burnup' | 'burndown'>('burnup');
  const [manualTaskId, setManualTaskId] = useState<string>(tasks[0]?.id ?? '');
  const [manualMinutes, setManualMinutes] = useState(30);

  const today = getTodayStr();
  const report = calculateProjectProgress(project, milestones, tasks, sessions, today);

  const gradeColor =
    report.grade === 'ahead'
      ? 'var(--green)'
      : report.grade === 'normal'
      ? 'var(--accent)'
      : report.grade === 'behind'
      ? 'var(--amber)'
      : 'var(--red)';

  const gradeBg =
    report.grade === 'ahead'
      ? 'var(--green-soft)'
      : report.grade === 'normal'
      ? 'var(--accent-soft)'
      : report.grade === 'behind'
      ? 'var(--amber-soft)'
      : 'var(--red-soft)';

  const metricLabel =
    project.metricMode === 'hours'
      ? '预估学时'
      : project.metricMode === 'pages'
      ? '文档页数'
      : '自定义权重';

  // SVG chart geometry
  const W = 540;
  const H = 190;
  const padL = 36;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const pts = report.series;
  const xForIdx = (i: number) =>
    padL + (pts.length > 1 ? (i / (pts.length - 1)) * plotW : plotW / 2);
  const yForPct = (pct: number) => padT + ((100 - Math.min(100, Math.max(0, pct))) / 100) * plotH;

  const planPolyline = pts
    .map((pt, i) => {
      const val = chartKind === 'burnup' ? pt.planPct : pt.remainingPlanPct;
      return `${xForIdx(i).toFixed(1)},${yForPct(val).toFixed(1)}`;
    })
    .join(' ');

  const actualCoords = pts
    .map((pt, i) => {
      const val = chartKind === 'burnup' ? pt.actualPct : pt.remainingActualPct;
      if (val === null) return null;
      return { x: xForIdx(i), y: yForPct(val), val };
    })
    .filter((x): x is { x: number; y: number; val: number } => Boolean(x));

  const actualPolyline = actualCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const todayIndex = pts.findIndex((p) => p.date >= today);
  const todayX = todayIndex >= 0 ? xForIdx(todayIndex) : null;

  const todayTodos = tasks.filter(
    (t) => t.status !== 'done' && (t.dueDate <= today || t.startDate <= today)
  );
  const recentSessions = sessions.filter((s) => s.projectId === project.id).slice(0, 6);

  return (
    <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          className="p-3 rounded-[12px]"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            计划进度 P_plan（{metricLabel}）
          </div>
          <div className="text-[22px] font-bold mt-1">{report.planPct}%</div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-soft)' }}>
            {project.planCurveMode === 'linear' ? '跨日线性基准' : '截止日阶梯基准'}
          </div>
        </div>

        <div
          className="p-3 rounded-[12px]"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            实际进度 P_actual
          </div>
          <div className="text-[22px] font-bold mt-1" style={{ color: 'var(--accent)' }}>
            {report.actualPct}%
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-soft)' }}>
            已完成 {report.doneTasks}/{report.totalTasks} 任务 · {report.totalActualHours}h
          </div>
        </div>

        <div
          className="p-3 rounded-[12px]"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            进度偏差 ΔP 与节奏状态
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-[22px] font-bold" style={{ color: gradeColor }}>
              {report.deltaPct >= 0 ? '+' : ''}
              {report.deltaPct}%
            </span>
            <span
              className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
              style={{ background: gradeBg, color: gradeColor }}
            >
              {report.gradeLabel}
            </span>
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-soft)' }}>
            学时盈余/缺口 {report.deltaHours >= 0 ? '+' : ''}
            {report.deltaHours}h
          </div>
        </div>

        <div
          className="p-3 rounded-[12px]"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            估算准确度 & 预计完工 ETA
          </div>
          <div className="text-[18px] font-bold mt-1">{report.etaDate}</div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-soft)' }}>
            偏差比 {report.estimationRatio}x · 需 {report.requiredDailyHours}h/天
          </div>
        </div>
      </div>

      {/* Burnup / Burndown Chart */}
      <div
        className="p-4 rounded-[12px] flex flex-col gap-2"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 font-semibold text-[13px]">
            <Activity size={15} style={{ color: 'var(--accent)' }} />
            <span>{chartKind === 'burnup' ? '燃起图（累计进度）' : '燃尽图（剩余工作量）'}</span>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setChartKind('burnup')}
              className="px-2.5 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
              style={{
                background: chartKind === 'burnup' ? 'var(--accent)' : 'var(--surface-alt)',
                color: chartKind === 'burnup' ? '#fff' : 'var(--text-muted)',
                border: '1px solid var(--border)'
              }}
            >
              燃起图
            </button>
            <button
              onClick={() => setChartKind('burndown')}
              className="px-2.5 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
              style={{
                background: chartKind === 'burndown' ? 'var(--accent)' : 'var(--surface-alt)',
                color: chartKind === 'burndown' ? '#fff' : 'var(--text-muted)',
                border: '1px solid var(--border)'
              }}
            >
              燃尽图
            </button>
          </div>
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[200px] block">
          {[0, 25, 50, 75, 100].map((v) => {
            const y = yForPct(v);
            return (
              <g key={v}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke="var(--border)"
                  strokeWidth="1"
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  fill="var(--text-soft)"
                  fontSize="10"
                >
                  {v}%
                </text>
              </g>
            );
          })}

          {todayX !== null && (
            <line
              x1={todayX}
              y1={padT}
              x2={todayX}
              y2={H - padB}
              stroke="var(--amber)"
              strokeWidth="1.2"
              strokeDasharray="3,3"
            />
          )}

          {pts.length > 1 && (
            <polyline
              fill="none"
              stroke="var(--text-soft)"
              strokeWidth="2"
              strokeDasharray="5,4"
              points={planPolyline}
            />
          )}

          {actualCoords.length > 1 && (
            <polyline
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={actualPolyline}
            />
          )}

          {actualCoords.length > 0 && (
            <circle
              cx={actualCoords[actualCoords.length - 1].x}
              cy={actualCoords[actualCoords.length - 1].y}
              r="4.5"
              fill="var(--accent)"
            />
          )}

          {pts
            .filter((_, i) => i === 0 || i === pts.length - 1 || i % Math.ceil(pts.length / 5) === 0)
            .map((pt) => {
              const idx = pts.indexOf(pt);
              return (
                <text
                  key={pt.date}
                  x={xForIdx(idx)}
                  y={H - 8}
                  textAnchor="middle"
                  fill="var(--text-soft)"
                  fontSize="10"
                >
                  {pt.label}
                </text>
              );
            })}
        </svg>

        <div className="flex items-center gap-4 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <span>┄┄ 理想计划基准线（今日 {report.planPct}%）</span>
          <span style={{ color: 'var(--accent)' }}>━━ 实际完成曲线（今日 {report.actualPct}%）</span>
          <span style={{ color: 'var(--amber)' }}>┆ 今日时间线（{today}）</span>
        </div>
      </div>

      {/* Diagnosis & One-click Rebalance */}
      <div
        className="p-4 rounded-[12px] flex flex-col gap-3"
        style={{
          background: 'var(--surface)',
          border: `1px solid ${
            report.diagnosisLevel === 'aggressive'
              ? 'var(--amber)'
              : report.diagnosisLevel === 'conservative'
              ? 'var(--green)'
              : 'var(--accent)'
          }`
        }}
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <div className="flex items-center gap-1.5 font-bold text-[13.5px]">
              <Sparkles size={15} style={{ color: 'var(--accent)' }} />
              <span>规划合理性诊断：{report.diagnosisTitle}</span>
            </div>
            <p className="m-0 mt-1 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {report.diagnosisSummary}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => void rescheduleOverdue(project.id)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-[8px] text-[12px] font-medium cursor-pointer"
              style={{
                background: 'var(--amber-soft)',
                color: 'var(--amber)',
                border: '1px solid var(--amber)'
              }}
            >
              <CalendarClock size={13} />
              <span>一键顺延逾期 ({report.overdueTasks})</span>
            </button>

            <button
              onClick={() => void rebalanceByVelocity(project.id)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-[8px] text-[12px] font-medium cursor-pointer border-none text-white"
              style={{ background: 'var(--accent)' }}
            >
              <span>按真实速率重算排期</span>
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Grid: Today's Queue + Manual Session Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div
          className="p-3.5 rounded-[12px] flex flex-col gap-2"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <div className="font-semibold text-[12.5px]">
            今日聚焦待办 ({todayTodos.length})
          </div>
          {todayTodos.length === 0 ? (
            <div className="text-[12px] py-3" style={{ color: 'var(--text-soft)' }}>
              今日暂无到期任务，保持当前节奏即可。
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {todayTodos.map((t) => (
                <button
                  key={t.id}
                  onClick={() => openTaskWorkspace(t)}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px] text-left cursor-pointer border-none"
                  style={{ background: 'var(--surface-alt)', color: 'var(--text)' }}
                >
                  <span className="text-[12px] font-medium truncate">{t.title}</span>
                  <span
                    className="text-[11px] shrink-0"
                    style={{ color: t.dueDate < today ? 'var(--red)' : 'var(--accent)' }}
                  >
                    {t.dueDate < today ? '逾期' : `截止 ${t.dueDate.slice(5)}`} →
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div
          className="p-3.5 rounded-[12px] flex flex-col gap-2.5"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <div className="font-semibold text-[12.5px]">学习时长记录与快速补录</div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void logStudySession({
                projectId: project.id,
                taskId: manualTaskId || null,
                durationMinutes: manualMinutes,
                source: 'manual'
              }).then(() => showToast(`已补录 ${manualMinutes} 分钟学习时长`));
            }}
            className="flex items-center gap-1.5 flex-wrap"
          >
            <select
              value={manualTaskId}
              onChange={(e) => setManualTaskId(e.target.value)}
              className="flex-1 min-w-[140px] px-2 py-1 rounded-[7px] text-[11.5px] outline-none"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text)'
              }}
            >
              <option value="">（仅记入项目总学时）</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={5}
              max={600}
              value={manualMinutes}
              onChange={(e) => setManualMinutes(Number(e.target.value))}
              className="w-[64px] px-2 py-1 rounded-[7px] text-[11.5px] outline-none"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text)'
              }}
            />
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              分钟
            </span>
            <button
              type="submit"
              className="flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] text-white border-none cursor-pointer"
              style={{ background: 'var(--accent)' }}
            >
              <PlusCircle size={12} />
              <span>记录</span>
            </button>
          </form>

          <div className="flex flex-col gap-1 max-h-[120px] overflow-y-auto">
            {recentSessions.map((s) => {
              const taskName = tasks.find((t) => t.id === s.taskId)?.title ?? '项目通用学习';
              return (
                <div
                  key={s.id}
                  className="flex items-center justify-between text-[11.5px] px-2 py-1 rounded"
                  style={{ background: 'var(--surface-alt)', color: 'var(--text-muted)' }}
                >
                  <span className="truncate">{taskName}</span>
                  <span className="shrink-0 font-mono">
                    {s.startedAt.slice(0, 10)} · {Math.round(s.durationMinutes)}m ({s.source})
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
