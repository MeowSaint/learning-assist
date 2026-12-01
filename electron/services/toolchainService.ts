import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import type {
  LatexCompileResult,
  OfficeConvertResult,
  OfficeFallbackData,
  PptxSlideData,
  SyncTexForwardResult,
  SyncTexInverseResult,
  TexCompilerPreference,
  ToolchainStatus
} from '../../src/types/ipc.js';
import { resolveSafePath, toPosixRel } from './fileService.js';

const execFileAsync = promisify(execFile);

const KNOWN_WINDOWS_TEX_DIRS = [
  'C:\\01_APPs\\Office\\LaTeX\\texlive\\2026\\bin\\windows',
  'C:\\texlive\\2026\\bin\\windows',
  'C:\\texlive\\2025\\bin\\windows',
  'C:\\texlive\\2024\\bin\\windows',
  'C:\\Program Files\\MiKTeX\\miktex\\bin\\x64',
  'C:\\Program Files\\Tectonic'
];

const KNOWN_WINDOWS_SOFFICE = [
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe'
];

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function resolveExecutable(
  names: string[],
  extraDirs: string[] = [],
  extraFiles: string[] = []
): Promise<string | null> {
  const isWin = process.platform === 'win32';
  for (const fileCandidate of extraFiles) {
    if (fileCandidate && (await fileExists(fileCandidate))) {
      return fileCandidate;
    }
  }

  for (const dir of extraDirs) {
    if (!dir) continue;
    for (const name of names) {
      const exeName = isWin && !name.endsWith('.exe') ? `${name}.exe` : name;
      const full = path.join(dir, exeName);
      if (await fileExists(full)) return full;
    }
  }

  const locator = isWin ? 'where.exe' : 'which';
  for (const name of names) {
    try {
      const { stdout } = await execFileAsync(locator, [name], { timeout: 3000 });
      const first = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find(Boolean);
      if (first && (await fileExists(first))) return first;
    } catch {
      // not on PATH
    }
  }

  return null;
}

export async function detectToolchains(
  customTexBinDir = '',
  customSofficePath = ''
): Promise<ToolchainStatus> {
  const texDirs = [customTexBinDir, ...(process.platform === 'win32' ? KNOWN_WINDOWS_TEX_DIRS : [])].filter(
    Boolean
  );

  const [tectonic, latexmk, xelatex, pdflatex, synctex, sofficePath] = await Promise.all([
    resolveExecutable(['tectonic'], texDirs),
    resolveExecutable(['latexmk'], texDirs),
    resolveExecutable(['xelatex'], texDirs),
    resolveExecutable(['pdflatex'], texDirs),
    resolveExecutable(['synctex'], texDirs),
    resolveExecutable(
      ['soffice', 'libreoffice'],
      [],
      [customSofficePath, ...(process.platform === 'win32' ? KNOWN_WINDOWS_SOFFICE : [])]
    )
  ]);

  const preferredBin = tectonic ?? latexmk ?? xelatex ?? pdflatex ?? null;

  return {
    tex: {
      available: Boolean(preferredBin),
      preferredBin,
      compilers: { tectonic, latexmk, xelatex, pdflatex },
      synctex
    },
    libreoffice: {
      available: Boolean(sofficePath),
      sofficePath
    }
  };
}

function parseTexErrors(logText: string): Array<{ line: number | null; message: string }> {
  const errors: Array<{ line: number | null; message: string }> = [];
  const lines = logText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i];
    if (cur.startsWith('! ')) {
      let errLine: number | null = null;
      for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
        const m = lines[j].match(/^l\.(\d+)\b/);
        if (m) {
          errLine = Number(m[1]);
          break;
        }
      }
      errors.push({ line: errLine, message: cur.slice(2).trim() });
    } else {
      const fileLineErr = cur.match(/^.*:(\d+):\s*(.+)$/);
      if (fileLineErr && /error|undefined/i.test(fileLineErr[2])) {
        errors.push({ line: Number(fileLineErr[1]), message: fileLineErr[2].trim() });
      }
    }
    if (errors.length >= 20) break;
  }
  return errors;
}

