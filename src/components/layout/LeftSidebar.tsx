import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  X
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  BROWSER_TAB_ID,
  PLANNER_TAB_ID,
  useWorkspaceStore
} from '../../stores/useWorkspaceStore';
import type { FileNode, LeftSidebarTab, SearchHit, TagInfo } from '../../types/ipc';
import { calculateProjectProgress, type ProgressHealthGrade } from '../../utils/progressEngine';

function flattenFiles(nodes: FileNode[]): FileNode[] {
  const out: FileNode[] = [];
  for (const n of nodes) {
    if (n.kind === 'file') out.push(n);
    if (n.children) out.push(...flattenFiles(n.children));
  }
  return out;
}

function filterTree(nodes: FileNode[], keyword: string): FileNode[] {
  const q = keyword.trim().toLowerCase();
  if (!q) return nodes;
  const out: FileNode[] = [];
  for (const n of nodes) {
    if (n.kind === 'folder') {
      const matchedChildren = filterTree(n.children ?? [], q);
      if (n.name.toLowerCase().includes(q) || matchedChildren.length > 0) {
        out.push({ ...n, children: matchedChildren });
      }
    } else if (n.name.toLowerCase().includes(q) || n.relPath.toLowerCase().includes(q)) {
      out.push(n);
    }
  }
  return out;
}

function extBadge(ext: string): string {
  return (ext || 'FILE').toUpperCase().slice(0, 4);
}

