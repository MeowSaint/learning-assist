import React, { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  ExternalLink,
  Flag,
  Pencil,
  Play,
  Plus,
  Trash2
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { StudyMilestone, StudyProject, StudyTask, TaskStatus } from '../../types/ipc';
import { getTodayStr } from '../../utils/progressEngine';

interface PlannerTreeViewProps {
  project: StudyProject;
  milestones: StudyMilestone[];
  tasks: StudyTask[];
  onEditTask: (task: StudyTask) => void;
  onAddTaskInMilestone: (milestoneId: string | null) => void;
}

const STATUS_BADGE: Record<TaskStatus, { label: string; bg: string; fg: string }> = {
  todo: { label: '待学习', bg: 'var(--surface-alt)', fg: 'var(--text-muted)' },
  in_progress: { label: '进行中', bg: 'var(--accent-soft)', fg: 'var(--accent)' },
  review: { label: '复习巩固', bg: 'var(--amber-soft)', fg: 'var(--amber)' },
  done: { label: '已掌握', bg: 'var(--green-soft)', fg: 'var(--green)' }
};

export const PlannerTreeView: React.FC<PlannerTreeViewProps> = ({
  project,
  milestones,
  tasks,
  onEditTask,
  onAddTaskInMilestone
}) => {
  const {
    focusedTaskId,
    setFocusedTaskId,
    openTaskWorkspace,
    createMilestone,
    deleteMilestone,
    updateTask,
    deleteTask,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      focusedTaskId: s.focusedTaskId,
      setFocusedTaskId: s.setFocusedTaskId,
      openTaskWorkspace: s.openTaskWorkspace,
      createMilestone: s.createMilestone,
      deleteMilestone: s.deleteMilestone,
      updateTask: s.updateTask,
      deleteTask: s.deleteTask,
      showToast: s.showToast
    }))
  );

  const [newMsTitle, setNewMsTitle] = useState('');
  const [newMsDue, setNewMsDue] = useState(project.endDate);
  const [addingMs, setAddingMs] = useState(false);

  const today = getTodayStr();

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMsTitle.trim()) return;
    await createMilestone({
      projectId: project.id,
      title: newMsTitle.trim(),
      dueDate: newMsDue || project.endDate,
      sortOrder: milestones.length + 1
    });
    setNewMsTitle('');
    setAddingMs(false);
    showToast('已添加学习阶段里程碑');
  };

  const renderTaskRow = (t: StudyTask) => {
    const isDone = t.status === 'done';
    const isOverdue = !isDone && t.dueDate < today;
    const isFocused = focusedTaskId === t.id;
    const badge = STATUS_BADGE[t.status];

    return (
      <div
        key={t.id}
        className="flex flex-col gap-1.5 p-2.5 rounded-[10px] transition-colors"
        style={{
          background: isFocused ? 'var(--accent-soft)' : 'var(--surface)',
          border: `1px solid ${
            isFocused ? 'var(--accent)' : isOverdue ? 'var(--red)' : 'var(--border)'
          }`
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <button
              onClick={() =>
                void updateTask({
                  id: t.id,
                  status: isDone ? 'todo' : 'done',
                  progress: isDone ? 0 : 100
                })
              }
              title={isDone ? '标为未完成' : '标为已掌握'}
              className="mt-0.5 border-none bg-transparent cursor-pointer shrink-0 p-0"
              style={{ color: isDone ? 'var(--green)' : 'var(--text-muted)' }}
            >
              {isDone ? <CheckCircle2 size={16} /> : <Circle size={16} />}
            </button>

            <div className="min-w-0 flex-1">
              <div
                className="text-[13px] font-semibold leading-snug"
                style={{
                  color: isDone ? 'var(--text-muted)' : 'var(--text)',
                  textDecoration: isDone ? 'line-through' : 'none'
                }}
              >
                {t.title}
              </div>

              <div
                className="flex flex-wrap items-center gap-2 mt-1 text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <span
                  className="px-1.5 py-0.2 rounded font-medium"
                  style={{ background: badge.bg, color: badge.fg }}
                >
                  {badge.label}
                </span>
                <span>
                  {t.startDate.slice(5)} ~ {t.dueDate.slice(5)}
                </span>
                {isOverdue && (
                  <span className="font-semibold" style={{ color: 'var(--red)' }}>
                    已逾期
                  </span>
                )}
                <span>
                  耗时 {t.actualHours.toFixed(1)}h / 预估 {t.estimatedHours.toFixed(1)}h
                </span>
                {t.estimatedPages > 0 && (
                  <span>
                    页数 {t.completedPages}/{t.estimatedPages}
                  </span>
                )}
                {t.reviewRule && (
                  <span
                    className="px-1.5 rounded"
                    style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                  >
                    🔁 {t.reviewRule}
                  </span>
                )}
              </div>

              {(t.linkedFile || t.linkedNote) && (
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px]">
                  {t.linkedFile && (
                    <span
                      className="px-2 py-0.5 rounded-md truncate max-w-[230px]"
                      style={{
                        background: 'var(--surface-alt)',
                        border: '1px solid var(--border)',
                        color: 'var(--accent)'
                      }}
                    >
                      📄 {t.linkedFile.split('/').pop()}
                      {t.linkedPageStart
                        ? `#P.${t.linkedPageStart}${
                            t.linkedPageEnd && t.linkedPageEnd !== t.linkedPageStart
                              ? `-${t.linkedPageEnd}`
                              : ''
                          }`
                        : ''}
                    </span>
                  )}
                  {t.linkedNote && (
                    <span
                      className="px-2 py-0.5 rounded-md truncate max-w-[200px]"
                      style={{
                        background: 'var(--surface-alt)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      📝 {t.linkedNote.split('/').pop()}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => openTaskWorkspace(t)}
              title="一键打开任务关联课件与笔记分屏"
              className="flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11px] font-medium cursor-pointer border-none text-white"
              style={{ background: 'var(--accent)' }}
            >
              <ExternalLink size={11} />
              <span>开始学习</span>
            </button>

            <button
              onClick={() => {
                setFocusedTaskId(t.id);
                showToast(`已将「${t.title}」设为状态栏计时绑定任务`);
              }}
              title="设为当前专注计时任务"
              className="grid place-items-center w-[26px] h-[26px] rounded-[7px] cursor-pointer"
              style={{
                background: isFocused ? 'var(--accent)' : 'var(--surface-alt)',
                color: isFocused ? '#fff' : 'var(--text-muted)',
                border: '1px solid var(--border)'
              }}
            >
              <Play size={11} />
            </button>

            <button
              onClick={() => onEditTask(t)}
              title="编辑任务"
              className="grid place-items-center w-[26px] h-[26px] rounded-[7px] cursor-pointer"
              style={{
                background: 'var(--surface-alt)',
                color: 'var(--text-muted)',
                border: '1px solid var(--border)'
              }}
            >
              <Pencil size={11} />
            </button>

            <button
              onClick={() => void deleteTask(t.id)}
              title="删除任务"
              className="grid place-items-center w-[26px] h-[26px] rounded-[7px] cursor-pointer text-red-400"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)'
              }}
            >
              <Trash2 size={11} />
            </button>
          </div>
        </div>

        {/* Inline progress slider */}
        <div className="flex items-center gap-2 pl-6">
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(t.progress)}
            onChange={(e) => {
              const val = Number(e.target.value);
              const pages =
                t.estimatedPages > 0 ? Math.round((val / 100) * t.estimatedPages) : t.completedPages;
              void updateTask({ id: t.id, progress: val, completedPages: pages });
            }}
            className="flex-1 h-1.5 accent-[var(--accent)] cursor-pointer"
          />
          <span
            className="text-[11px] font-mono w-[36px] text-right"
            style={{ color: 'var(--text-muted)' }}
          >
            {Math.round(t.progress)}%
          </span>
        </div>
      </div>
    );
  };

  const unassignedTasks = tasks.filter(
    (t) => !t.milestoneId || !milestones.some((m) => m.id === t.milestoneId)
  );

  return (
    <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          三级结构：<strong>项目</strong> → <strong>阶段里程碑</strong> →{' '}
          <strong>学习任务</strong>（支持直接绑定 PDF 页码与笔记分屏）
        </div>
        <button
          onClick={() => setAddingMs((v) => !v)}
          className="flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] cursor-pointer shrink-0"
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--border-strong)',
            color: 'var(--accent)'
          }}
        >
          <Flag size={12} />
          <span>+ 新建阶段里程碑</span>
        </button>
      </div>

      {addingMs && (
        <form
          onSubmit={(e) => void handleAddMilestone(e)}
          className="flex items-center gap-2 p-2.5 rounded-[10px]"
          style={{ background: 'var(--surface)', border: '1px solid var(--accent)' }}
        >
          <input
            autoFocus
            value={newMsTitle}
            onChange={(e) => setNewMsTitle(e.target.value)}
            placeholder="阶段里程碑名称，如：阶段一：完成线性代数基础"
            className="flex-1 px-2.5 py-1 rounded-[7px] text-[12px] outline-none"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text)'
            }}
          />
          <input
            type="date"
            value={newMsDue}
            onChange={(e) => setNewMsDue(e.target.value)}
            className="px-2 py-1 rounded-[7px] text-[12px] outline-none"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text)'
            }}
          />
          <button
            type="submit"
            className="px-3 py-1 rounded-[7px] text-[12px] text-white border-none cursor-pointer"
            style={{ background: 'var(--accent)' }}
          >
            添加
          </button>
        </form>
      )}

      {milestones.map((ms) => {
        const msTasks = tasks.filter((t) => t.milestoneId === ms.id);
        const doneCnt = msTasks.filter((t) => t.status === 'done').length;
        const msOverdue = ms.dueDate < today && msTasks.some((t) => t.status !== 'done');

        return (
          <div
            key={ms.id}
            className="p-3 rounded-[12px] flex flex-col gap-2"
            style={{
              background: 'var(--surface-alt)',
              border: `1px solid ${msOverdue ? 'var(--red)' : 'var(--border)'}`
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Flag
                  size={14}
                  style={{ color: msOverdue ? 'var(--red)' : 'var(--accent)' }}
                  className="shrink-0"
                />
                <span className="font-bold text-[13px] truncate">{ms.title}</span>
                <span className="text-[11px]" style={{ color: 'var(--text-soft)' }}>
                  截止 {ms.dueDate} · {doneCnt}/{msTasks.length} 完成
                </span>
                {msOverdue && (
                  <span
                    className="text-[10.5px] px-1.5 py-0.2 rounded font-semibold"
                    style={{ background: 'var(--red-soft)', color: 'var(--red)' }}
                  >
                    阶段逾期
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => onAddTaskInMilestone(ms.id)}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    color: 'var(--accent)'
                  }}
                >
                  <Plus size={11} />
                  <span>加任务</span>
                </button>
                <button
                  onClick={() => void deleteMilestone(ms.id)}
                  title="删除里程碑（任务会保留为未分组）"
                  className="grid place-items-center w-[24px] h-[24px] rounded-[6px] cursor-pointer text-red-400"
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border)'
                  }}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            </div>

            {msTasks.length === 0 ? (
              <div className="text-[11.5px] py-2 pl-5" style={{ color: 'var(--text-soft)' }}>
                本阶段暂无任务，点击右上角「加任务」添加。
              </div>
            ) : (
              <div className="flex flex-col gap-2">{msTasks.map(renderTaskRow)}</div>
            )}
          </div>
        );
      })}

      {unassignedTasks.length > 0 && (
        <div
          className="p-3 rounded-[12px] flex flex-col gap-2"
          style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-[13px]" style={{ color: 'var(--text-muted)' }}>
              未分组任务 ({unassignedTasks.length})
            </span>
            <button
              onClick={() => onAddTaskInMilestone(null)}
              className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                color: 'var(--accent)'
              }}
            >
              <Plus size={11} />
              <span>加任务</span>
            </button>
          </div>
          <div className="flex flex-col gap-2">{unassignedTasks.map(renderTaskRow)}</div>
        </div>
      )}

      {tasks.length === 0 && milestones.length === 0 && (
        <div className="text-center py-10 text-[13px]" style={{ color: 'var(--text-soft)' }}>
          当前项目暂无任务，请点击上方「+ 新建任务」或「批量拆章」快速建立学习规划。
        </div>
      )}
    </div>
  );
};
