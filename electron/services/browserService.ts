import crypto from 'node:crypto';
import fsSync from 'node:fs';
import path from 'node:path';
import {
  Menu,
  WebContentsView,
  session,
  type BrowserWindow,
  type DownloadItem,
  type MenuItemConstructorOptions
} from 'electron';
import type {
  BrowserBookmark,
  BrowserBounds,
  BrowserDownloadItem,
  BrowserPageContext,
  BrowserSelectionEvent,
  BrowserTabState,
  WebClipResult
} from '../../src/types/ipc.js';
import { resolveSafePath, toPosixRel } from './fileService.js';
import {
  DOM_CLIP_SCRIPT,
  DOM_CONTEXT_SCRIPT,
  htmlToClippedMarkdown,
  saveClippedMarkdown
} from './webClipper.js';

export interface BrowserServiceCallbacks {
  getMainWindow: () => BrowserWindow | null;
  getWorkspaceRoot: () => string | null;
  getDefaultHomeUrl: () => string;
  getDefaultDownloadSubfolder: () => string;
  getDefaultClipsSubfolder: () => string;
  onTabsChanged: (tabs: BrowserTabState[], activeTabId: string | null) => void;
  onDownloadUpdated: (item: BrowserDownloadItem) => void;
  onSelectionAction: (ev: BrowserSelectionEvent) => void;
  onFileSavedInWorkspace: (relPath: string) => Promise<void>;
}

interface InternalTab {
  state: BrowserTabState;
  view: WebContentsView;
  attached: boolean;
}

const PARTITION = 'persist:learning-browser';

function normalizeUserUrl(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^about:blank$/i.test(trimmed)) return 'about:blank';
  if (!/\s/.test(trimmed) && (/^localhost(?::\d+)?/i.test(trimmed) || /\.[a-z]{2,}/i.test(trimmed))) {
    return /^localhost/i.test(trimmed) ? `http://${trimmed}` : `https://${trimmed}`;
  }
  return `https://www.bing.com/search?q=${encodeURIComponent(trimmed)}`;
}

function uniqueFilenameSync(dirAbs: string, filename: string): string {
  const clean = (filename || `download-${Date.now()}`).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const parsed = path.parse(clean);
  let candidate = clean;
  let counter = 1;
  while (fsSync.existsSync(path.join(dirAbs, candidate))) {
    candidate = `${parsed.name}_${counter}${parsed.ext}`;
    counter += 1;
  }
  return candidate;
}

export class BrowserService {
  private readonly cb: BrowserServiceCallbacks;
  private readonly tabs = new Map<string, InternalTab>();
  private activeTabId: string | null = null;
  private visible = false;
  private bounds: BrowserBounds | null = null;
  private downloadTargetDirRel: string | null = null;
  private sessionHooked = false;

  constructor(callbacks: BrowserServiceCallbacks) {
    this.cb = callbacks;
  }

  private ensureSessionHook(): Electron.Session {
    const ses = session.fromPartition(PARTITION);
    if (!this.sessionHooked) {
      this.sessionHooked = true;
      ses.on('will-download', (_event, item: DownloadItem) => {
        this.handleWillDownload(item);
      });
    }
    return ses;
  }

  private handleWillDownload(item: DownloadItem): void {
    const root = this.cb.getWorkspaceRoot();
    if (!root) {
      item.cancel();
      return;
    }

    const relFolder = (this.downloadTargetDirRel || this.cb.getDefaultDownloadSubfolder() || 'resources')
      .replace(/^[/\\]+|[/\\]+$/g, '') || 'resources';

    let targetDirAbs: string;
    try {
      targetDirAbs = resolveSafePath(root, relFolder);
      fsSync.mkdirSync(targetDirAbs, { recursive: true });
    } catch {
      item.cancel();
      return;
    }

    const fileName = uniqueFilenameSync(targetDirAbs, item.getFilename());
    const saveAbs = path.join(targetDirAbs, fileName);
    const saveRel = toPosixRel(path.join(relFolder, fileName));
    item.setSavePath(saveAbs);

    const dlId = `dl_${crypto.randomUUID().slice(0, 10)}`;
    const emit = (state: BrowserDownloadItem['state']) => {
      this.cb.onDownloadUpdated({
        id: dlId,
        filename: fileName,
        url: item.getURL(),
        saveRelPath: saveRel,
        receivedBytes: item.getReceivedBytes(),
        totalBytes: item.getTotalBytes(),
        state,
        updatedAt: Date.now()
      });
    };

    emit('progressing');
    item.on('updated', () => {
      emit('progressing');
    });
    item.once('done', (_e, state) => {
      const mapped: BrowserDownloadItem['state'] =
        state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';
      emit(mapped);
      if (mapped === 'completed') {
        void this.cb.onFileSavedInWorkspace(saveRel);
      }
    });
  }

