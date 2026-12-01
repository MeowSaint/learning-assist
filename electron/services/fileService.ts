import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { AppSettings, FileNode, PdfAnnotation, WorkspacePrefs } from '../../src/types/ipc.js';
import { sanitizeFolderName } from './settingsService.js';

const IGNORED_NAMES = new Set(['.learningAssist', '.git', 'node_modules', 'Thumbs.db', '.DS_Store']);

export const DEFAULT_PREFS: WorkspacePrefs = {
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

export function toPosixRel(relPath: string): string {
  return relPath.split(path.sep).join('/').replace(/^\/+/, '');
}

/**
 * Resolve a workspace-relative path safely, rejecting any traversal outside workspaceRoot.
 */
export function resolveSafePath(workspaceRoot: string, relPath: string): string {
  const rootResolved = path.resolve(workspaceRoot);
  const cleaned = (relPath || '').replace(/^[/\\]+/, '');
  const target = path.resolve(rootResolved, cleaned);
  const relative = path.relative(rootResolved, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Access denied: path "${relPath}" escapes workspace root`);
  }
  return target;
}

export async function ensureMetaDirs(workspaceRoot: string): Promise<void> {
  const metaDir = path.join(workspaceRoot, '.learningAssist');
  await fs.mkdir(path.join(metaDir, 'annotations'), { recursive: true });
  await fs.mkdir(path.join(metaDir, 'cache'), { recursive: true });
}

export async function buildFileTree(workspaceRoot: string, relDir = ''): Promise<FileNode[]> {
  const absDir = resolveSafePath(workspaceRoot, relDir);
  const entries = await fs.readdir(absDir, { withFileTypes: true });
  const nodes: FileNode[] = [];

  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    const childRel = toPosixRel(relDir ? path.posix.join(relDir, entry.name) : entry.name);
    const childAbs = path.join(absDir, entry.name);

    if (entry.isDirectory()) {
      const children = await buildFileTree(workspaceRoot, childRel);
      nodes.push({
        name: entry.name,
        relPath: childRel,
        kind: 'folder',
        ext: '',
        size: 0,
        mtimeMs: 0,
        children
      });
    } else if (entry.isFile()) {
      const stat = await fs.stat(childAbs);
      const ext = path.extname(entry.name).replace(/^\./, '').toLowerCase();
      nodes.push({
        name: entry.name,
        relPath: childRel,
        kind: 'file',
        ext,
        size: stat.size,
        mtimeMs: stat.mtimeMs
      });
    }
  }

  nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
  });

  return nodes;
}

export async function readTextFile(workspaceRoot: string, relPath: string): Promise<string> {
  const abs = resolveSafePath(workspaceRoot, relPath);
  return fs.readFile(abs, 'utf8');
}

export async function writeTextFile(
  workspaceRoot: string,
  relPath: string,
  content: string
): Promise<{ mtimeMs: number }> {
  const abs = resolveSafePath(workspaceRoot, relPath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content, 'utf8');
  const stat = await fs.stat(abs);
  return { mtimeMs: stat.mtimeMs };
}

export async function readBinaryFile(workspaceRoot: string, relPath: string): Promise<Uint8Array> {
  const abs = resolveSafePath(workspaceRoot, relPath);
  const buf = await fs.readFile(abs);
  return new Uint8Array(buf);
}

function assertValidEntryName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..' || /[/\\<>:"|?*]/.test(trimmed)) {
    throw new Error(`Invalid file or folder name: "${name}"`);
  }
  return trimmed;
}

export async function createFileEntry(
  workspaceRoot: string,
  parentRelPath: string,
  name: string,
  initialContent = ''
): Promise<string> {
  const safeName = assertValidEntryName(name);
  const relPath = toPosixRel(parentRelPath ? path.posix.join(parentRelPath, safeName) : safeName);
  const abs = resolveSafePath(workspaceRoot, relPath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  try {
    await fs.access(abs);
    throw new Error(`File already exists: ${relPath}`);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  await fs.writeFile(abs, initialContent, 'utf8');
  return relPath;
}

export async function createFolderEntry(
  workspaceRoot: string,
  parentRelPath: string,
  name: string
): Promise<string> {
  const safeName = assertValidEntryName(name);
  const relPath = toPosixRel(parentRelPath ? path.posix.join(parentRelPath, safeName) : safeName);
  const abs = resolveSafePath(workspaceRoot, relPath);
  await fs.mkdir(abs, { recursive: true });
  return relPath;
}

export async function renameEntry(
  workspaceRoot: string,
  oldRelPath: string,
  newName: string
): Promise<string> {
  const safeName = assertValidEntryName(newName);
  const oldAbs = resolveSafePath(workspaceRoot, oldRelPath);
  const parentRel = path.posix.dirname(toPosixRel(oldRelPath));
  const newRelPath = toPosixRel(parentRel === '.' ? safeName : path.posix.join(parentRel, safeName));
  const newAbs = resolveSafePath(workspaceRoot, newRelPath);
  if (oldAbs !== newAbs) {
    await fs.rename(oldAbs, newAbs);
  }
  return newRelPath;
}

export async function moveEntry(
  workspaceRoot: string,
  srcRelPath: string,
  destFolderRelPath: string
): Promise<string> {
  const srcNorm = toPosixRel(srcRelPath);
  const destNorm = toPosixRel(destFolderRelPath);
  if (destNorm === srcNorm || destNorm.startsWith(`${srcNorm}/`)) {
    throw new Error('Cannot move a folder into itself');
  }
  const srcAbs = resolveSafePath(workspaceRoot, srcNorm);
  const baseName = path.posix.basename(srcNorm);
  const newRelPath = toPosixRel(destNorm ? path.posix.join(destNorm, baseName) : baseName);
  const destAbs = resolveSafePath(workspaceRoot, newRelPath);
  await fs.mkdir(path.dirname(destAbs), { recursive: true });
  await fs.rename(srcAbs, destAbs);
  return newRelPath;
}

export async function deleteEntry(
  workspaceRoot: string,
  relPath: string,
  trashFn?: (fullPath: string) => Promise<void>
): Promise<void> {
  const abs = resolveSafePath(workspaceRoot, relPath);
  if (abs === path.resolve(workspaceRoot)) {
    throw new Error('Cannot delete workspace root');
  }
  if (trashFn) {
    try {
      await trashFn(abs);
      return;
    } catch {
      // Fallback to fs.rm when OS trash is unavailable
    }
  }
  await fs.rm(abs, { recursive: true, force: true });
}

export async function savePastedImage(
  workspaceRoot: string,
  noteRelPath: string,
  base64Data: string,
  ext: string,
  folderName = 'assets'
): Promise<string> {
  const safeExt = (ext || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  const safeFolder = sanitizeFolderName(folderName, 'assets');
  const noteNorm = toPosixRel(noteRelPath);
  const noteDir = path.posix.dirname(noteNorm);
  const fileName = `img-${Date.now()}-${crypto.randomBytes(2).toString('hex')}.${safeExt}`;
  const relInNote = `${safeFolder}/${fileName}`;
  const imgRelPath = toPosixRel(noteDir === '.' ? relInNote : path.posix.join(noteDir, relInNote));
  const imgAbs = resolveSafePath(workspaceRoot, imgRelPath);
  await fs.mkdir(path.dirname(imgAbs), { recursive: true });
  const cleanBase64 = base64Data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  await fs.writeFile(imgAbs, Buffer.from(cleanBase64, 'base64'));
  return relInNote;
}

export async function loadWorkspacePrefs(
  workspaceRoot: string,
  appSettings?: AppSettings
): Promise<WorkspacePrefs> {
  await ensureMetaDirs(workspaceRoot);
  const baseDefaults: WorkspacePrefs = appSettings
    ? {
        ...DEFAULT_PREFS,
        themeId: appSettings.appearance.themeId,
        customCanvasColor: appSettings.appearance.customCanvasColor,
        density: appSettings.appearance.density,
        splitEnabled: appSettings.appearance.defaultSplitEnabled,
        vimEnabled: appSettings.editor.vimEnabled,
        editorViewMode: appSettings.editor.defaultViewMode
      }
    : { ...DEFAULT_PREFS };

  const prefsPath = path.join(workspaceRoot, '.learningAssist', 'workspace.json');
  try {
    const raw = await fs.readFile(prefsPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<WorkspacePrefs>;
    return {
      ...baseDefaults,
      ...parsed,
      panes: {
        left: { ...baseDefaults.panes.left, ...(parsed.panes?.left ?? {}) },
        right: { ...baseDefaults.panes.right, ...(parsed.panes?.right ?? {}) }
      }
    };
  } catch {
    return { ...baseDefaults };
  }
}

export async function saveWorkspacePrefs(workspaceRoot: string, prefs: WorkspacePrefs): Promise<void> {
  await ensureMetaDirs(workspaceRoot);
  const prefsPath = path.join(workspaceRoot, '.learningAssist', 'workspace.json');
  await fs.writeFile(prefsPath, JSON.stringify(prefs, null, 2), 'utf8');
}

function annotationFilePath(workspaceRoot: string, pdfRelPath: string): string {
  const hash = crypto.createHash('sha256').update(toPosixRel(pdfRelPath)).digest('hex').slice(0, 16);
  return path.join(workspaceRoot, '.learningAssist', 'annotations', `${hash}.json`);
}

export async function loadAnnotations(
  workspaceRoot: string,
  pdfRelPath: string
): Promise<PdfAnnotation[]> {
  await ensureMetaDirs(workspaceRoot);
  const filePath = annotationFilePath(workspaceRoot, pdfRelPath);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PdfAnnotation[]) : [];
  } catch {
    return [];
  }
}

export async function saveAnnotations(
  workspaceRoot: string,
  pdfRelPath: string,
  items: PdfAnnotation[]
): Promise<void> {
  await ensureMetaDirs(workspaceRoot);
  const filePath = annotationFilePath(workspaceRoot, pdfRelPath);
  await fs.writeFile(filePath, JSON.stringify(items, null, 2), 'utf8');
}

export function createWorkspaceWatcher(
  workspaceRoot: string,
  onEvent: (eventType: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir', relPath: string) => void
): FSWatcher {
  const watcher = chokidar.watch(workspaceRoot, {
    ignored: (filePath: string) => {
      const rel = path.relative(workspaceRoot, filePath);
      if (!rel) return false;
      const parts = rel.split(path.sep);
      return parts.some((p) => IGNORED_NAMES.has(p));
    },
    ignoreInitial: true,
    persistent: true,
    awaitWriteFinish: {
      stabilityThreshold: 180,
      pollInterval: 60
    }
  });

  const emit = (type: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir') => (fullPath: string) => {
    const rel = toPosixRel(path.relative(workspaceRoot, fullPath));
    if (rel && !rel.startsWith('..')) {
      onEvent(type, rel);
    }
  };

  watcher
    .on('add', emit('add'))
    .on('change', emit('change'))
    .on('unlink', emit('unlink'))
    .on('addDir', emit('addDir'))
    .on('unlinkDir', emit('unlinkDir'));

  return watcher;
}
