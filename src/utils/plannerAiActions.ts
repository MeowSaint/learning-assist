import type {
  CreateMilestoneInput,
  CreateProjectInput,
  CreateTaskInput,
  PlanCurveMode,
  PlannerSnapshot,
  ProjectMetricMode,
  StudyMilestone,
  StudyProject,
  StudyTask,
  TaskPriority,
  TaskStatus,
  UpdateMilestoneInput,
  UpdateProjectInput,
  UpdateTaskInput
} from '../types/ipc';
import { getTodayStr } from './progressEngine';

export type PlannerAiAction =
  | {
      type: 'create_project';
      tempId?: string;
      name: string;
      description?: string;
      startDate: string;
      endDate: string;
      targetDailyHours?: number;
      metricMode?: ProjectMetricMode;
      planCurveMode?: PlanCurveMode;
    }
  | {
      type: 'update_project';
      projectId?: string;
      projectName?: string;
      name?: string;
      description?: string;
      startDate?: string;
      endDate?: string;
      targetDailyHours?: number;
      metricMode?: ProjectMetricMode;
      planCurveMode?: PlanCurveMode;
    }
  | {
      type: 'delete_project';
      projectId?: string;
      projectName?: string;
    }
  | {
      type: 'create_milestone';
      tempId?: string;
      projectId?: string;
      projectName?: string;
      title: string;
      dueDate: string;
      sortOrder?: number;
    }
  | {
      type: 'update_milestone';
      milestoneId?: string;
      milestoneTitle?: string;
      projectId?: string;
      projectName?: string;
      title?: string;
      dueDate?: string;
      sortOrder?: number;
    }
  | {
      type: 'delete_milestone';
      milestoneId?: string;
      milestoneTitle?: string;
      projectId?: string;
      projectName?: string;
    }
  | {
      type: 'create_task';
      projectId?: string;
      projectName?: string;
      milestoneId?: string | null;
      milestoneTitle?: string | null;
      title: string;
      status?: TaskStatus;
      priority?: TaskPriority;
      startDate: string;
      dueDate: string;
      estimatedHours?: number;
      estimatedPages?: number;
      weight?: number;
      progress?: number;
      linkedFile?: string | null;
      linkedNote?: string | null;
      reviewRule?: string;
    }
  | {
      type: 'update_task';
      taskId?: string;
      taskTitle?: string;
      projectId?: string;
      projectName?: string;
      milestoneId?: string | null;
      milestoneTitle?: string | null;
      title?: string;
      status?: TaskStatus;
      priority?: TaskPriority;
      startDate?: string;
      dueDate?: string;
      estimatedHours?: number;
      actualHours?: number;
      estimatedPages?: number;
      completedPages?: number;
      weight?: number;
      progress?: number;
      linkedFile?: string | null;
      linkedNote?: string | null;
      reviewRule?: string;
    }
  | {
      type: 'delete_task';
      taskId?: string;
      taskTitle?: string;
      projectId?: string;
      projectName?: string;
    }
  | {
      type: 'reschedule_overdue';
      projectId?: string;
      projectName?: string;
    }
  | {
      type: 'rebalance_by_velocity';
      projectId?: string;
      projectName?: string;
    };

export interface PlannerActionProposal {
  summary: string;
  actions: PlannerAiAction[];
}

export interface ExtractedPlannerProposal {
  displayMarkdown: string;
  proposal: PlannerActionProposal | null;
  isIncompleteBlock: boolean;
  parseError?: string;
}

export interface PlannerActionItemResult {
  index: number;
  ok: boolean;
  summary: string;
  error?: string;
}

export interface PlannerActionExecutionResult {
  ok: boolean;
  succeeded: number;
  failed: number;
  results: PlannerActionItemResult[];
  touchedProjectId: string | null;
}

export interface AiPlannerActionState {
  status: 'idle' | 'running' | 'applied' | 'partial' | 'error';
  results: Record<number, PlannerActionItemResult>;
  touchedProjectId?: string | null;
  summary?: string;
}

export interface PlannerActionExecutorDeps {
  getSnapshot: () => PlannerSnapshot;
  activeProjectId: string | null;
  createProject: (input: CreateProjectInput) => Promise<StudyProject>;
  updateProject: (input: UpdateProjectInput) => Promise<StudyProject>;
  deleteProject: (id: string) => Promise<void>;
  createMilestone: (input: CreateMilestoneInput) => Promise<StudyMilestone>;
  updateMilestone: (input: UpdateMilestoneInput) => Promise<StudyMilestone>;
  deleteMilestone: (id: string) => Promise<void>;
  createTask: (input: CreateTaskInput) => Promise<StudyTask>;
  updateTask: (input: UpdateTaskInput) => Promise<StudyTask>;
  deleteTask: (id: string) => Promise<void>;
  rescheduleOverdue: (projectId: string) => Promise<void>;
  rebalanceByVelocity: (projectId: string) => Promise<void>;
}