function chooseTexCompiler(
  pref: TexCompilerPreference,
  status: ToolchainStatus['tex']
): { kind: 'tectonic' | 'latexmk' | 'xelatex' | 'pdflatex'; bin: string } | null {
  const c = status.compilers;
  if (pref !== 'auto') {
    const specific = c[pref];
    if (specific) return { kind: pref, bin: specific };
  }
  if (c.xelatex) return { kind: 'xelatex', bin: c.xelatex };
  if (c.tectonic) return { kind: 'tectonic', bin: c.tectonic };
  if (c.latexmk) return { kind: 'latexmk', bin: c.latexmk };
  if (c.pdflatex) return { kind: 'pdflatex', bin: c.pdflatex };
  return null;
}

async function buildTexEnv(
  binPath: string,
  workspaceRoot: string
): Promise<NodeJS.ProcessEnv> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (process.platform !== 'win32' || env.FONTCONFIG_FILE) {
    return env;
  }

  // Locate TeX Live root (e.g. .../texlive/2026/bin/windows/xelatex.exe -> .../texlive/2026)
  const tlRoot = path.resolve(path.dirname(binPath), '..', '..');
  const nativeFc = path.join(tlRoot, 'texmf-var', 'fonts', 'conf', 'fonts.conf');
  if (await fileExists(nativeFc)) {
    return env;
  }

  const fcDir = path.join(workspaceRoot, '.learningAssist', 'cache', '_fontconfig');
  const fcCache = path.join(fcDir, 'cache');
  const fcFile = path.join(fcDir, 'fonts.conf');
  await fs.mkdir(fcCache, { recursive: true });

  const dirs = [
    'C:/Windows/Fonts',
    path.join(tlRoot, 'texmf-dist', 'fonts', 'opentype').replace(/\\/g, '/'),
    path.join(tlRoot, 'texmf-dist', 'fonts', 'truetype').replace(/\\/g, '/')
  ];

  const xml = [
    '<?xml version="1.0"?>',
    '<fontconfig>',
    ...dirs.map((d) => `  <dir>${d}</dir>`),
    `  <cachedir>${fcCache.replace(/\\/g, '/')}</cachedir>`,
    '  <match target="pattern"><test qual="any" name="family"><string>mono</string></test><edit name="family" mode="assign" binding="same"><string>monospace</string></edit></match>',
    '  <match target="pattern"><test qual="any" name="family"><string>sans</string></test><edit name="family" mode="assign" binding="same"><string>sans-serif</string></edit></match>',
    '</fontconfig>'
  ].join('\n');

  await fs.writeFile(fcFile, xml, 'utf8');
  env.FONTCONFIG_PATH = fcDir;
  env.FONTCONFIG_FILE = fcFile;
  return env;
}

async function runTexOnce(
  kind: 'tectonic' | 'latexmk' | 'xelatex' | 'pdflatex',
  bin: string,
  texAbs: string,
  cacheDir: string,
  workspaceRoot: string
): Promise<{ ok: boolean; log: string }> {
  const cwd = path.dirname(texAbs);
  const fileName = path.basename(texAbs);

  let args: string[];
  if (kind === 'tectonic') {
    args = ['-X', 'compile', fileName, '--synctex', '--outdir', cacheDir];
  } else if (kind === 'latexmk') {
    args = [
      '-xelatex',
      '-synctex=1',
      '-interaction=nonstopmode',
      '-file-line-error',
      `-outdir=${cacheDir}`,
      fileName
    ];
  } else {
    args = [
      '-synctex=1',
      '-interaction=nonstopmode',
      '-file-line-error',
      `-output-directory=${cacheDir}`,
      fileName
    ];
  }

  try {
    const env = await buildTexEnv(bin, workspaceRoot);
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd,
      env,
      timeout: 120000,
      maxBuffer: 8 * 1024 * 1024
    });
    return { ok: true, log: `${stdout}\n${stderr}`.trim() };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      log: `${e.stdout ?? ''}\n${e.stderr ?? ''}\n${e.message ?? ''}`.trim()
    };
  }
}

