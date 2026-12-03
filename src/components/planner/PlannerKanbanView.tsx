import React, { useState } from 'react';
import { ExternalLink, Pencil } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { StudyTask, TaskStatus } from '../../types/ipc';

interface PlannerKanbanViewProps {
  tasks: StudyTask[];
  onEditTask: (task: StudyTask) => void;
}

const COLUMNS: Array<{ status: TaskStatus; title: string; color: string }> = [
  { status: 'todo', title: '待学习', color: 'var(--text-muted)' },
  { status: 'in_progress', title: '进行中', color: 'var(--accent)' },
  { status: 'review', title: '复习巩固', color: 'var(--amber)' },
  { status: 'done', title: '已掌握', color: 'var(--green)' }
];

export const PlannerKanbanView: React.FC<PlannerKanbanViewProps> = ({ tasks, onEditTask }) => {
  const { updateTask, openTaskWorkspace } = useWorkspaceStore(
    useShallow((s) => ({ updateTask: s.updateTask, openTaskWorkspace: s.openTaskWorkspace }))
  );
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [hoverStatus, setHoverStatus] = useState<TaskStatus | null>(null);

  const handleDrop = async (targetStatus: TaskStatus) => {
    setHoverStatus(null);
    if (!dragTaskId) return;
    const t = tasks.find((x) => x.id === dragTaskId);
    setDragTaskId(null);
    if (!t || t.status === targetStatus) return;
    await updateTask({
      id: t.id,
      status: targetStatus,
      progress: targetStatus === 'done' ? 100 : targetStatus === 'review' ? 85 : t.progress
    });
  };

  return (
    <div className="flex-1 overflow-auto p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-start">
      {COLUMNS.map((col) => {
        const colTasks = tasks.filter((t) => t.status === col.status);
        const isOver = hoverStatus === col.status;

        return (
          <div
            key={col.status}
            onDragOver={(e) => {
              e.preventDefault();
              setHoverStatus(col.status);
            }}
            onDragLeave={() => {
              if (hoverStatus === col.status) setHoverStatus(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              void handleDrop(col.status);
            }}
            className="rounded-[12px] p-3 flex flex-col gap-2.5 min-h-[260px] transition-colors"
            style={{
              background: isOver ? 'var(--accent-soft)' : 'var(--surface-alt)',
              border: `1px solid ${isOver ? 'var(--accent)' : 'var(--border)'}`
            }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-[12.5px]">
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ background: col.color }}
                />
                <span>{col.title}</span>
              </div>
              <span
                className="text-[11px] px-2 py-0.5 rounded-full font-semibold"
                style={{ background: 'var(--surface)', color: 'var(--text-muted)' }}
              >
                {colTasks.length}
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {colTasks.map((t) => (
                <div
                  key={t.id}
                  draggable
                  onDragStart={() => setDragTaskId(t.id)}
                  onDragEnd={() => {
                    setDragTaskId(null);
                    setHoverStatus(null);
                  }}
                  className="p-2.5 rounded-[10px] flex flex-col gap-1.5 cursor-grab active:cursor-grabbing"
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border)'
                  }}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="text-[12.5px] font-semibold leading-snug">{t.title}</div>
                    <button
                      onClick={() => onEditTask(t)}
                      className="grid place-items-center w-5 h-5 rounded border-none bg-transparent cursor-pointer shrink-0"
                      style={{ color: 'var(--text-soft)' }}
                    >
                      <Pencil size={11} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <span>截止 {t.dueDate.slice(5)}</span>
                    <span>
                      {t.actualHours.toFixed(1)}/{t.estimatedHours.toFixed(1)}h
                    </span>
                  </div>

                  <div
                    className="h-1.5 rounded-full overflow-hidden"
                    style={{ background: 'var(--surface-alt)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.round(t.progress)}%`,
                        background: col.color
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    <span className="text-[10.5px] truncate" style={{ color: 'var(--text-soft)' }}>
                      {t.linkedFile ? t.linkedFile.split('/').pop() : '未绑定文件'}
                    </span>
                    <button
                      onClick={() => openTaskWorkspace(t)}
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] cursor-pointer border-none"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      <ExternalLink size={10} />
                      <span>学习</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};
