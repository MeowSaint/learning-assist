import React, { useEffect, useRef } from 'react';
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
  bracketMatching,
  defaultHighlightStyle,
  syntaxHighlighting
} from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { tags } from '@lezer/highlight';
import { Vim, getCM, vim } from '@replit/codemirror-vim';
import { useShallow } from 'zustand/react/shallow';
import { THEMES } from '../../styles/themes';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

interface CodeMirrorEditorProps {
  relPath: string;
  content: string;
  onChange: (nextContent: string) => void;
  onSave: () => void;
  onFocusPane?: () => void;
}

const markdownHighlightStyle = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: '700', fontSize: '1.25em', color: 'var(--accent)' },
  { tag: tags.heading2, fontWeight: '700', fontSize: '1.15em', color: 'var(--accent)' },
  { tag: tags.heading3, fontWeight: '600', color: 'var(--accent)' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.link, color: 'var(--accent)', textDecoration: 'underline' },
  { tag: tags.monospace, fontFamily: 'var(--font-mono)', color: 'var(--amber)' },
  { tag: tags.quote, color: 'var(--text-muted)', fontStyle: 'italic' }
]);

export const CodeMirrorEditor: React.FC<CodeMirrorEditorProps> = ({
  relPath,
  content,
  onChange,
  onSave,
  onFocusPane
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const vimCompartmentRef = useRef(new Compartment());
  const themeCompartmentRef = useRef(new Compartment());
  const lineNumbersCompartmentRef = useRef(new Compartment());
  const wordWrapCompartmentRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onFocusRef = useRef(onFocusPane);
  const relPathRef = useRef(relPath);
  const suppressExternalSyncRef = useRef(false);
  const cursorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  onFocusRef.current = onFocusPane;
  relPathRef.current = relPath;

  const {
    themeId,
    vimEnabled,
    lineNumbersEnabled,
    wordWrapEnabled,
    pasteImageFolder,
    pendingNoteInsert,
    pendingJumpLine,
    setVimMode,
    setCursorStatus,
    clearPendingNoteInsert,
    clearPendingJumpLine,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      themeId: s.themeId,
      vimEnabled: s.vimEnabled,
      lineNumbersEnabled: s.settings.editor.lineNumbers,
      wordWrapEnabled: s.settings.editor.wordWrap,
      pasteImageFolder: s.settings.editor.pasteImageFolder,
      pendingNoteInsert: s.pendingNoteInsert,
      pendingJumpLine: s.pendingJumpLine,
      setVimMode: s.setVimMode,
      setCursorStatus: s.setCursorStatus,
      clearPendingNoteInsert: s.clearPendingNoteInsert,
      clearPendingJumpLine: s.clearPendingJumpLine,
      showToast: s.showToast
    }))
  );

  const pasteImageFolderRef = useRef(pasteImageFolder);
  pasteImageFolderRef.current = pasteImageFolder;

  const isDark = THEMES[themeId]?.isDark ?? false;

  // Create editor once per mounted component
  useEffect(() => {
    if (!hostRef.current) return;

    Vim.defineEx('write', 'w', () => {
      onSaveRef.current();
    });

    const baseTheme = EditorView.theme(
      {
        '&': {
          height: '100%',
          backgroundColor: 'var(--surface)',
          color: 'var(--text)'
        },
        '.cm-content': {
          padding: '14px 16px',
          caretColor: 'var(--accent)',
          fontFamily: 'var(--font-mono)',
          lineHeight: '1.65'
        },
        '.cm-cursor, .cm-dropcursor': {
          borderLeftColor: 'var(--accent)'
        },
        '.cm-fat-cursor': {
          background: 'var(--accent) !important',
          color: '#fff !important',
          opacity: '0.78'
        },
        '.cm-activeLine': {
          backgroundColor: 'var(--surface-alt)'
        },
        '.cm-activeLineGutter': {
          backgroundColor: 'var(--surface-hover)'
        },
        '.cm-selectionBackground, ::selection': {
          backgroundColor: 'var(--accent-soft) !important'
        }
      },
      { dark: isDark }
    );

    const updateListener = EditorView.updateListener.of((vu) => {
      if (vu.focusChanged && vu.view.hasFocus) {
        onFocusRef.current?.();
      }
      if (vu.docChanged) {
        suppressExternalSyncRef.current = true;
        const text = vu.state.doc.toString();
        onChangeRef.current(text);
        suppressExternalSyncRef.current = false;
      }
      if (vu.selectionSet || vu.docChanged) {
        if (cursorTimerRef.current) clearTimeout(cursorTimerRef.current);
        cursorTimerRef.current = setTimeout(() => {
          const head = vu.state.selection.main.head;
          const lineObj = vu.state.doc.lineAt(head);
          const chars = vu.state.doc.length;
          const raw = vu.state.doc.toString().trim();
          const words = raw ? raw.split(/\s+/).length : 0;
          setCursorStatus({
            line: lineObj.number,
            col: head - lineObj.from + 1,
            words,
            chars
          });
        }, 120);
      }
    });

    const pasteHandler = EditorView.domEventHandlers({
      paste: (event, view) => {
        const items = event.clipboardData?.items;
        if (!items) return false;
        for (const item of Array.from(items)) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (!file) continue;
            event.preventDefault();
            const ext = item.type.split('/')[1] || 'png';
            const reader = new FileReader();
            reader.onload = async () => {
              if (typeof reader.result !== 'string') return;
              try {
                const imgRel = await window.learningAssist.fs.savePastedImage(
                  relPathRef.current,
                  reader.result,
                  ext,
                  pasteImageFolderRef.current
                );
                const pos = view.state.selection.main.head;
                const snippet = `![截图](${imgRel})`;
                view.dispatch({
                  changes: { from: pos, to: pos, insert: snippet },
                  selection: { anchor: pos + snippet.length }
                });
                showToast(`已归档粘贴图片至 ${imgRel}`);
              } catch (err) {
                showToast(`图片保存失败: ${err instanceof Error ? err.message : String(err)}`);
              }
            };
            reader.readAsDataURL(file);
            return true;
          }
        }
        return false;
      }
    });

    const saveKeymap = keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          onSaveRef.current();
          return true;
        }
      }
    ]);

    const state = EditorState.create({
      doc: content,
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
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        syntaxHighlighting(markdownHighlightStyle),
        saveKeymap,
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        updateListener,
        pasteHandler
      ]
    });

    const view = new EditorView({
      state,
      parent: hostRef.current
    });
    viewRef.current = view;

    const attachVimModeListener = () => {
      const cm = getCM(view);
      if (!cm) return;
      cm.on('vim-mode-change', (ev: { mode?: string; subMode?: string }) => {
        const mode = (ev.mode ?? 'normal').toUpperCase();
        const sub = ev.subMode ? `-${ev.subMode.toUpperCase()}` : '';
        setVimMode(`${mode}${sub}`);
      });
    };

    if (vimEnabled) {
      attachVimModeListener();
      setVimMode('NORMAL');
    } else {
      setVimMode('STANDARD');
    }

    return () => {
      if (cursorTimerRef.current) clearTimeout(cursorTimerRef.current);
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relPath]);

  // Sync external content changes (file switch or disk reload)
  useEffect(() => {
    const view = viewRef.current;
    if (!view || suppressExternalSyncRef.current) return;
    const current = view.state.doc.toString();
    if (current !== content) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: content }
      });
    }
  }, [content]);

  // Toggle Vim mode dynamically via Compartment
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: vimCompartmentRef.current.reconfigure(vimEnabled ? vim() : [])
    });
    if (vimEnabled) {
      const cm = getCM(view);
      if (cm) {
        cm.on('vim-mode-change', (ev: { mode?: string; subMode?: string }) => {
          const mode = (ev.mode ?? 'normal').toUpperCase();
          const sub = ev.subMode ? `-${ev.subMode.toUpperCase()}` : '';
          setVimMode(`${mode}${sub}`);
        });
      }
      setVimMode('NORMAL');
    } else {
      setVimMode('STANDARD');
    }
  }, [vimEnabled, setVimMode]);

  // Reconfigure dark/light base theme on theme change
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const nextTheme = EditorView.theme(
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
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(nextTheme)
    });
  }, [isDark]);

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

  // Handle PDF quote insertion requests targeted at this note
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !pendingNoteInsert || pendingNoteInsert.targetPath !== relPath) return;
    const docLen = view.state.doc.length;
    view.dispatch({
      changes: { from: docLen, to: docLen, insert: pendingNoteInsert.text },
      selection: { anchor: docLen + pendingNoteInsert.text.length },
      scrollIntoView: true
    });
    clearPendingNoteInsert();
    onSaveRef.current();
  }, [pendingNoteInsert, relPath, clearPendingNoteInsert]);

  // Handle outline jump requests
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !pendingJumpLine || pendingJumpLine.targetPath !== relPath) return;
    const lineNum = Math.min(Math.max(1, pendingJumpLine.line), view.state.doc.lines);
    const line = view.state.doc.line(lineNum);
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'start' })
    });
    view.focus();
    clearPendingJumpLine();
  }, [pendingJumpLine, relPath, clearPendingJumpLine]);

  return <div ref={hostRef} className="w-full h-full overflow-hidden" />;
};
