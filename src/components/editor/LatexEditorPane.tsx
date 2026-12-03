import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  HighlightStyle,
  StreamLanguage,
  bracketMatching,
  defaultHighlightStyle,
  syntaxHighlighting
} from '@codemirror/language';
import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { tags } from '@lezer/highlight';
import { Vim, getCM, vim } from '@replit/codemirror-vim';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertTriangle,
  Crosshair,
  Eye,
  ExternalLink,
  FileCode2,
  Play,
  Save
} from 'lucide-react';
import { THEMES } from '../../styles/themes';
import { useWorkspaceStore, type PaneId } from '../../stores/useWorkspaceStore';
import type { LatexCompileResult } from '../../types/ipc';
import { renderLatexDraftHtml } from '../../utils/latexPreview';
import { PdfViewerPane } from '../viewer/PdfViewerPane';

interface LatexEditorPaneProps {
  paneId: PaneId;
  relPath: string;
}

const LATEX_SNIPPETS = [
  { label: '\\section{}', apply: '\\section{标题}\n', detail: '一级章节' },
  { label: '\\subsection{}', apply: '\\subsection{子标题}\n', detail: '二级章节' },
  { label: '\\begin{equation}', apply: '\\begin{equation}\n  \n\\end{equation}', detail: '编号公式环境' },
  { label: '\\begin{align}', apply: '\\begin{align}\n  &= \n\\end{align}', detail: '多行对齐公式' },
  { label: '\\begin{theorem}', apply: '\\begin{theorem}\n  \n\\end{theorem}', detail: '定理环境' },
  { label: '\\begin{proof}', apply: '\\begin{proof}\n  \n\\end{proof}', detail: '证明环境' },
  { label: '\\begin{itemize}', apply: '\\begin{itemize}\n  \\item \n\\end{itemize}', detail: '无序列表' },
  { label: '\\frac{}{}', apply: '\\frac{a}{b}', detail: '分数' },
  { label: '\\sum_{i=1}^{n}', apply: '\\sum_{i=1}^{n}', detail: '求和' },
  { label: '\\int_{a}^{b}', apply: '\\int_{a}^{b}', detail: '定积分' },
  { label: '\\mathbb{R}', apply: '\\mathbb{R}', detail: '实数集' },
  { label: '\\operatorname{}', apply: '\\operatorname{diag}', detail: '数学算子' },
  { label: '\\textbf{}', apply: '\\textbf{}', detail: '粗体' },
  { label: '\\emph{}', apply: '\\emph{}', detail: '斜体强调' }
];

function latexCompletions(context: CompletionContext) {
  const word = context.matchBefore(/\\[a-zA-Z]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  return {
    from: word.from,
    options: LATEX_SNIPPETS
  };
}

const latexHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--accent)', fontWeight: '600' },
  { tag: tags.atom, color: 'var(--amber)' },
  { tag: tags.string, color: 'var(--green)' },
  { tag: tags.comment, color: 'var(--text-soft)', fontStyle: 'italic' },
  { tag: tags.number, color: 'var(--amber)' },
  { tag: tags.bracket, color: 'var(--text-muted)' }
]);

