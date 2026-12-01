import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveSafePath, toPosixRel } from './fileService.js';

const IGNORED_DIRS = new Set(['.learningAssist', '.git', 'node_modules']);
const MD_EXTS = new Set(['.md', '.markdown']);

async function collectMarkdownFiles(workspaceRoot: string, relDir = ''): Promise<string[]> {
  const absDir = resolveSafePath(workspaceRoot, relDir);
  const entries = await fs.readdir(absDir, { withFileTypes: true });
  const out: string[] = [];

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const childRel = toPosixRel(relDir ? path.posix.join(relDir, entry.name) : entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collectMarkdownFiles(workspaceRoot, childRel)));
    } else if (entry.isFile() && MD_EXTS.has(path.extname(entry.name).toLowerCase())) {
      out.push(childRel);
    }
  }
  return out;
}

function mapMovedPath(candidateRel: string, oldRel: string, newRel: string, isDir: boolean): string {
  const norm = toPosixRel(candidateRel);
  if (!isDir) {
    return norm === oldRel ? newRel : norm;
  }
  if (norm === oldRel) return newRel;
  if (norm.startsWith(`${oldRel}/`)) return `${newRel}${norm.slice(oldRel.length)}`;
  return norm;
}

function reverseMapNewMdPath(curMdRel: string, oldRel: string, newRel: string, isDir: boolean): string {
  const norm = toPosixRel(curMdRel);
  if (!isDir) {
    return norm === newRel ? oldRel : norm;
  }
  if (norm === newRel) return oldRel;
  if (norm.startsWith(`${newRel}/`)) return `${oldRel}${norm.slice(newRel.length)}`;
  return norm;
}

function doesTargetMatchOld(
  rawPathPart: string,
  prevMdRel: string,
  oldRel: string,
  isDir: boolean
): { matched: boolean; resolvedOldRel: string | null } {
  const clean = toPosixRel(rawPathPart.trim());
  if (!clean) return { matched: false, resolvedOldRel: null };

  const prevDir = path.posix.dirname(prevMdRel);
  const candidates: string[] = [];

  if (clean.startsWith('./') || clean.startsWith('../')) {
    candidates.push(toPosixRel(path.posix.normalize(path.posix.join(prevDir === '.' ? '' : prevDir, clean))));
  } else {
    candidates.push(clean);
    if (prevDir !== '.') {
      candidates.push(toPosixRel(path.posix.normalize(path.posix.join(prevDir, clean))));
    }
  }

  for (const cand of candidates) {
    if (!isDir && cand === oldRel) {
      return { matched: true, resolvedOldRel: cand };
    }
    if (isDir && (cand === oldRel || cand.startsWith(`${oldRel}/`))) {
      return { matched: true, resolvedOldRel: cand };
    }
  }

  // Also check if target was resolved relative to prevMdRel (for self-moved notes pointing to unmoved assets)
  return { matched: false, resolvedOldRel: candidates[0] ?? null };
}

function formatRewrittenPath(
  rawPathPart: string,
  curMdRel: string,
  newTargetRel: string
): string {
  const clean = rawPathPart.trim();
  const isRootStyle = !clean.startsWith('./') && !clean.startsWith('../') && clean.includes('/') && !clean.startsWith('assets/');
  if (isRootStyle) {
    return newTargetRel;
  }
  const curDir = path.posix.dirname(curMdRel);
  let rel = path.posix.relative(curDir === '.' ? '' : curDir, newTargetRel);
  if (!rel) rel = path.posix.basename(newTargetRel);
  return rel;
}

/**
 * Automatically repairs Markdown relative links, image links, and [[wikilinks]]
 * across the workspace when a file or directory is renamed or moved.
 */
