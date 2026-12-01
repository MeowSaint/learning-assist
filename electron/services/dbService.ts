import fs from 'node:fs/promises';
import path from 'node:path';
import * as sqlite from 'node:sqlite';
import type { BacklinkItem, SearchHit, TagInfo } from '../../src/types/ipc.js';
import { ensureMetaDirs, resolveSafePath, toPosixRel } from './fileService.js';
import { extractOfficeSearchText } from './toolchainService.js';

type SqliteStatement = {
  run: (...params: unknown[]) => unknown;
  get: (...params: unknown[]) => Record<string, unknown> | undefined;
  all: (...params: unknown[]) => Record<string, unknown>[];
};

type SqliteDB = {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatement;
  close: () => void;
};

const DBConstructor = ((sqlite as unknown as Record<string, unknown>).Database ??
  (sqlite as unknown as Record<string, unknown>).DatabaseSync) as new (filePath: string) => SqliteDB;

const TEXT_EXTS = new Set(['md', 'markdown', 'tex', 'txt', 'json', 'yaml', 'yml', 'csv']);
const IGNORED_DIRS = new Set(['.learningAssist', '.git', 'node_modules']);

function escapeFtsPhrase(query: string): string {
  return `"${query.replace(/"/g, '""')}"`;
}

function buildLikeSnippet(content: string, query: string): string {
  const idx = content.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return content.slice(0, 120).replace(/\s+/g, ' ');
  const start = Math.max(0, idx - 36);
  const end = Math.min(content.length, idx + query.length + 64);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < content.length ? '...' : '';
  const matched = content.slice(idx, idx + query.length);
  const before = content.slice(start, idx);
  const after = content.slice(idx + query.length, end);
  return `${prefix}${before}<mark>${matched}</mark>${after}${suffix}`.replace(/\s+/g, ' ');
}

