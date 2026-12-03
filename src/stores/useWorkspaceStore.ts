import { create } from 'zustand';
import type {
  AiHealthResult,
  AiMessage,
  AiModelInfo,
  AiProviderId,
  AiSecretStatus,
  AiStreamChunk,
  AiUsage,
  AppInfo,
  AppSettings,
  AppSettingsPatch,
  CreateMilestoneInput,
  CreateProjectInput,
  CreateTaskInput,
  DensityMode,
  EditorViewMode,
  FileNode,
  LeftSidebarTab,
  LogSessionInput,
  OpenPaneState,
  PdfAnnotation,
  PlannerSnapshot,
  RightSidebarTab,
  StudyTask,
  ThemeId,
  UpdateMilestoneInput,
  UpdateProjectInput,
  UpdateTaskInput,
  WorkspaceOpenResult,
  WorkspacePrefs
} from '../types/ipc';
import { applyAppAppearance } from '../styles/themes';
import {
  buildOverdueReschedulePatches,
  buildVelocityRebalancePatches,
  calculateProjectProgress,
  getTodayStr
} from '../utils/progressEngine';
import {
  buildPlannerAiSystemInstruction,
  executePlannerActionProposal,
  extractPlannerActionProposal,
  type AiPlannerActionState,
  type PlannerActionProposal
} from '../utils/plannerAiActions';

export type { AiPlannerActionState };

export const PLANNER_TAB_ID = '__planner__';
export type PaneId = 'left' | 'right';
export type PlannerSubView = 'tree' | 'kanban' | 'gantt' | 'dashboard';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  usage?: AiUsage;
  model?: string;
  provider?: AiProviderId;
  contextLabels?: string[];
  plannerActionState?: AiPlannerActionState;
  error?: string;
  createdAt: number;
}

const EMPTY_PLANNER_SNAPSHOT: PlannerSnapshot = {
  projects: [],
  milestones: [],
  tasks: [],
  sessions: []
};

export interface NoteInsertRequest {
  id: number;
  targetPath: string;
  text: string;
}

export interface JumpLineRequest {
  id: number;
  targetPath: string;
  line: number;
}

export interface CursorStatus {
  line: number;
  col: number;
  words: number;
  chars: number;
}

const DEFAULT_APP_SETTINGS: AppSettings = {
  appearance: {
    themeId: 'indigo',
    customCanvasColor: null,
    density: 'comfortable',
    fontSize: 14,
    defaultSplitEnabled: false
  },
  editor: {
    vimEnabled: true,
    defaultViewMode: 'split',
    autoSaveDelayMs: 650,
    wordWrap: true,
    lineNumbers: true,
    pasteImageFolder: 'assets'
  },
  reader: {
    defaultPdfScale: 1.25,
    defaultHighlightColor: 'yellow',
    pomodoroMinutes: 25
  },
  general: {
    restoreLastWorkspace: true,
    confirmBeforeDelete: false
  },
  toolchain: {
    texCompiler: 'auto',
    customTexBinDir: '',
    customSofficePath: '',
    officeDefaultView: 'auto'
  },
  ai: {
    activeProvider: 'deepseek',
    deepseekBaseUrl: 'https://api.deepseek.com',
    deepseekModel: 'deepseek-chat',
    magpieBaseUrl: 'http://127.0.0.1:3425/v1',
    magpieModel: '',
    temperature: 0.7,
    maxTokens: 4096,
    systemPrompt:
      '你是 learningAssist 内置的学术与深度学习助手。请使用清晰的结构化 Markdown 与 LaTeX 数学公式（$...$ / $$...$$）作答，注重推导严谨性与可落地建议。'
  }
};

const DEFAULT_PREFS: WorkspacePrefs = {
  themeId: 'indigo',
  customCanvasColor: null,
  density: 'comfortable',
  leftSidebarWidth: 256,
  rightSidebarWidth: 310,
  splitRatio: 0.5,
  leftCollapsed: false,
  rightCollapsed: false,
  splitEnabled: false,
  vimEnabled: true,
  editorViewMode: 'split',
  panes: {
    left: { tabs: [], activeTab: null },
    right: { tabs: [], activeTab: null }
  }
};

let prefsSaveTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let pendingAiChunks: AiStreamChunk[] = [];
let aiFlushRaf: number | null = null;

function flattenFiles(nodes: FileNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.kind === 'file') out.push(n.relPath);
    if (n.children) out.push(...flattenFiles(n.children));
  }
  return out;
}

function isPdfPath(relPath: string | null): boolean {
  return Boolean(relPath && relPath.toLowerCase().endsWith('.pdf'));
}

function formatIpcError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '').trim() || '操作失败';
}

export interface WorkspaceStoreState {
  // App & Workspace
  appInfo: AppInfo;
  settings: AppSettings;
  settingsModalOpen: boolean;
  workspaceRoot: string | null;
  tree: FileNode[];
  tagsByFile: Record<string, string[]>;
  loadingWorkspace: boolean;
  indexingWorkspace: boolean;
  workspaceError: string | null;

  // Layout & Visual prefs
  themeId: ThemeId;
  customCanvasColor: string | null;
  density: DensityMode;
  leftSidebarWidth: number;
  rightSidebarWidth: number;
  splitRatio: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  splitEnabled: boolean;
  zenMode: boolean;
  leftTab: LeftSidebarTab;
  rightTab: RightSidebarTab;
  commandPaletteOpen: boolean;

  // Panes & Tabs
  activePane: PaneId;
  panes: {
    left: OpenPaneState;
    right: OpenPaneState;
  };
  dirtyFiles: Record<string, boolean>;
  liveNoteContents: Record<string, string>;
  pdfTargetPages: Record<string, { page: number; seq: number }>;
  annotationsByPdf: Record<string, PdfAnnotation[]>;

  // Editor & Vim & Status
  vimEnabled: boolean;
  vimMode: string;
  editorViewMode: EditorViewMode;
  cursorStatus: CursorStatus;
  pendingNoteInsert: NoteInsertRequest | null;
  pendingJumpLine: JumpLineRequest | null;

  // Pomodoro & Focus Timer
  pomoRunning: boolean;
  pomoSec: number;
  pomoElapsedSec: number;
  timerMode: 'pomodoro' | 'stopwatch';
  stopwatchSec: number;

  // Planner
  plannerSnapshot: PlannerSnapshot;
  activeProjectId: string | null;
  focusedTaskId: string | null;
  plannerView: PlannerSubView;

  // Phase 4: AI Dual-Channel & Built-in Browser
  aiSecretStatus: AiSecretStatus | null;
  aiHealth: Record<AiProviderId, AiHealthResult | null>;
  aiModels: Record<AiProviderId, AiModelInfo[]>;
  aiMessages: AiChatMessage[];
  aiStreamingRequestId: string | null;
  aiSelectionContext: { text: string; source: string } | null;
  aiDraftPrompt: string;

  // Toast
  toastMessage: string | null;