const VALID_STATUSES = new Set<TaskStatus>(['todo', 'in_progress', 'review', 'done']);
const VALID_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high']);
const VALID_METRIC_MODES = new Set<ProjectMetricMode>(['hours', 'pages', 'weight']);
const VALID_CURVE_MODES = new Set<PlanCurveMode>(['linear', 'step']);

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: '待办',
  in_progress: '进行中',
  review: '复盘中',
  done: '已完成'
};

const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: '低',
  medium: '中',
  high: '高'
};

function addDaysIso(dateStr: string, offsetDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  const base = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date();
  base.setUTCDate(base.getUTCDate() + offsetDays);
  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, '0');
  const d = String(base.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeDate(val: unknown, fallback: string): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  }
  return fallback;
}

function optionalDate(val: unknown): string | undefined {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  }
  return undefined;
}

function optStr(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed ? trimmed : undefined;
}

function optNullableStr(val: unknown): string | null | undefined {
  if (val === null) return null;
  return optStr(val);
}

function clampNum(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== 'number' || Number.isNaN(val)) return undefined;
  return Math.min(max, Math.max(min, val));
}

function normalizeAction(raw: unknown, today: string): PlannerAiAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const type = typeof r.type === 'string' ? r.type.trim() : '';

  switch (type) {
    case 'create_project': {
      const name = optStr(r.name);
      if (!name) return null;
      const startDate = normalizeDate(r.startDate, today);
      const rawEnd = normalizeDate(r.endDate, addDaysIso(startDate, 14));
      const endDate = rawEnd < startDate ? startDate : rawEnd;
      return {
        type: 'create_project',
        tempId: optStr(r.tempId),
        name,
        description: optStr(r.description),
        startDate,
        endDate,
        targetDailyHours: clampNum(r.targetDailyHours, 0.5, 16),
        metricMode: VALID_METRIC_MODES.has(r.metricMode as ProjectMetricMode)
          ? (r.metricMode as ProjectMetricMode)
          : undefined,
        planCurveMode: VALID_CURVE_MODES.has(r.planCurveMode as PlanCurveMode)
          ? (r.planCurveMode as PlanCurveMode)
          : undefined
      };
    }

    case 'update_project':
      return {
        type: 'update_project',
        projectId: optStr(r.projectId),
        projectName: optStr(r.projectName),
        name: optStr(r.name),
        description: optStr(r.description),
        startDate: optionalDate(r.startDate),
        endDate: optionalDate(r.endDate),
        targetDailyHours: clampNum(r.targetDailyHours, 0.5, 16),
        metricMode: VALID_METRIC_MODES.has(r.metricMode as ProjectMetricMode)
          ? (r.metricMode as ProjectMetricMode)
          : undefined,
        planCurveMode: VALID_CURVE_MODES.has(r.planCurveMode as PlanCurveMode)
          ? (r.planCurveMode as PlanCurveMode)
          : undefined
      };

    case 'delete_project': {
      const projectId = optStr(r.projectId);
      const projectName = optStr(r.projectName);
      if (!projectId && !projectName) return null;
      return { type: 'delete_project', projectId, projectName };
    }

    case 'create_milestone': {
      const title = optStr(r.title);
      if (!title) return null;
      return {
        type: 'create_milestone',
        tempId: optStr(r.tempId),
        projectId: optStr(r.projectId),
        projectName: optStr(r.projectName),
        title,
        dueDate: normalizeDate(r.dueDate, addDaysIso(today, 7)),
        sortOrder: clampNum(r.sortOrder, 0, 10000)
      };
    }

    case 'update_milestone': {
      const milestoneId = optStr(r.milestoneId);
      const milestoneTitle = optStr(r.milestoneTitle);
      if (!milestoneId && !milestoneTitle) return null;
      return {
        type: 'update_milestone',
        milestoneId,
        milestoneTitle,
        projectId: optStr(r.projectId),
        projectName: optStr(r.projectName),
        title: optStr(r.title),
        dueDate: optionalDate(r.dueDate),
        sortOrder: clampNum(r.sortOrder, 0, 10000)
      };
    }

    case 'delete_milestone': {
      const milestoneId = optStr(r.milestoneId);
      const milestoneTitle = optStr(r.milestoneTitle);
      if (!milestoneId && !milestoneTitle) return null;
      return {
        type: 'delete_milestone',
        milestoneId,
        milestoneTitle,
        projectId: optStr(r.projectId),
        projectName: optStr(r.projectName)
      };
    }

    case 'create_task': {
      const title = optStr(r.title);
      if (!title) return null;
      const startDate = normalizeDate(r.startDate, today);
      const rawDue = normalizeDate(r.dueDate, startDate);
      const dueDate = rawDue < startDate ? startDate : rawDue;
      const status = VALID_STATUSES.has(r.status as TaskStatus)
        ? (r.status as TaskStatus)
        : undefined;
      return {
        type: 'create_task',
        projectId: optStr(r.projectId),
        projectName: optStr(r.projectName),
        milestoneId: optNullableStr(r.milestoneId),
        milestoneTitle: optNullableStr(r.milestoneTitle),
        title,
        status,
        priority: VALID_PRIORITIES.has(r.priority as TaskPriority)
          ? (r.priority as TaskPriority)
          : undefined,
        startDate,
        dueDate,
        estimatedHours: clampNum(r.estimatedHours, 0.25, 500),
        estimatedPages: clampNum(r.estimatedPages, 0, 10000),
        weight: clampNum(r.weight, 1, 100),
        progress: clampNum(r.progress, 0, 100),
        linkedFile: optNullableStr(r.linkedFile),
        linkedNote: optNullableStr(r.linkedNote),
        reviewRule: optStr(r.reviewRule)
      };
    }

    case 'update_task': {
      const taskId = optStr(r.taskId);
      const taskTitle = optStr(r.taskTitle);
      if (!taskId && !taskTitle) return null;
      const status = VALID_STATUSES.has(r.status as TaskStatus)
        ? (r.status as TaskStatus)
        : undefined;
      let progress = clampNum(r.progress, 0, 100);
      if (status === 'done' && progress === undefined) {
        progress = 100;
      }
      return {
        type: 'update_task',
        taskId,
        taskTitle,
        projectId: optStr(r.projectId),
        projectName: optStr(r.projectName),
        milestoneId: optNullableStr(r.milestoneId),
        milestoneTitle: optNullableStr(r.milestoneTitle),
        title: optStr(r.title),
        status,
        priority: VALID_PRIORITIES.has(r.priority as TaskPriority)
          ? (r.priority as TaskPriority)
          : undefined,
        startDate: optionalDate(r.startDate),
        dueDate: optionalDate(r.dueDate),
        estimatedHours: clampNum(r.estimatedHours, 0.25, 500),
        actualHours: clampNum(r.actualHours, 0, 1000),
        estimatedPages: clampNum(r.estimatedPages, 0, 10000),
        completedPages: clampNum(r.completedPages, 0, 10000),
        weight: clampNum(r.weight, 1, 100),
        progress,
        linkedFile: optNullableStr(r.linkedFile),
        linkedNote: optNullableStr(r.linkedNote),
        reviewRule: optStr(r.reviewRule)
      };
    }

    case 'delete_task': {
      const taskId = optStr(r.taskId);
      const taskTitle = optStr(r.taskTitle);
      if (!taskId && !taskTitle) return null;
      return {
        type: 'delete_task',
        taskId,
        taskTitle,
        projectId: optStr(r.projectId),
        projectName: optStr(r.projectName)
      };
    }

    case 'reschedule_overdue':
      return {
        type: 'reschedule_overdue',
        projectId: optStr(r.projectId),
        projectName: optStr(r.projectName)
      };

    case 'rebalance_by_velocity':
      return {
        type: 'rebalance_by_velocity',
        projectId: optStr(r.projectId),
        projectName: optStr(r.projectName)
      };

    default:
      // Reject any out-of-scope or unknown action type (settings, files, etc.)
      return null;
  }
}

