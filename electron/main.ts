import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, shell } from 'electron';
import type { FSWatcher } from 'chokidar';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  AiChatRequest,
  AiProviderId,
  AppInfo,
  AppSettings,
  AppSettingsPatch,
  BrowserBounds,
  CreateMilestoneInput,
  CreateProjectInput,
  CreateTaskInput,
  LogSessionInput,
  PdfAnnotation,
  TaskDatePatch,
  UpdateMilestoneInput,
  UpdateProjectInput,
  UpdateTaskInput,
  WorkspaceOpenResult,
  WorkspacePrefs
} from '../src/types/ipc.js';
import { DbService } from './services/dbService.js';
import { SecretStore } from './services/secretService.js';
import { AiService } from './services/ai/aiService.js';
import { BrowserService } from './services/browserService.js';
import {
  DEFAULT_APP_SETTINGS,
  THEME_CANVAS_COLORS,
  loadAppSettings,
  resetAppSettings,
  updateAppSettings
} from './services/settingsService.js';
import { repairMarkdownLinksOnMove } from './services/linkService.js';
import {
  compileLatex,
  convertOfficeToPdf,
  detectToolchains,
  parseOfficeDocument,
  readCacheBinary as readToolchainCacheBinary,
  synctexForward,
  synctexInverse
} from './services/toolchainService.js';
import {
  buildFileTree,
  createFileEntry,
  createFolderEntry,
  createWorkspaceWatcher,
  deleteEntry,
  loadAnnotations,
  loadWorkspacePrefs,
  moveEntry,
  readBinaryFile,
  readTextFile,
  renameEntry,
  resolveSafePath,
  saveAnnotations,
  savePastedImage,
  saveWorkspacePrefs,
  toPosixRel,
  writeTextFile
} from './services/fileService.js';
import { createSampleWorkspace } from './services/sampleVault.js';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'la-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

const dbService = new DbService();
let mainWindow: BrowserWindow | null = null;
let currentWorkspaceRoot: string | null = null;
let workspaceWatcher: FSWatcher | null = null;
let cachedSettings: AppSettings = DEFAULT_APP_SETTINGS;
let secretStore: SecretStore;
let aiService: AiService;
let browserService: BrowserService;
const recentSelfWrites = new Map<string, number>();

function getAppConfigPath(): string {
  return path.join(app.getPath('userData'), 'app-config.json');
}

function getAppSettingsPath(): string {
  return path.join(app.getPath('userData'), 'app-settings.json');
}

function getAppSecretsPath(): string {
  return path.join(app.getPath('userData'), 'secrets.json');
}

