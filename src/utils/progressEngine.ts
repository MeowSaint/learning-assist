import type {
  PlanCurveMode,
  ProjectMetricMode,
  StudyMilestone,
  StudyProject,
  StudySession,
  StudyTask,
  TaskDatePatch
} from '../types/ipc';

export type ProgressHealthGrade = 'ahead' | 'normal' | 'behind' | 'danger';
export type DiagnosisLevel = 'aggressive' | 'healthy' | 'conservative';

export interface ProgressSeriesPoint {
  date: string;
  label: string;
  planPct: number;
  actualPct: number | null;
  remainingPlanPct: number;
  remainingActualPct: number | null;
}

export interface ProjectProgressReport {
  metricMode: ProjectMetricMode;
  planCurveMode: PlanCurveMode;
  totalTasks: number;
  doneTasks: number;
  inProgressTasks: number;
  overdueTasks: number;
  overdueMilestones: number;
  totalEstimatedHours: number;
  totalActualHours: number;
  remainingEstimatedHours: number;
  planPct: number;
  actualPct: number;
  deltaPct: number;
  deltaDays: number;
  deltaHours: number;
  grade: ProgressHealthGrade;
  gradeLabel: string;
  estimationRatio: number;
  recentDailyHours: number;
  requiredDailyHours: number;
  etaDate: string;
  diagnosisLevel: DiagnosisLevel;
  diagnosisTitle: string;
  diagnosisSummary: string;
  series: ProgressSeriesPoint[];
}

export function getTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateUtc(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return Date.now();
  return Date.UTC(y, m - 1, d);
}

