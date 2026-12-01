export type ThemeId = 'sky' | 'paper' | 'sage' | 'obsidian' | 'forest' | 'indigo';
export type DensityMode = 'compact' | 'comfortable' | 'spacious';
export type LeftSidebarTab = 'files' | 'search' | 'tags';
export type RightSidebarTab = 'outline' | 'backlinks' | 'annotations';
export type EditorViewMode = 'source' | 'split' | 'preview';
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';
export type TexCompilerPreference = 'auto' | 'latexmk' | 'xelatex' | 'tectonic' | 'pdflatex';
export type OfficeViewPreference = 'auto' | 'fast' | 'pdf';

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
  toolchain: {
    texCompiler: TexCompilerPreference;
    customTexBinDir: string;
    customSofficePath: string;
    officeDefaultView: OfficeViewPreference;
  };
}

export interface AppSettingsPatch {
  appearance?: Partial<AppSettings['appearance']>;
  editor?: Partial<AppSettings['editor']>;
  reader?: Partial<AppSettings['reader']>;
  general?: Partial<AppSettings['general']>;
  toolchain?: Partial<AppSettings['toolchain']>;
}

export interface ToolchainStatus {
  tex: {
    available: boolean;
    preferredBin: string | null;
    compilers: {
      tectonic: string | null;
      latexmk: string | null;
      xelatex: string | null;
      pdflatex: string | null;
    };
    synctex: string | null;
  };
  libreoffice: {
    available: boolean;
    sofficePath: string | null;
  };
}

export interface LatexCompileResult {
  success: boolean;
  compilerUsed: string;
  pdfCacheRelPath: string | null;
  durationMs: number;
  log: string;
  errors: Array<{ line: number | null; message: string }>;
}

export interface SyncTexForwardResult {
  ok: boolean;
  page: number | null;
}

export interface SyncTexInverseResult {
  ok: boolean;
  texRelPath: string | null;
  line: number | null;
}

export interface PptxSlideData {
  index: number;
  title: string;
  paragraphs: string[];
  notes: string;
  images: Array<{ name: string; dataUrl: string }>;
}

export type OfficeFallbackData =
  | {
      kind: 'docx';
      html: string;
      text: string;
      warnings: string[];
    }
  | {
      kind: 'pptx';
      slides: PptxSlideData[];
      text: string;
    };

export interface OfficeConvertResult {
  ok: boolean;
  pdfCacheRelPath: string | null;
  cached: boolean;
  error?: string;
}

export interface RenameMoveResult {
  newRelPath: string;
  repairedFiles: string[];
  repairedCount: number;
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
    renameEntry: (oldRelPath: string, newName: string) => Promise<RenameMoveResult>;
    moveEntry: (srcRelPath: string, destFolderRelPath: string) => Promise<RenameMoveResult>;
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
  toolchain: {
    detect: () => Promise<ToolchainStatus>;
    compileLatex: (texRelPath: string) => Promise<LatexCompileResult>;
    synctexForward: (
      texRelPath: string,
      line: number,
      col: number,
      pdfCacheRelPath: string
    ) => Promise<SyncTexForwardResult>;
    synctexInverse: (
      pdfCacheRelPath: string,
      page: number,
      x: number,
      y: number
    ) => Promise<SyncTexInverseResult>;
    parseOffice: (relPath: string) => Promise<OfficeFallbackData>;
    convertOfficeToPdf: (relPath: string) => Promise<OfficeConvertResult>;
    readCacheBinary: (cacheRelPath: string) => Promise<Uint8Array>;
  };
}

declare global {
  interface Window {
    learningAssist: LearningAssistAPI;
  }
}
