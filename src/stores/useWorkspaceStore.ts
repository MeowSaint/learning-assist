import { create } from 'zustand';
import type {
  AppInfo,
  AppSettings,
  AppSettingsPatch,
  DensityMode,
  EditorViewMode,
  FileNode,
  LeftSidebarTab,
  OpenPaneState,
  PdfAnnotation,
  RightSidebarTab,
  ThemeId,
  WorkspaceOpenResult,
  WorkspacePrefs
} from '../types/ipc';
import { applyAppAppearance } from '../styles/themes';

export type PaneId = 'left' | 'right';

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

export interface WorkspaceStoreState {
  // App & Workspace
  appInfo: AppInfo;
  settings: AppSettings;
  settingsModalOpen: boolean;
  workspaceRoot: string | null;
  tree: FileNode[];
  tagsByFile: Record<string, string[]>;
  loadingWorkspace: boolean;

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

  // Pomodoro
  pomoRunning: boolean;
  pomoSec: number;

  // Toast
  toastMessage: string | null;

  // Actions
  initApp: () => Promise<void>;
  openDirectoryDialog: () => Promise<void>;
  openWorkspace: (rootPath: string) => Promise<void>;
  closeWorkspace: () => Promise<void>;
  createSampleWorkspace: () => Promise<void>;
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

  togglePomodoro: () => void;
  resetPomodoro: () => void;
  tickPomodoro: () => void;

  showToast: (msg: string) => void;
  persistPrefsSoon: () => void;
}

function hydrateResult(
  set: (partial: Partial<WorkspaceStoreState>) => void,
  res: WorkspaceOpenResult,
  settings: AppSettings
) {
  const existingSet = new Set(flattenFiles(res.tree));
  const filterExisting = (tabs: string[]) => tabs.filter((t) => existingSet.has(t));

  const leftTabs = filterExisting(res.prefs.panes?.left?.tabs ?? []);
  const rightTabs = filterExisting(res.prefs.panes?.right?.tabs ?? []);

  let leftActive = res.prefs.panes?.left?.activeTab ?? null;
  if (leftActive && !existingSet.has(leftActive)) leftActive = leftTabs[0] ?? null;

  let rightActive = res.prefs.panes?.right?.activeTab ?? null;
  if (rightActive && !existingSet.has(rightActive)) rightActive = rightTabs[0] ?? null;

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
    if (loadedSettings.general.restoreLastWorkspace && info.lastWorkspacePath) {
      try {
        await get().openWorkspace(info.lastWorkspacePath);
      } catch {
        // Last workspace may no longer exist; stay on welcome screen
      }
    }
  },

  openDirectoryDialog: async () => {
    const dir = await window.learningAssist.workspace.pickDirectory();
    if (dir) {
      await get().openWorkspace(dir);
    }
  },

  openWorkspace: async (rootPath: string) => {
    set({ loadingWorkspace: true });
    try {
      const res = await window.learningAssist.workspace.open(rootPath);
      hydrateResult(set, res, get().settings);
      const info = await window.learningAssist.workspace.getAppInfo();
      set({ appInfo: info });
      get().showToast(`已打开工作区：${res.rootPath}`);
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
      zenMode: false
    });
    get().showToast('已返回初始欢迎页');
  },

  createSampleWorkspace: async () => {
    set({ loadingWorkspace: true });
    try {
      const res = await window.learningAssist.workspace.createSample();
      if (res) {
        hydrateResult(set, res, get().settings);
        const info = await window.learningAssist.workspace.getAppInfo();
        set({ appInfo: info });
        get().showToast('已生成并打开示例学习工作区！');
      }
    } finally {
      set({ loadingWorkspace: false });
    }
  },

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
    set((s) => ({
      dirtyFiles: { ...s.dirtyFiles, [relPath]: dirty }
    }));
  },

  setLiveNoteContent: (relPath, content) => {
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

  setCursorStatus: (status) => set({ cursorStatus: status }),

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

  togglePomodoro: () => {
    const running = !get().pomoRunning;
    set({ pomoRunning: running });
    get().showToast(running ? '专注番茄钟已开始' : '番茄钟已暂停');
  },

  resetPomodoro: () => {
    const mins = get().settings.reader.pomodoroMinutes;
    set({ pomoRunning: false, pomoSec: mins * 60 });
  },

  tickPomodoro: () => {
    const { pomoRunning, pomoSec, settings } = get();
    if (!pomoRunning) return;
    const mins = settings.reader.pomodoroMinutes;
    if (pomoSec <= 1) {
      set({ pomoRunning: false, pomoSec: mins * 60 });
      get().showToast(`本次 ${mins} 分钟专注番茄钟已完成！`);
    } else {
      set({ pomoSec: pomoSec - 1 });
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
