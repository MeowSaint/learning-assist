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
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DbService } from ${JSON.stringify(path.resolve('electron/services/dbService.ts'))};
import { SecretStore } from ${JSON.stringify(path.resolve('electron/services/secretService.ts'))};
import { AiService } from ${JSON.stringify(path.resolve('electron/services/ai/aiService.ts'))};
import { htmlToClippedMarkdown, saveClippedMarkdown } from ${JSON.stringify(path.resolve('electron/services/webClipper.ts'))};
import {
  buildFileTree,
  createFileEntry,
  createFolderEntry,
  loadAnnotations,
  loadWorkspacePrefs,
  moveEntry,
  renameEntry,
  resolveSafePath,
  saveAnnotations,
  savePastedImage,
  saveWorkspacePrefs
} from ${JSON.stringify(path.resolve('electron/services/fileService.ts'))};
import { repairMarkdownLinksOnMove } from ${JSON.stringify(path.resolve('electron/services/linkService.ts'))};
import { createSampleWorkspace } from ${JSON.stringify(path.resolve('electron/services/sampleVault.ts'))};
import {
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  mergeAppSettings,
  resetAppSettings,
  updateAppSettings
} from ${JSON.stringify(path.resolve('electron/services/settingsService.ts'))};
import {
  compileLatex,
  convertOfficeToPdf,
  detectToolchains,
  parseOfficeDocument,
  readCacheBinary,
  synctexForward,
  synctexInverse
} from ${JSON.stringify(path.resolve('electron/services/toolchainService.ts'))};
import {
  buildOverdueReschedulePatches,
  buildVelocityRebalancePatches,
  calculateProjectProgress
} from ${JSON.stringify(path.resolve('src/utils/progressEngine.ts'))};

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

  // Verify incremental reindex skips unchanged files and detects modifications/force
  const incrCount = await db.reindexAll(vault, false);
  assert.equal(incrCount, count, 'Incremental reindex preserves total file count');
  const incrTarget = path.join(vault, '01_线性代数强化', 'notes', '快速入门指南.md');
  const origGuide = fs.readFileSync(incrTarget, 'utf8');
  fs.writeFileSync(incrTarget, origGuide + '\\nINCREMENTAL_INDEX_PROBE_TOKEN\\n', 'utf8');
  await db.reindexAll(vault, false);
  assert.ok(
    db.search('INCREMENTAL_INDEX_PROBE_TOKEN').some((h) => h.relPath.endsWith('快速入门指南.md')),
    'Incremental reindex detected modified file'
  );
  fs.writeFileSync(incrTarget, origGuide, 'utf8');
  await db.reindexAll(vault, true);
  assert.equal(db.search('INCREMENTAL_INDEX_PROBE_TOKEN').length, 0, 'Force reindex cleaned up old token');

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

  // 8. Verify FTS5 indexes DOCX & PPTX text content
  const pptHits = db.search('施密特正交化');
  assert.ok(pptHits.some((h) => h.relPath.endsWith('矩阵复习讲义.pptx')), 'PPTX content searchable via FTS5');
  const docxHits = db.search('二次型标准化');
  assert.ok(docxHits.some((h) => h.relPath.endsWith('线性代数习题要点.docx')), 'DOCX content searchable via FTS5');

  // 9. Verify pure-JS DOCX & PPTX fallback parsing
  const parsedDocx = await parseOfficeDocument(vault, '01_线性代数强化/resources/线性代数习题要点.docx');
  assert.equal(parsedDocx.kind, 'docx');
  assert.ok(parsedDocx.html.includes('习题精选题纲'));
  const parsedPptx = await parseOfficeDocument(vault, '01_线性代数强化/resources/矩阵复习讲义.pptx');
  assert.equal(parsedPptx.kind, 'pptx');
  assert.equal(parsedPptx.slides.length, 2);
  assert.ok(parsedPptx.slides[1].notes.includes('施密特正交化'));

  // 10. Verify link auto-repair on rename & move
  await createFolderEntry(vault, '01_线性代数强化', 'slides');
  const movedPdf = await moveEntry(vault, '01_线性代数强化/resources/线性代数第3章.pdf', '01_线性代数强化/slides');
  const repairedOnMove = await repairMarkdownLinksOnMove(
    vault,
    '01_线性代数强化/resources/线性代数第3章.pdf',
    movedPdf,
    false
  );
  assert.ok(repairedOnMove.includes('01_线性代数强化/notes/特征值笔记.md'), 'Link repaired in 特征值笔记.md');
  const updatedMd = fs.readFileSync(path.join(vault, '01_线性代数强化', 'notes', '特征值笔记.md'), 'utf8');
  assert.ok(updatedMd.includes('01_线性代数强化/slides/线性代数第3章.pdf#page=2'), 'PDF #page=2 anchor preserved after move');

  const renamedNote = await renameEntry(vault, '01_线性代数强化/notes/特征值笔记.md', '特征值新笔记.md');
  const repairedOnRename = await repairMarkdownLinksOnMove(
    vault,
    '01_线性代数强化/notes/特征值笔记.md',
    renamedNote,
    false
  );
  assert.ok(repairedOnRename.includes('01_线性代数强化/notes/快速入门指南.md'), 'Wikilink repaired in 快速入门指南.md');
  const updatedGuide = fs.readFileSync(path.join(vault, '01_线性代数强化', 'notes', '快速入门指南.md'), 'utf8');
  assert.ok(updatedGuide.includes('[[特征值新笔记]]'), 'Wikilink updated to [[特征值新笔记]]');

  // 11. Verify LaTeX compile + SyncTeX & LibreOffice PDF conversion (when toolchains are accessible)
  const tcStatus = await detectToolchains();
  let texCompiled = false;
  let officeConverted = false;
  if (tcStatus.tex.available) {
    const texRes = await compileLatex(vault, '01_线性代数强化/notes/正交对角化证明.tex', 'xelatex');
    assert.equal(texRes.success, true, 'LaTeX compile succeeded: ' + texRes.log);
    assert.ok(texRes.pdfCacheRelPath, 'Compiled PDF cache path returned');
    const compiledBytes = await readCacheBinary(vault, texRes.pdfCacheRelPath!);
    assert.ok(Buffer.from(compiledBytes).subarray(0, 5).toString('ascii').startsWith('%PDF-'));
    if (tcStatus.tex.synctex) {
      const fwd = await synctexForward(vault, '01_线性代数强化/notes/正交对角化证明.tex', 15, 1, texRes.pdfCacheRelPath!);
      assert.equal(fwd.ok, true, 'SyncTeX forward succeeded');
      const inv = await synctexInverse(vault, texRes.pdfCacheRelPath!, 1, 150, 300);
      assert.equal(inv.ok, true, 'SyncTeX inverse succeeded');
    }
    texCompiled = true;
  }
  if (tcStatus.libreoffice.available) {
    const lo1 = await convertOfficeToPdf(vault, '01_线性代数强化/resources/矩阵复习讲义.pptx');
    assert.equal(lo1.ok, true, 'LibreOffice PPTX->PDF succeeded: ' + lo1.error);
    assert.equal(lo1.cached, false);
    const lo2 = await convertOfficeToPdf(vault, '01_线性代数强化/resources/矩阵复习讲义.pptx');
    assert.equal(lo2.ok, true);
    assert.equal(lo2.cached, true, 'Second conversion hits cache');
    officeConverted = true;
  }

  // 12. Verify Phase 3 Planner SQLite CRUD, focus session logging & progress diagnostics engine
  const fixedToday = '2026-06-15';
  db.seedSampleProjectIfEmpty(fixedToday);
  const seededSnap = db.getPlannerSnapshot();
  assert.equal(seededSnap.projects.length, 1, 'Sample planner project seeded');
  assert.ok(seededSnap.milestones.length >= 3, 'Sample milestones seeded');
  assert.ok(seededSnap.tasks.length >= 4, 'Sample tasks seeded');

  const proj = db.createProject({
    name: '数学分析专项测试',
    startDate: '2026-06-01',
    endDate: '2026-06-30',
    targetDailyHours: 2.0,
    metricMode: 'hours',
    planCurveMode: 'linear'
  });
  const ms = db.createMilestone({
    projectId: proj.id,
    title: '第一阶段',
    dueDate: '2026-06-20',
    sortOrder: 1
  });
  const createdBatch = db.batchCreateTasks([
    {
      projectId: proj.id,
      milestoneId: ms.id,
      title: '第1章 实数完备性',
      status: 'done',
      priority: 'high',
      startDate: '2026-06-01',
      dueDate: '2026-06-05',
      estimatedHours: 4,
      actualHours: 4,
      estimatedPages: 20,
      completedPages: 20,
      weight: 2,
      progress: 100,
      sortOrder: 1
    },
    {
      projectId: proj.id,
      milestoneId: ms.id,
      title: '第2章 极限与连续（逾期）',
      status: 'in_progress',
      priority: 'high',
      startDate: '2026-06-06',
      dueDate: '2026-06-12',
      estimatedHours: 6,
      actualHours: 2,
      estimatedPages: 30,
      completedPages: 15,
      weight: 4,
      progress: 50,
      sortOrder: 2
    }
  ]);
  assert.equal(createdBatch.length, 2, 'Batch created 2 planner tasks');

  db.logStudySession({
    projectId: proj.id,
    taskId: createdBatch[1].id,
    startedAt: '2026-06-15T09:00:00.000Z',
    durationMinutes: 60,
    source: 'pomodoro'
  });
  const afterSessionSnap = db.getPlannerSnapshot();
  const updatedTask2 = afterSessionSnap.tasks.find((t) => t.id === createdBatch[1].id)!;
  assert.equal(updatedTask2.actualHours, 3, 'logStudySession atomically incremented task actualHours');

  const projTasks = afterSessionSnap.tasks.filter((t) => t.projectId === proj.id);
  const projMs = afterSessionSnap.milestones.filter((m) => m.projectId === proj.id);
  const projSess = afterSessionSnap.sessions.filter((s) => s.projectId === proj.id);

  const reportHoursLinear = calculateProjectProgress(proj, projMs, projTasks, projSess, fixedToday);
  assert.equal(reportHoursLinear.planPct, 100, 'Both tasks due <= todayStr under linear plan');
  assert.equal(reportHoursLinear.actualPct, 70, 'Weighted actualPct is (4*1 + 6*0.5)/10 = 70%');
  assert.equal(reportHoursLinear.deltaPct, -30, 'DeltaPct is -30%');
  assert.equal(reportHoursLinear.grade, 'danger', 'Delta <= -15% triggers danger grade');
  assert.ok(reportHoursLinear.series.length >= 2, 'Burnup/burndown series generated');

  const reportPages = calculateProjectProgress({ ...proj, metricMode: 'pages' }, projMs, projTasks, projSess, fixedToday);
  assert.equal(reportPages.metricMode, 'pages');
  assert.equal(reportPages.actualPct, 70, 'Pages mode actualPct matches (20+15)/50 = 70%');

  const reportWeightStep = calculateProjectProgress(
    { ...proj, metricMode: 'weight', planCurveMode: 'step' },
    projMs,
    projTasks,
    projSess,
    fixedToday
  );
  assert.equal(reportWeightStep.metricMode, 'weight');
  assert.equal(reportWeightStep.planCurveMode, 'step');

  const overduePatches = buildOverdueReschedulePatches(projTasks, fixedToday, 2.0);
  assert.equal(overduePatches.length, 1, 'Only undone overdue task generates reschedule patch');
  assert.equal(overduePatches[0].startDate, fixedToday);
  db.batchUpdateTaskDates(overduePatches);

  const velocityPatches = buildVelocityRebalancePatches(projTasks, fixedToday, 1.5, 1.0);
  assert.equal(velocityPatches.length, 1);
  db.batchUpdateTaskDates(velocityPatches);

  const afterResched = db.getPlannerSnapshot().tasks.find((t) => t.id === createdBatch[1].id)!;
  assert.ok(afterResched.startDate >= fixedToday, 'Task rescheduled to start >= todayStr');

  db.deleteProject(proj.id);
  const afterDeleteSnap = db.getPlannerSnapshot();
  assert.equal(afterDeleteSnap.tasks.filter((t) => t.projectId === proj.id).length, 0, 'CASCADE delete cleaned up project tasks');

  // 13. Verify Phase 4: SecretStore encryption, settings validation, Bookmarks v3, WebClipper & Dual AI SSE
  const secretPathSafe = path.join(path.dirname(vault), 'secrets-safe.json');
  const xorAdapter = {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(Buffer.from(plain, 'utf8').map((b) => b ^ 0x5a)),
    decryptString: (buf: Buffer) => Buffer.from(buf.map((b) => b ^ 0x5a)).toString('utf8')
  };
  const safeStore = new SecretStore(secretPathSafe, xorAdapter);
  const safeStatus = await safeStore.setSecret('deepseek', 'sk-secret-phase4-9876');
  assert.equal(safeStatus.encryptionBackend, 'safeStorage');
  assert.equal(safeStatus.deepseekHasKey, true);
  assert.ok(!fs.readFileSync(secretPathSafe, 'utf8').includes('sk-secret-phase4-9876'), 'Secret not stored as plaintext');
  assert.equal(await safeStore.getSecret('deepseek'), 'sk-secret-phase4-9876');
  const clearedStatus = await safeStore.setSecret('deepseek', '');
  assert.equal(clearedStatus.deepseekHasKey, false);

  const fallbackPath = path.join(path.dirname(vault), 'secrets-fallback.json');
  const fallbackStore = new SecretStore(fallbackPath);
  const fbStatus = await fallbackStore.setSecret('magpie', 'mp-token-abc12345');
  assert.equal(fbStatus.encryptionBackend, 'fallback');
  assert.ok(!fs.readFileSync(fallbackPath, 'utf8').includes('mp-token-abc12345'), 'Fallback secret encrypted');
  assert.equal(await fallbackStore.getSecret('magpie'), 'mp-token-abc12345');

  const clampedAiSettings = mergeAppSettings(DEFAULT_APP_SETTINGS, {
    ai: { temperature: 99, maxTokens: 32, deepseekBaseUrl: 'http://127.0.0.1:9999/' },
    browser: { clipsSubfolder: '../my_clips/' }
  });
  assert.equal(clampedAiSettings.ai.temperature, 2);
  assert.equal(clampedAiSettings.ai.maxTokens, 256);
  assert.equal(clampedAiSettings.ai.deepseekBaseUrl, 'http://127.0.0.1:9999');

  // Bookmarks CRUD (schema v3)
  db.seedDefaultBookmarksIfEmpty();
  const initBookmarks = db.listBookmarks();
  assert.ok(initBookmarks.length >= 4, 'Default bookmarks seeded');
  const addedBm = db.addBookmark('DeepSeek Docs', 'https://api-docs.deepseek.com');
  assert.ok(db.listBookmarks().some((b) => b.id === addedBm.id));
  db.deleteBookmark(addedBm.id);
  assert.ok(!db.listBookmarks().some((b) => b.id === addedBm.id));

  // Web Clipper HTML -> Markdown + FTS5 indexing
  const sampleHtml = '<html><body><nav>Menu</nav><article><h1>光谱定理讲义</h1><p>实对称矩阵具有<b>正交</b>特征向量，详见 <a href="/paper.pdf">论文原文</a>。</p><pre><code class="language-python">import numpy as np\\nprint(1)</code></pre></article><footer>Copyright</footer></body></html>';
  const clippedMd = htmlToClippedMarkdown(sampleHtml, {
    title: '光谱定理讲义',
    url: 'https://example.com/math/spectral',
    clippedAt: '2026-12-03T10:00:00.000Z'
  });
  assert.ok(clippedMd.includes('source_url: https://example.com/math/spectral'));
  assert.ok(clippedMd.includes('# 光谱定理讲义'));
  assert.ok(clippedMd.includes('[论文原文](https://example.com/paper.pdf)'));
  assert.ok(clippedMd.includes('\`\`\`python'));
  assert.ok(!clippedMd.includes('Copyright'));
  const savedClip = await saveClippedMarkdown(vault, 'clips', '光谱定理讲义', 'https://example.com/math/spectral', clippedMd);
  assert.equal(savedClip.relPath, 'clips/光谱定理讲义.md');
  await db.upsertFile(vault, savedClip.relPath);
  const clipHits = db.search('光谱定理讲义');
  assert.ok(clipHits.some((h) => h.relPath === savedClip.relPath), 'Clipped markdown indexed by FTS5');

  // Mock OpenAI-compatible server for DeepSeek (reasoner + cost) & Magpie (dynamic models + offline)
  const mockServer = http.createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        data: [
          { id: 'magpie-claude-sonnet', owned_by: 'anthropic' },
          { id: 'deepseek-reasoner', owned_by: 'deepseek' },
          { id: 'deepseek-chat', owned_by: 'deepseek' }
        ]
      }));
      return;
    }
    if (req.url === '/v1/chat/completions' && req.method === 'POST') {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        const parsed = JSON.parse(body || '{}');
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
        if (parsed.messages?.some((m: any) => String(m.content).includes('TRIGGER_ABORT'))) {
          res.write('data: {"choices":[{"delta":{"content":"part1"}}]}\\n\\n');
          setTimeout(() => {
            if (!res.writableEnded) {
              res.write('data: {"choices":[{"delta":{"content":"part2"}}]}\\n\\n');
              res.end('data: [DONE]\\n\\n');
            }
          }, 5000);
          return;
        }
        res.write('data: {"model":"deepseek-reasoner","choices":[{"delta":{"reasoning_content":"先验证对称性："}}]}\\n\\n');
        res.write('data: {"model":"deepseek-reasoner","choices":[{"delta":{"content":"结论为 **正交对角化**。"}}]}\\n\\n');
        res.write('data: {"model":"deepseek-reasoner","choices":[],"usage":{"prompt_tokens":1000,"completion_tokens":200,"total_tokens":1200,"prompt_cache_hit_tokens":400,"prompt_cache_miss_tokens":600}}\\n\\n');
        res.end('data: [DONE]\\n\\n');
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const addr = mockServer.address() as { port: number };
  const mockBase = \`http://127.0.0.1:\${addr.port}/v1\`;

  try {
    const aiSecretPath = path.join(path.dirname(vault), 'secrets-ai.json');
    const aiSecStore = new SecretStore(aiSecretPath);
    await aiSecStore.setSecret('deepseek', 'sk-mock-ds');
    const aiSvc = new AiService(aiSecStore);

    const mockSettings = mergeAppSettings(DEFAULT_APP_SETTINGS, {
      ai: { deepseekBaseUrl: mockBase, magpieBaseUrl: mockBase }
    });

    const dsHealth = await aiSvc.checkHealth('deepseek', mockSettings);
    assert.equal(dsHealth.ok, true, 'DeepSeek mock health check passed: ' + dsHealth.error);

    const mpHealth = await aiSvc.checkHealth('magpie', mockSettings);
    assert.equal(mpHealth.ok, true, 'Magpie mock health check passed: ' + mpHealth.error);
    assert.equal(mpHealth.modelsCount, 3);

    const mpModels = await aiSvc.listModels('magpie', mockSettings);
    assert.ok(mpModels.some((m) => m.id === 'magpie-claude-sonnet'));
    assert.ok(mpModels.find((m) => m.id === 'deepseek-reasoner')?.supportsReasoning === true);

    const offlineSettings = mergeAppSettings(DEFAULT_APP_SETTINGS, {
      ai: { magpieBaseUrl: 'http://127.0.0.1:1/v1' }
    });
    const offlineHealth = await aiSvc.checkHealth('magpie', offlineSettings);
    assert.equal(offlineHealth.ok, false, 'Closed port reports Magpie offline');

    const dsChunks: any[] = [];
    await aiSvc.startStream(
      {
        requestId: 'smoke_ds_1',
        provider: 'deepseek',
        model: 'deepseek-reasoner',
        messages: [{ role: 'user', content: '解释谱定理' }]
      },
      mockSettings,
      (c) => dsChunks.push(c)
    );
    const fullReasoning = dsChunks.map((c) => c.deltaReasoning ?? '').join('');
    const fullContent = dsChunks.map((c) => c.deltaContent ?? '').join('');
    const lastUsage = dsChunks.find((c) => c.usage)?.usage;
    assert.ok(fullReasoning.includes('先验证对称性'), 'Reasoning stream extracted');
    assert.ok(fullContent.includes('正交对角化'), 'Content stream extracted');
    assert.ok(lastUsage && lastUsage.estimatedCostCny > 0, 'DeepSeek usage & cost computed');
    assert.equal(dsChunks[dsChunks.length - 1].done, true);

    const abortChunks: any[] = [];
    const abortPromise = aiSvc.startStream(
      {
        requestId: 'smoke_abort_1',
        provider: 'magpie',
        model: 'magpie-claude-sonnet',
        messages: [{ role: 'user', content: 'TRIGGER_ABORT' }]
      },
      mockSettings,
      (c) => abortChunks.push(c)
    );
    setTimeout(() => aiSvc.abortStream('smoke_abort_1'), 80);
    await abortPromise;
    assert.equal(abortChunks[abortChunks.length - 1]?.done, true, 'Aborted stream still terminates with done=true');
  } finally {
    mockServer.close();
  }

  db.close();
  fs.writeFileSync(${JSON.stringify(resultJson)}, JSON.stringify({ ok: true, count, texCompiled, officeConverted }));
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
  console.log(`[smoke-test] PASSED (indexed ${parsed.count} sample files, FTS5 + tags + backlinks + annotations + path-guard + Office fallback + link-repair verified; texCompiled=${parsed.texCompiled}, officeConverted=${parsed.officeConverted})`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
