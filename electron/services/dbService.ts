import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as sqlite from 'node:sqlite';
import type {
  BacklinkItem,
  BrowserBookmark,
  CreateMilestoneInput,
  CreateProjectInput,
  CreateTaskInput,
  LogSessionInput,
  PlanCurveMode,
  PlannerSnapshot,
  ProjectMetricMode,
  SearchHit,
  StudyMilestone,
  StudyProject,
  StudySession,
  StudyTask,
  TagInfo,
  TaskDatePatch,
  TaskPriority,
  TaskStatus,
  UpdateMilestoneInput,
  UpdateProjectInput,
  UpdateTaskInput
} from '../../src/types/ipc.js';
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
    this.db.exec('PRAGMA foreign_keys = ON;');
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

    const v2Applied = db
      .prepare('SELECT version FROM schema_migrations WHERE version = 2')
      .get();

    if (!v2Applied) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          start_date TEXT NOT NULL,
          end_date TEXT NOT NULL,
          target_daily_hours REAL NOT NULL DEFAULT 2.0,
          metric_mode TEXT NOT NULL DEFAULT 'hours',
          plan_curve_mode TEXT NOT NULL DEFAULT 'linear',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS milestones (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          title TEXT NOT NULL,
          due_date TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_milestones_project ON milestones(project_id);

        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          milestone_id TEXT,
          title TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'todo',
          priority TEXT NOT NULL DEFAULT 'medium',
          start_date TEXT NOT NULL,
          due_date TEXT NOT NULL,
          estimated_hours REAL NOT NULL DEFAULT 1.0,
          actual_hours REAL NOT NULL DEFAULT 0.0,
          estimated_pages INTEGER NOT NULL DEFAULT 0,
          completed_pages INTEGER NOT NULL DEFAULT 0,
          weight REAL NOT NULL DEFAULT 1.0,
          progress REAL NOT NULL DEFAULT 0.0,
          linked_file TEXT,
          linked_page_start INTEGER,
          linked_page_end INTEGER,
          linked_note TEXT,
          review_rule TEXT NOT NULL DEFAULT '',
          completed_at TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
          FOREIGN KEY (milestone_id) REFERENCES milestones(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);

        CREATE TABLE IF NOT EXISTS study_sessions (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          task_id TEXT,
          started_at TEXT NOT NULL,
          duration_minutes REAL NOT NULL,
          source TEXT NOT NULL DEFAULT 'pomodoro',
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
          FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_project ON study_sessions(project_id);
      `);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        2,
        Date.now()
      );
    }

    const v3Applied = db
      .prepare('SELECT version FROM schema_migrations WHERE version = 3')
      .get();

    if (!v3Applied) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS browser_bookmarks (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          url TEXT NOT NULL UNIQUE,
          created_at INTEGER NOT NULL
        );
      `);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        3,
        Date.now()
      );
    }
  }

  async reindexAll(workspaceRoot?: string, force = false): Promise<number> {
    const root = workspaceRoot ?? this.workspaceRoot;
    if (!root) throw new Error('Workspace root is not set');
    const db = this.getDb();
    const foundPaths = new Set<string>();
    const existingMeta = new Map<string, { mtimeMs: number; size: number }>();

    const existingRows = db.prepare('SELECT rel_path, mtime_ms, size FROM files').all();
    for (const row of existingRows) {
      existingMeta.set(String(row.rel_path), {
        mtimeMs: Number(row.mtime_ms),
        size: Number(row.size)
      });
    }

    const toUpsert: Array<{ relPath: string; size: number; mtimeMs: number }> = [];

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
          if (force) {
            toUpsert.push({ relPath: childRel, size: -1, mtimeMs: -1 });
            continue;
          }
          const prev = existingMeta.get(childRel);
          if (!prev) {
            toUpsert.push({ relPath: childRel, size: -1, mtimeMs: -1 });
            continue;
          }
          try {
            const stat = await fs.stat(resolveSafePath(root, childRel));
            if (Math.abs(stat.mtimeMs - prev.mtimeMs) >= 1 || stat.size !== prev.size) {
              toUpsert.push({ relPath: childRel, size: stat.size, mtimeMs: stat.mtimeMs });
            }
          } catch {
            // Skip vanished file
          }
        }
      }
    };

    await walk('');

    const deletedPaths: string[] = [];
    for (const relPath of existingMeta.keys()) {
      if (!foundPaths.has(relPath)) {
        deletedPaths.push(relPath);
      }
    }

    if (deletedPaths.length > 0) {
      db.exec('BEGIN');
      try {
        for (const relPath of deletedPaths) {
          this.removeFile(relPath);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }

    // Extract & write changed files in batches wrapped in transactions
    const BATCH_SIZE = 40;
    for (let i = 0; i < toUpsert.length; i += BATCH_SIZE) {
      const slice = toUpsert.slice(i, i + BATCH_SIZE);
      const prepared = await Promise.all(
        slice.map((item) => this.prepareFileIndexRecord(root, item.relPath))
      );
      db.exec('BEGIN');
      try {
        for (const rec of prepared) {
          if (rec) this.writePreparedRecord(rec);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }

    return foundPaths.size;
  }

  private async prepareFileIndexRecord(
    workspaceRoot: string,
    relPath: string
  ): Promise<{
    normRel: string;
    name: string;
    ext: string;
    size: number;
    mtimeMs: number;
    content: string;
  } | null> {
    const normRel = toPosixRel(relPath);
    const abs = resolveSafePath(workspaceRoot, normRel);
    let stat;
    try {
      stat = await fs.stat(abs);
    } catch {
      this.removeFile(normRel);
      return null;
    }
    if (!stat.isFile()) return null;

    const name = path.posix.basename(normRel);
    const ext = path.extname(name).replace(/^\./, '').toLowerCase();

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

    return {
      normRel,
      name,
      ext,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      content
    };
  }

  private writePreparedRecord(rec: {
    normRel: string;
    name: string;
    ext: string;
    size: number;
    mtimeMs: number;
    content: string;
  }): void {
    const db = this.getDb();
    db.prepare(
      `INSERT INTO files (rel_path, name, ext, size, mtime_ms, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(rel_path) DO UPDATE SET
         name = excluded.name,
         ext = excluded.ext,
         size = excluded.size,
         mtime_ms = excluded.mtime_ms,
         updated_at = excluded.updated_at`
    ).run(rec.normRel, rec.name, rec.ext, rec.size, rec.mtimeMs, Date.now());

    db.prepare('DELETE FROM docs_fts WHERE rel_path = ?').run(rec.normRel);
    db.prepare('DELETE FROM doc_contents WHERE rel_path = ?').run(rec.normRel);
    db.prepare('INSERT INTO docs_fts (rel_path, title, content) VALUES (?, ?, ?)').run(
      rec.normRel,
      rec.name,
      rec.content
    );
    db.prepare('INSERT INTO doc_contents (rel_path, title, content) VALUES (?, ?, ?)').run(
      rec.normRel,
      rec.name,
      rec.content
    );

    db.prepare('DELETE FROM file_links WHERE source_path = ?').run(rec.normRel);
    if (rec.ext === 'md' || rec.ext === 'markdown' || rec.ext === 'tex') {
      const links = extractLinks(rec.content);
      const insertLink = db.prepare(
        'INSERT OR REPLACE INTO file_links (source_path, target_raw, target_page) VALUES (?, ?, ?)'
      );
      for (const link of links) {
        insertLink.run(rec.normRel, link.targetRaw, link.targetPage);
      }
    }
  }

  async upsertFile(workspaceRoot: string, relPath: string): Promise<void> {
    const rec = await this.prepareFileIndexRecord(workspaceRoot, relPath);
    if (rec) {
      this.writePreparedRecord(rec);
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

  // ==================== Phase 3: Planner CRUD & Focus Sessions ====================

  private mapProject(r: Record<string, unknown>): StudyProject {
    return {
      id: String(r.id),
      name: String(r.name),
      description: String(r.description ?? ''),
      startDate: String(r.start_date),
      endDate: String(r.end_date),
      targetDailyHours: Number(r.target_daily_hours ?? 2),
      metricMode: (String(r.metric_mode ?? 'hours') as ProjectMetricMode),
      planCurveMode: (String(r.plan_curve_mode ?? 'linear') as PlanCurveMode),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at)
    };
  }

  private mapMilestone(r: Record<string, unknown>): StudyMilestone {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      title: String(r.title),
      dueDate: String(r.due_date),
      sortOrder: Number(r.sort_order ?? 0),
      createdAt: Number(r.created_at)
    };
  }

  private mapTask(r: Record<string, unknown>): StudyTask {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      milestoneId: r.milestone_id ? String(r.milestone_id) : null,
      title: String(r.title),
      status: String(r.status ?? 'todo') as TaskStatus,
      priority: String(r.priority ?? 'medium') as TaskPriority,
      startDate: String(r.start_date),
      dueDate: String(r.due_date),
      estimatedHours: Number(r.estimated_hours ?? 1),
      actualHours: Number(r.actual_hours ?? 0),
      estimatedPages: Number(r.estimated_pages ?? 0),
      completedPages: Number(r.completed_pages ?? 0),
      weight: Number(r.weight ?? 1),
      progress: Number(r.progress ?? 0),
      linkedFile: r.linked_file ? String(r.linked_file) : null,
      linkedPageStart:
        r.linked_page_start === null || r.linked_page_start === undefined
          ? null
          : Number(r.linked_page_start),
      linkedPageEnd:
        r.linked_page_end === null || r.linked_page_end === undefined
          ? null
          : Number(r.linked_page_end),
      linkedNote: r.linked_note ? String(r.linked_note) : null,
      reviewRule: String(r.review_rule ?? ''),
      completedAt: r.completed_at ? String(r.completed_at) : null,
      sortOrder: Number(r.sort_order ?? 0),
      createdAt: Number(r.created_at)
    };
  }

  private mapSession(r: Record<string, unknown>): StudySession {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      taskId: r.task_id ? String(r.task_id) : null,
      startedAt: String(r.started_at),
      durationMinutes: Number(r.duration_minutes ?? 0),
      source: String(r.source ?? 'pomodoro') as StudySession['source']
    };
  }

  getPlannerSnapshot(): PlannerSnapshot {
    const db = this.getDb();
    const projects = db
      .prepare('SELECT * FROM projects ORDER BY created_at ASC')
      .all()
      .map((r) => this.mapProject(r));
    const milestones = db
      .prepare('SELECT * FROM milestones ORDER BY sort_order ASC, due_date ASC')
      .all()
      .map((r) => this.mapMilestone(r));
    const tasks = db
      .prepare('SELECT * FROM tasks ORDER BY sort_order ASC, due_date ASC, created_at ASC')
      .all()
      .map((r) => this.mapTask(r));
    const sessions = db
      .prepare('SELECT * FROM study_sessions ORDER BY started_at DESC LIMIT 300')
      .all()
      .map((r) => this.mapSession(r));
    return { projects, milestones, tasks, sessions };
  }

  createProject(input: CreateProjectInput): StudyProject {
    const db = this.getDb();
    const id = `proj_${crypto.randomUUID().slice(0, 12)}`;
    const now = Date.now();
    db.prepare(
      `INSERT INTO projects
       (id, name, description, start_date, end_date, target_daily_hours, metric_mode, plan_curve_mode, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.name.trim() || '未命名学习项目',
      input.description?.trim() ?? '',
      input.startDate,
      input.endDate,
      Math.max(0.25, input.targetDailyHours ?? 2),
      input.metricMode ?? 'hours',
      input.planCurveMode ?? 'linear',
      now,
      now
    );
    const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!row) throw new Error('Failed to create project');
    return this.mapProject(row);
  }

  updateProject(input: UpdateProjectInput): StudyProject {
    const db = this.getDb();
    const cur = db.prepare('SELECT * FROM projects WHERE id = ?').get(input.id);
    if (!cur) throw new Error(`Project not found: ${input.id}`);
    const prev = this.mapProject(cur);
    const now = Date.now();
    db.prepare(
      `UPDATE projects SET
         name = ?,
         description = ?,
         start_date = ?,
         end_date = ?,
         target_daily_hours = ?,
         metric_mode = ?,
         plan_curve_mode = ?,
         updated_at = ?
       WHERE id = ?`
    ).run(
      input.name !== undefined ? input.name.trim() || prev.name : prev.name,
      input.description !== undefined ? input.description : prev.description,
      input.startDate ?? prev.startDate,
      input.endDate ?? prev.endDate,
      input.targetDailyHours !== undefined
        ? Math.max(0.25, input.targetDailyHours)
        : prev.targetDailyHours,
      input.metricMode ?? prev.metricMode,
      input.planCurveMode ?? prev.planCurveMode,
      now,
      input.id
    );
    const next = db.prepare('SELECT * FROM projects WHERE id = ?').get(input.id)!;
    return this.mapProject(next);
  }

  deleteProject(id: string): void {
    const db = this.getDb();
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  }

  createMilestone(input: CreateMilestoneInput): StudyMilestone {
    const db = this.getDb();
    const id = `ms_${crypto.randomUUID().slice(0, 12)}`;
    const now = Date.now();
    db.prepare(
      `INSERT INTO milestones (id, project_id, title, due_date, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, input.projectId, input.title.trim() || '新阶段', input.dueDate, input.sortOrder ?? 0, now);
    const row = db.prepare('SELECT * FROM milestones WHERE id = ?').get(id)!;
    return this.mapMilestone(row);
  }

  updateMilestone(input: UpdateMilestoneInput): StudyMilestone {
    const db = this.getDb();
    const cur = db.prepare('SELECT * FROM milestones WHERE id = ?').get(input.id);
    if (!cur) throw new Error(`Milestone not found: ${input.id}`);
    const prev = this.mapMilestone(cur);
    db.prepare(
      `UPDATE milestones SET title = ?, due_date = ?, sort_order = ? WHERE id = ?`
    ).run(
      input.title !== undefined ? input.title.trim() || prev.title : prev.title,
      input.dueDate ?? prev.dueDate,
      input.sortOrder ?? prev.sortOrder,
      input.id
    );
    const next = db.prepare('SELECT * FROM milestones WHERE id = ?').get(input.id)!;
    return this.mapMilestone(next);
  }

  deleteMilestone(id: string): void {
    const db = this.getDb();
    db.prepare('DELETE FROM milestones WHERE id = ?').run(id);
  }

  createTask(input: CreateTaskInput): StudyTask {
    const db = this.getDb();
    const id = `task_${crypto.randomUUID().slice(0, 12)}`;
    const now = Date.now();
    const status: TaskStatus = input.status ?? 'todo';
    const progress =
      input.progress !== undefined
        ? Math.min(100, Math.max(0, input.progress))
        : status === 'done'
        ? 100
        : 0;
    const completedAt = status === 'done' || progress >= 100 ? new Date().toISOString().slice(0, 10) : null;

    db.prepare(
      `INSERT INTO tasks
       (id, project_id, milestone_id, title, status, priority, start_date, due_date,
        estimated_hours, actual_hours, estimated_pages, completed_pages, weight, progress,
        linked_file, linked_page_start, linked_page_end, linked_note, review_rule,
        completed_at, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.projectId,
      input.milestoneId ?? null,
      input.title.trim() || '未命名学习任务',
      status,
      input.priority ?? 'medium',
      input.startDate,
      input.dueDate,
      Math.max(0.1, input.estimatedHours ?? 1),
      Math.max(0, input.actualHours ?? 0),
      Math.max(0, Math.round(input.estimatedPages ?? 0)),
      Math.max(0, Math.round(input.completedPages ?? 0)),
      Math.max(0.1, input.weight ?? 1),
      progress,
      input.linkedFile ?? null,
      input.linkedPageStart ?? null,
      input.linkedPageEnd ?? null,
      input.linkedNote ?? null,
      input.reviewRule ?? '',
      completedAt,
      input.sortOrder ?? 0,
      now
    );
    const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id)!;
    return this.mapTask(row);
  }

  updateTask(input: UpdateTaskInput): StudyTask {
    const db = this.getDb();
    const cur = db.prepare('SELECT * FROM tasks WHERE id = ?').get(input.id);
    if (!cur) throw new Error(`Task not found: ${input.id}`);
    const prev = this.mapTask(cur);

    let nextStatus = input.status ?? prev.status;
    let nextProgress =
      input.progress !== undefined
        ? Math.min(100, Math.max(0, input.progress))
        : prev.progress;

    const nextEstimatedPages =
      input.estimatedPages !== undefined
        ? Math.max(0, Math.round(input.estimatedPages))
        : prev.estimatedPages;
    let nextCompletedPages =
      input.completedPages !== undefined
        ? Math.max(0, Math.round(input.completedPages))
        : prev.completedPages;

    if (input.status === 'done' && input.progress === undefined) {
      nextProgress = 100;
      if (nextEstimatedPages > 0) nextCompletedPages = nextEstimatedPages;
    } else if (input.status !== undefined && input.status !== 'done' && prev.status === 'done' && input.progress === undefined) {
      nextProgress = nextStatus === 'review' ? 85 : nextStatus === 'in_progress' ? 40 : 0;
    } else if (input.progress !== undefined && input.status === undefined) {
      if (nextProgress >= 100) nextStatus = 'done';
      else if (nextProgress > 0 && prev.status === 'todo') nextStatus = 'in_progress';
      else if (nextProgress === 0 && prev.status === 'done') nextStatus = 'todo';
    }

    const nextCompletedAt =
      input.completedAt !== undefined
        ? input.completedAt
        : nextStatus === 'done'
        ? prev.completedAt ?? new Date().toISOString().slice(0, 10)
        : null;

    db.prepare(
      `UPDATE tasks SET
         milestone_id = ?,
         title = ?,
         status = ?,
         priority = ?,
         start_date = ?,
         due_date = ?,
         estimated_hours = ?,
         actual_hours = ?,
         estimated_pages = ?,
         completed_pages = ?,
         weight = ?,
         progress = ?,
         linked_file = ?,
         linked_page_start = ?,
         linked_page_end = ?,
         linked_note = ?,
         review_rule = ?,
         completed_at = ?,
         sort_order = ?
       WHERE id = ?`
    ).run(
      input.milestoneId !== undefined ? input.milestoneId : prev.milestoneId,
      input.title !== undefined ? input.title.trim() || prev.title : prev.title,
      nextStatus,
      input.priority ?? prev.priority,
      input.startDate ?? prev.startDate,
      input.dueDate ?? prev.dueDate,
      input.estimatedHours !== undefined ? Math.max(0.1, input.estimatedHours) : prev.estimatedHours,
      input.actualHours !== undefined ? Math.max(0, input.actualHours) : prev.actualHours,
      nextEstimatedPages,
      nextCompletedPages,
      input.weight !== undefined ? Math.max(0.1, input.weight) : prev.weight,
      nextProgress,
      input.linkedFile !== undefined ? input.linkedFile : prev.linkedFile,
      input.linkedPageStart !== undefined ? input.linkedPageStart : prev.linkedPageStart,
      input.linkedPageEnd !== undefined ? input.linkedPageEnd : prev.linkedPageEnd,
      input.linkedNote !== undefined ? input.linkedNote : prev.linkedNote,
      input.reviewRule !== undefined ? input.reviewRule : prev.reviewRule,
      nextCompletedAt,
      input.sortOrder ?? prev.sortOrder,
      input.id
    );
    const next = db.prepare('SELECT * FROM tasks WHERE id = ?').get(input.id)!;
    return this.mapTask(next);
  }

  deleteTask(id: string): void {
    const db = this.getDb();
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  }

  batchCreateTasks(inputs: CreateTaskInput[]): StudyTask[] {
    const db = this.getDb();
    const created: StudyTask[] = [];
    db.exec('BEGIN');
    try {
      for (const item of inputs) {
        created.push(this.createTask(item));
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return created;
  }

  batchUpdateTaskDates(patches: TaskDatePatch[]): void {
    const db = this.getDb();
    const stmt = db.prepare('UPDATE tasks SET start_date = ?, due_date = ? WHERE id = ?');
    db.exec('BEGIN');
    try {
      for (const p of patches) {
        stmt.run(p.startDate, p.dueDate, p.id);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  logStudySession(input: LogSessionInput): StudySession {
    const db = this.getDb();
    const id = `ses_${crypto.randomUUID().slice(0, 12)}`;
    const mins = Math.max(1, Number(input.durationMinutes));
    const startedAt = input.startedAt ?? new Date().toISOString();
    const source = input.source ?? 'pomodoro';

    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO study_sessions (id, project_id, task_id, started_at, duration_minutes, source)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(id, input.projectId, input.taskId ?? null, startedAt, mins, source);

      if (input.taskId) {
        db.prepare('UPDATE tasks SET actual_hours = ROUND(actual_hours + ?, 2) WHERE id = ?').run(
          mins / 60,
          input.taskId
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const row = db.prepare('SELECT * FROM study_sessions WHERE id = ?').get(id)!;
    return this.mapSession(row);
  }

  seedSampleProjectIfEmpty(todayStr = new Date().toISOString().slice(0, 10)): void {
    const db = this.getDb();
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM projects').get();
    if (Number(countRow?.cnt ?? 0) > 0) return;

    const addDays = (base: string, delta: number): string => {
      const [y, m, d] = base.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + delta));
      return dt.toISOString().slice(0, 10);
    };

    const project = this.createProject({
      name: '线性代数强化冲刺',
      description: '围绕第3章特征值、实对称矩阵谱定理与二次型展开精读、定理推导与真题复盘。',
      startDate: addDays(todayStr, -7),
      endDate: addDays(todayStr, 7),
      targetDailyHours: 2.0,
      metricMode: 'hours',
      planCurveMode: 'linear'
    });

    const ms1 = this.createMilestone({
      projectId: project.id,
      title: '阶段一：概念梳理与讲义精读',
      dueDate: addDays(todayStr, -2),
      sortOrder: 1
    });
    const ms2 = this.createMilestone({
      projectId: project.id,
      title: '阶段二：定理推导与 LaTeX 整理',
      dueDate: addDays(todayStr, 2),
      sortOrder: 2
    });
    const ms3 = this.createMilestone({
      projectId: project.id,
      title: '阶段三：习题巩固与错题二刷',
      dueDate: addDays(todayStr, 7),
      sortOrder: 3
    });

    const t1 = this.createTask({
      projectId: project.id,
      milestoneId: ms1.id,
      title: '§3.1 特征方程与相似矩阵性质精读',
      status: 'done',
      priority: 'high',
      startDate: addDays(todayStr, -7),
      dueDate: addDays(todayStr, -4),
      estimatedHours: 3.0,
      actualHours: 2.5,
      estimatedPages: 18,
      completedPages: 18,
      weight: 3,
      progress: 100,
      linkedFile: '01_线性代数强化/resources/线性代数第3章.pdf',
      linkedPageStart: 1,
      linkedPageEnd: 1,
      linkedNote: '01_线性代数强化/notes/特征值笔记.md',
      sortOrder: 1
    });

    const t2 = this.createTask({
      projectId: project.id,
      milestoneId: ms1.id,
      title: '复习 PPT 讲义与重根正交化要点',
      status: 'done',
      priority: 'medium',
      startDate: addDays(todayStr, -5),
      dueDate: addDays(todayStr, -2),
      estimatedHours: 2.5,
      actualHours: 2.5,
      estimatedPages: 12,
      completedPages: 12,
      weight: 2,
      progress: 100,
      linkedFile: '01_线性代数强化/resources/矩阵复习讲义.pptx',
      linkedNote: '01_线性代数强化/notes/特征值笔记.md',
      sortOrder: 2
    });

    const t3 = this.createTask({
      projectId: project.id,
      milestoneId: ms2.id,
      title: '§3.2 实对称矩阵谱定理精读与笔记整理',
      status: 'done',
      priority: 'high',
      startDate: addDays(todayStr, -3),
      dueDate: addDays(todayStr, 0),
      estimatedHours: 4.0,
      actualHours: 3.5,
      estimatedPages: 20,
      completedPages: 20,
      weight: 4,
      progress: 100,
      linkedFile: '01_线性代数强化/resources/线性代数第3章.pdf',
      linkedPageStart: 2,
      linkedPageEnd: 2,
      linkedNote: '01_线性代数强化/notes/特征值笔记.md',
      reviewRule: '艾宾浩斯 3 天复盘',
      sortOrder: 3
    });

    this.createTask({
      projectId: project.id,
      milestoneId: ms2.id,
      title: '用 LaTeX 撰写正交对角化严格证明',
      status: 'in_progress',
      priority: 'high',
      startDate: addDays(todayStr, -1),
      dueDate: addDays(todayStr, 2),
      estimatedHours: 3.0,
      actualHours: 1.5,
      estimatedPages: 10,
      completedPages: 5,
      weight: 3,
      progress: 50,
      linkedFile: '01_线性代数强化/notes/正交对角化证明.tex',
      linkedNote: '01_线性代数强化/notes/特征值笔记.md',
      sortOrder: 4
    });

    this.createTask({
      projectId: project.id,
      milestoneId: ms3.id,
      title: '完成 DOCX 习题提纲与二次型综合训练',
      status: 'todo',
      priority: 'medium',
      startDate: addDays(todayStr, 2),
      dueDate: addDays(todayStr, 6),
      estimatedHours: 4.5,
      actualHours: 0,
      estimatedPages: 25,
      completedPages: 0,
      weight: 4,
      progress: 0,
      linkedFile: '01_线性代数强化/resources/线性代数习题要点.docx',
      linkedNote: '01_线性代数强化/notes/快速入门指南.md',
      reviewRule: '考前错题二刷',
      sortOrder: 5
    });

    // Seed recent study sessions across the past few days
    const sessionRows: Array<{ id: string; taskId: string; dayOffset: number; mins: number }> = [
      { id: 'ses_seed_1', taskId: t1.id, dayOffset: -5, mins: 150 },
      { id: 'ses_seed_2', taskId: t2.id, dayOffset: -3, mins: 150 },
      { id: 'ses_seed_3', taskId: t3.id, dayOffset: -1, mins: 210 }
    ];
    const insertSes = db.prepare(
      `INSERT INTO study_sessions (id, project_id, task_id, started_at, duration_minutes, source)
       VALUES (?, ?, ?, ?, ?, 'pomodoro')`
    );
    for (const s of sessionRows) {
      insertSes.run(s.id, project.id, s.taskId, `${addDays(todayStr, s.dayOffset)}T19:00:00.000Z`, s.mins);
    }
  }

  listBookmarks(): BrowserBookmark[] {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT id, title, url, created_at FROM browser_bookmarks ORDER BY created_at DESC')
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      url: String(r.url),
      createdAt: Number(r.created_at)
    }));
  }

  addBookmark(title: string, url: string): BrowserBookmark {
    const db = this.getDb();
    const cleanUrl = url.trim();
    if (!cleanUrl) throw new Error('书签 URL 不能为空');
    const cleanTitle = title.trim() || cleanUrl;
    const now = Date.now();
    const existing = db
      .prepare('SELECT id FROM browser_bookmarks WHERE url = ?')
      .get(cleanUrl);

    if (existing?.id) {
      const id = String(existing.id);
      db.prepare('UPDATE browser_bookmarks SET title = ?, created_at = ? WHERE id = ?').run(
        cleanTitle,
        now,
        id
      );
      return { id, title: cleanTitle, url: cleanUrl, createdAt: now };
    }

    const id = `bm_${crypto.randomUUID().slice(0, 12)}`;
    db.prepare(
      'INSERT INTO browser_bookmarks (id, title, url, created_at) VALUES (?, ?, ?, ?)'
    ).run(id, cleanTitle, cleanUrl, now);
    return { id, title: cleanTitle, url: cleanUrl, createdAt: now };
  }

  deleteBookmark(id: string): void {
    const db = this.getDb();
    db.prepare('DELETE FROM browser_bookmarks WHERE id = ?').run(id);
  }

  seedDefaultBookmarksIfEmpty(): void {
    const db = this.getDb();
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM browser_bookmarks').get();
    if (Number(row?.cnt ?? 0) > 0) return;

    const defaults = [
      { title: 'arXiv 预印本', url: 'https://arxiv.org' },
      { title: 'MDN Web Docs', url: 'https://developer.mozilla.org' },
      { title: 'Wikipedia', url: 'https://en.wikipedia.org' },
      { title: 'GitHub', url: 'https://github.com' }
    ];
    for (const item of defaults) {
      this.addBookmark(item.title, item.url);
    }
  }
}