export function buildPlannerAiSystemInstruction(
  snapshot: PlannerSnapshot,
  activeProjectId: string | null,
  today = getTodayStr()
): string {
  const activeProj =
    snapshot.projects.find((p) => p.id === activeProjectId) ?? snapshot.projects[0] ?? null;

  const projectLines =
    snapshot.projects.length > 0
      ? snapshot.projects
          .map(
            (p) =>
              `- id="${p.id}" | name="${p.name}" | ${p.startDate}~${p.endDate} | daily=${p.targetDailyHours}h${
                activeProj?.id === p.id ? ' [当前激活项目]' : ''
              }`
          )
          .join('\n')
      : '（暂无学习项目）';

  const milestoneLines =
    snapshot.milestones.length > 0
      ? snapshot.milestones
          .slice(0, 30)
          .map(
            (m) =>
              `- id="${m.id}" | projectId="${m.projectId}" | title="${m.title}" | due=${m.dueDate}`
          )
          .join('\n')
      : '（暂无里程碑）';

  const prioritizedTasks = [...snapshot.tasks].sort((a, b) => {
    const aActive = a.projectId === activeProj?.id ? 0 : 1;
    const bActive = b.projectId === activeProj?.id ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    const aDone = a.status === 'done' ? 1 : 0;
    const bDone = b.status === 'done' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    return a.dueDate.localeCompare(b.dueDate);
  });

  const taskLines =
    prioritizedTasks.length > 0
      ? prioritizedTasks
          .slice(0, 40)
          .map(
            (t) =>
              `- id="${t.id}" | projectId="${t.projectId}" | milestoneId=${
                t.milestoneId ? `"${t.milestoneId}"` : 'null'
              } | title="${t.title}" | status=${t.status} | priority=${t.priority} | ${t.startDate}~${
                t.dueDate
              } | est=${t.estimatedHours}h | progress=${Math.round(t.progress)}%`
          )
          .join('\n')
      : '（暂无任务）';

  return `
[学习规划操作权限说明 — 仅限学习规划模块]
今天日期: ${today}
当前学习规划数据如下：
### 项目列表
${projectLines}

### 里程碑列表
${milestoneLines}

### 任务列表
${taskLines}

[操作卡片输出规范]
1. **权限边界**：你**只能**针对「学习规划」中的**项目（Project）、里程碑（Milestone）、任务（Task）与排期重排**提出修改方案。**禁止**提议或假装修改软件外观/快捷键/AI设置或本地文件系统。
2. **何时输出**：仅当用户明确要求你**创建、拆解、修改、标记完成、删除或重排**学习项目/里程碑/任务时，在文字回答的末尾附加一个严格合法的 JSON 代码块，语言标签必须为 \`planner-actions\`；如果是纯知识问答、概念讲解或不需要改规划的咨询，**不要**输出该代码块。
3. **格式要求**：用户点击卡片上的「一键执行」按钮后才会真正写入数据库，因此请先用简洁中文说明调整思路，再输出如下格式的代码块：
\`\`\`planner-actions
{
  "summary": "一句话概括本次规划调整",
  "actions": [
    { "type": "create_project", "tempId": "proj_1", "name": "项目名", "startDate": "${today}", "endDate": "${addDaysIso(today, 14)}", "targetDailyHours": 2 },
    { "type": "create_milestone", "tempId": "ms_1", "projectId": "proj_1", "title": "阶段一完成", "dueDate": "${addDaysIso(today, 7)}" },
    { "type": "create_task", "projectId": "proj_1", "milestoneId": "ms_1", "title": "任务标题", "priority": "high", "status": "todo", "startDate": "${today}", "dueDate": "${addDaysIso(today, 2)}", "estimatedHours": 2 }
  ]
}
\`\`\`
4. **可用 action.type 仅限**：
   - \`create_project\`（可用 \`tempId\` 供同一卡片后续 \`projectId\` 引用）
   - \`update_project\`（通过 \`projectId\` 或 \`projectName\` 定位）
   - \`delete_project\`（通过 \`projectId\` 或 \`projectName\` 定位）
   - \`create_milestone\`（可用 \`tempId\` 供后续 \`milestoneId\` 引用，需指定 \`projectId\` 或 \`projectName\`）
   - \`update_milestone\`（通过 \`milestoneId\` 或 \`milestoneTitle\` 定位）
   - \`delete_milestone\`（通过 \`milestoneId\` 或 \`milestoneTitle\` 定位）
   - \`create_task\`（通过 \`projectId\`/\`projectName\`、可选 \`milestoneId\`/\`milestoneTitle\` 关联；\`status\`: todo|in_progress|review|done；\`priority\`: low|medium|high）
   - \`update_task\`（通过 \`taskId\` 或 \`taskTitle\` 定位；支持修改 title/status/priority/startDate/dueDate/estimatedHours/actualHours/progress/milestoneId/milestoneTitle）
   - \`delete_task\`（通过 \`taskId\` 或 \`taskTitle\` 定位）
   - \`reschedule_overdue\`（自动顺延逾期任务；指定 \`projectId\` 或 \`projectName\`）
   - \`rebalance_by_velocity\`（按真实速率重算排期；指定 \`projectId\` 或 \`projectName\`）
5. 所有日期必须使用 \`YYYY-MM-DD\` 格式；若操作当前已存在项目/任务，请优先复用上面列出的准确 \`id\`。
`.trim();
}

