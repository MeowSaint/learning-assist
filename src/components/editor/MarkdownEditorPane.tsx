import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Columns2, Eye, ExternalLink, FileCode2, Save, Tag } from 'lucide-react';
import { useWorkspaceStore, type PaneId } from '../../stores/useWorkspaceStore';
import { CodeMirrorEditor } from './CodeMirrorEditor';
import { MarkdownPreview } from './MarkdownPreview';

interface MarkdownEditorPaneProps {
  paneId: PaneId;
  relPath: string;
}

export const MarkdownEditorPane: React.FC<MarkdownEditorPaneProps> = ({ paneId, relPath }) => {
  const {
    editorViewMode,
    tagsByFile,
    dirtyFiles,
    settings,
    setEditorViewMode,
    setFileDirty,
    setLiveNoteContent,
    setActivePane,
    setFileTags,
    showToast
  } = useWorkspaceStore();

  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [editingTags, setEditingTags] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const latestContentRef = useRef('');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load file text on open/path switch
  useEffect(() => {
    let active = true;
    setLoading(true);
    void window.learningAssist.fs
      .readText(relPath)
      .then((text) => {
        if (!active) return;
        setContent(text);
        latestContentRef.current = text;
        setLiveNoteContent(relPath, text);
        setFileDirty(relPath, false);
      })
      .catch((err) => {
        if (!active) return;
        showToast(`读取文件失败: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [relPath, setFileDirty, setLiveNoteContent, showToast]);

  const performSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    try {
      await window.learningAssist.fs.writeText(relPath, latestContentRef.current);
      setFileDirty(relPath, false);
    } catch (err) {
      showToast(`保存失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [relPath, setFileDirty, showToast]);

  const handleChange = useCallback(
    (next: string) => {
      setContent(next);
      latestContentRef.current = next;
      setLiveNoteContent(relPath, next);
      setFileDirty(relPath, true);

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      const delay = settings.editor.autoSaveDelayMs;
      if (delay > 0) {
        saveTimerRef.current = setTimeout(() => {
          void performSave();
        }, delay);
      }
    },
    [relPath, performSave, setFileDirty, setLiveNoteContent, settings.editor.autoSaveDelayMs]
  );

  const isDirty = Boolean(dirtyFiles[relPath]);
  const tags = tagsByFile[relPath] ?? [];

  const modeBtn = (mode: 'source' | 'split' | 'preview', label: string, Icon: React.FC<{ size?: number }>) => {
    const active = editorViewMode === mode;
    return (
      <button
        onClick={() => setEditorViewMode(mode)}
        className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
        style={{
          background: active ? 'var(--accent)' : 'var(--surface)',
          color: active ? '#fff' : 'var(--text-muted)',
          border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`
        }}
      >
        <Icon size={12} />
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Sub-toolbar */}
      <div
        className="flex items-center justify-between gap-2 px-3 py-1.5 shrink-0 flex-wrap"
        style={{
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface)'
        }}
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          {tags.map((t) => (
            <span
              key={t}
              className="text-[10.5px] px-2 py-0.5 rounded-full"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              #{t}
            </span>
          ))}
          {editingTags ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const list = tagDraft
                  .split(/[,，\s]+/)
                  .map((s) => s.trim())
                  .filter(Boolean);
                await setFileTags(relPath, list);
                setEditingTags(false);
              }}
              className="flex items-center gap-1"
            >
              <input
                autoFocus
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onBlur={() => setEditingTags(false)}
                placeholder="输入标签，逗号分隔"
                className="px-2 py-0.5 rounded text-[11px] outline-none w-[150px]"
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--accent)',
                  color: 'var(--text)'
                }}
              />
            </form>
          ) : (
            <button
              onClick={() => {
                setTagDraft(tags.join(', '));
                setEditingTags(true);
              }}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] cursor-pointer"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)'
              }}
            >
              <Tag size={11} />
              <span>{tags.length ? '编辑标签' : '+ 标签'}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {modeBtn('source', '源码', FileCode2)}
          {modeBtn('split', '分屏', Columns2)}
          {modeBtn('preview', '预览', Eye)}

          <button
            onClick={() => {
              void performSave().then(() => showToast('已保存'));
            }}
            title="保存 (Ctrl+S / :w)"
            className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
            style={{
              background: isDirty ? 'var(--amber-soft)' : 'var(--surface)',
              color: isDirty ? 'var(--amber)' : 'var(--text-muted)',
              border: '1px solid var(--border)'
            }}
          >
            <Save size={12} />
            <span>{isDirty ? '未保存' : '已保存'}</span>
          </button>

          <button
            onClick={() => void window.learningAssist.shell.openExternalEditor(relPath)}
            title="使用系统关联外部编辑器打开"
            className="grid place-items-center w-[24px] h-[24px] rounded-[6px] cursor-pointer"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            <ExternalLink size={12} />
          </button>
        </div>
      </div>

      {/* Editor + Preview Body */}
      {loading ? (
        <div className="flex-1 flex items-center justify-center text-[13px]" style={{ color: 'var(--text-soft)' }}>
          正在读取 {relPath}...
        </div>
      ) : (
        <div className="flex-1 flex min-h-0">
          {editorViewMode !== 'preview' && (
            <div
              className="min-w-0 min-h-0"
              style={{
                flex: 1,
                borderRight: editorViewMode === 'split' ? '1px solid var(--border)' : 'none'
              }}
            >
              <CodeMirrorEditor
                relPath={relPath}
                content={content}
                onChange={handleChange}
                onSave={() => void performSave().then(() => showToast('已保存'))}
                onFocusPane={() => setActivePane(paneId)}
              />
            </div>
          )}

          {editorViewMode !== 'source' && (
            <div className="flex-1 min-w-0 min-h-0" style={{ background: 'var(--surface)' }}>
              <MarkdownPreview relPath={relPath} content={content} />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