export async function compileLatex(
  workspaceRoot: string,
  texRelPath: string,
  pref: TexCompilerPreference = 'auto',
  customTexBinDir = ''
): Promise<LatexCompileResult> {
  const started = Date.now();
  const normRel = toPosixRel(texRelPath);
  const texAbs = resolveSafePath(workspaceRoot, normRel);
  const status = await detectToolchains(customTexBinDir);
  const chosen = chooseTexCompiler(pref, status.tex);

  if (!chosen) {
    return {
      success: false,
      compilerUsed: 'none',
      pdfCacheRelPath: null,
      durationMs: Date.now() - started,
      log: '未检测到本地 TeX 编译器（XeLaTeX / Tectonic / Latexmk / pdfLaTeX）。请安装或前往「设置 → 工具链与 AI」配置路径。',
      errors: [{ line: null, message: 'No TeX compiler found' }]
    };
  }

  const key = crypto.createHash('sha256').update(normRel).digest('hex').slice(0, 16);
  const cacheSubRel = path.posix.join('latex', key);
  const cacheDir = path.join(workspaceRoot, '.learningAssist', 'cache', 'latex', key);
  await fs.mkdir(cacheDir, { recursive: true });

  let usedKind = chosen.kind;
  let runRes = await runTexOnce(chosen.kind, chosen.bin, texAbs, cacheDir, workspaceRoot);

  // If latexmk failed (e.g. missing perl) and xelatex is present, fall back gracefully
  if (!runRes.ok && chosen.kind === 'latexmk' && status.tex.compilers.xelatex) {
    usedKind = 'xelatex';
    runRes = await runTexOnce(
      'xelatex',
      status.tex.compilers.xelatex,
      texAbs,
      cacheDir,
      workspaceRoot
    );
  }

  const stem = path.basename(texAbs, path.extname(texAbs));
  const pdfAbs = path.join(cacheDir, `${stem}.pdf`);
  const hasPdf = await fileExists(pdfAbs);

  // Also read .log file for complete diagnostics if present
  let fullLog = runRes.log;
  const logAbs = path.join(cacheDir, `${stem}.log`);
  if (await fileExists(logAbs)) {
    try {
      const diskLog = await fs.readFile(logAbs, 'utf8');
      if (diskLog.length > fullLog.length) fullLog = diskLog;
    } catch {
      // ignore
    }
  }

  const errors = parseTexErrors(fullLog);
  const success = runRes.ok && hasPdf;

  return {
    success,
    compilerUsed: usedKind,
    pdfCacheRelPath: hasPdf ? path.posix.join(cacheSubRel, `${stem}.pdf`) : null,
    durationMs: Date.now() - started,
    log: fullLog.slice(-12000),
    errors
  };
}