const COMPLETE_FENCE_RE = /```planner-actions[ \t]*\r?\n([\s\S]*?)```/i;
const INCOMPLETE_FENCE_RE = /```planner-actions\b/i;

export function extractPlannerActionProposal(
  rawContent: string,
  today = getTodayStr()
): ExtractedPlannerProposal {
  if (!rawContent) {
    return { displayMarkdown: '', proposal: null, isIncompleteBlock: false };
  }

  const completeMatch = COMPLETE_FENCE_RE.exec(rawContent);
  if (!completeMatch) {
    const incompleteMatch = INCOMPLETE_FENCE_RE.exec(rawContent);
    if (incompleteMatch && incompleteMatch.index !== undefined) {
      return {
        displayMarkdown: rawContent.slice(0, incompleteMatch.index).trimEnd(),
        proposal: null,
        isIncompleteBlock: true
      };
    }
    return {
      displayMarkdown: rawContent,
      proposal: null,
      isIncompleteBlock: false
    };
  }

  const before = rawContent.slice(0, completeMatch.index);
  const after = rawContent.slice(completeMatch.index + completeMatch[0].length);
  const displayMarkdown = [before.trimEnd(), after.trimStart()]
    .filter((seg) => seg.length > 0)
    .join('\n\n')
    .trim();

  const jsonBody = completeMatch[1]
    .trim()
    .replace(/,\s*([}\]])/g, '$1');

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonBody);
  } catch (err) {
    return {
      displayMarkdown,
      proposal: null,
      isIncompleteBlock: false,
      parseError: err instanceof Error ? err.message : 'JSON 解析失败'
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      displayMarkdown,
      proposal: null,
      isIncompleteBlock: false,
      parseError: '操作卡片格式无效'
    };
  }

  const obj = parsed as Record<string, unknown>;
  const rawActions = Array.isArray(obj.actions) ? obj.actions : [];
  const actions = rawActions
    .map((item) => normalizeAction(item, today))
    .filter((item): item is PlannerAiAction => item !== null);

  if (actions.length === 0) {
    return {
      displayMarkdown,
      proposal: null,
      isIncompleteBlock: false,
      parseError: rawActions.length > 0 ? '未包含有效的学习规划操作项' : undefined
    };
  }

  const summary = optStr(obj.summary) ?? `共包含 ${actions.length} 项学习规划变更`;
  return {
    displayMarkdown,
    proposal: { summary, actions },
    isIncompleteBlock: false
  };
}

export function describePlannerAction(
  action: PlannerAiAction,
  snapshot: PlannerSnapshot
): {
  badge: string;
  tone: 'create' | 'update' | 'delete' | 'schedule';
  title: string;
  detail: string;
} {
  const findProjName = (id?: string, name?: string) =>
    name ||
    (id ? snapshot.projects.find((p) => p.id === id)?.name : undefined) ||
    '当前项目';
  const findMsName = (id?: string, title?: string) =>
    title ||
    (id ? snapshot.milestones.find((m) => m.id === id)?.title : undefined) ||
    '目标里程碑';
  const findTaskName = (id?: string, title?: string) =>
    title ||
    (id ? snapshot.tasks.find((t) => t.id === id)?.title : undefined) ||
    '目标任务';

  switch (action.type) {
    case 'create_project':
      return {
        badge: '新建项目',
        tone: 'create',
        title: action.name,
        detail: `${action.startDate} ~ ${action.endDate}${
          action.targetDailyHours ? ` · 日均 ${action.targetDailyHours}h` : ''
        }`
      };
    case 'update_project': {
      const parts: string[] = [];
      if (action.name) parts.push(`改名为 ${action.name}`);
      if (action.startDate || action.endDate) {
        parts.push(`周期 ${action.startDate ?? '...'} ~ ${action.endDate ?? '...'}`);
      }
      if (action.targetDailyHours !== undefined) parts.push(`日均 ${action.targetDailyHours}h`);
      return {
        badge: '更新项目',
        tone: 'update',
        title: findProjName(action.projectId, action.projectName),
        detail: parts.join(' · ') || '更新项目属性'
      };
    }
    case 'delete_project':
      return {
        badge: '删除项目',
        tone: 'delete',
        title: findProjName(action.projectId, action.projectName),
        detail: '将同时删除该项目下的里程碑与任务'
      };
    case 'create_milestone':
      return {
        badge: '新建里程碑',
        tone: 'create',
        title: action.title,
        detail: `截止 ${action.dueDate}${action.projectName ? ` · ${action.projectName}` : ''}`
      };
    case 'update_milestone': {
      const parts: string[] = [];
      if (action.title) parts.push(`新标题: ${action.title}`);
      if (action.dueDate) parts.push(`截止 ${action.dueDate}`);
      return {
        badge: '更新里程碑',
        tone: 'update',
        title: findMsName(action.milestoneId, action.milestoneTitle),
        detail: parts.join(' · ') || '更新里程碑设置'
      };
    }
    case 'delete_milestone':
      return {
        badge: '删除里程碑',
        tone: 'delete',
        title: findMsName(action.milestoneId, action.milestoneTitle),
        detail: '移除该里程碑节点'
      };
    case 'create_task': {
      const parts = [`${action.startDate} ~ ${action.dueDate}`];
      if (action.estimatedHours !== undefined) parts.push(`${action.estimatedHours}h`);
      if (action.priority) parts.push(`${PRIORITY_LABELS[action.priority]}优先级`);
      if (action.milestoneTitle) parts.push(`里程碑: ${action.milestoneTitle}`);
      return {
        badge: '新建任务',
        tone: 'create',
        title: action.title,
        detail: parts.join(' · ')
      };
    }
    case 'update_task': {
      const parts: string[] = [];
      if (action.title) parts.push(`改为: ${action.title}`);
      if (action.status) parts.push(`状态→${STATUS_LABELS[action.status]}`);
      if (action.priority) parts.push(`优先级→${PRIORITY_LABELS[action.priority]}`);
      if (action.progress !== undefined) parts.push(`进度 ${Math.round(action.progress)}%`);
      if (action.dueDate) parts.push(`截止 ${action.dueDate}`);
      if (action.estimatedHours !== undefined) parts.push(`预估 ${action.estimatedHours}h`);
      return {
        badge: '更新任务',
        tone: 'update',
        title: findTaskName(action.taskId, action.taskTitle),
        detail: parts.join(' · ') || '更新任务设置'
      };
    }
    case 'delete_task':
      return {
        badge: '删除任务',
        tone: 'delete',
        title: findTaskName(action.taskId, action.taskTitle),
        detail: '永久删除该学习任务'
      };
    case 'reschedule_overdue':
      return {
        badge: '逾期顺延',
        tone: 'schedule',
        title: findProjName(action.projectId, action.projectName),
        detail: '将该项目下所有逾期未完成任务顺延重排至今日起'
      };
    case 'rebalance_by_velocity':
      return {
        badge: '速率重排',
        tone: 'schedule',
        title: findProjName(action.projectId, action.projectName),
        detail: '按当前真实学时速率重算该项目待办任务排期'
      };
  }
}

export async function executePlannerActionProposal(
  proposal: PlannerActionProposal,
  deps: PlannerActionExecutorDeps,
  selectedIndices?: number[]
): Promise<PlannerActionExecutionResult> {
  const snapshot = deps.getSnapshot();
  const indices = selectedIndices
    ? selectedIndices.filter((i) => i >= 0 && i < proposal.actions.length)
    : proposal.actions.map((_, i) => i);

  const projectTempMap = new Map<string, string>();
  const projectIds = new Set<string>(snapshot.projects.map((p) => p.id));
  const projectNameMap = new Map<string, string>();
  for (const p of snapshot.projects) {
    projectNameMap.set(p.name.trim().toLowerCase(), p.id);
  }

  const milestoneTempMap = new Map<string, string>();
  const milestoneIds = new Set<string>(snapshot.milestones.map((m) => m.id));
  const milestoneByProjAndTitle = new Map<string, string>();
  const milestoneByTitle = new Map<string, string>();
  for (const m of snapshot.milestones) {
    const key = m.title.trim().toLowerCase();
    milestoneByProjAndTitle.set(`${m.projectId}::${key}`, m.id);
    milestoneByTitle.set(key, m.id);
  }

  const taskIds = new Set<string>(snapshot.tasks.map((t) => t.id));
  const taskByProjAndTitle = new Map<string, string>();
  const taskByTitle = new Map<string, string>();
  for (const t of snapshot.tasks) {
    const key = t.title.trim().toLowerCase();
    taskByProjAndTitle.set(`${t.projectId}::${key}`, t.id);
    taskByTitle.set(key, t.id);
  }

  let fallbackProjectId: string | null = deps.activeProjectId ?? snapshot.projects[0]?.id ?? null;
  let touchedProjectId: string | null = null;

  const resolveProjectId = (projectId?: string, projectName?: string): string | null => {
    if (projectId) {
      if (projectTempMap.has(projectId)) return projectTempMap.get(projectId)!;
      if (projectIds.has(projectId)) return projectId;
    }
    if (projectName) {
      const hit = projectNameMap.get(projectName.trim().toLowerCase());
      if (hit) return hit;
    }
    return fallbackProjectId;
  };

  const resolveMilestoneId = (
    milestoneId: string | null | undefined,
    milestoneTitle: string | null | undefined,
    resolvedProjId: string | null
  ): string | null | undefined => {
    if (milestoneId === null || milestoneTitle === null) return null;
    if (milestoneId) {
      if (milestoneTempMap.has(milestoneId)) return milestoneTempMap.get(milestoneId)!;
      if (milestoneIds.has(milestoneId)) return milestoneId;
    }
    if (milestoneTitle) {
      const key = milestoneTitle.trim().toLowerCase();
      if (resolvedProjId && milestoneByProjAndTitle.has(`${resolvedProjId}::${key}`)) {
        return milestoneByProjAndTitle.get(`${resolvedProjId}::${key}`)!;
      }
      if (milestoneByTitle.has(key)) return milestoneByTitle.get(key)!;
    }
    return undefined;
  };

  const resolveTaskId = (
    taskId: string | undefined,
    taskTitle: string | undefined,
    resolvedProjId: string | null
  ): string | null => {
    if (taskId && taskIds.has(taskId)) return taskId;
    if (taskTitle) {
      const key = taskTitle.trim().toLowerCase();
      if (resolvedProjId && taskByProjAndTitle.has(`${resolvedProjId}::${key}`)) {
        return taskByProjAndTitle.get(`${resolvedProjId}::${key}`)!;
      }
      if (taskByTitle.has(key)) return taskByTitle.get(key)!;
    }
    return null;
  };

  const results: PlannerActionItemResult[] = [];
  let succeeded = 0;
  let failed = 0;

  for (const index of indices) {
    const action = proposal.actions[index];
    if (!action) continue;

    try {
      switch (action.type) {
        case 'create_project': {
          const created = await deps.createProject({
            name: action.name,
            description: action.description,
            startDate: action.startDate,
            endDate: action.endDate,
            targetDailyHours: action.targetDailyHours,
            metricMode: action.metricMode,
            planCurveMode: action.planCurveMode
          });
          projectIds.add(created.id);
          projectNameMap.set(created.name.trim().toLowerCase(), created.id);
          if (action.tempId) projectTempMap.set(action.tempId, created.id);
          fallbackProjectId = created.id;
          touchedProjectId = created.id;
          results.push({ index, ok: true, summary: `已新建项目「${created.name}」` });
          succeeded += 1;
          break;
        }

        case 'update_project': {
          const targetProjId = resolveProjectId(action.projectId, action.projectName);
          if (!targetProjId) throw new Error('未找到要更新的学习项目');
          const updated = await deps.updateProject({
            id: targetProjId,
            name: action.name,
            description: action.description,
            startDate: action.startDate,
            endDate: action.endDate,
            targetDailyHours: action.targetDailyHours,
            metricMode: action.metricMode,
            planCurveMode: action.planCurveMode
          });
          projectNameMap.set(updated.name.trim().toLowerCase(), updated.id);
          touchedProjectId = updated.id;
          results.push({ index, ok: true, summary: `已更新项目「${updated.name}」` });
          succeeded += 1;
          break;
        }

        case 'delete_project': {
          const targetProjId = resolveProjectId(action.projectId, action.projectName);
          if (!targetProjId) throw new Error('未找到要删除的学习项目');
          await deps.deleteProject(targetProjId);
          projectIds.delete(targetProjId);
          if (fallbackProjectId === targetProjId) fallbackProjectId = null;
          if (touchedProjectId === targetProjId) touchedProjectId = null;
          results.push({ index, ok: true, summary: '已删除学习项目' });
          succeeded += 1;
          break;
        }

        case 'create_milestone': {
          const targetProjId = resolveProjectId(action.projectId, action.projectName);
          if (!targetProjId) throw new Error('未找到里程碑所属的学习项目');
          const created = await deps.createMilestone({
            projectId: targetProjId,
            title: action.title,
            dueDate: action.dueDate,
            sortOrder: action.sortOrder
          });
          milestoneIds.add(created.id);
          const key = created.title.trim().toLowerCase();
          milestoneByProjAndTitle.set(`${created.projectId}::${key}`, created.id);
          milestoneByTitle.set(key, created.id);
          if (action.tempId) milestoneTempMap.set(action.tempId, created.id);
          touchedProjectId = created.projectId;
          results.push({ index, ok: true, summary: `已新建里程碑「${created.title}」` });
          succeeded += 1;
          break;
        }

        case 'update_milestone': {
          const targetProjId = resolveProjectId(action.projectId, action.projectName);
          const targetMsId = resolveMilestoneId(
            action.milestoneId,
            action.milestoneTitle,
            targetProjId
          );
          if (!targetMsId) throw new Error('未找到要更新的里程碑');
          const updated = await deps.updateMilestone({
            id: targetMsId,
            title: action.title,
            dueDate: action.dueDate,
            sortOrder: action.sortOrder
          });
          const key = updated.title.trim().toLowerCase();
          milestoneByProjAndTitle.set(`${updated.projectId}::${key}`, updated.id);
          milestoneByTitle.set(key, updated.id);
          touchedProjectId = updated.projectId;
          results.push({ index, ok: true, summary: `已更新里程碑「${updated.title}」` });
          succeeded += 1;
          break;
        }

        case 'delete_milestone': {
          const targetProjId = resolveProjectId(action.projectId, action.projectName);
          const targetMsId = resolveMilestoneId(
            action.milestoneId,
            action.milestoneTitle,
            targetProjId
          );
          if (!targetMsId) throw new Error('未找到要删除的里程碑');
          await deps.deleteMilestone(targetMsId);
          milestoneIds.delete(targetMsId);
          results.push({ index, ok: true, summary: '已删除里程碑' });
          succeeded += 1;
          break;
        }

        case 'create_task': {
          const targetProjId = resolveProjectId(action.projectId, action.projectName);
          if (!targetProjId) throw new Error('未找到任务所属的学习项目，请先创建或选择项目');
          const resolvedMsId = resolveMilestoneId(
            action.milestoneId,
            action.milestoneTitle,
            targetProjId
          );
          const created = await deps.createTask({
            projectId: targetProjId,
            milestoneId: resolvedMsId ?? null,
            title: action.title,
            status: action.status,
            priority: action.priority,
            startDate: action.startDate,
            dueDate: action.dueDate,
            estimatedHours: action.estimatedHours,
            estimatedPages: action.estimatedPages,
            weight: action.weight,
            progress: action.progress,
            linkedFile: action.linkedFile,
            linkedNote: action.linkedNote,
            reviewRule: action.reviewRule
          });
          taskIds.add(created.id);
          const key = created.title.trim().toLowerCase();
          taskByProjAndTitle.set(`${created.projectId}::${key}`, created.id);
          taskByTitle.set(key, created.id);
          touchedProjectId = created.projectId;
          results.push({ index, ok: true, summary: `已新建任务「${created.title}」` });
          succeeded += 1;
          break;
        }

        case 'update_task': {
          const targetProjId = resolveProjectId(action.projectId, action.projectName);
          const targetTaskId = resolveTaskId(action.taskId, action.taskTitle, targetProjId);
          if (!targetTaskId) {
            throw new Error(`未找到任务「${action.taskTitle || action.taskId || ''}」`);
          }
          const resolvedMsId =
            action.milestoneId !== undefined || action.milestoneTitle !== undefined
              ? resolveMilestoneId(action.milestoneId, action.milestoneTitle, targetProjId)
              : undefined;
          const updated = await deps.updateTask({
            id: targetTaskId,
            milestoneId: resolvedMsId,
            title: action.title,
            status: action.status,
            priority: action.priority,
            startDate: action.startDate,
            dueDate: action.dueDate,
            estimatedHours: action.estimatedHours,
            actualHours: action.actualHours,
            estimatedPages: action.estimatedPages,
            completedPages: action.completedPages,
            weight: action.weight,
            progress: action.progress,
            linkedFile: action.linkedFile,
            linkedNote: action.linkedNote,
            reviewRule: action.reviewRule
          });
          const key = updated.title.trim().toLowerCase();
          taskByProjAndTitle.set(`${updated.projectId}::${key}`, updated.id);
          taskByTitle.set(key, updated.id);
          touchedProjectId = updated.projectId;
          results.push({ index, ok: true, summary: `已更新任务「${updated.title}」` });
          succeeded += 1;
          break;
        }

        case 'delete_task': {
          const targetProjId = resolveProjectId(action.projectId, action.projectName);
          const targetTaskId = resolveTaskId(action.taskId, action.taskTitle, targetProjId);
          if (!targetTaskId) {
            throw new Error(`未找到要删除的任务「${action.taskTitle || action.taskId || ''}」`);
          }
          await deps.deleteTask(targetTaskId);
          taskIds.delete(targetTaskId);
          results.push({
            index,
            ok: true,
            summary: `已删除任务「${action.taskTitle || targetTaskId}」`
          });
          succeeded += 1;
          break;
        }

        case 'reschedule_overdue': {
          const targetProjId = resolveProjectId(action.projectId, action.projectName);
          if (!targetProjId) throw new Error('未找到要顺延排期的学习项目');
          await deps.rescheduleOverdue(targetProjId);
          touchedProjectId = targetProjId;
          results.push({ index, ok: true, summary: '已执行逾期任务顺延重排' });
          succeeded += 1;
          break;
        }

        case 'rebalance_by_velocity': {
          const targetProjId = resolveProjectId(action.projectId, action.projectName);
          if (!targetProjId) throw new Error('未找到要速率重排的学习项目');
          await deps.rebalanceByVelocity(targetProjId);
          touchedProjectId = targetProjId;
          results.push({ index, ok: true, summary: '已按当前学习速率重算排期' });
          succeeded += 1;
          break;
        }
      }
    } catch (err) {
      failed += 1;
      results.push({
        index,
        ok: false,
        summary: '执行失败',
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  return {
    ok: failed === 0,
    succeeded,
    failed,
    results,
    touchedProjectId
  };
}
