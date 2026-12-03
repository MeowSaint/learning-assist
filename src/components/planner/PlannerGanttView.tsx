import React from 'react';
import { Flag } from 'lucide-react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { StudyMilestone, StudyProject, StudyTask } from '../../types/ipc';
import { addDays, daysBetween, getTodayStr } from '../../utils/progressEngine';

interface PlannerGanttViewProps {
  project: StudyProject;
  milestones: StudyMilestone[];
  tasks: StudyTask[];
  onEditTask: (task: StudyTask) => void;
}

export const PlannerGanttView: React.FC<PlannerGanttViewProps> = ({
  project,
  milestones,
  tasks,
  onEditTask
}) => {
  const openTaskWorkspace = useWorkspaceStore((s) => s.openTaskWorkspace);
  const today = getTodayStr();

  const starts = [project.startDate, ...tasks.map((t) => t.startDate)].sort();
  const ends = [project.endDate, ...tasks.map((t) => t.dueDate), ...milestones.map((m) => m.dueDate)].sort();
  const minDate = starts[0] ?? today;
  const maxDate = ends[ends.length - 1] ?? today;
  const totalDays = Math.max(7, daysBetween(minDate, maxDate) + 1);

  const toPct = (dateStr: string) => {
    const offset = daysBetween(minDate, dateStr);
    return Math.min(100, Math.max(0, (offset / totalDays) * 100));
  };

  const todayPct = toPct(today);
  const showToday = today >= minDate && today <= maxDate;

  const tickCount = Math.min(8, totalDays);
  const ticks = Array.from({ length: tickCount }, (_, i) => {
    const dayIdx = Math.round((i / Math.max(1, tickCount - 1)) * (totalDays - 1));
    const date = addDays(minDate, dayIdx);
    return { date, label: date.slice(5), pct: (dayIdx / totalDays) * 100 };
  });

  return (
    <div className="flex-1 overflow-auto p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
        <span>
          时间跨度：{minDate} ~ {maxDate}（共 {totalDays} 天）
        </span>
        <span className="flex items-center gap-3 text-[11px]">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: 'var(--accent)' }} />
            正常进度
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: 'var(--green)' }} />
            已掌握
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: 'var(--red)' }} />
            已逾期
          </span>
        </span>
      </div>

      <div
        className="rounded-[12px] overflow-hidden"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
      >
        {/* Timeline Header */}
        <div
          className="flex items-center h-[36px] text-[11px]"
          style={{
            background: 'var(--surface-alt)',
            borderBottom: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          <div
            className="w-[220px] shrink-0 px-3 font-semibold"
            style={{ borderRight: '1px solid var(--border)' }}
          >
            阶段 / 任务名称
          </div>
          <div className="flex-1 relative h-full">
            {ticks.map((tk) => (
              <span
                key={tk.date}
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 font-mono text-[10.5px]"
                style={{ left: `${Math.min(95, Math.max(5, tk.pct))}%` }}
              >
                {tk.label}
              </span>
            ))}
            {showToday && (
              <div
                className="absolute top-0 bottom-0 flex flex-col items-center pointer-events-none"
                style={{ left: `${todayPct}%` }}
              >
                <span
                  className="px-1.5 py-0 rounded text-[9.5px] font-bold text-white -translate-x-1/2"
                  style={{ background: 'var(--amber)' }}
                >
                  今天
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Milestones strip */}
        {milestones.length > 0 && (
          <div
            className="flex items-center h-[32px] text-[11.5px]"
            style={{
              background: 'var(--surface-alt)',
              borderBottom: '1px solid var(--border)'
            }}
          >
            <div
              className="w-[220px] shrink-0 px-3 flex items-center gap-1.5 font-semibold"
              style={{ borderRight: '1px solid var(--border)', color: 'var(--accent)' }}
            >
              <Flag size={12} />
              <span>阶段里程碑节点</span>
            </div>
            <div className="flex-1 relative h-full">
              {showToday && (
                <div
                  className="absolute top-0 bottom-0 w-0 border-l border-dashed pointer-events-none"
                  style={{ left: `${todayPct}%`, borderColor: 'var(--amber)' }}
                />
              )}
              {milestones.map((ms) => {
                const pos = toPct(ms.dueDate);
                return (
                  <div
                    key={ms.id}
                    title={`${ms.title}（截止 ${ms.dueDate}）`}
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex items-center gap-1"
                    style={{ left: `${Math.min(97, Math.max(3, pos))}%` }}
                  >
                    <span
                      className="w-2.5 h-2.5 rotate-45 inline-block shrink-0"
                      style={{
                        background: ms.dueDate < today ? 'var(--red)' : 'var(--accent)'
                      }}
                    />
                    <span className="text-[10px] whitespace-nowrap font-medium max-w-[110px] truncate">
                      {ms.title}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Task Rows */}
        {tasks.length === 0 ? (
          <div className="py-10 text-center text-[12.5px]" style={{ color: 'var(--text-soft)' }}>
            暂无任务可绘制甘特图
          </div>
        ) : (
          tasks.map((t) => {
            const leftPct = toPct(t.startDate);
            const spanDays = Math.max(1, daysBetween(t.startDate, t.dueDate) + 1);
            const widthPct = Math.max(3, Math.min(100 - leftPct, (spanDays / totalDays) * 100));
            const isDone = t.status === 'done';
            const isOverdue = !isDone && t.dueDate < today;
            const barColor = isDone
              ? 'var(--green)'
              : isOverdue
              ? 'var(--red)'
              : 'var(--accent)';

            return (
              <div
                key={t.id}
                className="flex items-center h-[38px] hover:bg-black/5 transition-colors"
                style={{ borderBottom: '1px solid var(--border)' }}
              >
                <button
                  onClick={() => openTaskWorkspace(t)}
                  title={`点击开启任务学习：${t.title}`}
                  className="w-[220px] shrink-0 px-3 h-full text-left text-[12px] truncate cursor-pointer border-none bg-transparent"
                  style={{ borderRight: '1px solid var(--border)', color: 'var(--text)' }}
                >
                  {t.title}
                </button>

                <div className="flex-1 relative h-full">
                  {showToday && (
                    <div
                      className="absolute top-0 bottom-0 w-0 border-l border-dashed pointer-events-none"
                      style={{ left: `${todayPct}%`, borderColor: 'var(--amber)' }}
                    />
                  )}

                  <button
                    onClick={() => onEditTask(t)}
                    title={`${t.title} (${t.startDate} ~ ${t.dueDate}) · 完成 ${Math.round(t.progress)}%`}
                    className="absolute top-1/2 -translate-y-1/2 h-[20px] rounded-[6px] overflow-hidden cursor-pointer border-none p-0 text-left"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      background: 'var(--surface-alt)',
                      border: `1px solid ${barColor}`
                    }}
                  >
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${Math.max(8, Math.round(t.progress))}%`,
                        background: barColor,
                        opacity: 0.85
                      }}
                    />
                    <span
                      className="absolute inset-0 px-1.5 flex items-center text-[10px] font-semibold truncate"
                      style={{ color: 'var(--text)' }}
                    >
                      {Math.round(t.progress)}%
                    </span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