export function addDays(dateStr: string, delta: number): string {
  const ms = parseDateUtc(dateStr) + delta * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function daysBetween(startStr: string, endStr: string): number {
  return Math.round((parseDateUtc(endStr) - parseDateUtc(startStr)) / 86400000);
}

export function getTaskWeight(task: StudyTask, mode: ProjectMetricMode): number {
  if (mode === 'pages') {
    return task.estimatedPages > 0 ? task.estimatedPages : Math.max(1, task.weight);
  }
  if (mode === 'weight') {
    return Math.max(0.1, task.weight);
  }
  return Math.max(0.1, task.estimatedHours);
}

export function getTaskCompletion(task: StudyTask, mode: ProjectMetricMode): number {
  if (task.status === 'done') return 1;
  if (mode === 'pages' && task.estimatedPages > 0) {
    const pageRatio = Math.min(1, Math.max(0, task.completedPages / task.estimatedPages));
    return Math.max(pageRatio, Math.min(1, Math.max(0, task.progress / 100)));
  }
  return Math.min(1, Math.max(0, task.progress / 100));
}

export function getPlannedRatioAtDate(
  task: StudyTask,
  dateStr: string,
  curveMode: PlanCurveMode
): number {
  if (dateStr < task.startDate) return 0;
  if (dateStr >= task.dueDate) return 1;
  if (curveMode === 'step') return 0;
  const span = Math.max(1, daysBetween(task.startDate, task.dueDate) + 1);
  const elapsed = Math.max(1, daysBetween(task.startDate, dateStr) + 1);
  return Math.min(1, elapsed / span);
}

function getHistoricalActualRatioAtDate(
  task: StudyTask,
  dateStr: string,
  todayStr: string,
  mode: ProjectMetricMode
): number {
  const cur = getTaskCompletion(task, mode);
  if (dateStr >= todayStr) return cur;
  if (task.status === 'done' && task.completedAt) {
    if (dateStr >= task.completedAt) return 1;
    if (dateStr < task.startDate) return 0;
    const span = Math.max(1, daysBetween(task.startDate, task.completedAt) + 1);
    const elapsed = Math.max(1, daysBetween(task.startDate, dateStr) + 1);
    return Math.min(1, elapsed / span);
  }
  if (cur <= 0 || dateStr < task.startDate) return 0;
  const spanToToday = Math.max(1, daysBetween(task.startDate, todayStr) + 1);
  const elapsed = Math.max(1, daysBetween(task.startDate, dateStr) + 1);
  return Math.min(cur, cur * (elapsed / spanToToday));
}

export function calculateProjectProgress(
  project: StudyProject,
  milestones: StudyMilestone[],
  tasks: StudyTask[],
  sessions: StudySession[],
  todayStr = getTodayStr()
): ProjectProgressReport {
  const projTasks = tasks.filter((t) => t.projectId === project.id);
  const projMilestones = milestones.filter((m) => m.projectId === project.id);
  const projSessions = sessions.filter((s) => s.projectId === project.id);

  let totalWeight = 0;
  let plannedWeight = 0;
  let actualWeight = 0;
  let totalEstimatedHours = 0;
  let totalActualHours = 0;
  let remainingEstimatedHours = 0;

  let doneTasks = 0;
  let inProgressTasks = 0;
  let overdueTasks = 0;

  let ratioActualSum = 0;
  let ratioEstSum = 0;

  for (const t of projTasks) {
    const w = getTaskWeight(t, project.metricMode);
    const pRatio = getPlannedRatioAtDate(t, todayStr, project.planCurveMode);
    const cRatio = getTaskCompletion(t, project.metricMode);

    totalWeight += w;
    plannedWeight += w * pRatio;
    actualWeight += w * cRatio;

    totalEstimatedHours += t.estimatedHours;
    totalActualHours += t.actualHours;
    remainingEstimatedHours += t.estimatedHours * (1 - cRatio);

    if (t.status === 'done') doneTasks++;
    else if (t.status === 'in_progress' || t.status === 'review') inProgressTasks++;

    if (t.status !== 'done' && t.dueDate < todayStr) overdueTasks++;

    if (t.actualHours > 0 && cRatio >= 0.25) {
      ratioActualSum += t.actualHours;
      ratioEstSum += t.estimatedHours * cRatio;
    }
  }

  let overdueMilestones = 0;
  for (const ms of projMilestones) {
    if (ms.dueDate >= todayStr) continue;
    const msTasks = projTasks.filter((t) => t.milestoneId === ms.id);
    if (msTasks.some((t) => t.status !== 'done')) {
      overdueMilestones++;
    }
  }

  const planRate = totalWeight > 0 ? plannedWeight / totalWeight : 0;
  const actualRate = totalWeight > 0 ? actualWeight / totalWeight : 0;
  const planPct = Math.round(planRate * 100);
  const actualPct = Math.round(actualRate * 100);
  const deltaPct = actualPct - planPct;

  const deltaHours = Number(((actualRate - planRate) * totalEstimatedHours).toFixed(1));
  const deltaDays = Number((deltaHours / Math.max(0.25, project.targetDailyHours)).toFixed(1));

  let grade: ProgressHealthGrade;
  let gradeLabel: string;
  if (deltaPct <= -15 || overdueMilestones > 0) {
    grade = 'danger';
    gradeLabel =
      overdueMilestones > 0 && deltaPct > -15
        ? `里程碑逾期 (${overdueMilestones})`
        : `严重落后 ${deltaDays} 天`;
  } else if (deltaPct <= -5) {
    grade = 'behind';
    gradeLabel = `轻度落后 ${deltaDays} 天`;
  } else if (deltaPct >= 5) {
    grade = 'ahead';
    gradeLabel = `超前 +${Math.abs(deltaDays)} 天`;
  } else {
    grade = 'normal';
    gradeLabel = `进度正常 (${deltaPct >= 0 ? '+' : ''}${deltaPct}%)`;
  }

  const estimationRatio =
    ratioEstSum > 0 ? Number((ratioActualSum / ratioEstSum).toFixed(2)) : 1.0;

  // Recent 7-day average daily effective hours
  const sevenDaysAgo = addDays(todayStr, -6);
  const recentMinutes = projSessions
    .filter((s) => s.startedAt.slice(0, 10) >= sevenDaysAgo)
    .reduce((sum, s) => sum + s.durationMinutes, 0);

  let recentDailyHours = Number((recentMinutes / 60 / 7).toFixed(2));
  if (recentDailyHours === 0 && totalActualHours > 0) {
    const elapsedDays = Math.max(1, Math.min(14, daysBetween(project.startDate, todayStr) + 1));
    recentDailyHours = Number((totalActualHours / elapsedDays).toFixed(2));
  }

  const adjustedRemaining = remainingEstimatedHours * Math.max(0.6, estimationRatio);
  const daysLeftToEnd = Math.max(1, daysBetween(todayStr, project.endDate) + 1);
  const requiredDailyHours = Number((adjustedRemaining / daysLeftToEnd).toFixed(2));

  const effectiveVelocity = recentDailyHours > 0 ? recentDailyHours : project.targetDailyHours;
  const daysNeededForEta =
    adjustedRemaining <= 0.05 ? 0 : Math.ceil(adjustedRemaining / Math.max(0.25, effectiveVelocity));
  const etaDate = addDays(todayStr, daysNeededForEta);

  let diagnosisLevel: DiagnosisLevel;
  let diagnosisTitle: string;
  let diagnosisSummary: string;

  if (projTasks.length > 0 && remainingEstimatedHours <= 0.05) {
    diagnosisLevel = 'conservative';
    diagnosisTitle = '项目已全部达标完成';
    diagnosisSummary = `所有任务已收官，累计投入 ${totalActualHours.toFixed(1)}h（估算偏差比 ${estimationRatio}x）。`;
  } else if (
    etaDate > project.endDate ||
    requiredDailyHours > project.targetDailyHours * 1.35 ||
    grade === 'danger'
  ) {
    diagnosisLevel = 'aggressive';
    diagnosisTitle = '规划偏激进 · 存在逾期风险';
    diagnosisSummary = `按近7日均 ${recentDailyHours.toFixed(1)}h/天 与 ${estimationRatio}x 估算系数，预计 ${etaDate} 完工（晚于目标 ${project.endDate}）。建议顺延逾期任务或将每日投入提升至 ${requiredDailyHours.toFixed(1)}h。`;
  } else if (deltaPct >= 5 && etaDate <= project.endDate) {
    diagnosisLevel = 'conservative';
    diagnosisTitle = '规划偏保守 · 仍有余量';
    diagnosisSummary = `当前进度领先计划 ${deltaPct}%，预计 ${etaDate} 即可提前收官，可适当插入拓展习题或提前下一阶段。`;
  } else {
    diagnosisLevel = 'healthy';
    diagnosisTitle = '规划合理 · 节奏稳健';
    diagnosisSummary = `实际投入与预估偏差比 ${estimationRatio}x，每日仅需 ${requiredDailyHours.toFixed(1)}h 即可按期（${project.endDate}）达成目标。`;
  }

  // Build burnup/burndown series
  const allStarts = [project.startDate, ...projTasks.map((t) => t.startDate)].sort();
  const allEnds = [project.endDate, ...projTasks.map((t) => t.dueDate)].sort();
  const chartStart = allStarts[0] ?? todayStr;
  const chartEnd = allEnds[allEnds.length - 1] ?? todayStr;
  const totalSpanDays = Math.max(1, daysBetween(chartStart, chartEnd));
  const step = Math.max(1, Math.ceil(totalSpanDays / 20));

  const sampleDates = new Set<string>();
  for (let d = 0; d <= totalSpanDays; d += step) {
    sampleDates.add(addDays(chartStart, d));
  }
  sampleDates.add(chartEnd);
  if (todayStr >= chartStart && todayStr <= chartEnd) {
    sampleDates.add(todayStr);
  }

  const sortedDates = Array.from(sampleDates).sort();
  const series: ProgressSeriesPoint[] = sortedDates.map((d) => {
    let pW = 0;
    let aW = 0;
    for (const t of projTasks) {
      const w = getTaskWeight(t, project.metricMode);
      pW += w * getPlannedRatioAtDate(t, d, project.planCurveMode);
      if (d <= todayStr) {
        aW += w * getHistoricalActualRatioAtDate(t, d, todayStr, project.metricMode);
      }
    }
    const pPct = totalWeight > 0 ? Math.round((pW / totalWeight) * 100) : 0;
    const aPct =
      d <= todayStr ? (totalWeight > 0 ? Math.round((aW / totalWeight) * 100) : 0) : null;
    return {
      date: d,
      label: d.slice(5),
      planPct: pPct,
      actualPct: aPct,
      remainingPlanPct: 100 - pPct,
      remainingActualPct: aPct === null ? null : 100 - aPct
    };
  });

  return {
    metricMode: project.metricMode,
    planCurveMode: project.planCurveMode,
    totalTasks: projTasks.length,
    doneTasks,
    inProgressTasks,
    overdueTasks,
    overdueMilestones,
    totalEstimatedHours: Number(totalEstimatedHours.toFixed(1)),
    totalActualHours: Number(totalActualHours.toFixed(1)),
    remainingEstimatedHours: Number(remainingEstimatedHours.toFixed(1)),
    planPct,
    actualPct,
    deltaPct,
    deltaDays,
    deltaHours,
    grade,
    gradeLabel,
    estimationRatio,
    recentDailyHours,
    requiredDailyHours,
    etaDate,
    diagnosisLevel,
    diagnosisTitle,
    diagnosisSummary,
    series
  };
}

export function buildOverdueReschedulePatches(
  tasks: StudyTask[],
  todayStr = getTodayStr(),
  targetDailyHours = 2.0
): TaskDatePatch[] {
  const overdue = tasks
    .filter((t) => t.status !== 'done' && t.dueDate < todayStr)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  let cursor = todayStr;
  const patches: TaskDatePatch[] = [];
  for (const t of overdue) {
    const remHours = Math.max(0.5, t.estimatedHours * (1 - t.progress / 100));
    const spanDays = Math.max(1, Math.ceil(remHours / Math.max(0.5, targetDailyHours)));
    const nextStart = cursor;
    const nextDue = addDays(nextStart, spanDays - 1);
    patches.push({ id: t.id, startDate: nextStart, dueDate: nextDue });
    cursor = addDays(nextDue, 1);
  }
  return patches;
}

export function buildVelocityRebalancePatches(
  tasks: StudyTask[],
  todayStr = getTodayStr(),
  velocityHoursPerDay = 2.0,
  estimationRatio = 1.0
): TaskDatePatch[] {
  const pending = tasks
    .filter((t) => t.status !== 'done')
    .sort((a, b) => a.sortOrder - b.sortOrder || a.dueDate.localeCompare(b.dueDate));

  const speed = Math.max(0.5, velocityHoursPerDay);
  const ratio = Math.max(0.6, estimationRatio);
  let cursor = todayStr;
  const patches: TaskDatePatch[] = [];

  for (const t of pending) {
    const remHours = Math.max(0.5, t.estimatedHours * (1 - t.progress / 100) * ratio);
    const spanDays = Math.max(1, Math.ceil(remHours / speed));
    const nextStart = cursor;
    const nextDue = addDays(nextStart, spanDays - 1);
    patches.push({ id: t.id, startDate: nextStart, dueDate: nextDue });
    cursor = addDays(nextDue, 1);
  }
  return patches;
}
