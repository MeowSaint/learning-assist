import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'la-smoke-'));
const runnerTs = path.join(tmpDir, 'runner.ts');
const runnerCjs = path.join(tmpDir, 'runner.cjs');
const vaultDir = path.join(tmpDir, 'vault');
const resultJson = path.join(tmpDir, 'result.json');

const runnerSource = `
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DbService } from ${JSON.stringify(path.resolve('electron/services/dbService.ts'))};
import {
  buildFileTree,
  createFileEntry,
  loadAnnotations,
  loadWorkspacePrefs,
  renameEntry,
  resolveSafePath,
  saveAnnotations,
  savePastedImage,
  saveWorkspacePrefs
} from ${JSON.stringify(path.resolve('electron/services/fileService.ts'))};
import { createSampleWorkspace } from ${JSON.stringify(path.resolve('electron/services/sampleVault.ts'))};
import {
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  resetAppSettings,
  updateAppSettings
} from ${JSON.stringify(path.resolve('electron/services/settingsService.ts'))};

async function run() {
  const vault = ${JSON.stringify(vaultDir)};
  await createSampleWorkspace(vault);

  // 1. Verify file tree & generated sample PDF validity
  const tree = await buildFileTree(vault);
  assert.ok(tree.length >= 1, 'Sample vault folder exists');
  const pdfPath = path.join(vault, '01_线性代数强化', 'resources', '线性代数第3章.pdf');
  const pdfHeader = fs.readFileSync(pdfPath).subarray(0, 8).toString('ascii');
  assert.ok(pdfHeader.startsWith('%PDF-1.4'), 'Sample PDF header valid');

  // 2. Verify path traversal protection
  assert.throws(() => resolveSafePath(vault, '../../outside.txt'), /Access denied/);

  // 3. Verify SQLite + FTS5 trigram indexing & CJK/EN search
  const db = new DbService();
  await db.openWorkspace(vault);
  const count = await db.reindexAll(vault);
  assert.ok(count >= 3, 'Indexed at least 3 sample files');

  const cjkHits = db.search('正交对角化');
  assert.ok(cjkHits.some((h) => h.relPath.endsWith('特征值笔记.md')), 'CJK FTS5 search hit');

  const shortHits = db.search('特征');
  assert.ok(shortHits.some((h) => h.relPath.endsWith('特征值笔记.md')), 'Short 2-char CJK LIKE fallback hit');

  const enHits = db.search('Eigenvalues');
  assert.ok(enHits.length >= 1, 'English search hit');

  // 4. Verify tags CRUD
  db.setFileTags('01_线性代数强化/notes/特征值笔记.md', ['高数', '高频考点', '#高数']);
  const fileTags = db.getFileTags('01_线性代数强化/notes/特征值笔记.md');
  assert.deepEqual(fileTags, ['高数', '高频考点']);

  // 5. Verify backlinks extraction
  const backlinks = db.getBacklinks('01_线性代数强化/resources/线性代数第3章.pdf');
  assert.ok(backlinks.some((b) => b.sourcePath.endsWith('特征值笔记.md') && b.targetPage === 2), 'Backlink with page=2 found');

  // 6. Verify file create, rename, pasted image, prefs, and annotations
  const newNote = await createFileEntry(vault, '01_线性代数强化/notes', 'test.md', '# Hello');
  const renamed = await renameEntry(vault, newNote, 'renamed.md');
  db.renameFilePath(newNote, renamed);
  assert.ok(renamed.endsWith('renamed.md'));

  const tinyPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const imgRel = await savePastedImage(vault, renamed, tinyPngBase64, 'png', 'images');
  assert.ok(imgRel.startsWith('images/img-') && imgRel.endsWith('.png'));

  const prefs = await loadWorkspacePrefs(vault);
  assert.equal(prefs.themeId, 'indigo', 'Default workspace theme is indigo');
  prefs.themeId = 'obsidian';
  await saveWorkspacePrefs(vault, prefs);
  const reloadedPrefs = await loadWorkspacePrefs(vault);
  assert.equal(reloadedPrefs.themeId, 'obsidian');

  // 6b. Verify global settingsService (indigo default, partial update, clamp, reset)
  const settingsPath = path.join(${JSON.stringify(tmpDir)}, 'app-settings.json');
  const initialSettings = await loadAppSettings(settingsPath);
  assert.equal(initialSettings.appearance.themeId, 'indigo');
  assert.equal(DEFAULT_APP_SETTINGS.appearance.themeId, 'indigo');
  const updatedSettings = await updateAppSettings(settingsPath, {
    appearance: { density: 'compact', fontSize: 16 },
    editor: { pasteImageFolder: '../custom_imgs', autoSaveDelayMs: 1500 },
    reader: { pomodoroMinutes: 45, defaultHighlightColor: 'blue' }
  });
  assert.equal(updatedSettings.appearance.density, 'compact');
  assert.equal(updatedSettings.appearance.fontSize, 16);
  assert.equal(updatedSettings.editor.pasteImageFolder, 'custom_imgs');
  assert.equal(updatedSettings.reader.pomodoroMinutes, 45);
  assert.equal(updatedSettings.reader.defaultHighlightColor, 'blue');
  const resetRes = await resetAppSettings(settingsPath);
  assert.equal(resetRes.appearance.themeId, 'indigo');
  assert.equal(resetRes.appearance.density, 'comfortable');

  await saveAnnotations(vault, '01_线性代数强化/resources/线性代数第3章.pdf', [
    { id: '1', pdfRelPath: '01_线性代数强化/resources/线性代数第3章.pdf', page: 2, text: 'Spectral Theorem', comment: '重点', color: 'yellow', createdAt: new Date().toISOString() }
  ]);
  const anns = await loadAnnotations(vault, '01_线性代数强化/resources/线性代数第3章.pdf');
  assert.equal(anns.length, 1);
  assert.equal(anns[0].page, 2);

  // 7. Verify pdfjs-dist legacy build parses sample PDF in Electron 35 without toHex errors
  const { pathToFileURL } = await import('node:url');
  const pdfjsLegacy = await import(pathToFileURL(${JSON.stringify(path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.mjs'))}).href);
  pdfjsLegacy.GlobalWorkerOptions.workerSrc = pathToFileURL(${JSON.stringify(path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'))}).href;
  const pdfBytes = new Uint8Array(fs.readFileSync(pdfPath));
  const pdfDoc = await pdfjsLegacy.getDocument({ data: pdfBytes, verbosity: 0 }).promise;
  assert.equal(pdfDoc.numPages, 2, 'Sample PDF has 2 pages');
  const p1Text = (await (await pdfDoc.getPage(1)).getTextContent()).items.map((it: any) => it.str || '').join(' ');
  const p2Text = (await (await pdfDoc.getPage(2)).getTextContent()).items.map((it: any) => it.str || '').join(' ');
  assert.ok(p1Text.includes('Eigenvalues'), 'Page 1 text extracted');
  assert.ok(p2Text.includes('Spectral Theorem'), 'Page 2 text extracted');
  await pdfDoc.destroy();

  db.close();
  fs.writeFileSync(${JSON.stringify(resultJson)}, JSON.stringify({ ok: true, count }));
}

run().catch((err) => {
  fs.writeFileSync(${JSON.stringify(resultJson)}, JSON.stringify({ ok: false, error: err?.stack || String(err) }));
  process.exit(1);
});
`;

try {
  fs.writeFileSync(runnerTs, runnerSource, 'utf8');
  await build({
    entryPoints: [runnerTs],
    outfile: runnerCjs,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: ['electron', 'node:sqlite']
  });

  const electronExe = path.resolve('node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const proc = spawnSync(electronExe, [runnerCjs], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8'
  });

  if (proc.status !== 0 || !fs.existsSync(resultJson)) {
    console.error('Smoke test process failed:', proc.status, proc.stderr, proc.stdout);
    if (fs.existsSync(resultJson)) console.error('Result:', fs.readFileSync(resultJson, 'utf8'));
    process.exit(1);
  }

  const parsed = JSON.parse(fs.readFileSync(resultJson, 'utf8'));
  assert.equal(parsed.ok, true, parsed.error);
  console.log(`[smoke-test] PASSED (indexed ${parsed.count} sample files, FTS5 + tags + backlinks + annotations + path-guard verified in Electron runtime)`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
