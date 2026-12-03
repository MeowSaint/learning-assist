import { contextBridge, ipcRenderer } from 'electron';
import type {
  AiChatRequest,
  AiProviderId,
  AiStreamChunk,
  AppSettingsPatch,
  BrowserBounds,
  BrowserDownloadItem,
  BrowserSelectionEvent,
  BrowserTabState,
  CreateMilestoneInput,
  CreateProjectInput,
  CreateTaskInput,
  FsChangeEvent,
  LearningAssistAPI,
  LogSessionInput,
  PdfAnnotation,
  TaskDatePatch,
  UpdateMilestoneInput,
  UpdateProjectInput,
  UpdateTaskInput,
  WorkspacePrefs
} from '../src/types/ipc.js';

const api: LearningAssistAPI = {
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    close: () => ipcRenderer.invoke('window:close'),
    onMaximizedChange: (cb) => {
      const listener = (_event: Electron.IpcRendererEvent, isMaximized: boolean) => cb(isMaximized);
      ipcRenderer.on('window:maximized-changed', listener);
      return () => ipcRenderer.removeListener('window:maximized-changed', listener);
    }
  },
  workspace: {
    getAppInfo: () => ipcRenderer.invoke('workspace:getAppInfo'),
    pickDirectory: () => ipcRenderer.invoke('workspace:pickDirectory'),
    open: (rootPath: string) => ipcRenderer.invoke('workspace:open', rootPath),
    close: () => ipcRenderer.invoke('workspace:close'),
    createSample: (targetDir?: string) => ipcRenderer.invoke('workspace:createSample', targetDir),
    getTree: () => ipcRenderer.invoke('workspace:getTree'),
    savePrefs: (prefs: WorkspacePrefs) => ipcRenderer.invoke('workspace:savePrefs', prefs),
    onFsChanged: (cb) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: FsChangeEvent) => cb(payload);
      ipcRenderer.on('workspace:fs-changed', listener);
      return () => ipcRenderer.removeListener('workspace:fs-changed', listener);
    }
  },
  fs: {
    readText: (relPath: string) => ipcRenderer.invoke('fs:readText', relPath),
    writeText: (relPath: string, content: string) => ipcRenderer.invoke('fs:writeText', relPath, content),
    readBinary: (relPath: string) => ipcRenderer.invoke('fs:readBinary', relPath),
    createFile: (parentRelPath: string, name: string, initialContent?: string) =>
      ipcRenderer.invoke('fs:createFile', parentRelPath, name, initialContent),
    createFolder: (parentRelPath: string, name: string) =>
      ipcRenderer.invoke('fs:createFolder', parentRelPath, name),
    renameEntry: (oldRelPath: string, newName: string) =>
      ipcRenderer.invoke('fs:renameEntry', oldRelPath, newName),
    moveEntry: (srcRelPath: string, destFolderRelPath: string) =>
      ipcRenderer.invoke('fs:moveEntry', srcRelPath, destFolderRelPath),
    deleteEntry: (relPath: string) => ipcRenderer.invoke('fs:deleteEntry', relPath),
    savePastedImage: (noteRelPath: string, base64Data: string, ext: string, folderName?: string) =>
      ipcRenderer.invoke('fs:savePastedImage', noteRelPath, base64Data, ext, folderName)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch: AppSettingsPatch) => ipcRenderer.invoke('settings:update', patch),
    reset: () => ipcRenderer.invoke('settings:reset')
  },
  db: {
    search: (query: string) => ipcRenderer.invoke('db:search', query),
    getAllTags: () => ipcRenderer.invoke('db:getAllTags'),
    getFileTags: (relPath: string) => ipcRenderer.invoke('db:getFileTags', relPath),
    setFileTags: (relPath: string, tags: string[]) => ipcRenderer.invoke('db:setFileTags', relPath, tags),
    getFilesByTag: (tag: string) => ipcRenderer.invoke('db:getFilesByTag', tag),
    getBacklinks: (relPath: string) => ipcRenderer.invoke('db:getBacklinks', relPath),
    reindex: () => ipcRenderer.invoke('db:reindex')
  },
  annotations: {
    list: (pdfRelPath: string) => ipcRenderer.invoke('annotations:list', pdfRelPath),
    save: (pdfRelPath: string, items: PdfAnnotation[]) =>
      ipcRenderer.invoke('annotations:save', pdfRelPath, items)
  },
  shell: {
    openExternalEditor: (relPath: string) => ipcRenderer.invoke('shell:openExternalEditor', relPath),
    revealInExplorer: (relPath: string) => ipcRenderer.invoke('shell:revealInExplorer', relPath)
  },
  toolchain: {
    detect: () => ipcRenderer.invoke('toolchain:detect'),
    compileLatex: (texRelPath: string) => ipcRenderer.invoke('toolchain:compileLatex', texRelPath),
    synctexForward: (texRelPath: string, line: number, col: number, pdfCacheRelPath: string) =>
      ipcRenderer.invoke('toolchain:synctexForward', texRelPath, line, col, pdfCacheRelPath),
    synctexInverse: (pdfCacheRelPath: string, page: number, x: number, y: number) =>
      ipcRenderer.invoke('toolchain:synctexInverse', pdfCacheRelPath, page, x, y),
    parseOffice: (relPath: string) => ipcRenderer.invoke('toolchain:parseOffice', relPath),
    convertOfficeToPdf: (relPath: string) => ipcRenderer.invoke('toolchain:convertOfficeToPdf', relPath),
    readCacheBinary: (cacheRelPath: string) =>
      ipcRenderer.invoke('toolchain:readCacheBinary', cacheRelPath)
  },
  planner: {
    getSnapshot: () => ipcRenderer.invoke('planner:getSnapshot'),
    createProject: (input: CreateProjectInput) => ipcRenderer.invoke('planner:createProject', input),
    updateProject: (input: UpdateProjectInput) => ipcRenderer.invoke('planner:updateProject', input),
    deleteProject: (id: string) => ipcRenderer.invoke('planner:deleteProject', id),
    createMilestone: (input: CreateMilestoneInput) =>
      ipcRenderer.invoke('planner:createMilestone', input),
    updateMilestone: (input: UpdateMilestoneInput) =>
      ipcRenderer.invoke('planner:updateMilestone', input),
    deleteMilestone: (id: string) => ipcRenderer.invoke('planner:deleteMilestone', id),
    createTask: (input: CreateTaskInput) => ipcRenderer.invoke('planner:createTask', input),
    updateTask: (input: UpdateTaskInput) => ipcRenderer.invoke('planner:updateTask', input),
    deleteTask: (id: string) => ipcRenderer.invoke('planner:deleteTask', id),
    batchCreateTasks: (inputs: CreateTaskInput[]) =>
      ipcRenderer.invoke('planner:batchCreateTasks', inputs),
    batchUpdateTaskDates: (patches: TaskDatePatch[]) =>
      ipcRenderer.invoke('planner:batchUpdateTaskDates', patches),
    logSession: (input: LogSessionInput) => ipcRenderer.invoke('planner:logSession', input)
  },
  ai: {
    getSecretStatus: () => ipcRenderer.invoke('ai:getSecretStatus'),
    setSecret: (provider: AiProviderId, secret: string) =>
      ipcRenderer.invoke('ai:setSecret', provider, secret),
    checkHealth: (provider: AiProviderId) => ipcRenderer.invoke('ai:checkHealth', provider),
    listModels: (provider: AiProviderId) => ipcRenderer.invoke('ai:listModels', provider),
    startStream: (request: AiChatRequest) => ipcRenderer.invoke('ai:startStream', request),
    abortStream: (requestId: string) => ipcRenderer.invoke('ai:abortStream', requestId),
    onStreamChunk: (cb: (chunk: AiStreamChunk) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, chunk: AiStreamChunk) => cb(chunk);
      ipcRenderer.on('ai:stream-chunk', listener);
      return () => ipcRenderer.removeListener('ai:stream-chunk', listener);
    }
  },
  browser: {
    getTabs: () => ipcRenderer.invoke('browser:getTabs'),
    createTab: (url?: string) => ipcRenderer.invoke('browser:createTab', url),
    activateTab: (tabId: string) => ipcRenderer.invoke('browser:activateTab', tabId),
    closeTab: (tabId: string) => ipcRenderer.invoke('browser:closeTab', tabId),
    navigate: (url: string, tabId?: string) => ipcRenderer.invoke('browser:navigate', url, tabId),
    goBack: (tabId?: string) => ipcRenderer.invoke('browser:goBack', tabId),
    goForward: (tabId?: string) => ipcRenderer.invoke('browser:goForward', tabId),
    reload: (tabId?: string) => ipcRenderer.invoke('browser:reload', tabId),
    setZoom: (factor: number, tabId?: string) => ipcRenderer.invoke('browser:setZoom', factor, tabId),
    findInPage: (query: string, forward?: boolean, tabId?: string) =>
      ipcRenderer.invoke('browser:findInPage', query, forward, tabId),
    stopFindInPage: (tabId?: string) => ipcRenderer.invoke('browser:stopFindInPage', tabId),
    toggleDevTools: (tabId?: string) => ipcRenderer.invoke('browser:toggleDevTools', tabId),
    setBounds: (bounds: BrowserBounds) => ipcRenderer.invoke('browser:setBounds', bounds),
    setVisible: (visible: boolean) => ipcRenderer.invoke('browser:setVisible', visible),
    setDownloadTargetDir: (relDir: string) =>
      ipcRenderer.invoke('browser:setDownloadTargetDir', relDir),
    clipPage: (clipsDirRel?: string) => ipcRenderer.invoke('browser:clipPage', clipsDirRel),
    extractPageContext: () => ipcRenderer.invoke('browser:extractPageContext'),
    listBookmarks: () => ipcRenderer.invoke('browser:listBookmarks'),
    addBookmark: (title: string, url: string) =>
      ipcRenderer.invoke('browser:addBookmark', title, url),
    deleteBookmark: (id: string) => ipcRenderer.invoke('browser:deleteBookmark', id),
    onTabsChanged: (
      cb: (payload: { tabs: BrowserTabState[]; activeTabId: string | null }) => void
    ) => {
      const listener = (
        _e: Electron.IpcRendererEvent,
        payload: { tabs: BrowserTabState[]; activeTabId: string | null }
      ) => cb(payload);
      ipcRenderer.on('browser:tabs-changed', listener);
      return () => ipcRenderer.removeListener('browser:tabs-changed', listener);
    },
    onDownloadUpdated: (cb: (item: BrowserDownloadItem) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, item: BrowserDownloadItem) => cb(item);
      ipcRenderer.on('browser:download-updated', listener);
      return () => ipcRenderer.removeListener('browser:download-updated', listener);
    },
    onSelectionAction: (cb: (ev: BrowserSelectionEvent) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, ev: BrowserSelectionEvent) => cb(ev);
      ipcRenderer.on('browser:selection-action', listener);
      return () => ipcRenderer.removeListener('browser:selection-action', listener);
    }
  }
};

contextBridge.exposeInMainWorld('learningAssist', api);