function extractLinks(content: string): Array<{ targetRaw: string; targetPage: number | null }> {
  const results = new Map<string, number | null>();

  // Wiki links: [[target]] or [[target#page=12]] or [[target|alias]]
  const wikiRe = /\[\[([^\]|\n]+?)(?:\|[^\]\n]*)?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = wikiRe.exec(content)) !== null) {
    const raw = m[1].trim();
    if (!raw) continue;
    const pageMatch = raw.match(/#page=(\d+)/i);
    results.set(raw, pageMatch ? Number(pageMatch[1]) : null);
  }

  // Markdown links: [text](path/to/file.pdf#page=12)
  const mdRe = /\[[^\]]*\]\(([^)\s]+)\)/g;
  while ((m = mdRe.exec(content)) !== null) {
    const raw = m[1].trim();
    if (!raw || /^https?:\/\//i.test(raw) || raw.startsWith('#')) continue;
    const pageMatch = raw.match(/#page=(\d+)/i);
    results.set(raw, pageMatch ? Number(pageMatch[1]) : null);
  }

  return Array.from(results.entries()).map(([targetRaw, targetPage]) => ({
    targetRaw,
    targetPage
  }));
}

export class DbService {
  private db: SqliteDB | null = null;
  private workspaceRoot: string | null = null;

  async openWorkspace(workspaceRoot: string): Promise<void> {
    this.close();
    await ensureMetaDirs(workspaceRoot);
    const dbPath = path.join(workspaceRoot, '.learningAssist', 'index.db');
    this.db = new DBConstructor(dbPath);
    this.workspaceRoot = workspaceRoot;
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.runMigrations();
  }

  close(): void {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // ignore close errors
      }
      this.db = null;
    }
    this.workspaceRoot = null;
  }

  private getDb(): SqliteDB {
    if (!this.db) throw new Error('Database is not initialized');
    return this.db;
  }

  private runMigrations(): void {
    const db = this.getDb();
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);

    const applied = db
      .prepare('SELECT version FROM schema_migrations WHERE version = 1')
      .get();

    if (!applied) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS files (
          rel_path TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          ext TEXT NOT NULL,
          size INTEGER NOT NULL,
          mtime_ms INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS file_tags (
          rel_path TEXT NOT NULL,
          tag TEXT NOT NULL,
          PRIMARY KEY (rel_path, tag)
        );
        CREATE INDEX IF NOT EXISTS idx_file_tags_tag ON file_tags(tag);

        CREATE TABLE IF NOT EXISTS file_links (
          source_path TEXT NOT NULL,
          target_raw TEXT NOT NULL,
          target_page INTEGER,
          PRIMARY KEY (source_path, target_raw)
        );
        CREATE INDEX IF NOT EXISTS idx_file_links_target ON file_links(target_raw);

        CREATE TABLE IF NOT EXISTS doc_contents (
          rel_path TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          content TEXT NOT NULL
        );

        CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
          rel_path UNINDEXED,
          title,
          content,
          tokenize = 'trigram'
        );
      `);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        1,
        Date.now()
      );
    }
  }

  async reindexAll(workspaceRoot?: string): Promise<number> {
    const root = workspaceRoot ?? this.workspaceRoot;
    if (!root) throw new Error('Workspace root is not set');
    const db = this.getDb();
    const foundPaths = new Set<string>();

    const walk = async (relDir: string): Promise<void> => {
      const absDir = resolveSafePath(root, relDir);
      const entries = await fs.readdir(absDir, { withFileTypes: true });
      for (const entry of entries) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        const childRel = toPosixRel(relDir ? path.posix.join(relDir, entry.name) : entry.name);
        if (entry.isDirectory()) {
          await walk(childRel);
        } else if (entry.isFile()) {
          foundPaths.add(childRel);
          await this.upsertFile(root, childRel);
        }
      }
    };

    await walk('');

    const existing = db.prepare('SELECT rel_path FROM files').all();
    for (const row of existing) {
      const relPath = String(row.rel_path);
      if (!foundPaths.has(relPath)) {
        this.removeFile(relPath);
      }
    }

    return foundPaths.size;
  }

  async upsertFile(workspaceRoot: string, relPath: string): Promise<void> {
    const db = this.getDb();
    const normRel = toPosixRel(relPath);
    const abs = resolveSafePath(workspaceRoot, normRel);
    let stat;
    try {
      stat = await fs.stat(abs);
    } catch {
      this.removeFile(normRel);
      return;
    }
    if (!stat.isFile()) return;

    const name = path.posix.basename(normRel);
    const ext = path.extname(name).replace(/^\./, '').toLowerCase();

    db.prepare(
      `INSERT INTO files (rel_path, name, ext, size, mtime_ms, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(rel_path) DO UPDATE SET
         name = excluded.name,
         ext = excluded.ext,
         size = excluded.size,
         mtime_ms = excluded.mtime_ms,
         updated_at = excluded.updated_at`
    ).run(normRel, name, ext, stat.size, stat.mtimeMs, Date.now());

    let content = '';
    if (TEXT_EXTS.has(ext) && stat.size <= 2 * 1024 * 1024) {
      try {
        content = await fs.readFile(abs, 'utf8');
      } catch {
        content = '';
      }
    } else if ((ext === 'docx' || ext === 'pptx') && stat.size <= 20 * 1024 * 1024) {
      try {
        content = await extractOfficeSearchText(abs);
      } catch {
        content = '';
      }
    }

    db.prepare('DELETE FROM docs_fts WHERE rel_path = ?').run(normRel);
    db.prepare('DELETE FROM doc_contents WHERE rel_path = ?').run(normRel);
    db.prepare('INSERT INTO docs_fts (rel_path, title, content) VALUES (?, ?, ?)').run(
      normRel,
      name,
      content
    );
    db.prepare('INSERT INTO doc_contents (rel_path, title, content) VALUES (?, ?, ?)').run(
      normRel,
      name,
      content
    );

    // Update extracted links for markdown / tex files
    db.prepare('DELETE FROM file_links WHERE source_path = ?').run(normRel);
    if (ext === 'md' || ext === 'markdown' || ext === 'tex') {
      const links = extractLinks(content);
      const insertLink = db.prepare(
        'INSERT OR REPLACE INTO file_links (source_path, target_raw, target_page) VALUES (?, ?, ?)'
      );
      for (const link of links) {
        insertLink.run(normRel, link.targetRaw, link.targetPage);
      }
    }
  }

  removeFile(relPath: string): void {
    const db = this.getDb();
    const norm = toPosixRel(relPath);
    db.prepare('DELETE FROM files WHERE rel_path = ?').run(norm);
    db.prepare('DELETE FROM docs_fts WHERE rel_path = ?').run(norm);
    db.prepare('DELETE FROM doc_contents WHERE rel_path = ?').run(norm);
    db.prepare('DELETE FROM file_tags WHERE rel_path = ?').run(norm);
    db.prepare('DELETE FROM file_links WHERE source_path = ?').run(norm);
  }

  renameFilePath(oldRelPath: string, newRelPath: string): void {
    const db = this.getDb();
    const oldNorm = toPosixRel(oldRelPath);
    const newNorm = toPosixRel(newRelPath);
    const newName = path.posix.basename(newNorm);

    // Handle both exact file rename and folder prefix rename
    const rows = db
      .prepare('SELECT rel_path FROM files WHERE rel_path = ? OR rel_path LIKE ?')
      .all(oldNorm, `${oldNorm}/%`);

    for (const row of rows) {
      const cur = String(row.rel_path);
      const next = cur === oldNorm ? newNorm : `${newNorm}${cur.slice(oldNorm.length)}`;
      const nextName = cur === oldNorm ? newName : path.posix.basename(next);
      db.prepare('UPDATE files SET rel_path = ?, name = ?, updated_at = ? WHERE rel_path = ?').run(
        next,
        nextName,
        Date.now(),
        cur
      );
      db.prepare('UPDATE docs_fts SET rel_path = ?, title = ? WHERE rel_path = ?').run(
        next,
        nextName,
        cur
      );
      db.prepare('UPDATE doc_contents SET rel_path = ?, title = ? WHERE rel_path = ?').run(
        next,
        nextName,
        cur
      );
      db.prepare('UPDATE file_tags SET rel_path = ? WHERE rel_path = ?').run(next, cur);
      db.prepare('UPDATE file_links SET source_path = ? WHERE source_path = ?').run(next, cur);
    }
  }

  search(query: string): SearchHit[] {
    const db = this.getDb();
    const q = query.trim();
    if (!q) return [];

    const tagsByFile = this.getTagsMap();
    const hits: SearchHit[] = [];

    if (q.length >= 3) {
      try {
        const phrase = escapeFtsPhrase(q);
        const rows = db
          .prepare(
            `SELECT rel_path, title, snippet(docs_fts, 2, '<mark>', '</mark>', '...', 24) AS snip
             FROM docs_fts
             WHERE docs_fts MATCH ?
             ORDER BY rank
             LIMIT 40`
          )
          .all(phrase);
        for (const r of rows) {
          const relPath = String(r.rel_path);
          hits.push({
            relPath,
            title: String(r.title),
            snippet: String(r.snip || ''),
            tags: tagsByFile[relPath] ?? []
          });
        }
      } catch {
        // Fallback to LIKE below
      }
    }

    if (hits.length === 0) {
      const likePattern = `%${q.replace(/[%_]/g, '\\$&')}%`;
      const rows = db
        .prepare(
          `SELECT rel_path, title, content
           FROM doc_contents
           WHERE title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\'
           LIMIT 40`
        )
        .all(likePattern, likePattern);
      for (const r of rows) {
        const relPath = String(r.rel_path);
        hits.push({
          relPath,
          title: String(r.title),
          snippet: buildLikeSnippet(String(r.content || ''), q),
          tags: tagsByFile[relPath] ?? []
        });
      }
    }

    return hits;
  }

  getTagsMap(): Record<string, string[]> {
    const db = this.getDb();
    const rows = db.prepare('SELECT rel_path, tag FROM file_tags ORDER BY tag ASC').all();
    const map: Record<string, string[]> = {};
    for (const r of rows) {
      const rel = String(r.rel_path);
      if (!map[rel]) map[rel] = [];
      map[rel].push(String(r.tag));
    }
    return map;
  }

  getAllTags(): TagInfo[] {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT tag, COUNT(*) AS count FROM file_tags GROUP BY tag ORDER BY count DESC, tag ASC')
      .all();
    return rows.map((r) => ({ tag: String(r.tag), count: Number(r.count) }));
  }

  getFileTags(relPath: string): string[] {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT tag FROM file_tags WHERE rel_path = ? ORDER BY tag ASC')
      .all(toPosixRel(relPath));
    return rows.map((r) => String(r.tag));
  }

  setFileTags(relPath: string, tags: string[]): string[] {
    const db = this.getDb();
    const norm = toPosixRel(relPath);
    const normalized = Array.from(
      new Set(
        tags
          .map((t) => t.trim().replace(/^#/, ''))
          .filter((t) => t.length > 0)
      )
    );

    db.prepare('DELETE FROM file_tags WHERE rel_path = ?').run(norm);
    const ins = db.prepare('INSERT OR IGNORE INTO file_tags (rel_path, tag) VALUES (?, ?)');
    for (const tag of normalized) {
      ins.run(norm, tag);
    }
    return normalized;
  }

  getFilesByTag(tag: string): string[] {
    const db = this.getDb();
    const clean = tag.trim().replace(/^#/, '');
    const rows = db
      .prepare('SELECT rel_path FROM file_tags WHERE tag = ? ORDER BY rel_path ASC')
      .all(clean);
    return rows.map((r) => String(r.rel_path));
  }

  getBacklinks(targetRelPath: string): BacklinkItem[] {
    const db = this.getDb();
    const norm = toPosixRel(targetRelPath);
    const baseName = path.posix.basename(norm);
    const stem = baseName.replace(/\.[^.]+$/, '');

    const rows = db
      .prepare('SELECT source_path, target_raw, target_page FROM file_links')
      .all();

    const matched: BacklinkItem[] = [];
    for (const r of rows) {
      const sourcePath = String(r.source_path);
      if (sourcePath === norm) continue;
      const targetRaw = String(r.target_raw);
      const rawNoAnchor = targetRaw.split('#')[0].trim();
      const rawBase = path.posix.basename(rawNoAnchor);
      const rawStem = rawBase.replace(/\.[^.]+$/, '');

      if (
        rawNoAnchor === norm ||
        rawBase === baseName ||
        (stem && rawStem === stem)
      ) {
        matched.push({
          sourcePath,
          sourceTitle: path.posix.basename(sourcePath),
          targetRaw,
          targetPage: r.target_page === null || r.target_page === undefined ? null : Number(r.target_page)
        });
      }
    }
    return matched;
  }
}