export async function repairMarkdownLinksOnMove(
  workspaceRoot: string,
  oldRelPath: string,
  newRelPath: string,
  isDirectory: boolean
): Promise<string[]> {
  const oldNorm = toPosixRel(oldRelPath);
  const newNorm = toPosixRel(newRelPath);
  if (oldNorm === newNorm) return [];

  const mdFiles = await collectMarkdownFiles(workspaceRoot);
  const repairedFiles: string[] = [];

  const oldBase = path.posix.basename(oldNorm);
  const newBase = path.posix.basename(newNorm);
  const oldStem = oldBase.replace(/\.[^.]+$/, '');
  const newStem = newBase.replace(/\.[^.]+$/, '');
  const oldHasExt = path.posix.extname(oldBase) !== '';

  for (const curMdRel of mdFiles) {
    const absMd = resolveSafePath(workspaceRoot, curMdRel);
    let content: string;
    try {
      content = await fs.readFile(absMd, 'utf8');
    } catch {
      continue;
    }

    const prevMdRel = reverseMapNewMdPath(curMdRel, oldNorm, newNorm, isDirectory);
    const mdItselfMoved = prevMdRel !== curMdRel;
    let updated = content;

    // 1. Standard Markdown links & images: [label](target) or ![alt](target)
    updated = updated.replace(/(!?\[[^\]]*\])\(([^)\s]+)\)/g, (full, prefix: string, rawTarget: string) => {
      if (/^(https?:|mailto:|data:|la-asset:|#)/i.test(rawTarget)) {
        return full;
      }
      const hashIdx = rawTarget.indexOf('#');
      const pathPart = hashIdx >= 0 ? rawTarget.slice(0, hashIdx) : rawTarget;
      const anchor = hashIdx >= 0 ? rawTarget.slice(hashIdx) : '';

      let decodedPath = pathPart;
      try {
        decodedPath = decodeURIComponent(pathPart);
      } catch {
        // keep raw
      }

      const { matched, resolvedOldRel } = doesTargetMatchOld(decodedPath, prevMdRel, oldNorm, isDirectory);
      if (!matched && !mdItselfMoved) {
        return full;
      }

      if (!resolvedOldRel) return full;
      const newTargetRel = mapMovedPath(resolvedOldRel, oldNorm, newNorm, isDirectory);

      // Only rewrite unmoved target when the markdown note itself moved directories
      if (!matched && mdItselfMoved && path.posix.dirname(prevMdRel) === path.posix.dirname(curMdRel)) {
        return full;
      }

      const rewritten = formatRewrittenPath(decodedPath, curMdRel, newTargetRel);
      if (rewritten === decodedPath) return full;
      return `${prefix}(${rewritten}${anchor})`;
    });

    // 2. Wikilinks: [[target#anchor|alias]]
    updated = updated.replace(/\[\[([^\]\n]+?)\]\]/g, (full, inner: string) => {
      const pipeIdx = inner.indexOf('|');
      const targetWithAnchor = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
      const alias = pipeIdx >= 0 ? inner.slice(pipeIdx) : '';

      const hashIdx = targetWithAnchor.indexOf('#');
      const targetPath = (hashIdx >= 0 ? targetWithAnchor.slice(0, hashIdx) : targetWithAnchor).trim();
      const anchor = hashIdx >= 0 ? targetWithAnchor.slice(hashIdx) : '';

      if (!targetPath) return full;

      const targetClean = toPosixRel(targetPath);
      let nextTarget: string | null = null;

      if (targetClean.includes('/')) {
        const { matched, resolvedOldRel } = doesTargetMatchOld(targetClean, prevMdRel, oldNorm, isDirectory);
        if (matched && resolvedOldRel) {
          nextTarget = mapMovedPath(resolvedOldRel, oldNorm, newNorm, isDirectory);
          // Preserve extensionless style if original omitted extension
          if (!path.posix.extname(targetClean) && path.posix.extname(nextTarget)) {
            nextTarget = nextTarget.replace(/\.[^.]+$/, '');
          }
        }
      } else if (!isDirectory) {
        // Short wikilink like [[特征值笔记]] or [[线性代数第3章.pdf]]
        if (targetClean === oldBase) {
          nextTarget = newBase;
        } else if (!path.posix.extname(targetClean) && oldHasExt && targetClean === oldStem) {
          nextTarget = newStem;
        }
      }

      if (!nextTarget || nextTarget === targetPath) return full;
      return `[[${nextTarget}${anchor}${alias}]]`;
    });

    if (updated !== content) {
      await fs.writeFile(absMd, updated, 'utf8');
      repairedFiles.push(curMdRel);
    }
  }

  return repairedFiles;
}