export const LeftSidebar: React.FC = () => {
  const {
    workspaceRoot,
    tree,
    tagsByFile,
    settings,
    leftTab,
    leftSidebarWidth,
    rawActiveTab,
    plannerSnapshot,
    activeProjectId,
    setLeftTab,
    toggleLeftCollapsed,
    openFile,
    openPlanner,
    openTaskWorkspace,
    setActiveProjectId,
    updateTask,
    refreshTree,
    renameOpenPaths,
    removeOpenPath,
    setFileTags,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      workspaceRoot: s.workspaceRoot,
      tree: s.tree,
      tagsByFile: s.tagsByFile,
      settings: s.settings,
      leftTab: s.leftTab,
      leftSidebarWidth: s.leftSidebarWidth,
      rawActiveTab: s.panes[s.activePane].activeTab,
      plannerSnapshot: s.plannerSnapshot,
      activeProjectId: s.activeProjectId,
      setLeftTab: s.setLeftTab,
      toggleLeftCollapsed: s.toggleLeftCollapsed,
      openFile: s.openFile,
      openPlanner: s.openPlanner,
      openTaskWorkspace: s.openTaskWorkspace,
      setActiveProjectId: s.setActiveProjectId,
      updateTask: s.updateTask,
      refreshTree: s.refreshTree,
      renameOpenPaths: s.renameOpenPaths,
      removeOpenPath: s.removeOpenPath,
      setFileTags: s.setFileTags,
      showToast: s.showToast
    }))
  );

  const [filterText, setFilterText] = useState('');
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [dragSrcPath, setDragSrcPath] = useState<string | null>(null);
  const [dragOverDir, setDragOverDir] = useState<string | null>(null);

  // Inline create / rename / tag dialog state
  const [createModal, setCreateModal] = useState<{
    mode: 'file' | 'folder';
    parentRel: string;
    name: string;
  } | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    node: FileNode;
  } | null>(null);
  const [tagEditorTarget, setTagEditorTarget] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');
  const [pendingDeleteNode, setPendingDeleteNode] = useState<FileNode | null>(null);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  // Tags state
  const [allTags, setAllTags] = useState<TagInfo[]>([]);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [taggedFiles, setTaggedFiles] = useState<string[]>([]);

  const activeFile =
    rawActiveTab === PLANNER_TAB_ID || rawActiveTab === BROWSER_TAB_ID ? null : rawActiveTab;

  const activeProject = useMemo(
    () =>
      plannerSnapshot.projects.find((p) => p.id === activeProjectId) ??
      plannerSnapshot.projects[0] ??
      null,
    [plannerSnapshot.projects, activeProjectId]
  );

  const projectTasks = useMemo(
    () =>
      leftTab === 'planner' && activeProject
        ? plannerSnapshot.tasks.filter((t) => t.projectId === activeProject.id)
        : [],
    [leftTab, plannerSnapshot.tasks, activeProject]
  );

  const projectReport = useMemo(() => {
    if (leftTab !== 'planner' || !activeProject) return null;
    const ms = plannerSnapshot.milestones.filter((m) => m.projectId === activeProject.id);
    const ss = plannerSnapshot.sessions.filter((s) => s.projectId === activeProject.id);
    return calculateProjectProgress(activeProject, ms, projectTasks, ss);
  }, [leftTab, activeProject, plannerSnapshot.milestones, plannerSnapshot.sessions, projectTasks]);

  const healthBadgeMeta: Record<ProgressHealthGrade, { label: string; color: string; bg: string }> = {
    ahead: { label: '超前', color: 'var(--green)', bg: 'var(--green-soft)' },
    normal: { label: '正常', color: 'var(--accent)', bg: 'var(--accent-soft)' },
    behind: { label: '滞后', color: 'var(--amber)', bg: 'var(--amber-soft)' },
    danger: { label: '预警', color: '#dc2626', bg: 'rgba(220,38,38,0.12)' }
  };

  // Auto-expand top-level folders on workspace load
  useEffect(() => {
    const initExpanded: Record<string, boolean> = {};
    for (const n of tree) {
      if (n.kind === 'folder') initExpanded[n.relPath] = true;
    }
    setExpandedDirs((prev) => ({ ...initExpanded, ...prev }));
  }, [workspaceRoot, tree.length]);

  useEffect(() => {
    const closeMenu = () => setContextMenu(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  // FTS5 search debounce
  useEffect(() => {
    if (leftTab !== 'search') return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      void window.learningAssist.db
        .search(q)
        .then(setSearchHits)
        .finally(() => setSearching(false));
    }, 180);
    return () => clearTimeout(t);
  }, [searchQuery, leftTab]);

  // Load tags when switching to tags tab or when tagsByFile updates
  useEffect(() => {
    if (leftTab !== 'tags' || !workspaceRoot) return;
    void window.learningAssist.db.getAllTags().then((tags) => {
      setAllTags(tags);
      if (selectedTag) {
        void window.learningAssist.db.getFilesByTag(selectedTag).then(setTaggedFiles);
      }
    });
  }, [leftTab, workspaceRoot, tagsByFile, selectedTag]);

  const visibleTree = useMemo(() => filterTree(tree, filterText), [tree, filterText]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createModal) return;
    const raw = createModal.name.trim();
    if (!raw) return;
    try {
      if (createModal.mode === 'file') {
        const finalName = raw.includes('.') ? raw : `${raw}.md`;
        const initial = finalName.endsWith('.md')
          ? `# ${finalName.replace(/\.md$/i, '')}\n\n`
          : '';
        const rel = await window.learningAssist.fs.createFile(createModal.parentRel, finalName, initial);
        await refreshTree();
        openFile(rel);
        showToast(`已创建 ${finalName}`);
      } else {
        await window.learningAssist.fs.createFolder(createModal.parentRel, raw);
        await refreshTree();
        showToast(`已创建文件夹 ${raw}`);
      }
      setCreateModal(null);
    } catch (err) {
      showToast(`创建失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleRenameSubmit = async (oldRel: string) => {
    const nextName = renameValue.trim();
    setRenamingPath(null);
    if (!nextName) return;
    try {
      const res = await window.learningAssist.fs.renameEntry(oldRel, nextName);
      renameOpenPaths(oldRel, res.newRelPath);
      await refreshTree();
      showToast(
        res.repairedCount > 0
          ? `已重命名为 ${nextName}，并自动修复 ${res.repairedCount} 处双向链接`
          : `已重命名为 ${nextName}`
      );
    } catch (err) {
      showToast(`重命名失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const performDelete = async (node: FileNode) => {
    try {
      await window.learningAssist.fs.deleteEntry(node.relPath);
      removeOpenPath(node.relPath);
      await refreshTree();
      showToast(`已删除 ${node.name}`);
    } catch (err) {
      showToast(`删除失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDelete = (node: FileNode) => {
    if (settings.general.confirmBeforeDelete) {
      setPendingDeleteNode(node);
    } else {
      void performDelete(node);
    }
  };

  const handleDropToFolder = async (destFolderRel: string) => {
    setDragOverDir(null);
    if (!dragSrcPath || dragSrcPath === destFolderRel) return;
    try {
      const res = await window.learningAssist.fs.moveEntry(dragSrcPath, destFolderRel);
      renameOpenPaths(dragSrcPath, res.newRelPath);
      await refreshTree();
      showToast(
        res.repairedCount > 0
          ? `已移动至 ${destFolderRel || '根目录'}，并自动修复 ${res.repairedCount} 处双向链接`
          : `已移动至 ${destFolderRel || '根目录'}`
      );
    } catch (err) {
      showToast(`移动失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDragSrcPath(null);
    }
  };

  const openTagEditor = (relPath: string) => {
    setTagEditorTarget(relPath);
    setTagInput((tagsByFile[relPath] ?? []).join(', '));
  };

  const saveTagEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tagEditorTarget) return;
    const tags = tagInput
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    await setFileTags(tagEditorTarget, tags);
    setTagEditorTarget(null);
    showToast('标签已更新');
  };

  const renderNode = (node: FileNode, depth: number): React.ReactNode => {
    const isFolder = node.kind === 'folder';
    const isExpanded = Boolean(filterText.trim()) || Boolean(expandedDirs[node.relPath]);
    const isActive = !isFolder && activeFile === node.relPath;
    const isRenaming = renamingPath === node.relPath;
    const fileTags = tagsByFile[node.relPath] ?? [];

    return (
      <div key={node.relPath}>
        <div
          draggable={!isRenaming}
          onDragStart={(e) => {
            e.stopPropagation();
            setDragSrcPath(node.relPath);
          }}
          onDragOver={(e) => {
            if (!isFolder) return;
            e.preventDefault();
            e.stopPropagation();
            setDragOverDir(node.relPath);
          }}
          onDragLeave={() => {
            if (dragOverDir === node.relPath) setDragOverDir(null);
          }}
          onDrop={(e) => {
            if (!isFolder) return;
            e.preventDefault();
            e.stopPropagation();
            void handleDropToFolder(node.relPath);
          }}
          onClick={() => {
            if (isRenaming) return;
            if (isFolder) {
              setExpandedDirs((s) => ({ ...s, [node.relPath]: !isExpanded }));
            } else {
              openFile(node.relPath);
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setContextMenu({ x: e.clientX, y: e.clientY, node });
          }}
          className="group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-[8px] cursor-pointer text-[12.5px] transition-colors mb-0.5"
          style={{
            paddingLeft: `${8 + depth * 14}px`,
            background:
              dragOverDir === node.relPath
                ? 'var(--accent-soft)'
                : isActive
                ? 'var(--accent-soft)'
                : 'transparent',
            color: isActive ? 'var(--accent)' : 'var(--text)',
            fontWeight: isActive ? 600 : 400
          }}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {isFolder ? (
              <>
                {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {isExpanded ? (
                  <FolderOpen size={14} style={{ color: 'var(--accent)' }} className="shrink-0" />
                ) : (
                  <Folder size={14} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
                )}
              </>
            ) : (
              <FileText
                size={13}
                style={{ color: isActive ? 'var(--accent)' : 'var(--text-muted)' }}
                className="shrink-0"
              />
            )}

            {isRenaming ? (
              <input
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onBlur={() => void handleRenameSubmit(node.relPath)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleRenameSubmit(node.relPath);
                  if (e.key === 'Escape') setRenamingPath(null);
                }}
                className="w-full px-1.5 py-0.5 rounded text-[12px] outline-none"
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--accent)',
                  color: 'var(--text)'
                }}
              />
            ) : (
              <span className="truncate">{node.name}</span>
            )}
          </div>

          {!isFolder && !isRenaming && (
            <div className="flex items-center gap-1 shrink-0">
              {fileTags.length > 0 && (
                <span
                  className="text-[10px] px-1.5 rounded-full"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  #{fileTags[0]}
                </span>
              )}
              <span
                className="text-[10px] px-1.5 py-0 rounded font-semibold"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                {extBadge(node.ext)}
              </span>
            </div>
          )}
        </div>

        {isFolder && isExpanded && node.children?.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  const tabBtn = (tab: LeftSidebarTab, label: string) => {
    const active = leftTab === tab;
    return (
      <button
        onClick={() => setLeftTab(tab)}
        className="px-2 py-1 rounded-[6px] text-[11px] font-medium cursor-pointer border-none transition-colors"
        style={{
          background: active ? 'var(--accent)' : 'var(--surface)',
          color: active ? '#fff' : 'var(--text-muted)',
          border: active ? '1px solid var(--accent)' : '1px solid var(--border)'
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <aside
      className="island flex flex-col shrink-0 relative"
      style={{ width: leftSidebarWidth }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3 shrink-0"
        style={{
          height: 38,
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface-alt)'
        }}
      >
        <div className="flex items-center gap-1">
          {tabBtn('files', '文件树')}
          {tabBtn('planner', '规划')}
          {tabBtn('search', '搜索')}
          {tabBtn('tags', '标签')}
        </div>

        <button
          onClick={() => toggleLeftCollapsed(true)}
          title="收起左侧栏"
          className="px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }}
        >
          收起
        </button>
      </div>

      {/* Body */}
      {leftTab === 'files' && (
        <div
          className="flex-1 flex flex-col min-h-0 p-2.5"
          onDragOver={(e) => {
            e.preventDefault();
            setDragOverDir('');
          }}
          onDrop={(e) => {
            e.preventDefault();
            void handleDropToFolder('');
          }}
        >
          <div className="flex items-center gap-1.5 mb-2">
            <input
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="过滤文件名..."
              className="flex-1 min-w-0 px-2.5 py-1 rounded-[8px] text-[12px] outline-none"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text)'
              }}
            />
            <button
              onClick={() => setCreateModal({ mode: 'file', parentRel: '', name: '' })}
              title="新建笔记"
              className="grid place-items-center w-[28px] h-[28px] rounded-[7px] cursor-pointer shrink-0"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)'
              }}
            >
              <FilePlus size={14} />
            </button>
            <button
              onClick={() => setCreateModal({ mode: 'folder', parentRel: '', name: '' })}
              title="新建文件夹"
              className="grid place-items-center w-[28px] h-[28px] rounded-[7px] cursor-pointer shrink-0"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)'
              }}
            >
              <FolderPlus size={14} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto pr-0.5">
            {visibleTree.length === 0 ? (
              <div className="text-center py-8 text-[12px]" style={{ color: 'var(--text-soft)' }}>
                暂无匹配文件
              </div>
            ) : (
              visibleTree.map((n) => renderNode(n, 0))
            )}
          </div>
        </div>
      )}

      {leftTab === 'search' && (
        <div className="flex-1 flex flex-col min-h-0 p-2.5">
          <div className="flex items-center gap-1.5 mb-2.5">
            <div className="relative flex-1">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--text-soft)' }}
              />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="FTS5 全文检索（支持中英文）..."
                className="w-full pl-7 pr-2.5 py-1.5 rounded-[8px] text-[12px] outline-none"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)'
                }}
              />
            </div>
            <button
              onClick={async () => {
                const count = await window.learningAssist.db.reindex();
                showToast(`已重新索引 ${count} 个文件`);
              }}
              title="重建全文索引"
              className="grid place-items-center w-[30px] h-[30px] rounded-[8px] cursor-pointer shrink-0"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)'
              }}
            >
              <RefreshCw size={13} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto flex flex-col gap-1.5">
            {searching && (
              <div className="text-[12px] px-2" style={{ color: 'var(--text-soft)' }}>
                检索中...
              </div>
            )}
            {!searching && searchQuery.trim() && searchHits.length === 0 && (
              <div className="text-[12px] px-2 py-4 text-center" style={{ color: 'var(--text-soft)' }}>
                未找到包含 “{searchQuery}” 的内容
              </div>
            )}
            {searchHits.map((hit) => (
              <button
                key={hit.relPath}
                onClick={() => openFile(hit.relPath)}
                className="text-left p-2 rounded-[9px] cursor-pointer transition-colors"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)'
                }}
              >
                <div className="font-semibold text-[12.5px] truncate" style={{ color: 'var(--accent)' }}>
                  {hit.title}
                </div>
                <div className="text-[10.5px] truncate mb-1" style={{ color: 'var(--text-soft)' }}>
                  {hit.relPath}
                </div>
                <div
                  className="text-[11.5px] line-clamp-2 [&_mark]:bg-yellow-300/40 [&_mark]:text-inherit [&_mark]:px-0.5 [&_mark]:rounded"
                  style={{ color: 'var(--text-muted)' }}
                  dangerouslySetInnerHTML={{ __html: hit.snippet }}
                />
              </button>
            ))}
          </div>
        </div>
      )}

      {leftTab === 'tags' && (
        <div className="flex-1 flex flex-col min-h-0 p-2.5 gap-2.5 overflow-y-auto">
          {activeFile && (
            <div
              className="p-2.5 rounded-[10px]"
              style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-semibold truncate" style={{ color: 'var(--text-muted)' }}>
                  当前文件标签：{activeFile.split('/').pop()}
                </span>
                <button
                  onClick={() => openTagEditor(activeFile)}
                  className="text-[11px] px-1.5 py-0.5 rounded cursor-pointer"
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    color: 'var(--accent)'
                  }}
                >
                  编辑
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {(tagsByFile[activeFile] ?? []).length === 0 ? (
                  <span className="text-[11px]" style={{ color: 'var(--text-soft)' }}>
                    暂无标签，点击编辑添加
                  </span>
                ) : (
                  (tagsByFile[activeFile] ?? []).map((t) => (
                    <span
                      key={t}
                      className="text-[11px] px-2 py-0.5 rounded-full"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      #{t}
                    </span>
                  ))
                )}
              </div>
            </div>
          )}

          <div>
            <div className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-soft)' }}>
              全部标签 ({allTags.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allTags.map((item) => {
                const active = selectedTag === item.tag;
                return (
                  <button
                    key={item.tag}
                    onClick={() => setSelectedTag(active ? null : item.tag)}
                    className="flex items-center gap-1 px-2 py-1 rounded-full text-[11.5px] cursor-pointer"
                    style={{
                      background: active ? 'var(--accent)' : 'var(--surface-alt)',
                      color: active ? '#fff' : 'var(--text)',
                      border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`
                    }}
                  >
                    <Tag size={11} />
                    <span>#{item.tag}</span>
                    <span className="opacity-70 text-[10px]">{item.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedTag && (
            <div>
              <div className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-soft)' }}>
                包含 #{selectedTag} 的文件
              </div>
              <div className="flex flex-col gap-1">
                {taggedFiles.map((rel) => (
                  <button
                    key={rel}
                    onClick={() => openFile(rel)}
                    className="text-left px-2.5 py-1.5 rounded-[8px] text-[12px] cursor-pointer truncate"
                    style={{
                      background: 'var(--surface-alt)',
                      border: '1px solid var(--border)',
                      color: 'var(--text)'
                    }}
                  >
                    {rel}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-auto text-[11px]" style={{ color: 'var(--text-soft)' }}>
            工作区共 {flattenFiles(tree).length} 个文件
          </div>
        </div>
      )}

      {leftTab === 'planner' && (
        <div className="flex-1 flex flex-col min-h-0 p-2.5 gap-2.5">
          {plannerSnapshot.projects.length === 0 ? (
            <div
              className="p-3 rounded-[10px] flex flex-col items-center gap-2 text-center"
              style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
            >
              <CalendarCheck size={20} style={{ color: 'var(--accent)' }} />
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                当前工作区暂无学习项目
              </div>
              <button
                onClick={() => openPlanner(undefined, 'tree')}
                className="px-3 py-1 rounded-[7px] text-[12px] font-semibold cursor-pointer border-none text-white"
                style={{ background: 'var(--accent)' }}
              >
                打开规划工作台
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <select
                  value={activeProject?.id ?? ''}
                  onChange={(e) => setActiveProjectId(e.target.value)}
                  className="flex-1 min-w-0 px-2 py-1 rounded-[8px] text-[12px] font-semibold outline-none"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)'
                  }}
                >
                  {plannerSnapshot.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              {activeProject && projectReport && (
                <div
                  className="p-2.5 rounded-[10px] flex flex-col gap-1.5"
                  style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
                >
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span style={{ color: 'var(--text-muted)' }}>
                      实际 {projectReport.actualPct.toFixed(0)}% / 计划{' '}
                      {projectReport.planPct.toFixed(0)}%
                    </span>
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                      style={{
                        background: healthBadgeMeta[projectReport.grade].bg,
                        color: healthBadgeMeta[projectReport.grade].color
                      }}
                    >
                      {healthBadgeMeta[projectReport.grade].label}
                    </span>
                  </div>
                  <div
                    className="h-2 rounded-full overflow-hidden"
                    style={{ background: 'var(--border)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, projectReport.actualPct))}%`,
                        background: healthBadgeMeta[projectReport.grade].color
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10.5px]" style={{ color: 'var(--text-soft)' }}>
                    <span>已完成 {projectReport.doneTasks}/{projectReport.totalTasks} 项</span>
                    <span>目标 {activeProject.endDate}</span>
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-y-auto flex flex-col gap-1 pr-0.5">
                {projectTasks.map((task) => {
                  const done = task.status === 'done';
                  return (
                    <div
                      key={task.id}
                      className="flex items-center gap-1.5 px-2 py-1.5 rounded-[8px]"
                      style={{
                        background: 'var(--surface-alt)',
                        border: '1px solid var(--border)',
                        opacity: done ? 0.65 : 1
                      }}
                    >
                      <button
                        onClick={() =>
                          void updateTask({
                            id: task.id,
                            status: done ? 'todo' : 'done',
                            progress: done ? 0 : 100
                          })
                        }
                        title={done ? '标记为未完成' : '快速打卡完成'}
                        className="grid place-items-center w-[16px] h-[16px] rounded-[4px] shrink-0 cursor-pointer"
                        style={{
                          background: done ? 'var(--green)' : 'var(--surface)',
                          border: `1px solid ${done ? 'var(--green)' : 'var(--border-strong)'}`,
                          color: '#fff'
                        }}
                      >
                        {done && <Check size={10} />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-[12px] truncate ${done ? 'line-through' : ''}`}
                          style={{ color: 'var(--text)' }}
                        >
                          {task.title}
                        </div>
                        <div className="text-[10px] truncate" style={{ color: 'var(--text-soft)' }}>
                          {task.dueDate ? `截止 ${task.dueDate}` : '未排期'} ·{' '}
                          {Math.round(task.progress)}%
                        </div>
                      </div>
                      {(task.linkedFile || task.linkedNote) && (
                        <button
                          onClick={() => openTaskWorkspace(task)}
                          title="开始学习（联动打开课件与笔记）"
                          className="grid place-items-center w-[22px] h-[22px] rounded-[6px] shrink-0 cursor-pointer border-none"
                          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          <Play size={10} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col gap-1.5 pt-1">
                <button
                  onClick={() => openPlanner(undefined, 'dashboard')}
                  className="flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-[8px] text-[12px] font-semibold cursor-pointer border-none text-white"
                  style={{ background: 'var(--accent)' }}
                >
                  <CalendarCheck size={13} />
                  <span>打开完整规划与燃尽图</span>
                </button>
                <button
                  onClick={() => openPlanner(undefined, 'tree')}
                  className="py-1 px-2.5 rounded-[7px] text-[11px] cursor-pointer"
                  style={{
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-muted)'
                  }}
                >
                  大纲树 / 看板 / 甘特时间轴
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* 右键菜单 */}
      {contextMenu && (
        <div
          className="fixed z-50 min-w-[175px] p-1.5 rounded-[10px] shadow-lg flex flex-col gap-0.5 text-[12px]"
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 190),
            top: Math.min(contextMenu.y, window.innerHeight - 240),
            background: 'var(--surface)',
            border: '1px solid var(--border-strong)',
            boxShadow: '0 10px 30px rgba(0,0,0,0.18)'
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.node.kind === 'folder' ? (
            <>
              <button
                onClick={() => {
                  setCreateModal({ mode: 'file', parentRel: contextMenu.node.relPath, name: '' });
                  setContextMenu(null);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
                style={{ color: 'var(--text)' }}
              >
                <FilePlus size={13} /> 新建笔记到此目录
              </button>
              <button
                onClick={() => {
                  setCreateModal({ mode: 'folder', parentRel: contextMenu.node.relPath, name: '' });
                  setContextMenu(null);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
                style={{ color: 'var(--text)' }}
              >
                <FolderPlus size={13} /> 新建子文件夹
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  openFile(contextMenu.node.relPath, { pane: 'left' });
                  setContextMenu(null);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
                style={{ color: 'var(--text)' }}
              >
                在左侧卡片打开
              </button>
              <button
                onClick={() => {
                  openFile(contextMenu.node.relPath, { pane: 'right' });
                  setContextMenu(null);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
                style={{ color: 'var(--text)' }}
              >
                在右侧分屏打开
              </button>
              <button
                onClick={() => {
                  openTagEditor(contextMenu.node.relPath);
                  setContextMenu(null);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
                style={{ color: 'var(--text)' }}
              >
                <Tag size={13} /> 管理标签
              </button>
              <button
                onClick={() => {
                  void window.learningAssist.shell.openExternalEditor(contextMenu.node.relPath);
                  setContextMenu(null);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
                style={{ color: 'var(--text)' }}
              >
                <ExternalLink size={13} /> 外部应用打开
              </button>
            </>
          )}

          <button
            onClick={() => {
              setRenamingPath(contextMenu.node.relPath);
              setRenameValue(contextMenu.node.name);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
            style={{ color: 'var(--text)' }}
          >
            <Pencil size={13} /> 重命名
          </button>

          <button
            onClick={() => {
              void window.learningAssist.shell.revealInExplorer(contextMenu.node.relPath);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left cursor-pointer border-none bg-transparent hover:bg-black/5"
            style={{ color: 'var(--text)' }}
          >
            <FolderOpen size={13} /> 在资源管理器显示
          </button>

          <button
            onClick={() => {
              const target = contextMenu.node;
              setContextMenu(null);
              handleDelete(target);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left cursor-pointer border-none bg-transparent hover:bg-red-500/10 text-red-500"
          >
            <Trash2 size={13} /> 删除
          </button>
        </div>
      )}

      {/* 新建文件/文件夹弹窗 */}
      {createModal && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleCreateSubmit(e)}
            className="island w-full max-w-[340px] p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between font-semibold text-[13px]">
              <span>{createModal.mode === 'file' ? '新建笔记 / 文件' : '新建文件夹'}</span>
              <button
                type="button"
                onClick={() => setCreateModal(null)}
                className="border-none bg-transparent cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={15} />
              </button>
            </div>
            {createModal.parentRel && (
              <div className="text-[11px]" style={{ color: 'var(--text-soft)' }}>
                目录：{createModal.parentRel}
              </div>
            )}
            <input
              autoFocus
              value={createModal.name}
              onChange={(e) => setCreateModal({ ...createModal, name: e.target.value })}
              placeholder={createModal.mode === 'file' ? '输入文件名（默认补全 .md）' : '输入文件夹名称'}
              className="px-3 py-2 rounded-[8px] text-[12.5px] outline-none"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text)'
              }}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateModal(null)}
                className="px-3 py-1 rounded-[7px] text-[12px] cursor-pointer"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                取消
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded-[7px] text-[12px] cursor-pointer border-none text-white"
                style={{ background: 'var(--accent)' }}
              >
                确认创建
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 标签编辑弹窗 */}
      {tagEditorTarget && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void saveTagEditor(e)}
            className="island w-full max-w-[360px] p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between font-semibold text-[13px]">
              <span>管理文件标签</span>
              <button
                type="button"
                onClick={() => setTagEditorTarget(null)}
                className="border-none bg-transparent cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={15} />
              </button>
            </div>
            <div className="text-[11.5px] truncate" style={{ color: 'var(--text-soft)' }}>
              {tagEditorTarget}
            </div>
            <input
              autoFocus
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="多个标签用逗号或空格分隔，例如：高数, 高频考点"
              className="px-3 py-2 rounded-[8px] text-[12.5px] outline-none"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text)'
              }}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTagEditorTarget(null)}
                className="px-3 py-1 rounded-[7px] text-[12px] cursor-pointer"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                取消
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded-[7px] text-[12px] cursor-pointer border-none text-white"
                style={{ background: 'var(--accent)' }}
              >
                保存标签
              </button>
            </div>
          </form>
        </div>
      )}
      {/* 删除确认弹窗 */}
      {pendingDeleteNode && (
        <div className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4">
          <div className="island w-full max-w-[360px] p-4 flex flex-col gap-3">
            <div className="font-semibold text-[13.5px]">确认删除</div>
            <div className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              确定要删除 <strong style={{ color: 'var(--text)' }}>{pendingDeleteNode.name}</strong> 吗？（将优先移入系统回收站）
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteNode(null)}
                className="px-3 py-1 rounded-[7px] text-[12px] cursor-pointer"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)'
                }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingDeleteNode;
                  setPendingDeleteNode(null);
                  void performDelete(target);
                }}
                className="px-3 py-1 rounded-[7px] text-[12px] cursor-pointer border-none text-white"
                style={{ background: 'var(--red)' }}
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