  private emitTabs(): void {
    const list = Array.from(this.tabs.values()).map((t) => ({ ...t.state }));
    this.cb.onTabsChanged(list, this.activeTabId);
  }

  private syncTabViewAttachment(): void {
    const win = this.cb.getMainWindow();
    if (!win || win.isDestroyed()) return;

    const validBounds =
      this.visible &&
      this.bounds &&
      this.bounds.width >= 40 &&
      this.bounds.height >= 40;

    for (const [id, tab] of this.tabs.entries()) {
      const shouldShow = Boolean(validBounds && id === this.activeTabId);
      if (shouldShow && this.bounds) {
        if (!tab.attached) {
          win.contentView.addChildView(tab.view);
          tab.attached = true;
        }
        tab.view.setBounds({
          x: Math.round(this.bounds.x),
          y: Math.round(this.bounds.y),
          width: Math.round(this.bounds.width),
          height: Math.round(this.bounds.height)
        });
        try {
          tab.view.setBorderRadius(Math.round(this.bounds.radius ?? 0));
        } catch {
          // ignore on platforms without rounded child view support
        }
        try {
          tab.view.setVisible(true);
        } catch {
          // ignore
        }
      } else {
        try {
          tab.view.setVisible(false);
        } catch {
          // ignore
        }
        if (tab.attached) {
          try {
            win.contentView.removeChildView(tab.view);
          } catch {
            // ignore
          }
          tab.attached = false;
        }
      }
    }
  }

  getTabsSnapshot(): { tabs: BrowserTabState[]; activeTabId: string | null } {
    return {
      tabs: Array.from(this.tabs.values()).map((t) => ({ ...t.state })),
      activeTabId: this.activeTabId
    };
  }

  setDownloadTargetDir(relDir: string): void {
    this.downloadTargetDirRel = relDir.trim() || null;
  }

  setBounds(bounds: BrowserBounds): void {
    this.bounds = bounds;
    this.syncTabViewAttachment();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.syncTabViewAttachment();
  }