export const LatexEditorPane: React.FC<LatexEditorPaneProps> = ({ paneId, relPath }) => {
  const {
    themeId,
    vimEnabled,
    autoSaveDelayMs,
    lineNumbersEnabled,
    wordWrapEnabled,
    isDirty,
    setFileDirty,
    setLiveNoteContent,
    setActivePane,
    setVimMode,
    setCursorStatus,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      themeId: s.themeId,
      vimEnabled: s.vimEnabled,
      autoSaveDelayMs: s.settings.editor.autoSaveDelayMs,
      lineNumbersEnabled: s.settings.editor.lineNumbers,
      wordWrapEnabled: s.settings.editor.wordWrap,
      isDirty: Boolean(s.dirtyFiles[relPath]),
      setFileDirty: s.setFileDirty,
      setLiveNoteContent: s.setLiveNoteContent,
      setActivePane: s.setActivePane,
      setVimMode: s.setVimMode,
      setCursorStatus: s.setCursorStatus,
      showToast: s.showToast
    }))
  );

  const isDark = THEMES[themeId]?.isDark ?? false;

  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const vimCompartmentRef = useRef(new Compartment());
  const themeCompartmentRef = useRef(new Compartment());
  const lineNumbersCompartmentRef = useRef(new Compartment());
  const wordWrapCompartmentRef = useRef(new Compartment());

  const [draftSource, setDraftSource] = useState('');
  const [loading, setLoading] = useState(true);
  const [previewMode, setPreviewMode] = useState<'pdf' | 'draft' | 'source'>('pdf');
  const [compiling, setCompiling] = useState(false);
  const [compileResult, setCompileResult] = useState<LatexCompileResult | null>(null);
  const [pdfReloadSeq, setPdfReloadSeq] = useState(0);
  const [syncTargetPage, setSyncTargetPage] = useState<{ page: number; seq: number } | null>(null);
  const [showLog, setShowLog] = useState(false);

  const latestContentRef = useRef('');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cursorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveDelayRef = useRef(autoSaveDelayMs);
  autoSaveDelayRef.current = autoSaveDelayMs;
  const compileRef = useRef<() => void>(() => undefined);
  const saveRef = useRef<() => Promise<void>>(async () => undefined);

  // Load .tex file
  useEffect(() => {
    let active = true;
    setLoading(true);
    setCompileResult(null);
    void window.learningAssist.fs
      .readText(relPath)
      .then((text) => {
        if (!active) return;
        setDraftSource(text);
        latestContentRef.current = text;
        setLiveNoteContent(relPath, text);
        setFileDirty(relPath, false);
      })
      .catch((err) => {
        if (!active) return;
        showToast(`读取 LaTeX 文件失败: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (liveSyncTimerRef.current) clearTimeout(liveSyncTimerRef.current);
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
      if (cursorTimerRef.current) clearTimeout(cursorTimerRef.current);
    };
  }, [relPath, setFileDirty, setLiveNoteContent, showToast]);

  const performSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (liveSyncTimerRef.current) {
      clearTimeout(liveSyncTimerRef.current);
      liveSyncTimerRef.current = null;
      setLiveNoteContent(relPath, latestContentRef.current);
    }
    await window.learningAssist.fs.writeText(relPath, latestContentRef.current);
    setFileDirty(relPath, false);
  }, [relPath, setFileDirty, setLiveNoteContent]);

  saveRef.current = performSave;

  const handleCompile = useCallback(async () => {
    if (compiling) return;
    setCompiling(true);
    try {
      await performSave();
      const res = await window.learningAssist.toolchain.compileLatex(relPath);
      setCompileResult(res);
      if (res.success && res.pdfCacheRelPath) {
        setPdfReloadSeq((n) => n + 1);
        setPreviewMode('pdf');
        showToast(`编译成功（${res.compilerUsed}，${(res.durationMs / 1000).toFixed(2)}s）`);
      } else if (res.compilerUsed === 'none') {
        setPreviewMode('draft');
        setShowLog(true);
        showToast('未检测到本地 TeX 编译器，已切换为前端公式草稿预览');
      } else {
        setShowLog(true);
        showToast(`LaTeX 编译存在错误（${res.errors.length} 处）`);
      }
    } catch (err) {
      showToast(`编译异常: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCompiling(false);
    }
  }, [compiling, performSave, relPath, showToast]);

  compileRef.current = () => {
    void handleCompile();
  };

  // Detect toolchain on mount; auto-switch to draft if no TeX compiler is installed
  useEffect(() => {
    void window.learningAssist.toolchain.detect().then((status) => {
      if (!status.tex.available) {
        setPreviewMode('draft');
      }
    });
  }, []);

  const jumpToEditorLine = useCallback((lineNum: number) => {
    const view = viewRef.current;
    if (!view) return;
    const clamped = Math.min(Math.max(1, lineNum), view.state.doc.lines);
    const line = view.state.doc.line(clamped);
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'center' })
    });
    view.focus();
  }, []);

  const handleSyncForward = async () => {
    if (!compileResult?.pdfCacheRelPath || !viewRef.current) {
      showToast('请先编译生成 PDF 后再执行正向定位');
      return;
    }
    const head = viewRef.current.state.selection.main.head;
    const lineObj = viewRef.current.state.doc.lineAt(head);
    const col = head - lineObj.from + 1;
    const res = await window.learningAssist.toolchain.synctexForward(
      relPath,
      lineObj.number,
      col,
      compileResult.pdfCacheRelPath
    );
    if (res.ok && res.page) {
      setPreviewMode('pdf');
      setSyncTargetPage((prev) => ({ page: res.page!, seq: (prev?.seq ?? 0) + 1 }));
      showToast(`SyncTeX 正向定位至第 ${res.page} 页`);
    } else {
      showToast('SyncTeX 未定位到对应页码');
    }
  };

  const handlePdfDoubleClick = useCallback(
    async (page: number, xPt: number, yPt: number) => {
      if (!compileResult?.pdfCacheRelPath) return;
      const res = await window.learningAssist.toolchain.synctexInverse(
        compileResult.pdfCacheRelPath,
        page,
        xPt,
        yPt
      );
      if (res.ok && res.line) {
        jumpToEditorLine(res.line);
        showToast(`SyncTeX 反向定位至源码第 ${res.line} 行`);
      }
    },
    [compileResult?.pdfCacheRelPath, jumpToEditorLine, showToast]
  );

  // Initialize CodeMirror 6 for LaTeX
  useEffect(() => {
    if (loading || !hostRef.current) return;

    Vim.defineEx('write', 'w', () => {
      void saveRef.current().then(() => showToast('已保存'));
    });

    const baseTheme = EditorView.theme(
      {
        '&': { height: '100%', backgroundColor: 'var(--surface)', color: 'var(--text)' },
        '.cm-content': {
          padding: '14px 16px',
          caretColor: 'var(--accent)',
          fontFamily: 'var(--font-mono)',
          lineHeight: '1.65'
        },
        '.cm-cursor, .cm-dropcursor': { borderLeftColor: 'var(--accent)' },
        '.cm-fat-cursor': {
          background: 'var(--accent) !important',
          color: '#fff !important',
          opacity: '0.78'
        },
        '.cm-activeLine': { backgroundColor: 'var(--surface-alt)' },
        '.cm-activeLineGutter': { backgroundColor: 'var(--surface-hover)' },
        '.cm-selectionBackground, ::selection': {
          backgroundColor: 'var(--accent-soft) !important'
        }
      },
      { dark: isDark }
    );

    const updateListener = EditorView.updateListener.of((vu) => {
      if (vu.focusChanged && vu.view.hasFocus) {
        setActivePane(paneId);
      }
      if (vu.docChanged) {
        const next = vu.state.doc.toString();
        latestContentRef.current = next;
        setFileDirty(relPath, true);

        if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
        draftTimerRef.current = setTimeout(() => {
          draftTimerRef.current = null;
          setDraftSource(next);
        }, 150);

        if (liveSyncTimerRef.current) clearTimeout(liveSyncTimerRef.current);
        liveSyncTimerRef.current = setTimeout(() => {
          liveSyncTimerRef.current = null;
          setLiveNoteContent(relPath, next);
        }, 250);

        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        const delay = autoSaveDelayRef.current;
        if (delay > 0) {
          saveTimerRef.current = setTimeout(() => {
            void saveRef.current();
          }, delay);
        }
      }
      if (vu.selectionSet || vu.docChanged) {
        if (cursorTimerRef.current) clearTimeout(cursorTimerRef.current);
        cursorTimerRef.current = setTimeout(() => {
          const head = vu.state.selection.main.head;
          const lineObj = vu.state.doc.lineAt(head);
          const chars = vu.state.doc.length;
          const raw = vu.state.doc.toString().trim();
          setCursorStatus({
            line: lineObj.number,
            col: head - lineObj.from + 1,
            words: raw ? raw.split(/\s+/).length : 0,
            chars
          });
        }, 120);
      }
    });

    const texKeymap = keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          void saveRef.current().then(() => showToast('已保存'));
          return true;
        }
      },
      {
        key: 'Mod-b',
        run: () => {
          compileRef.current();
          return true;
        }
      }
    ]);

    const state = EditorState.create({
      doc: latestContentRef.current,
      extensions: [
        vimCompartmentRef.current.of(vimEnabled ? vim() : []),
        themeCompartmentRef.current.of(baseTheme),
        lineNumbersCompartmentRef.current.of(
          lineNumbersEnabled ? [lineNumbers(), highlightActiveLineGutter()] : []
        ),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        highlightSelectionMatches(),
        wordWrapCompartmentRef.current.of(
          wordWrapEnabled ? EditorView.lineWrapping : []
        ),
        StreamLanguage.define(stex),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        syntaxHighlighting(latexHighlightStyle),
        autocompletion({ override: [latexCompletions] }),
        texKeymap,
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        updateListener
      ]
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;

    if (vimEnabled) {
      const cm = getCM(view);
      cm?.on('vim-mode-change', (ev: { mode?: string; subMode?: string }) => {
        const mode = (ev.mode ?? 'normal').toUpperCase();
        const sub = ev.subMode ? `-${ev.subMode.toUpperCase()}` : '';
        setVimMode(`${mode}${sub}`);
      });
      setVimMode('NORMAL');
    } else {
      setVimMode('STANDARD');
    }

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, relPath]);

  // Dynamic reconfiguration for Vim, theme, wordWrap, lineNumbers
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: vimCompartmentRef.current.reconfigure(vimEnabled ? vim() : [])
    });
    if (vimEnabled) {
      const cm = getCM(view);
      cm?.on('vim-mode-change', (ev: { mode?: string; subMode?: string }) => {
        const mode = (ev.mode ?? 'normal').toUpperCase();
        const sub = ev.subMode ? `-${ev.subMode.toUpperCase()}` : '';
        setVimMode(`${mode}${sub}`);
      });
      setVimMode('NORMAL');
    } else {
      setVimMode('STANDARD');
    }
  }, [vimEnabled, setVimMode]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        lineNumbersCompartmentRef.current.reconfigure(
          lineNumbersEnabled ? [lineNumbers(), highlightActiveLineGutter()] : []
        ),
        wordWrapCompartmentRef.current.reconfigure(
          wordWrapEnabled ? EditorView.lineWrapping : []
        )
      ]
    });
  }, [lineNumbersEnabled, wordWrapEnabled]);

  const draftHtml = useMemo(
    () => (previewMode === 'draft' ? renderLatexDraftHtml(draftSource) : ''),
    [previewMode, draftSource]
  );

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Toolbar */}
      <div
        className="flex items-center justify-between gap-2 px-3 py-1.5 shrink-0 flex-wrap"
        style={{
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface)'
        }}
      >
        <div className="flex items-center gap-1.5">
          <button
            disabled={compiling}
            onClick={() => void handleCompile()}
            title="使用本地 TeX 编译器生成 PDF (Ctrl+B)"
            className="flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold text-white cursor-pointer border-none disabled:opacity-60"
            style={{ background: 'var(--accent)' }}
          >
            <Play size={12} />
            <span>{compiling ? '编译中...' : '编译 PDF'}</span>
          </button>

          <button
            onClick={() => void handleSyncForward()}
            disabled={!compileResult?.pdfCacheRelPath}
            title="SyncTeX 正向定位：从当前光标行跳转到 PDF 页码"
            className="flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11px] cursor-pointer disabled:opacity-45"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            <Crosshair size={12} />
            <span>正向定位</span>
          </button>

          {compileResult && (
            <button
              onClick={() => setShowLog((v) => !v)}
              className="flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11px] cursor-pointer"
              style={{
                background: compileResult.success ? 'var(--green-soft)' : 'var(--red-soft)',
                color: compileResult.success ? 'var(--green)' : 'var(--red)',
                border: '1px solid var(--border)'
              }}
            >
              {!compileResult.success && <AlertTriangle size={12} />}
              <span>
                {compileResult.success
                  ? `${compileResult.compilerUsed} · ${(compileResult.durationMs / 1000).toFixed(1)}s`
                  : `错误 (${compileResult.errors.length})`}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {(['pdf', 'draft', 'source'] as const).map((m) => {
            const active = previewMode === m;
            const label = m === 'pdf' ? 'PDF 预览' : m === 'draft' ? '公式草稿' : '纯源码';
            return (
              <button
                key={m}
                onClick={() => setPreviewMode(m)}
                className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
                style={{
                  background: active ? 'var(--accent)' : 'var(--surface)',
                  color: active ? '#fff' : 'var(--text-muted)',
                  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`
                }}
              >
                {m === 'source' ? <FileCode2 size={12} /> : <Eye size={12} />}
                <span>{label}</span>
              </button>
            );
          })}

          <button
            onClick={() => void performSave().then(() => showToast('已保存'))}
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
            title="外部编辑器打开"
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

      {/* Main Split */}
      {loading ? (
        <div className="flex-1 flex items-center justify-center text-[13px]" style={{ color: 'var(--text-soft)' }}>
          正在加载 {relPath}...
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 flex min-h-0">
            <div
              className="min-w-0 min-h-0"
              style={{
                flex: 1,
                borderRight: previewMode !== 'source' ? '1px solid var(--border)' : 'none'
              }}
            >
              <div ref={hostRef} className="w-full h-full overflow-hidden" />
            </div>

            {previewMode === 'pdf' && (
              <div className="flex-1 min-w-0 min-h-0 flex flex-col" style={{ background: 'var(--surface-alt)' }}>
                {compileResult?.pdfCacheRelPath ? (
                  <PdfViewerPane
                    paneId={paneId}
                    relPath={compileResult.pdfCacheRelPath}
                    sourceKind="cache"
                    reloadSeq={pdfReloadSeq}
                    overridePage={syncTargetPage}
                    onPageDoubleClick={(p, xPt, yPt) => void handlePdfDoubleClick(p, xPt, yPt)}
                  />
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
                    <div className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                      点击左上角「编译 PDF」即可使用本地 TeX 工具链编译并启用 SyncTeX 双向定位
                    </div>
                    <button
                      onClick={() => setPreviewMode('draft')}
                      className="px-3 py-1.5 rounded-[8px] text-[12px] cursor-pointer"
                      style={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border-strong)',
                        color: 'var(--accent)'
                      }}
                    >
                      或切换「公式草稿」即时预览
                    </button>
                  </div>
                )}
              </div>
            )}

            {previewMode === 'draft' && (
              <div
                className="flex-1 min-w-0 min-h-0 overflow-y-auto px-6 py-4 md-preview"
                style={{ background: 'var(--surface)' }}
                dangerouslySetInnerHTML={{ __html: draftHtml }}
              />
            )}
          </div>

          {/* Diagnostics / Compile Log Drawer */}
          {showLog && compileResult && (
            <div
              className="h-[150px] shrink-0 overflow-y-auto p-3 flex flex-col gap-2 text-[12px]"
              style={{
                background: 'var(--surface-alt)',
                borderTop: '1px solid var(--border-strong)'
              }}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  编译输出（{compileResult.compilerUsed} · {compileResult.durationMs}ms）
                </span>
                <button
                  onClick={() => setShowLog(false)}
                  className="text-[11px] px-2 py-0.5 rounded cursor-pointer"
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-muted)'
                  }}
                >
                  关闭日志
                </button>
              </div>
              {compileResult.errors.length > 0 && (
                <div className="flex flex-col gap-1">
                  {compileResult.errors.map((e, i) => (
                    <button
                      key={i}
                      onClick={() => e.line && jumpToEditorLine(e.line)}
                      className="text-left px-2 py-1 rounded text-[11.5px] cursor-pointer border-none"
                      style={{ background: 'var(--red-soft)', color: 'var(--red)' }}
                    >
                      {e.line ? `第 ${e.line} 行：` : ''}
                      {e.message}
                    </button>
                  ))}
                </div>
              )}
              <pre
                className="m-0 font-mono text-[11px] whitespace-pre-wrap"
                style={{ color: 'var(--text-muted)' }}
              >
                {compileResult.log}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
