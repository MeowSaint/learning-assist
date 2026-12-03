import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AiChatRequest,
  AiProviderId,
  AiStreamChunk,
  AppSettingsPatch,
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
  WorkspaceIndexStatusEvent,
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
    removeRecent: (rootPath: string) => ipcRenderer.invoke('workspace:removeRecent', rootPath),
    getTree: () => ipcRenderer.invoke('workspace:getTree'),
    savePrefs: (prefs: WorkspacePrefs) => ipcRenderer.invoke('workspace:savePrefs', prefs),
    onFsChanged: (cb) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: FsChangeEvent) => cb(payload);
      ipcRenderer.on('workspace:fs-changed', listener);
      return () => ipcRenderer.removeListener('workspace:fs-changed', listener);
    },
    onIndexStatus: (cb) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: WorkspaceIndexStatusEvent) => cb(payload);
      ipcRenderer.on('workspace:index-status', listener);
      return () => ipcRenderer.removeListener('workspace:index-status', listener);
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
  utils: {
    getPathForFile: (file: File) => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return '';
      }
    }
  }
};

contextBridge.exposeInMainWorld('learningAssist', api);