  // Actions
  initApp: () => Promise<void>;
  openDirectoryDialog: () => Promise<void>;
  openWorkspace: (rootPath: string, opts?: { silent?: boolean }) => Promise<boolean>;
  closeWorkspace: () => Promise<void>;
  createSampleWorkspace: () => Promise<void>;
  removeRecentWorkspace: (rootPath: string) => Promise<void>;
  setIndexingWorkspace: (val: boolean) => void;
  clearWorkspaceError: () => void;
  refreshTree: () => Promise<void>;
  applyFsChange: (tree: FileNode[], tagsByFile: Record<string, string[]>) => void;

  setTheme: (themeId: ThemeId) => void;
  setCustomCanvasColor: (color: string) => void;
  setDensity: (density: DensityMode) => void;
  setLeftSidebarWidth: (w: number) => void;
  setRightSidebarWidth: (w: number) => void;
  setSplitRatio: (r: number) => void;
  toggleLeftCollapsed: (force?: boolean) => void;
  toggleRightCollapsed: (force?: boolean) => void;
  toggleSplit: (force?: boolean) => void;
  toggleZenMode: (force?: boolean) => void;
  setLeftTab: (tab: LeftSidebarTab) => void;
  setRightTab: (tab: RightSidebarTab) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean) => void;
  updateSettings: (patch: AppSettingsPatch) => Promise<void>;
  resetSettings: () => Promise<void>;

  setActivePane: (pane: PaneId) => void;
  openFile: (
    relPath: string,
    opts?: { pane?: PaneId; page?: number; line?: number }
  ) => void;
  closeTab: (pane: PaneId, relPath: string) => void;
  renameOpenPaths: (oldRel: string, newRel: string) => void;
  removeOpenPath: (relPath: string) => void;
  setFileDirty: (relPath: string, dirty: boolean) => void;
  setLiveNoteContent: (relPath: string, content: string) => void;

  setVimEnabled: (enabled: boolean) => void;
  setVimMode: (mode: string) => void;
  setEditorViewMode: (mode: EditorViewMode) => void;
  setCursorStatus: (status: CursorStatus) => void;
  insertQuoteIntoNote: (quoteText: string) => void;
  clearPendingNoteInsert: () => void;
  jumpToLine: (targetPath: string, line: number) => void;
  clearPendingJumpLine: () => void;

  setFileTags: (relPath: string, tags: string[]) => Promise<void>;
  loadAnnotationsForPdf: (pdfRelPath: string) => Promise<void>;
  addPdfAnnotation: (pdfRelPath: string, item: Omit<PdfAnnotation, 'id' | 'createdAt'>) => Promise<void>;
  deletePdfAnnotation: (pdfRelPath: string, id: string) => Promise<void>;

  setTimerMode: (mode: 'pomodoro' | 'stopwatch') => void;
  togglePomodoro: () => void;
  resetPomodoro: () => void;
  tickPomodoro: () => void;
  commitFocusSession: () => Promise<void>;

  loadPlanner: () => Promise<void>;
  setActiveProjectId: (id: string | null) => void;
  setFocusedTaskId: (id: string | null) => void;
  setPlannerView: (view: PlannerSubView) => void;
  openPlanner: (pane?: PaneId, view?: PlannerSubView) => void;
  openTaskWorkspace: (task: StudyTask) => void;
  createProject: (input: CreateProjectInput) => Promise<void>;
  updateProject: (input: UpdateProjectInput) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  createMilestone: (input: CreateMilestoneInput) => Promise<void>;
  updateMilestone: (input: UpdateMilestoneInput) => Promise<void>;
  deleteMilestone: (id: string) => Promise<void>;
  createTask: (input: CreateTaskInput) => Promise<void>;
  updateTask: (input: UpdateTaskInput) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  batchCreateTasks: (inputs: CreateTaskInput[]) => Promise<void>;
  rescheduleOverdue: (projectId: string) => Promise<void>;
  rebalanceByVelocity: (projectId: string) => Promise<void>;
  logStudySession: (input: LogSessionInput) => Promise<void>;

  // Phase 4 Actions: AI & Browser
  refreshAiStatus: () => Promise<void>;
  setAiSecret: (provider: AiProviderId, secret: string) => Promise<void>;
  checkAiHealth: (provider: AiProviderId) => Promise<AiHealthResult>;
  refreshAiModels: (provider: AiProviderId) => Promise<AiModelInfo[]>;
  setAiSelectionContext: (ctx: { text: string; source: string } | null) => void;
  setAiDraftPrompt: (prompt: string) => void;
  askAiWithSelection: (text: string, source: string, presetPrompt?: string) => void;
  sendAiMessage: (
    userText: string,
    contextBlocks: Array<{ label: string; content: string }>
  ) => Promise<void>;
  abortAiMessage: () => Promise<void>;
  clearAiChat: () => void;
  handleAiStreamChunk: (chunk: AiStreamChunk) => void;
  executeAiPlannerProposal: (
    messageId: string,
    proposal: PlannerActionProposal,
    selectedIndices?: number[]
  ) => Promise<void>;

  showToast: (msg: string) => void;
  persistPrefsSoon: () => void;
}

function hydrateResult(
  set: (partial: Partial<WorkspaceStoreState>) => void,
  res: WorkspaceOpenResult,
  settings: AppSettings
) {
  const existingSet = new Set(flattenFiles(res.tree));
  const filterExisting = (tabs: string[]) =>
    tabs.filter((t) => t === PLANNER_TAB_ID || existingSet.has(t));

  const leftTabs = filterExisting(res.prefs.panes?.left?.tabs ?? []);
  const rightTabs = filterExisting(res.prefs.panes?.right?.tabs ?? []);

  let leftActive = res.prefs.panes?.left?.activeTab ?? null;
  if (leftActive && leftActive !== PLANNER_TAB_ID && !existingSet.has(leftActive)) {
    leftActive = leftTabs[0] ?? null;
  }

  let rightActive = res.prefs.panes?.right?.activeTab ?? null;
  if (rightActive && rightActive !== PLANNER_TAB_ID && !existingSet.has(rightActive)) {
    rightActive = rightTabs[0] ?? null;
  }

  if (leftTabs.length === 0 && rightTabs.length === 0) {
    const firstMd = Array.from(existingSet).find((p) => p.endsWith('.md')) ?? Array.from(existingSet)[0];
    if (firstMd) {
      leftTabs.push(firstMd);
      leftActive = firstMd;
    }
  }

  const themeId = res.prefs.themeId ?? settings.appearance.themeId;
  const customCanvasColor = res.prefs.customCanvasColor ?? settings.appearance.customCanvasColor;
  const density = res.prefs.density ?? settings.appearance.density;

  applyAppAppearance(themeId, customCanvasColor, density, settings.appearance.fontSize);

  set({
    workspaceRoot: res.rootPath,
    tree: res.tree,
    tagsByFile: res.tagsByFile,
    themeId,
    customCanvasColor,
    density,
    leftSidebarWidth: res.prefs.leftSidebarWidth ?? DEFAULT_PREFS.leftSidebarWidth,
    rightSidebarWidth: res.prefs.rightSidebarWidth ?? DEFAULT_PREFS.rightSidebarWidth,
    splitRatio: res.prefs.splitRatio ?? DEFAULT_PREFS.splitRatio,
    leftCollapsed: res.prefs.leftCollapsed ?? false,
    rightCollapsed: res.prefs.rightCollapsed ?? false,
    splitEnabled: res.prefs.splitEnabled ?? (rightTabs.length > 0),
    vimEnabled: res.prefs.vimEnabled ?? true,
    editorViewMode: res.prefs.editorViewMode ?? 'split',
    panes: {
      left: { tabs: leftTabs, activeTab: leftActive },
      right: { tabs: rightTabs, activeTab: rightActive }
    },
    activePane: 'left',
    dirtyFiles: {},
    liveNoteContents: {}
  });
}

