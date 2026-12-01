export type ThemeId = 'sky' | 'paper' | 'sage' | 'obsidian' | 'forest' | 'indigo';
export type DensityMode = 'compact' | 'comfortable' | 'spacious';
export type LeftSidebarTab = 'files' | 'search' | 'tags';
export type RightSidebarTab = 'outline' | 'backlinks' | 'annotations';
export type EditorViewMode = 'source' | 'split' | 'preview';
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';

export interface AppSettings {
  appearance: {
    themeId: ThemeId;
    customCanvasColor: string | null;
    density: DensityMode;
    fontSize: number;
    defaultSplitEnabled: boolean;
  };
  editor: {
    vimEnabled: boolean;
    defaultViewMode: EditorViewMode;
    autoSaveDelayMs: number;
    wordWrap: boolean;
    lineNumbers: boolean;
    pasteImageFolder: string;
  };
  reader: {
    defaultPdfScale: number;
    defaultHighlightColor: HighlightColor;
    pomodoroMinutes: number;
  };
  general: {
    restoreLastWorkspace: boolean;
    confirmBeforeDelete: boolean;
  };
}

export interface AppSettingsPatch {
  appearance?: Partial<AppSettings['appearance']>;
  editor?: Partial<AppSettings['editor']>;
  reader?: Partial<AppSettings['reader']>;
  general?: Partial<AppSettings['general']>;
}

export interface FileNode {
  name: string;
  relPath: string;
  kind: 'file' | 'folder';
  ext: string;
  size: number;
  mtimeMs: number;
  children?: FileNode[];
}

export interface SearchHit {
  relPath: string;
  title: string;
  snippet: string;
  tags: string[];
}

export interface TagInfo {
  tag: string;
  count: number;
}

export interface BacklinkItem {
  sourcePath: string;
  sourceTitle: string;
  targetRaw: string;
  targetPage: number | null;
}

export interface PdfAnnotation {
  id: string;
  pdfRelPath: string;
  page: number;
  text: string;
  comment: string;
  color: 'yellow' | 'green' | 'blue' | 'pink';
  createdAt: string;
}

export interface OpenPaneState {
  tabs: string[];
  activeTab: string | null;
}

export interface WorkspacePrefs {
  themeId: ThemeId;
  customCanvasColor: string | null;
  density: DensityMode;
  leftSidebarWidth: number;
  rightSidebarWidth: number;
  splitRatio: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  splitEnabled: boolean;
  vimEnabled: boolean;
  editorViewMode: EditorViewMode;
  panes: {
    left: OpenPaneState;
    right: OpenPaneState;
  };
}

export interface AppInfo {
  lastWorkspacePath: string | null;
  recentWorkspaces: string[];
}

export interface WorkspaceOpenResult {
  rootPath: string;
  tree: FileNode[];
  prefs: WorkspacePrefs;
  tagsByFile: Record<string, string[]>;
}

export interface FsChangeEvent {
  eventType: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';
  relPath: string;
  tree: FileNode[];
  tagsByFile: Record<string, string[]>;
}

export interface LearningAssistAPI {
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    isMaximized: () => Promise<boolean>;
    close: () => Promise<void>;
    onMaximizedChange: (cb: (isMaximized: boolean) => void) => () => void;
  };
  workspace: {
    getAppInfo: () => Promise<AppInfo>;
    pickDirectory: () => Promise<string | null>;
    open: (rootPath: string) => Promise<WorkspaceOpenResult>;
    close: () => Promise<void>;
    createSample: (targetDir?: string) => Promise<WorkspaceOpenResult | null>;
    getTree: () => Promise<FileNode[]>;
    savePrefs: (prefs: WorkspacePrefs) => Promise<void>;
    onFsChanged: (cb: (payload: FsChangeEvent) => void) => () => void;
  };
  fs: {
    readText: (relPath: string) => Promise<string>;
    writeText: (relPath: string, content: string) => Promise<{ mtimeMs: number }>;
    readBinary: (relPath: string) => Promise<Uint8Array>;
    createFile: (parentRelPath: string, name: string, initialContent?: string) => Promise<string>;
    createFolder: (parentRelPath: string, name: string) => Promise<string>;
    renameEntry: (oldRelPath: string, newName: string) => Promise<string>;
    moveEntry: (srcRelPath: string, destFolderRelPath: string) => Promise<string>;
    deleteEntry: (relPath: string) => Promise<void>;
    savePastedImage: (
      noteRelPath: string,
      base64Data: string,
      ext: string,
      folderName?: string
    ) => Promise<string>;
  };
  settings: {
    get: () => Promise<AppSettings>;
    update: (patch: AppSettingsPatch) => Promise<AppSettings>;
    reset: () => Promise<AppSettings>;
  };
  db: {
    search: (query: string) => Promise<SearchHit[]>;
    getAllTags: () => Promise<TagInfo[]>;
    getFileTags: (relPath: string) => Promise<string[]>;
    setFileTags: (relPath: string, tags: string[]) => Promise<string[]>;
    getFilesByTag: (tag: string) => Promise<string[]>;
    getBacklinks: (relPath: string) => Promise<BacklinkItem[]>;
    reindex: () => Promise<number>;
  };
  annotations: {
    list: (pdfRelPath: string) => Promise<PdfAnnotation[]>;
    save: (pdfRelPath: string, items: PdfAnnotation[]) => Promise<void>;
  };
  shell: {
    openExternalEditor: (relPath: string) => Promise<void>;
    revealInExplorer: (relPath: string) => Promise<void>;
  };
}

declare global {
  interface Window {
    learningAssist: LearningAssistAPI;
  }
}
