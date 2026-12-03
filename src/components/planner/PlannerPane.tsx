import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarRange,
  FolderPlus,
  Kanban,
  Layers,
  ListTree,
  Pencil,
  Plus,
  Trash2,
  X
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore, type PaneId, type PlannerSubView } from '../../stores/useWorkspaceStore';
import type {
  FileNode,
  PlanCurveMode,
  ProjectMetricMode,
  StudyTask,
  TaskPriority,
  TaskStatus
} from '../../types/ipc';
import { addDays, calculateProjectProgress, getTodayStr } from '../../utils/progressEngine';
import { PlannerDashboardView } from './PlannerDashboardView';
import { PlannerGanttView } from './PlannerGanttView';
import { PlannerKanbanView } from './PlannerKanbanView';
import { PlannerTreeView } from './PlannerTreeView';

interface PlannerPaneProps {
  paneId: PaneId;
}

function flattenFiles(nodes: FileNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.kind === 'file') out.push(n.relPath);
    if (n.children) out.push(...flattenFiles(n.children));
  }
  return out;
}

export const PlannerPane: React.FC<PlannerPaneProps> = ({ paneId }) => {
  const {
    tree,
    plannerSnapshot,
    activeProjectId,
    plannerView,
    setActivePane,
    setActiveProjectId,
    setPlannerView,
    createProject,
    updateProject,
    deleteProject,
    createTask,
    updateTask,
    batchCreateTasks
  } = useWorkspaceStore(
    useShallow((s) => ({
      tree: s.tree,
      plannerSnapshot: s.plannerSnapshot,
      activeProjectId: s.activeProjectId,
      plannerView: s.plannerView,
      setActivePane: s.setActivePane,
      setActiveProjectId: s.setActiveProjectId,
      setPlannerView: s.setPlannerView,
      createProject: s.createProject,
      updateProject: s.updateProject,
      deleteProject: s.deleteProject,
      createTask: s.createTask,
      updateTask: s.updateTask,
      batchCreateTasks: s.batchCreateTasks
    }))
  );

  const today = getTodayStr();
  const allFiles = useMemo(() => flattenFiles(tree), [tree]);
  const noteFiles = useMemo(
    () => allFiles.filter((p) => /\.(md|markdown|tex)$/i.test(p)),
    [allFiles]
  );

  const project =
    plannerSnapshot.projects.find((p) => p.id === activeProjectId) ??
    plannerSnapshot.projects[0] ??
    null;

  const milestones = useMemo(
    () => (project ? plannerSnapshot.milestones.filter((m) => m.projectId === project.id) : []),
    [plannerSnapshot.milestones, project]
  );
  const tasks = useMemo(
    () => (project ? plannerSnapshot.tasks.filter((t) => t.projectId === project.id) : []),
    [plannerSnapshot.tasks, project]
  );
  const report = useMemo(
    () =>
      project
        ? calculateProjectProgress(project, milestones, tasks, plannerSnapshot.sessions, today)
        : null,
    [project, milestones, tasks, plannerSnapshot.sessions, today]
  );

  // Project Modal
  const [projModal, setProjModal] = useState<{
    mode: 'create' | 'edit';
    name: string;
    description: string;
    startDate: string;
    endDate: string;
    targetDailyHours: number;
    metricMode: ProjectMetricMode;
    planCurveMode: PlanCurveMode;
  } | null>(null);

  // Task Modal
  const [taskModal, setTaskModal] = useState<{
    mode: 'create' | 'edit';
    id?: string;
    milestoneId: string;
    title: string;
    status: TaskStatus;
    priority: TaskPriority;
    startDate: string;
    dueDate: string;
    estimatedHours: number;
    actualHours: number;
    estimatedPages: number;
    completedPages: number;
    weight: number;
    progress: number;
    linkedFile: string;
    linkedPageStart: string;
    linkedPageEnd: string;
    linkedNote: string;
    reviewRule: string;
  } | null>(null);

  // Batch Chapter Generator Modal
  const [batchModal, setBatchModal] = useState<{
    prefix: string;
    count: number;
    hoursPerItem: number;
    pagesPerItem: number;
    startPage: number;
    linkedFile: string;
    linkedNote: string;
    milestoneId: string;
  } | null>(null);

  const openNewProject = () => {
    setProjModal({
      mode: 'create',
      name: '',
      description: '',
      startDate: today,
      endDate: addDays(today, 14),
      targetDailyHours: 2.0,
      metricMode: 'hours',
      planCurveMode: 'linear'
    });
  };

  const openEditProject = () => {
    if (!project) return;
    setProjModal({
      mode: 'edit',
      name: project.name,
      description: project.description,
      startDate: project.startDate,
      endDate: project.endDate,
      targetDailyHours: project.targetDailyHours,
      metricMode: project.metricMode,
      planCurveMode: project.planCurveMode
    });
  };

  const openNewTask = (milestoneId: string | null = null) => {
    if (!project) return;
    setTaskModal({
      mode: 'create',
      milestoneId: milestoneId ?? '',
      title: '',
      status: 'todo',
      priority: 'medium',
      startDate: today,
      dueDate: addDays(today, 2),
      estimatedHours: 2.0,
      actualHours: 0,
      estimatedPages: 10,
      completedPages: 0,
      weight: 1,
      progress: 0,
      linkedFile: '',
      linkedPageStart: '',
      linkedPageEnd: '',
      linkedNote: '',
      reviewRule: ''
    });
  };

  const openEditTask = (t: StudyTask) => {
    setTaskModal({
      mode: 'edit',
      id: t.id,
      milestoneId: t.milestoneId ?? '',
      title: t.title,
      status: t.status,
      priority: t.priority,
      startDate: t.startDate,
      dueDate: t.dueDate,
      estimatedHours: t.estimatedHours,
      actualHours: t.actualHours,
      estimatedPages: t.estimatedPages,
      completedPages: t.completedPages,
      weight: t.weight,
      progress: t.progress,
      linkedFile: t.linkedFile ?? '',
      linkedPageStart: t.linkedPageStart ? String(t.linkedPageStart) : '',
      linkedPageEnd: t.linkedPageEnd ? String(t.linkedPageEnd) : '',
      linkedNote: t.linkedNote ?? '',
      reviewRule: t.reviewRule
    });
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projModal || !projModal.name.trim()) return;
    if (projModal.mode === 'create') {
      await createProject({
        name: projModal.name.trim(),
        description: projModal.description,
        startDate: projModal.startDate,
        endDate: projModal.endDate,
        targetDailyHours: projModal.targetDailyHours,
        metricMode: projModal.metricMode,
        planCurveMode: projModal.planCurveMode
      });
    } else if (project) {
      await updateProject({
        id: project.id,
        name: projModal.name.trim(),
        description: projModal.description,
        startDate: projModal.startDate,
        endDate: projModal.endDate,
        targetDailyHours: projModal.targetDailyHours,
        metricMode: projModal.metricMode,
        planCurveMode: projModal.planCurveMode
      });
    }
    setProjModal(null);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskModal || !project || !taskModal.title.trim()) return;
    const pStart = taskModal.linkedPageStart ? Number(taskModal.linkedPageStart) : null;
    const pEnd = taskModal.linkedPageEnd ? Number(taskModal.linkedPageEnd) : null;

    if (taskModal.mode === 'create') {
      await createTask({
        projectId: project.id,
        milestoneId: taskModal.milestoneId || null,
        title: taskModal.title.trim(),
        status: taskModal.status,
        priority: taskModal.priority,
        startDate: taskModal.startDate,
        dueDate: taskModal.dueDate,
        estimatedHours: taskModal.estimatedHours,
        actualHours: taskModal.actualHours,
        estimatedPages: taskModal.estimatedPages,
        completedPages: taskModal.completedPages,
        weight: taskModal.weight,
        progress: taskModal.progress,
        linkedFile: taskModal.linkedFile || null,
        linkedPageStart: pStart,
        linkedPageEnd: pEnd,
        linkedNote: taskModal.linkedNote || null,
        reviewRule: taskModal.reviewRule
      });
    } else if (taskModal.id) {
      await updateTask({
        id: taskModal.id,
        milestoneId: taskModal.milestoneId || null,
        title: taskModal.title.trim(),
        status: taskModal.status,
        priority: taskModal.priority,
        startDate: taskModal.startDate,
        dueDate: taskModal.dueDate,
        estimatedHours: taskModal.estimatedHours,
        actualHours: taskModal.actualHours,
        estimatedPages: taskModal.estimatedPages,
        completedPages: taskModal.completedPages,
        weight: taskModal.weight,
        progress: taskModal.progress,
        linkedFile: taskModal.linkedFile || null,
        linkedPageStart: pStart,
        linkedPageEnd: pEnd,
        linkedNote: taskModal.linkedNote || null,
        reviewRule: taskModal.reviewRule
      });
    }
    setTaskModal(null);
  };

  const handleBatchGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchModal || !project) return;
    const count = Math.min(30, Math.max(1, batchModal.count));
    const inputs = [];
    let cursorDate = today;
    for (let i = 0; i < count; i++) {
      const span = Math.max(1, Math.ceil(batchModal.hoursPerItem / Math.max(0.5, project.targetDailyHours)));
      const due = addDays(cursorDate, span - 1);
      const p1 = batchModal.startPage + i * batchModal.pagesPerItem;
      const p2 = p1 + batchModal.pagesPerItem - 1;
      inputs.push({
        projectId: project.id,
        milestoneId: batchModal.milestoneId || null,
        title: `${batchModal.prefix || '第'} ${i + 1} 节`,
        startDate: cursorDate,
        dueDate: due,
        estimatedHours: batchModal.hoursPerItem,
        estimatedPages: batchModal.pagesPerItem,
        weight: batchModal.hoursPerItem,
        linkedFile: batchModal.linkedFile || null,
        linkedPageStart: batchModal.linkedFile ? p1 : null,
        linkedPageEnd: batchModal.linkedFile ? p2 : null,
        linkedNote: batchModal.linkedNote || null,
        sortOrder: tasks.length + i + 1
      });
      cursorDate = addDays(due, 1);
    }
    await batchCreateTasks(inputs);
    setBatchModal(null);
  };

  const viewBtn = (view: PlannerSubView, label: string, Icon: React.FC<{ size?: number }>) => {
    const active = plannerView === view;
    return (
      <button
        onClick={() => setPlannerView(view)}
        className="flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] font-medium cursor-pointer"
        style={{
          background: active ? 'var(--accent)' : 'var(--surface)',
          color: active ? '#fff' : 'var(--text-muted)',
          border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`
        }}
      >
        <Icon size={12} />
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0" onMouseDown={() => setActivePane(paneId)}>
      {/* Top Planner Toolbar */}
      <div
        className="flex items-center justify-between gap-2 px-3 py-2 shrink-0 flex-wrap"
        style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface)' }}
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          {plannerSnapshot.projects.length > 0 && (
            <select
              value={project?.id ?? ''}
              onChange={(e) => setActiveProjectId(e.target.value)}
              className="px-2.5 py-1 rounded-[7px] text-[12px] font-semibold outline-none cursor-pointer max-w-[200px]"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text)'
              }}
            >
              {plannerSnapshot.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          <button
            onClick={openNewProject}
            title="新建学习项目"
            className="flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11.5px] cursor-pointer"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--accent)'
            }}
          >
            <FolderPlus size={12} />
            <span>新建项目</span>
          </button>

          {project && (
            <>
              <button
                onClick={openEditProject}
                title="编辑项目规划口径与起止日期"
                className="grid place-items-center w-[26px] h-[26px] rounded-[7px] cursor-pointer"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                <Pencil size={12} />
              </button>
              <button
                onClick={() => void deleteProject(project.id)}
                title="删除当前项目"
                className="grid place-items-center w-[26px] h-[26px] rounded-[7px] cursor-pointer text-red-400"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)'
                }}
              >
                <Trash2 size={12} />
              </button>
            </>
          )}

          {report && (
            <span
              className="text-[11px] font-semibold px-2 py-0.5 rounded-full ml-1"
              style={{
                background:
                  report.grade === 'ahead'
                    ? 'var(--green-soft)'
                    : report.grade === 'normal'
                    ? 'var(--accent-soft)'
                    : report.grade === 'behind'
                    ? 'var(--amber-soft)'
                    : 'var(--red-soft)',
                color:
                  report.grade === 'ahead'
                    ? 'var(--green)'
                    : report.grade === 'normal'
                    ? 'var(--accent)'
                    : report.grade === 'behind'
                    ? 'var(--amber)'
                    : 'var(--red)'
              }}
            >
              {report.actualPct}% · {report.gradeLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {viewBtn('tree', '大纲树', ListTree)}
          {viewBtn('kanban', '看板', Kanban)}
          {viewBtn('gantt', '甘特轴', CalendarRange)}
          {viewBtn('dashboard', '进度诊断', BarChart3)}

          {project && (
            <>
              <button
                onClick={() => openNewTask(null)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold text-white border-none cursor-pointer"
                style={{ background: 'var(--accent)' }}
              >
                <Plus size={12} />
                <span>新建任务</span>
              </button>
              <button
                onClick={() =>
                  setBatchModal({
                    prefix: '第',
                    count: 4,
                    hoursPerItem: 2,
                    pagesPerItem: 15,
                    startPage: 1,
                    linkedFile: allFiles.find((f) => f.toLowerCase().endsWith('.pdf')) ?? '',
                    linkedNote: noteFiles[0] ?? '',
                    milestoneId: milestones[0]?.id ?? ''
                  })
                }
                title="按章节或页数批量生成学习任务"
                className="flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11px] cursor-pointer"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                <Layers size={12} />
                <span>批量拆章</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main View Content */}
      {!project ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
          <div className="text-[15px] font-semibold">当前工作区尚无学习规划项目</div>
          <p className="m-0 text-[12.5px] max-w-[420px]" style={{ color: 'var(--text-muted)' }}>
            建立「项目 → 阶段里程碑 → 学习任务」三级规划，可绑定课件 PDF 页码与笔记，并在专注学习时自动对比计划与实际进度。
          </p>
          <button
            onClick={openNewProject}
            className="px-4 py-2 rounded-[9px] text-[13px] font-semibold text-white border-none cursor-pointer"
            style={{ background: 'var(--accent)' }}
          >
            + 创建第一个学习项目
          </button>
        </div>
      ) : plannerView === 'tree' ? (
        <PlannerTreeView
          project={project}
          milestones={milestones}
          tasks={tasks}
          onEditTask={openEditTask}
          onAddTaskInMilestone={(msId) => openNewTask(msId)}
        />
      ) : plannerView === 'kanban' ? (
        <PlannerKanbanView tasks={tasks} onEditTask={openEditTask} />
      ) : plannerView === 'gantt' ? (
        <PlannerGanttView
          project={project}
          milestones={milestones}
          tasks={tasks}
          onEditTask={openEditTask}
        />
      ) : (
        <PlannerDashboardView
          project={project}
          milestones={milestones}
          tasks={tasks}
          sessions={plannerSnapshot.sessions}
        />
      )}

      {/* Project Create/Edit Modal */}
      {projModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveProject(e)}
            className="island w-full max-w-[460px] p-5 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between font-bold text-[14px]">
              <span>{projModal.mode === 'create' ? '新建学习项目' : '编辑项目规划设置'}</span>
              <button
                type="button"
                onClick={() => setProjModal(null)}
                className="border-none bg-transparent cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={16} />
              </button>
            </div>

            <input
              autoFocus
              required
              value={projModal.name}
              onChange={(e) => setProjModal({ ...projModal, name: e.target.value })}
              placeholder="项目名称，例如：数据结构与算法强化"
              className="px-3 py-2 rounded-[8px] text-[12.5px] outline-none"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text)'
              }}
            />

            <textarea
              rows={2}
              value={projModal.description}
              onChange={(e) => setProjModal({ ...projModal, description: e.target.value })}
              placeholder="项目目标描述（可选）"
              className="px-3 py-2 rounded-[8px] text-[12px] outline-none resize-none"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text)'
              }}
            />

            <div className="grid grid-cols-2 gap-2.5 text-[12px]">
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>开始日期</span>
                <input
                  type="date"
                  value={projModal.startDate}
                  onChange={(e) => setProjModal({ ...projModal, startDate: e.target.value })}
                  className="px-2.5 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>目标截止日期</span>
                <input
                  type="date"
                  value={projModal.endDate}
                  onChange={(e) => setProjModal({ ...projModal, endDate: e.target.value })}
                  className="px-2.5 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2 text-[12px]">
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>日均目标学时</span>
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  max={16}
                  value={projModal.targetDailyHours}
                  onChange={(e) =>
                    setProjModal({ ...projModal, targetDailyHours: Number(e.target.value) })
                  }
                  className="px-2.5 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>进度度量口径</span>
                <select
                  value={projModal.metricMode}
                  onChange={(e) =>
                    setProjModal({
                      ...projModal,
                      metricMode: e.target.value as ProjectMetricMode
                    })
                  }
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                >
                  <option value="hours">预估学时</option>
                  <option value="pages">文档页数</option>
                  <option value="weight">任务权重</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>计划基准曲线</span>
                <select
                  value={projModal.planCurveMode}
                  onChange={(e) =>
                    setProjModal({
                      ...projModal,
                      planCurveMode: e.target.value as PlanCurveMode
                    })
                  }
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                >
                  <option value="linear">跨日线性折算</option>
                  <option value="step">截止日阶梯</option>
                </select>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setProjModal(null)}
                className="px-3 py-1.5 rounded-[8px] text-[12px] cursor-pointer"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-[8px] text-[12px] font-semibold text-white border-none cursor-pointer"
                style={{ background: 'var(--accent)' }}
              >
                保存项目
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Task Create/Edit Modal */}
      {taskModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveTask(e)}
            className="island w-full max-w-[540px] max-h-[90vh] overflow-y-auto p-5 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between font-bold text-[14px]">
              <span>{taskModal.mode === 'create' ? '新建学习任务' : '编辑学习任务'}</span>
              <button
                type="button"
                onClick={() => setTaskModal(null)}
                className="border-none bg-transparent cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={16} />
              </button>
            </div>

            <input
              autoFocus
              required
              value={taskModal.title}
              onChange={(e) => setTaskModal({ ...taskModal, title: e.target.value })}
              placeholder="任务标题，例如：第3章 特征值与相似矩阵"
              className="px-3 py-2 rounded-[8px] text-[12.5px] outline-none"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text)'
              }}
            />

            <div className="grid grid-cols-3 gap-2 text-[12px]">
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>所属阶段</span>
                <select
                  value={taskModal.milestoneId}
                  onChange={(e) => setTaskModal({ ...taskModal, milestoneId: e.target.value })}
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                >
                  <option value="">（未分组）</option>
                  {milestones.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>状态</span>
                <select
                  value={taskModal.status}
                  onChange={(e) =>
                    setTaskModal({ ...taskModal, status: e.target.value as TaskStatus })
                  }
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                >
                  <option value="todo">待学习</option>
                  <option value="in_progress">进行中</option>
                  <option value="review">复习巩固</option>
                  <option value="done">已掌握</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>优先级</span>
                <select
                  value={taskModal.priority}
                  onChange={(e) =>
                    setTaskModal({ ...taskModal, priority: e.target.value as TaskPriority })
                  }
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                >
                  <option value="low">低</option>
                  <option value="medium">中</option>
                  <option value="high">高</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>开始日期</span>
                <input
                  type="date"
                  value={taskModal.startDate}
                  onChange={(e) => setTaskModal({ ...taskModal, startDate: e.target.value })}
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>截止日期</span>
                <input
                  type="date"
                  value={taskModal.dueDate}
                  onChange={(e) => setTaskModal({ ...taskModal, dueDate: e.target.value })}
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>预估学时 (h)</span>
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  value={taskModal.estimatedHours}
                  onChange={(e) =>
                    setTaskModal({ ...taskModal, estimatedHours: Number(e.target.value) })
                  }
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>预估页数</span>
                <input
                  type="number"
                  min={0}
                  value={taskModal.estimatedPages}
                  onChange={(e) =>
                    setTaskModal({ ...taskModal, estimatedPages: Number(e.target.value) })
                  }
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px]">
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>绑定学习资料（PDF/PPTX/DOCX）</span>
                <select
                  value={taskModal.linkedFile}
                  onChange={(e) => setTaskModal({ ...taskModal, linkedFile: e.target.value })}
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                >
                  <option value="">（无）</option>
                  {allFiles.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>绑定配套笔记（MD/TEX）</span>
                <select
                  value={taskModal.linkedNote}
                  onChange={(e) => setTaskModal({ ...taskModal, linkedNote: e.target.value })}
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                >
                  <option value="">（无）</option>
                  {noteFiles.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2 text-[12px]">
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>PDF 起始页</span>
                <input
                  type="number"
                  min={1}
                  value={taskModal.linkedPageStart}
                  onChange={(e) => setTaskModal({ ...taskModal, linkedPageStart: e.target.value })}
                  placeholder="如 1"
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>PDF 结束页</span>
                <input
                  type="number"
                  min={1}
                  value={taskModal.linkedPageEnd}
                  onChange={(e) => setTaskModal({ ...taskModal, linkedPageEnd: e.target.value })}
                  placeholder="如 28"
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>重复复习规则</span>
                <input
                  value={taskModal.reviewRule}
                  onChange={(e) => setTaskModal({ ...taskModal, reviewRule: e.target.value })}
                  placeholder="如 3天后二刷"
                  className="px-2 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTaskModal(null)}
                className="px-3 py-1.5 rounded-[8px] text-[12px] cursor-pointer"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-[8px] text-[12px] font-semibold text-white border-none cursor-pointer"
                style={{ background: 'var(--accent)' }}
              >
                保存任务
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Batch Chapter Generator Modal */}
      {batchModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleBatchGenerate(e)}
            className="island w-full max-w-[440px] p-5 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between font-bold text-[14px]">
              <span>按章节 / 页数批量拆解任务</span>
              <button
                type="button"
                onClick={() => setBatchModal(null)}
                className="border-none bg-transparent cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[12px]">
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>任务名称前缀</span>
                <input
                  value={batchModal.prefix}
                  onChange={(e) => setBatchModal({ ...batchModal, prefix: e.target.value })}
                  className="px-2.5 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>生成小节数</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={batchModal.count}
                  onChange={(e) => setBatchModal({ ...batchModal, count: Number(e.target.value) })}
                  className="px-2.5 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>每节预估学时 (h)</span>
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  value={batchModal.hoursPerItem}
                  onChange={(e) =>
                    setBatchModal({ ...batchModal, hoursPerItem: Number(e.target.value) })
                  }
                  className="px-2.5 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-muted)' }}>每节页数（从第 {batchModal.startPage} 页起）</span>
                <input
                  type="number"
                  min={1}
                  value={batchModal.pagesPerItem}
                  onChange={(e) =>
                    setBatchModal({ ...batchModal, pagesPerItem: Number(e.target.value) })
                  }
                  className="px-2.5 py-1.5 rounded-[7px] outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                />
              </label>
            </div>

            <label className="flex flex-col gap-1 text-[12px]">
              <span style={{ color: 'var(--text-muted)' }}>关联课件文件</span>
              <select
                value={batchModal.linkedFile}
                onChange={(e) => setBatchModal({ ...batchModal, linkedFile: e.target.value })}
                className="px-2 py-1.5 rounded-[7px] outline-none"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)'
                }}
              >
                <option value="">（不绑定）</option>
                {allFiles.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBatchModal(null)}
                className="px-3 py-1.5 rounded-[8px] text-[12px] cursor-pointer"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-[8px] text-[12px] font-semibold text-white border-none cursor-pointer"
                style={{ background: 'var(--accent)' }}
              >
                批量生成任务
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