export function resolveSafeCachePath(workspaceRoot: string, cacheRelPath: string): string {
  const cacheRoot = path.resolve(workspaceRoot, '.learningAssist', 'cache');
  const cleaned = (cacheRelPath || '').replace(/^[/\\]+/, '');
  const target = path.resolve(cacheRoot, cleaned);
  const rel = path.relative(cacheRoot, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Access denied: cache path "${cacheRelPath}" escapes cache directory`);
  }
  return target;
}

export async function readCacheBinary(
  workspaceRoot: string,
  cacheRelPath: string
): Promise<Uint8Array> {
  const abs = resolveSafeCachePath(workspaceRoot, cacheRelPath);
  const buf = await fs.readFile(abs);
  return new Uint8Array(buf);
}

export async function synctexForward(
  workspaceRoot: string,
  texRelPath: string,
  line: number,
  col: number,
  pdfCacheRelPath: string,
  customTexBinDir = ''
): Promise<SyncTexForwardResult> {
  const status = await detectToolchains(customTexBinDir);
  const synctexBin = status.tex.synctex;
  if (!synctexBin) return { ok: false, page: null };

  const texAbs = resolveSafePath(workspaceRoot, texRelPath);
  const pdfAbs = resolveSafeCachePath(workspaceRoot, pdfCacheRelPath);

  try {
    const { stdout } = await execFileAsync(
      synctexBin,
      ['view', '-i', `${Math.max(1, line)}:${Math.max(1, col)}:${texAbs}`, '-o', pdfAbs],
      { timeout: 5000 }
    );
    const pageMatch = stdout.match(/Page:(\d+)/);
    return {
      ok: Boolean(pageMatch),
      page: pageMatch ? Number(pageMatch[1]) : null
    };
  } catch {
    return { ok: false, page: null };
  }
}

export async function synctexInverse(
  workspaceRoot: string,
  pdfCacheRelPath: string,
  page: number,
  x: number,
  y: number,
  customTexBinDir = ''
): Promise<SyncTexInverseResult> {
  const status = await detectToolchains(customTexBinDir);
  const synctexBin = status.tex.synctex;
  if (!synctexBin) return { ok: false, texRelPath: null, line: null };

  const pdfAbs = resolveSafeCachePath(workspaceRoot, pdfCacheRelPath);
  try {
    const { stdout } = await execFileAsync(
      synctexBin,
      ['edit', '-o', `${Math.max(1, page)}:${x.toFixed(2)}:${y.toFixed(2)}:${pdfAbs}`],
      { timeout: 5000 }
    );
    const lineMatch = stdout.match(/Line:(\d+)/);
    const inputMatch = stdout.match(/Input:(.+)/);
    let texRelPath: string | null = null;
    if (inputMatch) {
      const inputAbs = path.resolve(inputMatch[1].trim());
      const rel = path.relative(path.resolve(workspaceRoot), inputAbs);
      if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
        texRelPath = toPosixRel(rel);
      }
    }
    return {
      ok: Boolean(lineMatch),
      texRelPath,
      line: lineMatch ? Number(lineMatch[1]) : null
    };
  } catch {
    return { ok: false, texRelPath: null, line: null };
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractXmlParagraphs(xml: string): string[] {
  const paragraphs: string[] = [];
  const pMatches = xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g);
  for (const pm of pMatches) {
    const runs: string[] = [];
    const tMatches = pm[1].matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g);
    for (const tm of tMatches) {
      runs.push(decodeXmlEntities(tm[1]));
    }
    const line = runs.join('').replace(/\s+/g, ' ').trim();
    if (line) paragraphs.push(line);
  }
  return paragraphs;
}

function mimeFromExt(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.webp') return 'image/webp';
  return 'application/octet-stream';
}

export async function parseOfficeDocument(
  workspaceRoot: string,
  relPath: string
): Promise<OfficeFallbackData> {
  const abs = resolveSafePath(workspaceRoot, relPath);
  const ext = path.extname(abs).toLowerCase();
  const buffer = await fs.readFile(abs);

  if (ext === '.docx') {
    const [htmlRes, textRes] = await Promise.all([
      mammoth.convertToHtml({ buffer }),
      mammoth.extractRawText({ buffer })
    ]);
    return {
      kind: 'docx',
      html: htmlRes.value,
      text: textRes.value,
      warnings: htmlRes.messages.map((m) => m.message)
    };
  }

  if (ext === '.pptx') {
    const zip = await JSZip.loadAsync(buffer);
    const slidePaths = Object.keys(zip.files)
      .map((name) => {
        const m = name.match(/^ppt\/slides\/slide(\d+)\.xml$/);
        return m ? { name, num: Number(m[1]) } : null;
      })
      .filter((x): x is { name: string; num: number } => Boolean(x))
      .sort((a, b) => a.num - b.num);

    const slides: PptxSlideData[] = [];
    const allTexts: string[] = [];

    for (const s of slidePaths) {
      const slideXml = await zip.files[s.name].async('string');
      const paragraphs = extractXmlParagraphs(slideXml);
      const title = paragraphs[0] ?? `第 ${s.num} 页`;
      const bodyParagraphs = paragraphs.length > 1 ? paragraphs.slice(1) : [];

      let notes = '';
      const images: Array<{ name: string; dataUrl: string }> = [];

      const relsName = `ppt/slides/_rels/slide${s.num}.xml.rels`;
      const relsFile = zip.files[relsName];
      if (relsFile) {
        const relsXml = await relsFile.async('string');
        const relMatches = relsXml.matchAll(/<Relationship\b([^>]+)\/>/g);
        for (const rm of relMatches) {
          const attrs = rm[1];
          const typeMatch = attrs.match(/Type="([^"]+)"/);
          const targetMatch = attrs.match(/Target="([^"]+)"/);
          if (!typeMatch || !targetMatch) continue;
          const relType = typeMatch[1];
          const targetRaw = targetMatch[1];
          const resolvedZipPath = path.posix
            .normalize(path.posix.join('ppt/slides', targetRaw))
            .replace(/^\/+/, '');

          if (relType.endsWith('/notesSlide') && zip.files[resolvedZipPath]) {
            const notesXml = await zip.files[resolvedZipPath].async('string');
            notes = extractXmlParagraphs(notesXml)
              .filter((p) => !/^\d+$/.test(p))
              .join('\n');
          } else if (relType.endsWith('/image') && zip.files[resolvedZipPath] && images.length < 4) {
            const imgBuf = await zip.files[resolvedZipPath].async('nodebuffer');
            if (imgBuf.length <= 2 * 1024 * 1024) {
              const b64 = imgBuf.toString('base64');
              images.push({
                name: path.posix.basename(resolvedZipPath),
                dataUrl: `data:${mimeFromExt(resolvedZipPath)};base64,${b64}`
              });
            }
          }
        }
      }

      slides.push({
        index: s.num,
        title,
        paragraphs: bodyParagraphs,
        notes,
        images
      });

      allTexts.push([title, ...bodyParagraphs, notes].filter(Boolean).join('\n'));
    }

    return {
      kind: 'pptx',
      slides,
      text: allTexts.join('\n\n')
    };
  }

  throw new Error(`Unsupported office format for JS fallback preview: ${ext}`);
}

export async function extractOfficeSearchText(absPath: string): Promise<string> {
  const ext = path.extname(absPath).toLowerCase();
  const buffer = await fs.readFile(absPath);

  if (ext === '.docx') {
    const res = await mammoth.extractRawText({ buffer });
    return res.value || '';
  }

  if (ext === '.pptx') {
    const zip = await JSZip.loadAsync(buffer);
    const slidePaths = Object.keys(zip.files)
      .map((name) => {
        const m = name.match(/^ppt\/slides\/slide(\d+)\.xml$/);
        return m ? { name, num: Number(m[1]) } : null;
      })
      .filter((x): x is { name: string; num: number } => Boolean(x))
      .sort((a, b) => a.num - b.num);

    const chunks: string[] = [];
    for (const s of slidePaths) {
      const xml = await zip.files[s.name].async('string');
      chunks.push(...extractXmlParagraphs(xml));
      const notesPath = `ppt/notesSlides/notesSlide${s.num}.xml`;
      if (zip.files[notesPath]) {
        const notesXml = await zip.files[notesPath].async('string');
        chunks.push(...extractXmlParagraphs(notesXml));
      }
    }
    return chunks.join('\n');
  }

  return '';
}

export async function convertOfficeToPdf(
  workspaceRoot: string,
  relPath: string,
  customSofficePath = ''
): Promise<OfficeConvertResult> {
  const normRel = toPosixRel(relPath);
  const srcAbs = resolveSafePath(workspaceRoot, normRel);
  const stat = await fs.stat(srcAbs);

  const hash = crypto
    .createHash('sha256')
    .update(`${normRel}:${stat.size}:${Math.floor(stat.mtimeMs)}`)
    .digest('hex')
    .slice(0, 16);

  const cacheSubRel = path.posix.join('office', hash);
  const cacheDir = path.join(workspaceRoot, '.learningAssist', 'cache', 'office', hash);
  const stem = path.basename(srcAbs, path.extname(srcAbs));
  const targetPdfAbs = path.join(cacheDir, `${stem}.pdf`);

  if (await fileExists(targetPdfAbs)) {
    return {
      ok: true,
      pdfCacheRelPath: path.posix.join(cacheSubRel, `${stem}.pdf`),
      cached: true
    };
  }

  const status = await detectToolchains('', customSofficePath);
  const soffice = status.libreoffice.sofficePath;
  if (!soffice) {
    return {
      ok: false,
      pdfCacheRelPath: null,
      cached: false,
      error: '未检测到本地 LibreOffice (soffice)，已自动使用纯前端大纲兜底预览。'
    };
  }

  await fs.mkdir(cacheDir, { recursive: true });
  const profileDir = path.join(cacheDir, '_lo_profile');
  await fs.mkdir(profileDir, { recursive: true });
  const userInstallUrl = `file:///${profileDir.replace(/\\/g, '/')}`;

  try {
    await execFileAsync(
      soffice,
      [
        `-env:UserInstallation=${userInstallUrl}`,
        '--headless',
        '--norestore',
        '--convert-to',
        'pdf',
        '--outdir',
        cacheDir,
        srcAbs
      ],
      { timeout: 60000 }
    );

    if (await fileExists(targetPdfAbs)) {
      return {
        ok: true,
        pdfCacheRelPath: path.posix.join(cacheSubRel, `${stem}.pdf`),
        cached: false
      };
    }
    return {
      ok: false,
      pdfCacheRelPath: null,
      cached: false,
      error: 'LibreOffice 转换完成但未生成目标 PDF 文件。'
    };
  } catch (err) {
    return {
      ok: false,
      pdfCacheRelPath: null,
      cached: false,
      error: err instanceof Error ? err.message : String(err)
    };
  } finally {
    await fs.rm(profileDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