  async createTab(initialUrl?: string): Promise<BrowserTabState> {
    this.ensureSessionHook();
    const targetUrl = normalizeUserUrl(
      initialUrl ?? this.cb.getDefaultHomeUrl(),
      this.cb.getDefaultHomeUrl()
    );
    const id = `tab_${crypto.randomUUID().slice(0, 10)}`;

    const view = new WebContentsView({
      webPreferences: {
        partition: PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false
      }
    });

    const tabState: BrowserTabState = {
      id,
      title: '新标签页',
      url: targetUrl,
      isLoading: true,
      canGoBack: false,
      canGoForward: false,
      zoomFactor: 1
    };

    const internal: InternalTab = {
      state: tabState,
      view,
      attached: false
    };
    this.tabs.set(id, internal);
    this.activeTabId = id;

    const wc = view.webContents;
    const syncNavFlags = () => {
      const t = this.tabs.get(id);
      if (!t) return;
      t.state.url = wc.getURL() || t.state.url;
      t.state.title = wc.getTitle() || t.state.title || t.state.url;
      t.state.canGoBack = wc.navigationHistory.canGoBack();
      t.state.canGoForward = wc.navigationHistory.canGoForward();
      this.emitTabs();
    };

    wc.on('did-start-loading', () => {
      const t = this.tabs.get(id);
      if (!t) return;
      t.state.isLoading = true;
      this.emitTabs();
    });
    wc.on('did-stop-loading', () => {
      const t = this.tabs.get(id);
      if (!t) return;
      t.state.isLoading = false;
      syncNavFlags();
    });
    wc.on('page-title-updated', (_e, title) => {
      const t = this.tabs.get(id);
      if (!t) return;
      t.state.title = title || t.state.url;
      this.emitTabs();
    });
    wc.on('did-navigate', syncNavFlags);
    wc.on('did-navigate-in-page', syncNavFlags);
    wc.on('did-fail-load', (_e, _code, desc, validatedURL, isMainFrame) => {
      if (!isMainFrame) return;
      const t = this.tabs.get(id);
      if (!t) return;
      t.state.isLoading = false;
      if (validatedURL) t.state.url = validatedURL;
      if (desc && desc !== 'ERR_ABORTED') {
        t.state.title = `加载失败 (${desc})`;
      }
      this.emitTabs();
    });

    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) {
        void this.createTab(url);
      }
      return { action: 'deny' };
    });

    wc.on('context-menu', (_e, params) => {
      const win = this.cb.getMainWindow();
      if (!win || win.isDestroyed()) return;
      const selectedText = (params.selectionText || '').trim();
      const pageUrl = wc.getURL();
      const pageTitle = wc.getTitle() || pageUrl;

      const template: MenuItemConstructorOptions[] = [];
      if (selectedText) {
        template.push(
          {
            label: '发送到 AI 助手解释',
            click: () =>
              this.cb.onSelectionAction({
                action: 'ask-ai',
                text: selectedText,
                url: pageUrl,
                title: pageTitle
              })
          },
          {
            label: '摘录引用到当前笔记',
            click: () =>
              this.cb.onSelectionAction({
                action: 'quote-note',
                text: selectedText,
                url: pageUrl,
                title: pageTitle
              })
          },
          { label: '复制选中文本', role: 'copy' },
          { type: 'separator' }
        );
      }

      template.push(
        {
          label: '后退',
          enabled: wc.navigationHistory.canGoBack(),
          click: () => wc.navigationHistory.goBack()
        },
        {
          label: '前进',
          enabled: wc.navigationHistory.canGoForward(),
          click: () => wc.navigationHistory.goForward()
        },
        {
          label: '重新加载',
          click: () => wc.reload()
        },
        { type: 'separator' },
        {
          label: '切换开发者工具 (DevTools)',
          click: () => this.toggleDevTools(id)
        }
      );

      Menu.buildFromTemplate(template).popup({ window: win });
    });

    this.syncTabViewAttachment();
    this.emitTabs();
    void wc.loadURL(targetUrl).catch(() => {
      // handled by did-fail-load
    });
    return { ...tabState };
  }

  activateTab(tabId: string): void {
    if (!this.tabs.has(tabId)) return;
    this.activeTabId = tabId;
    this.syncTabViewAttachment();
    this.emitTabs();
  }

  closeTab(tabId: string): void {
    const target = this.tabs.get(tabId);
    if (!target) return;
    const win = this.cb.getMainWindow();
    if (target.attached && win && !win.isDestroyed()) {
      try {
        win.contentView.removeChildView(target.view);
      } catch {
        // ignore
      }
    }
    try {
      target.view.webContents.close();
    } catch {
      // ignore
    }
    this.tabs.delete(tabId);

    if (this.activeTabId === tabId) {
      const remaining = Array.from(this.tabs.keys());
      this.activeTabId = remaining[remaining.length - 1] ?? null;
    }
    this.syncTabViewAttachment();
    this.emitTabs();
  }

  private getTab(tabId?: string): InternalTab | null {
    const key = tabId ?? this.activeTabId;
    return key ? this.tabs.get(key) ?? null : null;
  }

  navigate(url: string, tabId?: string): void {
    const tab = this.getTab(tabId);
    if (!tab) return;
    const normalized = normalizeUserUrl(url, this.cb.getDefaultHomeUrl());
    tab.state.url = normalized;
    this.emitTabs();
    void tab.view.webContents.loadURL(normalized).catch(() => {
      // handled by did-fail-load
    });
  }

  goBack(tabId?: string): void {
    const tab = this.getTab(tabId);
    if (tab?.view.webContents.navigationHistory.canGoBack()) {
      tab.view.webContents.navigationHistory.goBack();
    }
  }

  goForward(tabId?: string): void {
    const tab = this.getTab(tabId);
    if (tab?.view.webContents.navigationHistory.canGoForward()) {
      tab.view.webContents.navigationHistory.goForward();
    }
  }

  reload(tabId?: string): void {
    const tab = this.getTab(tabId);
    tab?.view.webContents.reload();
  }

  setZoom(factor: number, tabId?: string): number {
    const tab = this.getTab(tabId);
    if (!tab) return 1;
    const clamped = Number(Math.min(2.5, Math.max(0.5, factor)).toFixed(2));
    tab.view.webContents.setZoomFactor(clamped);
    tab.state.zoomFactor = clamped;
    this.emitTabs();
    return clamped;
  }

  findInPage(query: string, forward = true, tabId?: string): void {
    const tab = this.getTab(tabId);
    const trimmed = query.trim();
    if (!tab) return;
    if (!trimmed) {
      tab.view.webContents.stopFindInPage('clearSelection');
      return;
    }
    tab.view.webContents.findInPage(trimmed, { forward });
  }

  stopFindInPage(tabId?: string): void {
    const tab = this.getTab(tabId);
    tab?.view.webContents.stopFindInPage('clearSelection');
  }

  toggleDevTools(tabId?: string): void {
    const tab = this.getTab(tabId);
    if (!tab) return;
    if (tab.view.webContents.isDevToolsOpened()) {
      tab.view.webContents.closeDevTools();
    } else {
      tab.view.webContents.openDevTools({ mode: 'detach' });
    }
  }

  async clipActivePage(clipsDirRel?: string): Promise<WebClipResult> {
    const root = this.cb.getWorkspaceRoot();
    if (!root) {
      throw new Error('请先打开学习工作区，再执行网页剪藏');
    }
    const tab = this.getTab();
    if (!tab) {
      throw new Error('当前没有激活的网页标签');
    }

    const extracted = (await tab.view.webContents.executeJavaScript(DOM_CLIP_SCRIPT, true)) as {
      title: string;
      url: string;
      html: string;
      plainText: string;
    };

    const title = extracted?.title || tab.state.title || '网页剪藏';
    const url = extracted?.url || tab.state.url;
    const markdown = htmlToClippedMarkdown(extracted?.html || extracted?.plainText || '', {
      title,
      url
    });

    const folder = clipsDirRel?.trim() || this.cb.getDefaultClipsSubfolder() || 'clips';
    const result = await saveClippedMarkdown(root, folder, title, url, markdown);
    await this.cb.onFileSavedInWorkspace(result.relPath);
    return result;
  }

  async extractActivePageContext(): Promise<BrowserPageContext | null> {
    const tab = this.getTab();
    if (!tab) return null;
    try {
      const ctx = (await tab.view.webContents.executeJavaScript(DOM_CONTEXT_SCRIPT, true)) as
        | BrowserPageContext
        | undefined;
      if (!ctx) return null;
      return ctx;
    } catch {
      return {
        title: tab.state.title,
        url: tab.state.url,
        text: ''
      };
    }
  }

  disposeAll(): void {
    const win = this.cb.getMainWindow();
    for (const tab of this.tabs.values()) {
      if (tab.attached && win && !win.isDestroyed()) {
        try {
          win.contentView.removeChildView(tab.view);
        } catch {
          // ignore
        }
      }
      try {
        tab.view.webContents.close();
      } catch {
        // ignore
      }
    }
    this.tabs.clear();
    this.activeTabId = null;
    this.visible = false;
    this.emitTabs();
  }
}

export type { BrowserBookmark };