async function readAppInfo(): Promise<AppInfo> {
  try {
    const raw = await fs.readFile(getAppConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppInfo>;
    return {
      lastWorkspacePath: parsed.lastWorkspacePath ?? null,
      recentWorkspaces: Array.isArray(parsed.recentWorkspaces) ? parsed.recentWorkspaces : []
    };
  } catch {
    return { lastWorkspacePath: null, recentWorkspaces: [] };
  }
}

async function recordRecentWorkspace(rootPath: string): Promise<void> {
  const info = await readAppInfo();
  const nextRecent = [rootPath, ...info.recentWorkspaces.filter((p) => p !== rootPath)].slice(0, 8);
  await fs.mkdir(path.dirname(getAppConfigPath()), { recursive: true });
  await fs.writeFile(
    getAppConfigPath(),
    JSON.stringify({ lastWorkspacePath: rootPath, recentWorkspaces: nextRecent }, null, 2),
    'utf8'
  );
}

async function clearLastWorkspace(): Promise<void> {
  const info = await readAppInfo();
  await fs.mkdir(path.dirname(getAppConfigPath()), { recursive: true });
  await fs.writeFile(
    getAppConfigPath(),
    JSON.stringify({ lastWorkspacePath: null, recentWorkspaces: info.recentWorkspaces }, null, 2),
    'utf8'
  );
}

async function closeWorkspaceInternal(): Promise<void> {
  browserService?.disposeAll();
  if (workspaceWatcher) {
    await workspaceWatcher.close();
    workspaceWatcher = null;
  }
  dbService.close();
  currentWorkspaceRoot = null;
  await clearLastWorkspace();
}

function requireWorkspaceRoot(): string {
  if (!currentWorkspaceRoot) {
    throw new Error('No active workspace opened');
  }
  return currentWorkspaceRoot;
}

async function openWorkspaceInternal(rootPath: string): Promise<WorkspaceOpenResult> {
  const resolved = path.resolve(rootPath);
  const stat = await fs.stat(resolved);
  if (!stat.isDirectory()) {
    throw new Error(`Not a directory: ${resolved}`);
  }

  if (workspaceWatcher) {
    await workspaceWatcher.close();
    workspaceWatcher = null;
  }

  currentWorkspaceRoot = resolved;
  await dbService.openWorkspace(resolved);
  await dbService.reindexAll(resolved);

  const appSettings = await loadAppSettings(getAppSettingsPath());
  const prefs = await loadWorkspacePrefs(resolved, appSettings);
  const tree = await buildFileTree(resolved);
  const tagsByFile = dbService.getTagsMap();
  await recordRecentWorkspace(resolved);

  let fsDebounce: NodeJS.Timeout | null = null;
  let lastEvent: { eventType: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir'; relPath: string } = {
    eventType: 'change',
    relPath: ''
  };

  workspaceWatcher = createWorkspaceWatcher(resolved, (eventType, relPath) => {
    const normRel = toPosixRel(relPath);
    if (eventType === 'change') {
      const wroteAt = recentSelfWrites.get(normRel);
      if (wroteAt !== undefined && Date.now() - wroteAt < 1200) {
        recentSelfWrites.delete(normRel);
        return;
      }
    }
    lastEvent = { eventType, relPath };
    if (fsDebounce) clearTimeout(fsDebounce);
    fsDebounce = setTimeout(async () => {
      if (!currentWorkspaceRoot || currentWorkspaceRoot !== resolved) return;
      try {
        if (lastEvent.eventType === 'unlink' || lastEvent.eventType === 'unlinkDir') {
          dbService.removeFile(lastEvent.relPath);
        } else if (lastEvent.eventType === 'add' || lastEvent.eventType === 'change') {
          await dbService.upsertFile(resolved, lastEvent.relPath);
        } else {
          await dbService.reindexAll(resolved);
        }
        const nextTree = await buildFileTree(resolved);
        const nextTags = dbService.getTagsMap();
        mainWindow?.webContents.send('workspace:fs-changed', {
          eventType: lastEvent.eventType,
          relPath: lastEvent.relPath,
          tree: nextTree,
          tagsByFile: nextTags
        });
      } catch (err) {
        console.error('[watcher] sync error:', err);
      }
    }, 220);
  });

  return {
    rootPath: resolved,
    tree,
    prefs,
    tagsByFile
  };
}

function createMainWindow(backgroundColor: string): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    title: 'learningAssist',
    backgroundColor,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', false);
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize();
  });
  ipcMain.handle('window:toggleMaximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });
  ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false);
  ipcMain.handle('window:close', () => {
    mainWindow?.close();
  });

  ipcMain.handle('workspace:getAppInfo', () => readAppInfo());
  ipcMain.handle('workspace:pickDirectory', async () => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      properties: ['openDirectory', 'createDirectory'],
      title: '选择学习工作区目录'
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });
  ipcMain.handle('workspace:open', (_e, rootPath: string) => openWorkspaceInternal(rootPath));
  ipcMain.handle('workspace:close', () => closeWorkspaceInternal());
  ipcMain.handle('workspace:createSample', async (_e, targetDir?: string) => {
    let dir = targetDir;
    if (!dir) {
      const defaultParent = path.join(app.getPath('documents'), 'learningAssist_SampleVault');
      const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: app.getPath('documents'),
        title: '选择示例学习库保存目录（或取消以使用默认文档目录）'
      });
      dir = !res.canceled && res.filePaths[0] ? res.filePaths[0] : defaultParent;
    }
    await createSampleWorkspace(dir);
    const result = await openWorkspaceInternal(dir);
    // Attach helpful initial tags for sample files
    dbService.setFileTags('01_线性代数强化/notes/特征值笔记.md', ['线性代数', '高频考点']);
    dbService.setFileTags('01_线性代数强化/notes/正交对角化证明.tex', ['LaTeX', '线性代数']);
    dbService.setFileTags('01_线性代数强化/resources/线性代数第3章.pdf', ['教材', '线性代数']);
    dbService.setFileTags('01_线性代数强化/resources/矩阵复习讲义.pptx', ['讲义', 'PPT']);
    dbService.setFileTags('01_线性代数强化/resources/线性代数习题要点.docx', ['习题']);
    dbService.setFileTags('01_线性代数强化/notes/快速入门指南.md', ['指南']);
    dbService.seedSampleProjectIfEmpty();
    dbService.seedDefaultBookmarksIfEmpty();
    result.tagsByFile = dbService.getTagsMap();
    if (result.prefs.panes.left.tabs.length === 0 && result.prefs.panes.right.tabs.length === 0) {
      result.prefs.splitEnabled = true;
      result.prefs.panes.left = {
        tabs: ['01_线性代数强化/resources/线性代数第3章.pdf'],
        activeTab: '01_线性代数强化/resources/线性代数第3章.pdf'
      };
      result.prefs.panes.right = {
        tabs: ['01_线性代数强化/notes/特征值笔记.md', '01_线性代数强化/notes/快速入门指南.md'],
        activeTab: '01_线性代数强化/notes/特征值笔记.md'
      };
      await saveWorkspacePrefs(dir, result.prefs);
    }
    return result;
  });
  ipcMain.handle('workspace:getTree', () => buildFileTree(requireWorkspaceRoot()));
  ipcMain.handle('workspace:savePrefs', (_e, prefs: WorkspacePrefs) =>
    saveWorkspacePrefs(requireWorkspaceRoot(), prefs)
  );

  ipcMain.handle('fs:readText', (_e, relPath: string) =>
    readTextFile(requireWorkspaceRoot(), relPath)
  );
  ipcMain.handle('fs:writeText', async (_e, relPath: string, content: string) => {
    const root = requireWorkspaceRoot();
    recentSelfWrites.set(toPosixRel(relPath), Date.now());
    const res = await writeTextFile(root, relPath, content);
    await dbService.upsertFile(root, relPath);
    return res;
  });
  ipcMain.handle('fs:readBinary', (_e, relPath: string) =>
    readBinaryFile(requireWorkspaceRoot(), relPath)
  );
  ipcMain.handle('fs:createFile', async (_e, parentRelPath: string, name: string, initialContent = '') => {
    const root = requireWorkspaceRoot();
    const relPath = await createFileEntry(root, parentRelPath, name, initialContent);
    await dbService.upsertFile(root, relPath);
    return relPath;
  });
  ipcMain.handle('fs:createFolder', async (_e, parentRelPath: string, name: string) => {
    const root = requireWorkspaceRoot();
    return createFolderEntry(root, parentRelPath, name);
  });
  ipcMain.handle('fs:renameEntry', async (_e, oldRelPath: string, newName: string) => {
    const root = requireWorkspaceRoot();
    const newRelPath = await renameEntry(root, oldRelPath, newName);
    dbService.renameFilePath(oldRelPath, newRelPath);
    const stat = await fs.stat(resolveSafePath(root, newRelPath));
    const repairedFiles = await repairMarkdownLinksOnMove(
      root,
      oldRelPath,
      newRelPath,
      stat.isDirectory()
    );
    for (const f of repairedFiles) {
      await dbService.upsertFile(root, f);
    }
    return { newRelPath, repairedFiles, repairedCount: repairedFiles.length };
  });
  ipcMain.handle('fs:moveEntry', async (_e, srcRelPath: string, destFolderRelPath: string) => {
    const root = requireWorkspaceRoot();
    const newRelPath = await moveEntry(root, srcRelPath, destFolderRelPath);
    dbService.renameFilePath(srcRelPath, newRelPath);
    const stat = await fs.stat(resolveSafePath(root, newRelPath));
    const repairedFiles = await repairMarkdownLinksOnMove(
      root,
      srcRelPath,
      newRelPath,
      stat.isDirectory()
    );
    for (const f of repairedFiles) {
      await dbService.upsertFile(root, f);
    }
    return { newRelPath, repairedFiles, repairedCount: repairedFiles.length };
  });
  ipcMain.handle('fs:deleteEntry', async (_e, relPath: string) => {
    const root = requireWorkspaceRoot();
    await deleteEntry(root, relPath, (abs) => shell.trashItem(abs));
    dbService.removeFile(relPath);
  });
  ipcMain.handle(
    'fs:savePastedImage',
    (_e, noteRelPath: string, base64Data: string, ext: string, folderName?: string) =>
      savePastedImage(requireWorkspaceRoot(), noteRelPath, base64Data, ext, folderName)
  );

  ipcMain.handle('settings:get', async () => {
    cachedSettings = await loadAppSettings(getAppSettingsPath());
    return cachedSettings;
  });
  ipcMain.handle('settings:update', async (_e, patch: AppSettingsPatch) => {
    cachedSettings = await updateAppSettings(getAppSettingsPath(), patch);
    return cachedSettings;
  });
  ipcMain.handle('settings:reset', async () => {
    cachedSettings = await resetAppSettings(getAppSettingsPath());
    return cachedSettings;
  });

  ipcMain.handle('db:search', (_e, query: string) => dbService.search(query));
  ipcMain.handle('db:getAllTags', () => dbService.getAllTags());
  ipcMain.handle('db:getFileTags', (_e, relPath: string) => dbService.getFileTags(relPath));
  ipcMain.handle('db:setFileTags', (_e, relPath: string, tags: string[]) =>
    dbService.setFileTags(relPath, tags)
  );
  ipcMain.handle('db:getFilesByTag', (_e, tag: string) => dbService.getFilesByTag(tag));
  ipcMain.handle('db:getBacklinks', (_e, relPath: string) => dbService.getBacklinks(relPath));
  ipcMain.handle('db:reindex', () => dbService.reindexAll(requireWorkspaceRoot(), true));

  ipcMain.handle('annotations:list', (_e, pdfRelPath: string) =>
    loadAnnotations(requireWorkspaceRoot(), pdfRelPath)
  );
  ipcMain.handle('annotations:save', (_e, pdfRelPath: string, items: PdfAnnotation[]) =>
    saveAnnotations(requireWorkspaceRoot(), pdfRelPath, items)
  );

  ipcMain.handle('shell:openExternalEditor', async (_e, relPath: string) => {
    const abs = resolveSafePath(requireWorkspaceRoot(), relPath);
    const errMsg = await shell.openPath(abs);
    if (errMsg) throw new Error(errMsg);
  });
  ipcMain.handle('shell:revealInExplorer', (_e, relPath: string) => {
    const abs = resolveSafePath(requireWorkspaceRoot(), relPath);
    shell.showItemInFolder(abs);
  });

  ipcMain.handle('toolchain:detect', async () => {
    const s = await loadAppSettings(getAppSettingsPath());
    return detectToolchains(s.toolchain.customTexBinDir, s.toolchain.customSofficePath);
  });
  ipcMain.handle('toolchain:compileLatex', async (_e, texRelPath: string) => {
    const s = await loadAppSettings(getAppSettingsPath());
    return compileLatex(
      requireWorkspaceRoot(),
      texRelPath,
      s.toolchain.texCompiler,
      s.toolchain.customTexBinDir
    );
  });
  ipcMain.handle(
    'toolchain:synctexForward',
    async (_e, texRelPath: string, line: number, col: number, pdfCacheRelPath: string) => {
      const s = await loadAppSettings(getAppSettingsPath());
      return synctexForward(
        requireWorkspaceRoot(),
        texRelPath,
        line,
        col,
        pdfCacheRelPath,
        s.toolchain.customTexBinDir
      );
    }
  );
  ipcMain.handle(
    'toolchain:synctexInverse',
    async (_e, pdfCacheRelPath: string, page: number, x: number, y: number) => {
      const s = await loadAppSettings(getAppSettingsPath());
      return synctexInverse(
        requireWorkspaceRoot(),
        pdfCacheRelPath,
        page,
        x,
        y,
        s.toolchain.customTexBinDir
      );
    }
  );
  ipcMain.handle('toolchain:parseOffice', (_e, relPath: string) =>
    parseOfficeDocument(requireWorkspaceRoot(), relPath)
  );
  ipcMain.handle('toolchain:convertOfficeToPdf', async (_e, relPath: string) => {
    const s = await loadAppSettings(getAppSettingsPath());
    return convertOfficeToPdf(requireWorkspaceRoot(), relPath, s.toolchain.customSofficePath);
  });
  ipcMain.handle('toolchain:readCacheBinary', (_e, cacheRelPath: string) =>
    readToolchainCacheBinary(requireWorkspaceRoot(), cacheRelPath)
  );

  ipcMain.handle('planner:getSnapshot', () => dbService.getPlannerSnapshot());
  ipcMain.handle('planner:createProject', (_e, input: CreateProjectInput) =>
    dbService.createProject(input)
  );
  ipcMain.handle('planner:updateProject', (_e, input: UpdateProjectInput) =>
    dbService.updateProject(input)
  );
  ipcMain.handle('planner:deleteProject', (_e, id: string) => dbService.deleteProject(id));
  ipcMain.handle('planner:createMilestone', (_e, input: CreateMilestoneInput) =>
    dbService.createMilestone(input)
  );
  ipcMain.handle('planner:updateMilestone', (_e, input: UpdateMilestoneInput) =>
    dbService.updateMilestone(input)
  );
  ipcMain.handle('planner:deleteMilestone', (_e, id: string) => dbService.deleteMilestone(id));
  ipcMain.handle('planner:createTask', (_e, input: CreateTaskInput) => dbService.createTask(input));
  ipcMain.handle('planner:updateTask', (_e, input: UpdateTaskInput) => dbService.updateTask(input));
  ipcMain.handle('planner:deleteTask', (_e, id: string) => dbService.deleteTask(id));
  ipcMain.handle('planner:batchCreateTasks', (_e, inputs: CreateTaskInput[]) =>
    dbService.batchCreateTasks(inputs)
  );
  ipcMain.handle('planner:batchUpdateTaskDates', (_e, patches: TaskDatePatch[]) =>
    dbService.batchUpdateTaskDates(patches)
  );
  ipcMain.handle('planner:logSession', (_e, input: LogSessionInput) =>
    dbService.logStudySession(input)
  );

  // Phase 4: AI dual-channel hub
  ipcMain.handle('ai:getSecretStatus', () => secretStore.getStatus());
  ipcMain.handle('ai:setSecret', (_e, provider: AiProviderId, secret: string) =>
    secretStore.setSecret(provider, secret)
  );
  ipcMain.handle('ai:checkHealth', async (_e, provider: AiProviderId) => {
    const s = await loadAppSettings(getAppSettingsPath());
    cachedSettings = s;
    return aiService.checkHealth(provider, s);
  });
  ipcMain.handle('ai:listModels', async (_e, provider: AiProviderId) => {
    const s = await loadAppSettings(getAppSettingsPath());
    cachedSettings = s;
    return aiService.listModels(provider, s);
  });
  ipcMain.handle('ai:startStream', async (_e, req: AiChatRequest) => {
    const s = await loadAppSettings(getAppSettingsPath());
    cachedSettings = s;
    void aiService.startStream(req, s, (chunk) => {
      mainWindow?.webContents.send('ai:stream-chunk', chunk);
    });
  });
  ipcMain.handle('ai:abortStream', (_e, requestId: string) => {
    aiService.abortStream(requestId);
  });

  // Phase 4: Built-in WebContentsView Browser & Web Clipper
  ipcMain.handle('browser:getTabs', () => browserService.getTabsSnapshot());
  ipcMain.handle('browser:createTab', (_e, url?: string) => browserService.createTab(url));
  ipcMain.handle('browser:activateTab', (_e, tabId: string) => browserService.activateTab(tabId));
  ipcMain.handle('browser:closeTab', (_e, tabId: string) => browserService.closeTab(tabId));
  ipcMain.handle('browser:navigate', (_e, url: string, tabId?: string) =>
    browserService.navigate(url, tabId)
  );
  ipcMain.handle('browser:goBack', (_e, tabId?: string) => browserService.goBack(tabId));
  ipcMain.handle('browser:goForward', (_e, tabId?: string) => browserService.goForward(tabId));
  ipcMain.handle('browser:reload', (_e, tabId?: string) => browserService.reload(tabId));
  ipcMain.handle('browser:setZoom', (_e, factor: number, tabId?: string) =>
    browserService.setZoom(factor, tabId)
  );
  ipcMain.handle('browser:findInPage', (_e, query: string, forward?: boolean, tabId?: string) =>
    browserService.findInPage(query, forward, tabId)
  );
  ipcMain.handle('browser:stopFindInPage', (_e, tabId?: string) =>
    browserService.stopFindInPage(tabId)
  );
  ipcMain.handle('browser:toggleDevTools', (_e, tabId?: string) =>
    browserService.toggleDevTools(tabId)
  );
  ipcMain.handle('browser:setBounds', (_e, bounds: BrowserBounds) =>
    browserService.setBounds(bounds)
  );
  ipcMain.handle('browser:setVisible', (_e, visible: boolean) =>
    browserService.setVisible(visible)
  );
  ipcMain.handle('browser:setDownloadTargetDir', (_e, relDir: string) =>
    browserService.setDownloadTargetDir(relDir)
  );
  ipcMain.handle('browser:clipPage', (_e, clipsDirRel?: string) =>
    browserService.clipActivePage(clipsDirRel)
  );
  ipcMain.handle('browser:extractPageContext', () => browserService.extractActivePageContext());
  ipcMain.handle('browser:listBookmarks', () => dbService.listBookmarks());
  ipcMain.handle('browser:addBookmark', (_e, title: string, url: string) =>
    dbService.addBookmark(title, url)
  );
  ipcMain.handle('browser:deleteBookmark', (_e, id: string) => dbService.deleteBookmark(id));
}