let seqCounter = 1;

export const useWorkspaceStore = create<WorkspaceStoreState>((set, get) => ({
  appInfo: { lastWorkspacePath: null, recentWorkspaces: [] },
  settings: DEFAULT_APP_SETTINGS,
  settingsModalOpen: false,
  workspaceRoot: null,
  tree: [],
  tagsByFile: {},
  loadingWorkspace: false,
  indexingWorkspace: false,
  workspaceError: null,

  themeId: 'indigo',
  customCanvasColor: null,
  density: 'comfortable',
  leftSidebarWidth: 256,
  rightSidebarWidth: 310,
  splitRatio: 0.5,
  leftCollapsed: false,
  rightCollapsed: false,
  splitEnabled: false,
  zenMode: false,
  leftTab: 'files',
  rightTab: 'outline',
  commandPaletteOpen: false,

  activePane: 'left',
  panes: {
    left: { tabs: [], activeTab: null },
    right: { tabs: [], activeTab: null }
  },
  dirtyFiles: {},
  liveNoteContents: {},
  pdfTargetPages: {},
  annotationsByPdf: {},

  vimEnabled: true,
  vimMode: 'NORMAL',
  editorViewMode: 'split',
  cursorStatus: { line: 1, col: 1, words: 0, chars: 0 },
  pendingNoteInsert: null,
  pendingJumpLine: null,

  pomoRunning: false,
  pomoSec: 25 * 60,
  pomoElapsedSec: 0,
  timerMode: 'pomodoro',
  stopwatchSec: 0,

  plannerSnapshot: EMPTY_PLANNER_SNAPSHOT,
  activeProjectId: null,
  focusedTaskId: null,
  plannerView: 'tree',

  aiSecretStatus: null,
  aiHealth: { deepseek: null, magpie: null },
  aiModels: {
    deepseek: [
      {
        id: 'deepseek-chat',
        name: 'DeepSeek Chat (V3 · 通用问答)',
        provider: 'deepseek',
        supportsReasoning: false
      },
      {
        id: 'deepseek-reasoner',
        name: 'DeepSeek Reasoner (R1 · 深度推理)',
        provider: 'deepseek',
        supportsReasoning: true
      }
    ],
    magpie: []
  },
  aiMessages: [],
  aiStreamingRequestId: null,
  aiSelectionContext: null,
  aiDraftPrompt: '',

  toastMessage: null,

  initApp: async () => {
    const loadedSettings = await window.learningAssist.settings.get();
    applyAppAppearance(
      loadedSettings.appearance.themeId,
      loadedSettings.appearance.customCanvasColor,
      loadedSettings.appearance.density,
      loadedSettings.appearance.fontSize
    );
    set({
      settings: loadedSettings,
      themeId: loadedSettings.appearance.themeId,
      customCanvasColor: loadedSettings.appearance.customCanvasColor,
      density: loadedSettings.appearance.density,
      vimEnabled: loadedSettings.editor.vimEnabled,
      vimMode: loadedSettings.editor.vimEnabled ? 'NORMAL' : 'STANDARD',
      editorViewMode: loadedSettings.editor.defaultViewMode,
      pomoSec: loadedSettings.reader.pomodoroMinutes * 60
    });
    const info = await window.learningAssist.workspace.getAppInfo();
    set({ appInfo: info });
    void get().refreshAiStatus();
    if (loadedSettings.general.restoreLastWorkspace && info.lastWorkspacePath) {
      await get().openWorkspace(info.lastWorkspacePath, { silent: true });
    }
  },

  openDirectoryDialog: async () => {
    try {
      const dir = await window.learningAssist.workspace.pickDirectory();
      if (dir) {
        await get().openWorkspace(dir);
      }
    } catch (err) {
      const msg = formatIpcError(err);
      set({ workspaceError: msg });
      get().showToast(`选择文件夹失败：${msg}`);
    }
  },

  openWorkspace: async (rootPath: string, opts?: { silent?: boolean }) => {
    set({ loadingWorkspace: true, workspaceError: null });
    try {
      const res = await window.learningAssist.workspace.open(rootPath);
      hydrateResult(set, res, get().settings);
      const info = await window.learningAssist.workspace.getAppInfo();
      set({ appInfo: info });
      await get().loadPlanner();
      get().showToast(`已打开工作区：${res.rootPath}`);
      return true;
    } catch (err) {
      const msg = formatIpcError(err);
      set({ workspaceError: opts?.silent ? null : msg });
      if (!opts?.silent) {
        get().showToast(msg);
      }
      return false;
    } finally {
      set({ loadingWorkspace: false });
    }
  },

  closeWorkspace: async () => {
    if (prefsSaveTimer) {
      clearTimeout(prefsSaveTimer);
      prefsSaveTimer = null;
    }
    await window.learningAssist.workspace.close();
    const info = await window.learningAssist.workspace.getAppInfo();
    const s = get().settings;
    applyAppAppearance(
      s.appearance.themeId,
      s.appearance.customCanvasColor,
      s.appearance.density,
      s.appearance.fontSize
    );
    set({
      appInfo: info,
      workspaceRoot: null,
      tree: [],
      tagsByFile: {},
      indexingWorkspace: false,
      workspaceError: null,
      themeId: s.appearance.themeId,
      customCanvasColor: s.appearance.customCanvasColor,
      density: s.appearance.density,
      panes: {
        left: { tabs: [], activeTab: null },
        right: { tabs: [], activeTab: null }
      },
      activePane: 'left',
      dirtyFiles: {},
      liveNoteContents: {},
      pdfTargetPages: {},
      annotationsByPdf: {},
      pendingNoteInsert: null,
      pendingJumpLine: null,
      zenMode: false,
      plannerSnapshot: EMPTY_PLANNER_SNAPSHOT,
      activeProjectId: null,
      focusedTaskId: null,
      pomoRunning: false
    });
    get().showToast('已返回初始欢迎页');
  },

  createSampleWorkspace: async () => {
    set({ loadingWorkspace: true, workspaceError: null });
    try {
      const res = await window.learningAssist.workspace.createSample();
      if (res) {
        hydrateResult(set, res, get().settings);
        const info = await window.learningAssist.workspace.getAppInfo();
        set({ appInfo: info });
        await get().loadPlanner();
        get().showToast('已生成并打开示例学习工作区！');
      }
    } catch (err) {
      const msg = formatIpcError(err);
      set({ workspaceError: msg });
      get().showToast(`创建示例工作区失败：${msg}`);
    } finally {
      set({ loadingWorkspace: false });
    }
  },

  removeRecentWorkspace: async (rootPath: string) => {
    try {
      const info = await window.learningAssist.workspace.removeRecent(rootPath);
      set({ appInfo: info });
    } catch (err) {
      get().showToast(`移除记录失败：${formatIpcError(err)}`);
    }
  },

  setIndexingWorkspace: (val: boolean) => set({ indexingWorkspace: val }),
  clearWorkspaceError: () => set({ workspaceError: null }),

  refreshTree: async () => {
    if (!get().workspaceRoot) return;
    const tree = await window.learningAssist.workspace.getTree();
    set({ tree });
  },

  applyFsChange: (tree, tagsByFile) => {
    set({ tree, tagsByFile });
  },

  setTheme: (themeId) => {
    void get().updateSettings({ appearance: { themeId, customCanvasColor: null } });
  },

  setCustomCanvasColor: (color) => {
    void get().updateSettings({ appearance: { customCanvasColor: color } });
  },

  setDensity: (density) => {
    void get().updateSettings({ appearance: { density } });
  },

  setSettingsModalOpen: (open) => set({ settingsModalOpen: open }),

  updateSettings: async (patch) => {
    const next = await window.learningAssist.settings.update(patch);
    applyAppAppearance(
      next.appearance.themeId,
      next.appearance.customCanvasColor,
      next.appearance.density,
      next.appearance.fontSize
    );
    const cur = get();
    set({
      settings: next,
      themeId: next.appearance.themeId,
      customCanvasColor: next.appearance.customCanvasColor,
      density: next.appearance.density,
      ...(patch.editor?.vimEnabled !== undefined
        ? {
            vimEnabled: next.editor.vimEnabled,
            vimMode: next.editor.vimEnabled ? 'NORMAL' : 'STANDARD'
          }
        : {}),
      ...(patch.editor?.defaultViewMode !== undefined
        ? { editorViewMode: next.editor.defaultViewMode }
        : {}),
      ...(patch.reader?.pomodoroMinutes !== undefined && !cur.pomoRunning
        ? { pomoSec: next.reader.pomodoroMinutes * 60 }
        : {})
    });
    get().persistPrefsSoon();
  },

  resetSettings: async () => {
    const next = await window.learningAssist.settings.reset();
    applyAppAppearance(
      next.appearance.themeId,
      next.appearance.customCanvasColor,
      next.appearance.density,
      next.appearance.fontSize
    );
    set({
      settings: next,
      themeId: next.appearance.themeId,
      customCanvasColor: next.appearance.customCanvasColor,
      density: next.appearance.density,
      vimEnabled: next.editor.vimEnabled,
      vimMode: next.editor.vimEnabled ? 'NORMAL' : 'STANDARD',
      editorViewMode: next.editor.defaultViewMode,
      pomoRunning: false,
      pomoSec: next.reader.pomodoroMinutes * 60
    });
    get().persistPrefsSoon();
    get().showToast('已恢复默认设置（暮光靛蓝）');
  },

  setLeftSidebarWidth: (w) => {
    set({ leftSidebarWidth: w });
    get().persistPrefsSoon();
  },

  setRightSidebarWidth: (w) => {
    set({ rightSidebarWidth: w });
    get().persistPrefsSoon();
  },

  setSplitRatio: (r) => {
    set({ splitRatio: r });
    get().persistPrefsSoon();
  },

  toggleLeftCollapsed: (force) => {
    const next = force ?? !get().leftCollapsed;
    set({ leftCollapsed: next });
    get().persistPrefsSoon();
  },

  toggleRightCollapsed: (force) => {
    const next = force ?? !get().rightCollapsed;
    set({ rightCollapsed: next });
    get().persistPrefsSoon();
  },

  toggleSplit: (force) => {
    const cur = get();
    const next = force ?? !cur.splitEnabled;
    if (next && cur.panes.right.tabs.length === 0 && cur.panes.left.activeTab) {
      // Populate right pane with another tab or duplicate current tab for side-by-side editing
      const otherTab =
        cur.panes.left.tabs.find((t) => t !== cur.panes.left.activeTab) ?? cur.panes.left.activeTab;
      set({
        splitEnabled: true,
        panes: {
          ...cur.panes,
          right: { tabs: otherTab ? [otherTab] : [], activeTab: otherTab ?? null }
        }
      });
    } else {
      set({ splitEnabled: next, activePane: next ? cur.activePane : 'left' });
    }
    get().persistPrefsSoon();
  },

  toggleZenMode: (force) => {
    const next = force ?? !get().zenMode;
    set({ zenMode: next });
    get().showToast(next ? '已进入专注模式（按 F11 / Esc 退出）' : '已退出专注模式');
  },

  setLeftTab: (tab) => set({ leftTab: tab, leftCollapsed: false }),
  setRightTab: (tab) => set({ rightTab: tab, rightCollapsed: false }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setActivePane: (pane) => set({ activePane: pane }),

  openFile: (relPath, opts) => {
    const state = get();
    let targetPane: PaneId = opts?.pane ?? state.activePane;
    let nextSplitEnabled = state.splitEnabled;

    // Smart cross-pane opening: when clicking a PDF page link from a note, open PDF on the other pane
    if (!opts?.pane && isPdfPath(relPath)) {
      const currentActiveFile = state.panes[state.activePane].activeTab;
      if (currentActiveFile && !isPdfPath(currentActiveFile)) {
        nextSplitEnabled = true;
        targetPane = state.activePane === 'left' ? 'right' : 'left';
      }
    }

    if (targetPane === 'right') {
      nextSplitEnabled = true;
    }

    const paneState = state.panes[targetPane];
    const nextTabs = paneState.tabs.includes(relPath)
      ? paneState.tabs
      : [...paneState.tabs, relPath];

    const nextPdfPages = { ...state.pdfTargetPages };
    if (opts?.page && isPdfPath(relPath)) {
      nextPdfPages[relPath] = { page: opts.page, seq: ++seqCounter };
    }

    set({
      splitEnabled: nextSplitEnabled,
      activePane: targetPane,
      panes: {
        ...state.panes,
        [targetPane]: {
          tabs: nextTabs,
          activeTab: relPath
        }
      },
      pdfTargetPages: nextPdfPages,
      pendingJumpLine: opts?.line
        ? { id: ++seqCounter, targetPath: relPath, line: opts.line }
        : state.pendingJumpLine
    });

    if (isPdfPath(relPath)) {
      void get().loadAnnotationsForPdf(relPath);
    }
    get().persistPrefsSoon();
  },

  closeTab: (pane, relPath) => {
    const state = get();
    const cur = state.panes[pane];
    const nextTabs = cur.tabs.filter((t) => t !== relPath);
    let nextActive = cur.activeTab;
    if (nextActive === relPath) {
      const idx = cur.tabs.indexOf(relPath);
      nextActive = nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null;
    }
    set({
      panes: {
        ...state.panes,
        [pane]: { tabs: nextTabs, activeTab: nextActive }
      }
    });
    get().persistPrefsSoon();
  },

  renameOpenPaths: (oldRel, newRel) => {
    const state = get();
    const mapPath = (p: string) =>
      p === oldRel ? newRel : p.startsWith(`${oldRel}/`) ? `${newRel}${p.slice(oldRel.length)}` : p;

    const mapPane = (pane: OpenPaneState): OpenPaneState => ({
      tabs: Array.from(new Set(pane.tabs.map(mapPath))),
      activeTab: pane.activeTab ? mapPath(pane.activeTab) : null
    });

    set({
      panes: {
        left: mapPane(state.panes.left),
        right: mapPane(state.panes.right)
      }
    });
    get().persistPrefsSoon();
  },

  removeOpenPath: (relPath) => {
    const state = get();
    const match = (p: string) => p === relPath || p.startsWith(`${relPath}/`);
    const filterPane = (pane: OpenPaneState): OpenPaneState => {
      const tabs = pane.tabs.filter((t) => !match(t));
      const activeTab = pane.activeTab && match(pane.activeTab) ? tabs[0] ?? null : pane.activeTab;
      return { tabs, activeTab };
    };
    set({
      panes: {
        left: filterPane(state.panes.left),
        right: filterPane(state.panes.right)
      }
    });
    get().persistPrefsSoon();
  },

  setFileDirty: (relPath, dirty) => {
    if (Boolean(get().dirtyFiles[relPath]) === dirty) return;
    set((s) => ({
      dirtyFiles: { ...s.dirtyFiles, [relPath]: dirty }
    }));
  },

  setLiveNoteContent: (relPath, content) => {
    if (get().liveNoteContents[relPath] === content) return;
    set((s) => ({
      liveNoteContents: { ...s.liveNoteContents, [relPath]: content }
    }));
  },

  setVimEnabled: (enabled) => {
    set({ vimEnabled: enabled, vimMode: enabled ? 'NORMAL' : 'STANDARD' });
    get().persistPrefsSoon();
  },

  setVimMode: (mode) => set({ vimMode: mode }),

  setEditorViewMode: (mode) => {
    set({ editorViewMode: mode });
    get().persistPrefsSoon();
  },

  setCursorStatus: (status) => {
    const cur = get().cursorStatus;
    if (
      cur.line === status.line &&
      cur.col === status.col &&
      cur.words === status.words &&
      cur.chars === status.chars
    ) {
      return;
    }
    set({ cursorStatus: status });
  },

  insertQuoteIntoNote: (quoteText) => {
    const state = get();
    const isMd = (p: string | null) =>
      Boolean(p && (p.endsWith('.md') || p.endsWith('.markdown') || p.endsWith('.tex')));

    // Prefer the other pane's active markdown note, else any open markdown note
    const otherPane: PaneId = state.activePane === 'left' ? 'right' : 'left';
    let targetNote =
      (isMd(state.panes[otherPane].activeTab) && state.panes[otherPane].activeTab) ||
      (isMd(state.panes[state.activePane].activeTab) && state.panes[state.activePane].activeTab) ||
      state.panes[otherPane].tabs.find(isMd) ||
      state.panes[state.activePane].tabs.find(isMd) ||
      null;

    if (!targetNote) {
      const all = flattenFiles(state.tree);
      targetNote = all.find(isMd) ?? null;
      if (targetNote) {
        get().openFile(targetNote, { pane: otherPane });
      }
    }

    if (!targetNote) {
      get().showToast('未找到可写入的 Markdown 笔记，请先新建或打开一个 .md 文件');
      return;
    }

    set({
      pendingNoteInsert: {
        id: ++seqCounter,
        targetPath: targetNote,
        text: quoteText
      }
    });
    get().showToast(`已摘录引用到 ${targetNote.split('/').pop()}`);
  },

  clearPendingNoteInsert: () => set({ pendingNoteInsert: null }),

  jumpToLine: (targetPath, line) => {
    set({ pendingJumpLine: { id: ++seqCounter, targetPath, line } });
  },

  clearPendingJumpLine: () => set({ pendingJumpLine: null }),

  setFileTags: async (relPath, tags) => {
    const next = await window.learningAssist.db.setFileTags(relPath, tags);
    set((s) => ({
      tagsByFile: {
        ...s.tagsByFile,
        [relPath]: next
      }
    }));
  },

  loadAnnotationsForPdf: async (pdfRelPath) => {
    const items = await window.learningAssist.annotations.list(pdfRelPath);
    set((s) => ({
      annotationsByPdf: { ...s.annotationsByPdf, [pdfRelPath]: items }
    }));
  },

  addPdfAnnotation: async (pdfRelPath, item) => {
    const existing = get().annotationsByPdf[pdfRelPath] ?? [];
    const created: PdfAnnotation = {
      ...item,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString()
    };
    const next = [created, ...existing];
    await window.learningAssist.annotations.save(pdfRelPath, next);
    set((s) => ({
      annotationsByPdf: { ...s.annotationsByPdf, [pdfRelPath]: next }
    }));
    get().showToast(`已保存第 ${item.page} 页高亮批注`);
  },

  deletePdfAnnotation: async (pdfRelPath, id) => {
    const existing = get().annotationsByPdf[pdfRelPath] ?? [];
    const next = existing.filter((a) => a.id !== id);
    await window.learningAssist.annotations.save(pdfRelPath, next);
    set((s) => ({
      annotationsByPdf: { ...s.annotationsByPdf, [pdfRelPath]: next }
    }));
  },

  setTimerMode: (mode) => {
    const mins = get().settings.reader.pomodoroMinutes;
    set({
      timerMode: mode,
      pomoRunning: false,
      pomoSec: mins * 60,
      pomoElapsedSec: 0,
      stopwatchSec: 0
    });
  },

  togglePomodoro: () => {
    const running = !get().pomoRunning;
    set({ pomoRunning: running });
    get().showToast(
      running
        ? get().timerMode === 'pomodoro'
          ? '专注番茄钟已开始'
          : '正向专注计时已开始'
        : '专注计时已暂停'
    );
  },

  resetPomodoro: () => {
    const mins = get().settings.reader.pomodoroMinutes;
    set({ pomoRunning: false, pomoSec: mins * 60, pomoElapsedSec: 0, stopwatchSec: 0 });
  },

  tickPomodoro: () => {
    const { pomoRunning, pomoSec, pomoElapsedSec, stopwatchSec, timerMode, settings } = get();
    if (!pomoRunning) return;
    if (timerMode === 'stopwatch') {
      set({ stopwatchSec: stopwatchSec + 1 });
      return;
    }
    const mins = settings.reader.pomodoroMinutes;
    if (pomoSec <= 1) {
      set({ pomoRunning: false, pomoSec: mins * 60, pomoElapsedSec: 0 });
      const { activeProjectId, focusedTaskId } = get();
      if (activeProjectId) {
        void get()
          .logStudySession({
            projectId: activeProjectId,
            taskId: focusedTaskId,
            durationMinutes: mins,
            source: 'pomodoro'
          })
          .then(() => {
            get().showToast(`已完成 ${mins} 分钟专注，已自动累计至当前项目实际学时！`);
          });
      } else {
        get().showToast(`本次 ${mins} 分钟专注番茄钟已完成！`);
      }
    } else {
      set({ pomoSec: pomoSec - 1, pomoElapsedSec: pomoElapsedSec + 1 });
    }
  },

  commitFocusSession: async () => {
    const s = get();
    const elapsedSec = s.timerMode === 'stopwatch' ? s.stopwatchSec : s.pomoElapsedSec;
    const mins = Math.max(1, Math.round(elapsedSec / 60));
    if (elapsedSec < 10) {
      s.showToast('当前计时不足 10 秒，暂不记录');
      return;
    }
    if (!s.activeProjectId) {
      s.showToast('请先在学习规划中创建或选择一个项目');
      return;
    }
    await s.logStudySession({
      projectId: s.activeProjectId,
      taskId: s.focusedTaskId,
      durationMinutes: mins,
      source: s.timerMode
    });
    const resetMins = s.settings.reader.pomodoroMinutes;
    set({ pomoRunning: false, pomoSec: resetMins * 60, pomoElapsedSec: 0, stopwatchSec: 0 });
    s.showToast(`已记录 ${mins} 分钟专注学时至当前项目${s.focusedTaskId ? '（含绑定任务）' : ''}`);
  },

  loadPlanner: async () => {
    const snap = await window.learningAssist.planner.getSnapshot();
    const curProj = get().activeProjectId;
    const nextProj =
      curProj && snap.projects.some((p) => p.id === curProj)
        ? curProj
        : snap.projects[0]?.id ?? null;
    const curTask = get().focusedTaskId;
    const nextTask =
      curTask && snap.tasks.some((t) => t.id === curTask)
        ? curTask
        : snap.tasks.find((t) => t.projectId === nextProj && t.status !== 'done')?.id ?? null;
    set({
      plannerSnapshot: snap,
      activeProjectId: nextProj,
      focusedTaskId: nextTask
    });
  },

  setActiveProjectId: (id) => {
    const snap = get().plannerSnapshot;
    const firstPending =
      snap.tasks.find((t) => t.projectId === id && t.status !== 'done')?.id ?? null;
    set({ activeProjectId: id, focusedTaskId: firstPending });
  },

  setFocusedTaskId: (id) => set({ focusedTaskId: id }),

  setPlannerView: (view) => set({ plannerView: view }),

  openPlanner: (pane, view) => {
    const state = get();
    if (view) set({ plannerView: view });
    if (state.panes.left.tabs.includes(PLANNER_TAB_ID)) {
      set({
        activePane: 'left',
        panes: { ...state.panes, left: { ...state.panes.left, activeTab: PLANNER_TAB_ID } }
      });
      state.persistPrefsSoon();
      return;
    }
    if (state.splitEnabled && state.panes.right.tabs.includes(PLANNER_TAB_ID)) {
      set({
        activePane: 'right',
        panes: { ...state.panes, right: { ...state.panes.right, activeTab: PLANNER_TAB_ID } }
      });
      state.persistPrefsSoon();
      return;
    }
    const targetPane = pane ?? state.activePane;
    const cur = state.panes[targetPane];
    const nextTabs = cur.tabs.includes(PLANNER_TAB_ID) ? cur.tabs : [...cur.tabs, PLANNER_TAB_ID];
    set({
      splitEnabled: targetPane === 'right' ? true : state.splitEnabled,
      activePane: targetPane,
      panes: {
        ...state.panes,
        [targetPane]: { tabs: nextTabs, activeTab: PLANNER_TAB_ID }
      }
    });
    state.persistPrefsSoon();
  },

  openTaskWorkspace: (task) => {
    const state = get();
    set({ activeProjectId: task.projectId, focusedTaskId: task.id });
    if (task.linkedFile && task.linkedNote && task.linkedFile !== task.linkedNote) {
      const leftCur = state.panes.left;
      const rightCur = state.panes.right;
      const leftTabs = leftCur.tabs.includes(task.linkedFile)
        ? leftCur.tabs
        : [...leftCur.tabs, task.linkedFile];
      const rightTabs = rightCur.tabs.includes(task.linkedNote)
        ? rightCur.tabs
        : [...rightCur.tabs, task.linkedNote];
      const nextPdfPages = { ...state.pdfTargetPages };
      if (task.linkedPageStart && task.linkedFile.toLowerCase().endsWith('.pdf')) {
        nextPdfPages[task.linkedFile] = { page: task.linkedPageStart, seq: ++seqCounter };
      }
      set({
        splitEnabled: true,
        activePane: 'left',
        panes: {
          left: { tabs: leftTabs, activeTab: task.linkedFile },
          right: { tabs: rightTabs, activeTab: task.linkedNote }
        },
        pdfTargetPages: nextPdfPages
      });
      if (task.linkedFile.toLowerCase().endsWith('.pdf')) {
        void state.loadAnnotationsForPdf(task.linkedFile);
      }
      state.persistPrefsSoon();
      state.showToast(`已开启任务工作台：${task.title}`);
      return;
    }

    const single = task.linkedFile ?? task.linkedNote;
    if (single) {
      state.openFile(single, { page: task.linkedPageStart ?? undefined });
      state.showToast(`已定位任务资源：${task.title}`);
    } else {
      state.showToast(`已设为当前专注任务：${task.title}`);
    }
  },

  createProject: async (input) => {
    const created = await window.learningAssist.planner.createProject(input);
    await get().loadPlanner();
    set({ activeProjectId: created.id });
    get().showToast(`已创建学习项目：${created.name}`);
  },

  updateProject: async (input) => {
    await window.learningAssist.planner.updateProject(input);
    await get().loadPlanner();
  },

  deleteProject: async (id) => {
    await window.learningAssist.planner.deleteProject(id);
    await get().loadPlanner();
    get().showToast('已删除学习项目');
  },

  createMilestone: async (input) => {
    await window.learningAssist.planner.createMilestone(input);
    await get().loadPlanner();
  },

  updateMilestone: async (input) => {
    await window.learningAssist.planner.updateMilestone(input);
    await get().loadPlanner();
  },

  deleteMilestone: async (id) => {
    await window.learningAssist.planner.deleteMilestone(id);
    await get().loadPlanner();
  },

  createTask: async (input) => {
    await window.learningAssist.planner.createTask(input);
    await get().loadPlanner();
  },

  updateTask: async (input) => {
    await window.learningAssist.planner.updateTask(input);
    await get().loadPlanner();
  },

  deleteTask: async (id) => {
    await window.learningAssist.planner.deleteTask(id);
    await get().loadPlanner();
  },

  batchCreateTasks: async (inputs) => {
    await window.learningAssist.planner.batchCreateTasks(inputs);
    await get().loadPlanner();
    get().showToast(`已批量生成 ${inputs.length} 个学习任务`);
  },

  rescheduleOverdue: async (projectId) => {
    const snap = get().plannerSnapshot;
    const proj = snap.projects.find((p) => p.id === projectId);
    const projTasks = snap.tasks.filter((t) => t.projectId === projectId);
    const patches = buildOverdueReschedulePatches(
      projTasks,
      getTodayStr(),
      proj?.targetDailyHours ?? 2
    );
    if (patches.length === 0) {
      get().showToast('当前没有逾期未完成任务，无需顺延');
      return;
    }
    await window.learningAssist.planner.batchUpdateTaskDates(patches);
    await get().loadPlanner();
    get().showToast(`已将 ${patches.length} 个逾期任务顺延重排至今日起`);
  },

  rebalanceByVelocity: async (projectId) => {
    const snap = get().plannerSnapshot;
    const proj = snap.projects.find((p) => p.id === projectId);
    if (!proj) return;
    const projTasks = snap.tasks.filter((t) => t.projectId === projectId);
    const report = calculateProjectProgress(proj, snap.milestones, projTasks, snap.sessions);
    const velocity =
      report.recentDailyHours > 0 ? report.recentDailyHours : proj.targetDailyHours;
    const patches = buildVelocityRebalancePatches(
      projTasks,
      getTodayStr(),
      velocity,
      report.estimationRatio
    );
    if (patches.length === 0) {
      get().showToast('当前无待办任务需要重排');
      return;
    }
    await window.learningAssist.planner.batchUpdateTaskDates(patches);
    const latestDue = patches.reduce(
      (max, p) => (p.dueDate > max ? p.dueDate : max),
      proj.endDate
    );
    if (latestDue !== proj.endDate) {
      await window.learningAssist.planner.updateProject({ id: proj.id, endDate: latestDue });
    }
    await get().loadPlanner();
    get().showToast(`已按当前真实速率（${velocity.toFixed(1)}h/天）重算 ${patches.length} 个任务排期`);
  },

  logStudySession: async (input) => {
    await window.learningAssist.planner.logSession(input);
    await get().loadPlanner();
  },

  refreshAiStatus: async () => {
    try {
      const status = await window.learningAssist.ai.getSecretStatus();
      set({ aiSecretStatus: status });
    } catch {
      // ignore on startup
    }
  },

  setAiSecret: async (provider, secret) => {
    const status = await window.learningAssist.ai.setSecret(provider, secret);
    set({ aiSecretStatus: status });
    get().showToast(
      secret.trim()
        ? `已安全加密保存 ${provider === 'deepseek' ? 'DeepSeek' : 'Magpie'} 密钥`
        : `已清除 ${provider === 'deepseek' ? 'DeepSeek' : 'Magpie'} 密钥`
    );
  },

  checkAiHealth: async (provider) => {
    const res = await window.learningAssist.ai.checkHealth(provider);
    set((s) => ({
      aiHealth: { ...s.aiHealth, [provider]: res }
    }));
    if (res.ok && provider === 'magpie') {
      void get().refreshAiModels('magpie');
    }
    return res;
  },

  refreshAiModels: async (provider) => {
    try {
      const list = await window.learningAssist.ai.listModels(provider);
      set((s) => ({
        aiModels: { ...s.aiModels, [provider]: list }
      }));
      if (provider === 'magpie' && list.length > 0 && !get().settings.ai.magpieModel) {
        await get().updateSettings({ ai: { magpieModel: list[0].id } });
      }
      return list;
    } catch (err) {
      get().showToast(
        `拉取 ${provider} 模型失败: ${err instanceof Error ? err.message : String(err)}`
      );
      return get().aiModels[provider];
    }
  },

  setAiSelectionContext: (ctx) => set({ aiSelectionContext: ctx }),

  setAiDraftPrompt: (prompt) => set({ aiDraftPrompt: prompt }),

  askAiWithSelection: (text, source, presetPrompt) => {
    set({
      rightCollapsed: false,
      rightTab: 'ai',
      aiSelectionContext: { text: text.trim().slice(0, 4000), source },
      aiDraftPrompt:
        presetPrompt ?? '请结合上下文精讲这段选区内容的核心概念、公式/代码要点：'
    });
    get().showToast('已将选区附带至右侧 AI 助手');
  },

  sendAiMessage: async (userText, contextBlocks) => {
    const trimmed = userText.trim();
    if (!trimmed) return;
    const state = get();
    const provider = state.settings.ai.activeProvider;
    const model =
      provider === 'deepseek'
        ? state.settings.ai.deepseekModel
        : state.settings.ai.magpieModel || state.aiModels.magpie[0]?.id || '';

    if (provider === 'magpie' && !model) {
      get().showToast('请先在 AI 设置或面板中拉取并选择 Magpie 模型');
      return;
    }

    if (state.aiStreamingRequestId) {
      await window.learningAssist.ai.abortStream(state.aiStreamingRequestId);
    }

    const requestId = `req_${Date.now()}_${++seqCounter}`;
    const now = Date.now();

    const userMsg: AiChatMessage = {
      id: `u_${now}_${seqCounter}`,
      role: 'user',
      content: trimmed,
      contextLabels: contextBlocks.map((b) => b.label),
      createdAt: now
    };
    const assistantPlaceholder: AiChatMessage = {
      id: requestId,
      role: 'assistant',
      content: '',
      reasoning: '',
      model,
      provider,
      createdAt: now + 1
    };

    const history: AiMessage[] = [];
    const systemParts: string[] = [];
    if (state.settings.ai.systemPrompt.trim()) {
      systemParts.push(state.settings.ai.systemPrompt.trim());
    }
    if (state.workspaceRoot) {
      systemParts.push(
        buildPlannerAiSystemInstruction(
          state.plannerSnapshot,
          state.activeProjectId,
          getTodayStr()
        )
      );
    }
    if (systemParts.length > 0) {
      history.push({ role: 'system', content: systemParts.join('\n\n') });
    }
    for (const m of state.aiMessages.slice(-10)) {
      if (!m.content.trim() || m.error) continue;
      const cleanContent =
        m.role === 'assistant'
          ? extractPlannerActionProposal(m.content).displayMarkdown || m.content
          : m.content;
      history.push({ role: m.role, content: cleanContent });
    }

    let enrichedUserPrompt = trimmed;
    if (contextBlocks.length > 0) {
      const ctxText = contextBlocks
        .map((c) => `### [上下文: ${c.label}]\n${c.content.slice(0, 5000)}`)
        .join('\n\n');
      enrichedUserPrompt = `${ctxText}\n\n---\n用户问题：\n${trimmed}`;
    }
    history.push({ role: 'user', content: enrichedUserPrompt });

    set((s) => ({
      aiMessages: [...s.aiMessages, userMsg, assistantPlaceholder],
      aiStreamingRequestId: requestId,
      aiDraftPrompt: ''
    }));

    await window.learningAssist.ai.startStream({
      requestId,
      provider,
      model,
      messages: history,
      temperature: state.settings.ai.temperature,
      maxTokens: state.settings.ai.maxTokens
    });
  },

  abortAiMessage: async () => {
    const reqId = get().aiStreamingRequestId;
    if (!reqId) return;
    await window.learningAssist.ai.abortStream(reqId);
    set({ aiStreamingRequestId: null });
    get().showToast('已停止 AI 生成');
  },

  clearAiChat: () => set({ aiMessages: [], aiStreamingRequestId: null }),

  executeAiPlannerProposal: async (messageId, proposal, selectedIndices) => {
    if (!get().workspaceRoot) {
      get().showToast('请先打开本地工作区后再执行学习规划操作');
      return;
    }

    const existingMsg = get().aiMessages.find((m) => m.id === messageId);
    const prevResults = { ...(existingMsg?.plannerActionState?.results ?? {}) };

    set((s) => ({
      aiMessages: s.aiMessages.map((m) =>
        m.id === messageId
          ? {
              ...m,
              plannerActionState: {
                status: 'running',
                results: prevResults,
                touchedProjectId: m.plannerActionState?.touchedProjectId ?? null
              }
            }
          : m
      )
    }));

    const res = await executePlannerActionProposal(
      proposal,
      {
        getSnapshot: () => get().plannerSnapshot,
        activeProjectId: get().activeProjectId,
        createProject: (input) => window.learningAssist.planner.createProject(input),
        updateProject: (input) => window.learningAssist.planner.updateProject(input),
        deleteProject: (id) => window.learningAssist.planner.deleteProject(id),
        createMilestone: (input) => window.learningAssist.planner.createMilestone(input),
        updateMilestone: (input) => window.learningAssist.planner.updateMilestone(input),
        deleteMilestone: (id) => window.learningAssist.planner.deleteMilestone(id),
        createTask: (input) => window.learningAssist.planner.createTask(input),
        updateTask: (input) => window.learningAssist.planner.updateTask(input),
        deleteTask: (id) => window.learningAssist.planner.deleteTask(id),
        rescheduleOverdue: (projectId) => get().rescheduleOverdue(projectId),
        rebalanceByVelocity: (projectId) => get().rebalanceByVelocity(projectId)
      },
      selectedIndices
    );

    await get().loadPlanner();

    const mergedResults = { ...prevResults };
    for (const r of res.results) {
      mergedResults[r.index] = r;
    }

    const touchedProjectId =
      res.touchedProjectId ?? existingMsg?.plannerActionState?.touchedProjectId ?? null;
    if (touchedProjectId && get().plannerSnapshot.projects.some((p) => p.id === touchedProjectId)) {
      set({ activeProjectId: touchedProjectId });
    }

    const allResolvedOk = proposal.actions.every((_, idx) => mergedResults[idx]?.ok === true);
    const nextStatus: AiPlannerActionState['status'] =
      res.failed === 0 && (allResolvedOk || selectedIndices !== undefined)
        ? 'applied'
        : res.succeeded > 0
          ? 'partial'
          : 'error';

    set((s) => ({
      aiMessages: s.aiMessages.map((m) =>
        m.id === messageId
          ? {
              ...m,
              plannerActionState: {
                status: nextStatus,
                results: mergedResults,
                touchedProjectId
              }
            }
          : m
      )
    }));

    if (res.failed === 0) {
      get().showToast(`已成功执行 ${res.succeeded} 项学习规划变更`);
    } else if (res.succeeded > 0) {
      get().showToast(`已完成 ${res.succeeded} 项，另有 ${res.failed} 项失败，可重试`);
    } else {
      get().showToast(`执行失败：${res.results[0]?.error || '请检查目标项目或任务是否存在'}`);
    }
  },

  handleAiStreamChunk: (chunk) => {
    pendingAiChunks.push(chunk);
    const shouldFlushNow = Boolean(chunk.done || chunk.error);
    const flush = () => {
      if (aiFlushRaf !== null) {
        cancelAnimationFrame(aiFlushRaf);
        aiFlushRaf = null;
      }
      const batch = pendingAiChunks;
      pendingAiChunks = [];
      if (batch.length === 0) return;

      set((s) => {
        let nextMessages = s.aiMessages;
        let cloned = false;
        let nextStreamingId = s.aiStreamingRequestId;

        for (const item of batch) {
          const idx = nextMessages.findIndex((m) => m.id === item.requestId);
          if (idx === -1) {
            if (item.done && nextStreamingId === item.requestId) {
              nextStreamingId = null;
            }
            continue;
          }
          if (!cloned) {
            nextMessages = [...nextMessages];
            cloned = true;
          }
          const cur = nextMessages[idx];
          nextMessages[idx] = {
            ...cur,
            content: cur.content + (item.deltaContent ?? ''),
            reasoning: (cur.reasoning ?? '') + (item.deltaReasoning ?? ''),
            usage: item.usage ?? cur.usage,
            model: item.model ?? cur.model,
            error: item.error ?? cur.error
          };
          if (item.done && nextStreamingId === item.requestId) {
            nextStreamingId = null;
          }
        }

        return cloned || nextStreamingId !== s.aiStreamingRequestId
          ? { aiMessages: nextMessages, aiStreamingRequestId: nextStreamingId }
          : s;
      });
    };

    if (shouldFlushNow) {
      flush();
    } else if (aiFlushRaf === null) {
      aiFlushRaf = requestAnimationFrame(flush);
    }
  },

  showToast: (msg) => {
    set({ toastMessage: msg });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      set({ toastMessage: null });
    }, 2400);
  },

  persistPrefsSoon: () => {
    if (!get().workspaceRoot) return;
    if (prefsSaveTimer) clearTimeout(prefsSaveTimer);
    prefsSaveTimer = setTimeout(() => {
      const s = get();
      if (!s.workspaceRoot) return;
      const prefs: WorkspacePrefs = {
        themeId: s.themeId,
        customCanvasColor: s.customCanvasColor,
        density: s.density,
        leftSidebarWidth: s.leftSidebarWidth,
        rightSidebarWidth: s.rightSidebarWidth,
        splitRatio: s.splitRatio,
        leftCollapsed: s.leftCollapsed,
        rightCollapsed: s.rightCollapsed,
        splitEnabled: s.splitEnabled,
        vimEnabled: s.vimEnabled,
        editorViewMode: s.editorViewMode,
        panes: s.panes
      };
      void window.learningAssist.workspace.savePrefs(prefs);
    }, 300);
  }
}));