app.whenReady().then(async () => {
  protocol.handle('la-asset', (request) => {
    if (!currentWorkspaceRoot) {
      return new Response('Workspace not open', { status: 404 });
    }
    try {
      const url = new URL(request.url);
      const rawPath = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      const abs = resolveSafePath(currentWorkspaceRoot, rawPath);
      return net.fetch(pathToFileURL(abs).toString());
    } catch {
      return new Response('Forbidden', { status: 403 });
    }
  });

  const startupSettings = await loadAppSettings(getAppSettingsPath());
  cachedSettings = startupSettings;
  secretStore = new SecretStore(getAppSecretsPath(), safeStorage);
  aiService = new AiService(secretStore);
  browserService = new BrowserService({
    getMainWindow: () => mainWindow,
    getWorkspaceRoot: () => currentWorkspaceRoot,
    getDefaultHomeUrl: () => cachedSettings.browser.homeUrl,
    getDefaultDownloadSubfolder: () => cachedSettings.browser.downloadSubfolder,
    getDefaultClipsSubfolder: () => cachedSettings.browser.clipsSubfolder,
    onTabsChanged: (tabs, activeTabId) => {
      mainWindow?.webContents.send('browser:tabs-changed', { tabs, activeTabId });
    },
    onDownloadUpdated: (item) => {
      mainWindow?.webContents.send('browser:download-updated', item);
    },
    onSelectionAction: (ev) => {
      mainWindow?.webContents.send('browser:selection-action', ev);
    },
    onFileSavedInWorkspace: async (relPath) => {
      if (!currentWorkspaceRoot) return;
      try {
        await dbService.upsertFile(currentWorkspaceRoot, relPath);
        const nextTree = await buildFileTree(currentWorkspaceRoot);
        const nextTags = dbService.getTagsMap();
        mainWindow?.webContents.send('workspace:fs-changed', {
          eventType: 'add',
          relPath,
          tree: nextTree,
          tagsByFile: nextTags
        });
      } catch (err) {
        console.error('[browser] post-save index error:', err);
      }
    }
  });

  registerIpcHandlers();
  const bg =
    startupSettings.appearance.customCanvasColor ??
    THEME_CANVAS_COLORS[startupSettings.appearance.themeId] ??
    '#131629';
  createMainWindow(bg);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow(bg);
    }
  });
});

app.on('window-all-closed', async () => {
  browserService?.disposeAll();
  if (workspaceWatcher) {
    await workspaceWatcher.close();
    workspaceWatcher = null;
  }
  dbService.close();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
