import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { TextLayer, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Highlighter,
  List,
  Quote,
  Search,
  Sparkles,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type { PdfAnnotation } from '../../types/ipc';
import { useWorkspaceStore, type PaneId } from '../../stores/useWorkspaceStore';

const EMPTY_ANNOTATIONS: PdfAnnotation[] = [];

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

interface PdfViewerPaneProps {
  paneId: PaneId;
  relPath: string;
  sourceKind?: 'workspace' | 'cache';
  reloadSeq?: number;
  overridePage?: { page: number; seq: number } | null;
  onPageDoubleClick?: (pageNum: number, xPt: number, yPt: number) => void;
}

interface PdfPageViewProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  searchQuery: string;
  annotationCount: number;
  onVisible: (pageNum: number) => void;
  onTextSelected: (pageNum: number, text: string, rect: { x: number; y: number }) => void;
  onDoubleClick?: (pageNum: number, xPt: number, yPt: number) => void;
}

interface OutlineItem {
  title: string;
  page: number | null;
  items: OutlineItem[];
}

const PdfPageView: React.FC<PdfPageViewProps> = React.memo(
  ({
    pdfDoc,
    pageNumber,
    scale,
    searchQuery,
    annotationCount,
    onVisible,
    onTextSelected,
    onDoubleClick
  }) => {
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const textLayerRef = useRef<HTMLDivElement | null>(null);
    const [size, setSize] = useState<{ w: number; h: number }>({ w: 595 * scale, h: 842 * scale });
    const [inWindow, setInWindow] = useState(false);
    const [textRenderedSeq, setTextRenderedSeq] = useState(0);

    useEffect(() => {
      const el = wrapRef.current;
      if (!el) return;

      const windowObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            setInWindow(entry.isIntersecting);
          }
        },
        { rootMargin: '600px 0px', threshold: 0.01 }
      );

      const visibleObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              onVisible(pageNumber);
            }
          }
        },
        { threshold: 0.35 }
      );

      windowObserver.observe(el);
      visibleObserver.observe(el);
      return () => {
        windowObserver.disconnect();
        visibleObserver.disconnect();
      };
    }, [pageNumber, onVisible]);

    useEffect(() => {
      const canvas = canvasRef.current;
      const textDiv = textLayerRef.current;
      if (!inWindow) {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        if (textDiv) {
          textDiv.innerHTML = '';
        }
        return;
      }

      let cancelled = false;
      let renderTask: RenderTask | null = null;
      let textLayerInstance: TextLayer | null = null;

      void (async () => {
        try {
          const page = await pdfDoc.getPage(pageNumber);
          if (cancelled) return;

          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const viewport = page.getViewport({ scale });
          setSize({ w: viewport.width, h: viewport.height });

          if (!canvas || !textDiv) return;

          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${viewport.width}px`;
          canvas.style.height = `${viewport.height}px`;

          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
          renderTask = page.render({
            canvas,
            canvasContext: ctx,
            viewport,
            transform
          });
          await renderTask.promise;
          if (cancelled) return;

          textDiv.innerHTML = '';
          textDiv.style.width = `${viewport.width}px`;
          textDiv.style.height = `${viewport.height}px`;
          textDiv.style.setProperty('--scale-factor', String(scale));
          textDiv.style.setProperty('--total-scale-factor', String(scale));

          const textContent = await page.getTextContent();
          if (cancelled) return;

          textLayerInstance = new TextLayer({
            textContentSource: textContent,
            container: textDiv,
            viewport
          });
          await textLayerInstance.render();
          if (!cancelled) {
            setTextRenderedSeq((n) => n + 1);
          }
        } catch {
          // Ignore cancelled render task errors
        }
      })();

      return () => {
        cancelled = true;
        renderTask?.cancel();
        textLayerInstance?.cancel();
      };
    }, [pdfDoc, pageNumber, scale, inWindow]);

    // Highlight search matches without re-rendering canvas bitmap
    useEffect(() => {
      if (!inWindow || !textLayerRef.current) return;
      const q = searchQuery.trim().toLowerCase();
      const spans = textLayerRef.current.querySelectorAll('span');
      spans.forEach((sp) => {
        if (q && (sp.textContent || '').toLowerCase().includes(q)) {
          sp.style.backgroundColor = 'rgba(250, 204, 21, 0.55)';
          sp.style.borderRadius = '2px';
        } else if (sp.style.backgroundColor) {
          sp.style.backgroundColor = '';
          sp.style.borderRadius = '';
        }
      });
    }, [searchQuery, textRenderedSeq, inWindow]);

  const handleMouseUp = () => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (!text || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!wrapRef.current?.contains(range.commonAncestorContainer)) return;
    const rect = range.getBoundingClientRect();
    onTextSelected(pageNumber, text, {
      x: Math.max(20, rect.left + rect.width / 2),
      y: Math.max(60, rect.top - 10)
    });
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onDoubleClick || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const xPt = (e.clientX - rect.left) / scale;
    const yPt = (e.clientY - rect.top) / scale;
    onDoubleClick(pageNumber, xPt, yPt);
  };

  return (
    <div
      ref={wrapRef}
      data-pdf-page={pageNumber}
      onMouseUp={handleMouseUp}
      onDoubleClick={handleDoubleClick}
      className="pdf-page-wrap"
      style={{ width: size.w, height: size.h }}
    >
      <canvas ref={canvasRef} />
      <div ref={textLayerRef} className="textLayer" />
      <div
        className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10.5px] font-semibold pointer-events-none"
        style={{
          background: 'rgba(15, 23, 42, 0.68)',
          color: '#fff'
        }}
      >
        P.{pageNumber}
        {annotationCount > 0 ? ` · ${annotationCount} 批注` : ''}
      </div>
    </div>
    );
  }
);

export const PdfViewerPane: React.FC<PdfViewerPaneProps> = ({
  paneId,
  relPath,
  sourceKind = 'workspace',
  reloadSeq = 0,
  overridePage = null,
  onPageDoubleClick
}) => {
  const {
    defaultPdfScale,
    defaultHighlightColor,
    targetRecordStore,
    annotations,
    setActivePane,
    insertQuoteIntoNote,
    addPdfAnnotation,
    loadAnnotationsForPdf,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      defaultPdfScale: s.settings.reader.defaultPdfScale,
      defaultHighlightColor: s.settings.reader.defaultHighlightColor,
      targetRecordStore: s.pdfTargetPages[relPath],
      annotations: s.annotationsByPdf[relPath] ?? EMPTY_ANNOTATIONS,
      setActivePane: s.setActivePane,
      insertQuoteIntoNote: s.insertQuoteIntoNote,
      addPdfAnnotation: s.addPdfAnnotation,
      loadAnnotationsForPdf: s.loadAnnotationsForPdf,
      showToast: s.showToast
    }))
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pageTextCacheRef = useRef<Map<number, string>>(new Map());
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [scale, setScale] = useState(() => defaultPdfScale);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showOutline, setShowOutline] = useState(false);
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [matchingPages, setMatchingPages] = useState<number[]>([]);
  const [selectionPopup, setSelectionPopup] = useState<{
    page: number;
    text: string;
    x: number;
    y: number;
  } | null>(null);

  const annCountByPage = useMemo(() => {
    const map = new Map<number, number>();
    if (sourceKind !== 'workspace') return map;
    for (const a of annotations) {
      map.set(a.page, (map.get(a.page) ?? 0) + 1);
    }
    return map;
  }, [annotations, sourceKind]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearchQuery(searchQuery), 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (sourceKind === 'workspace') {
      void loadAnnotationsForPdf(relPath);
    }
  }, [relPath, sourceKind, loadAnnotationsForPdf]);

  // Load PDF bytes from Electron main process
  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;
    setLoading(true);
    setErrorMsg(null);
    setSelectionPopup(null);

    void (async () => {
      try {
        const bytes =
          sourceKind === 'cache'
            ? await window.learningAssist.toolchain.readCacheBinary(relPath)
            : await window.learningAssist.fs.readBinary(relPath);
        if (cancelled) return;
        const task = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
        loadedDoc = await task.promise;
        if (cancelled) {
          await loadedDoc.destroy();
          return;
        }
        setPdfDoc(loadedDoc);
        pageTextCacheRef.current.clear();
        setNumPages(loadedDoc.numPages);
        setCurrentPage(1);
        setPageInput('1');

        // Resolve PDF outline bookmarks
        try {
          const rawOutline = await loadedDoc.getOutline();
          if (rawOutline && !cancelled) {
            const resolveItems = async (
              items: Awaited<ReturnType<PDFDocumentProxy['getOutline']>>
            ): Promise<OutlineItem[]> => {
              if (!items) return [];
              const out: OutlineItem[] = [];
              for (const item of items) {
                let pageNum: number | null = null;
                if (Array.isArray(item.dest) && item.dest[0] && loadedDoc) {
                  try {
                    const idx = await loadedDoc.getPageIndex(item.dest[0]);
                    pageNum = idx + 1;
                  } catch {
                    pageNum = null;
                  }
                }
                out.push({
                  title: item.title,
                  page: pageNum,
                  items: await resolveItems(item.items as typeof items)
                });
              }
              return out;
            };
            setOutline(await resolveItems(rawOutline));
          } else {
            setOutline([]);
          }
        } catch {
          setOutline([]);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      void loadedDoc?.destroy();
    };
  }, [relPath, sourceKind, reloadSeq]);

  const scrollToPage = useCallback(
    (pageNum: number) => {
      const clamped = Math.min(Math.max(1, pageNum), numPages || 1);
      const target = scrollRef.current?.querySelector<HTMLElement>(`[data-pdf-page="${clamped}"]`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setCurrentPage(clamped);
        setPageInput(String(clamped));
      }
    },
    [numPages]
  );

  // Jump when external anchor link or SyncTeX triggers target page
  const targetRecord = overridePage ?? targetRecordStore;
  useEffect(() => {
    if (!targetRecord || !pdfDoc) return;
    const t = setTimeout(() => {
      scrollToPage(targetRecord.page);
    }, 80);
    return () => clearTimeout(t);
  }, [targetRecord, pdfDoc, scrollToPage]);

  // Search matching pages inside PDF with per-page text cache
  useEffect(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();
    if (!q || !pdfDoc) {
      setMatchingPages([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const matched: number[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p++) {
        if (cancelled) return;
        let combined = pageTextCacheRef.current.get(p);
        if (combined === undefined) {
          const page = await pdfDoc.getPage(p);
          const tc = await page.getTextContent();
          combined = tc.items
            .map((it) => ('str' in it ? it.str : ''))
            .join(' ')
            .toLowerCase();
          pageTextCacheRef.current.set(p, combined);
        }
        if (combined.includes(q)) matched.push(p);
      }
      if (!cancelled) {
        setMatchingPages(matched);
        if (matched.length > 0) scrollToPage(matched[0]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [debouncedSearchQuery, pdfDoc, scrollToPage]);

  const handleVisible = useCallback((pageNum: number) => {
    setCurrentPage(pageNum);
    setPageInput(String(pageNum));
  }, []);

  const handleTextSelected = useCallback(
    (page: number, text: string, rect: { x: number; y: number }) => {
      setActivePane(paneId);
      setSelectionPopup({ page, text, x: rect.x, y: rect.y });
    },
    [paneId, setActivePane]
  );

  const fileName = relPath.split('/').pop() ?? relPath;

  return (
    <div className="flex-1 flex flex-col min-h-0 relative" onMouseDown={() => setActivePane(paneId)}>
      {/* PDF Toolbar */}
      <div
        className="flex items-center justify-between gap-2 px-3 py-1.5 shrink-0 flex-wrap"
        style={{
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface)'
        }}
      >
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowOutline((v) => !v)}
            title="目录书签"
            className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
            style={{
              background: showOutline ? 'var(--accent-soft)' : 'var(--surface-alt)',
              color: showOutline ? 'var(--accent)' : 'var(--text-muted)',
              border: '1px solid var(--border)'
            }}
          >
            <List size={12} />
            <span>目录</span>
          </button>

          <button
            onClick={() => scrollToPage(currentPage - 1)}
            disabled={currentPage <= 1}
            className="grid place-items-center w-[24px] h-[24px] rounded-[6px] cursor-pointer disabled:opacity-40"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            <ChevronLeft size={13} />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const num = Number(pageInput);
              if (!Number.isNaN(num)) scrollToPage(num);
            }}
            className="flex items-center gap-1 text-[11.5px]"
          >
            <input
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              className="w-[38px] text-center py-0.5 rounded text-[11.5px] outline-none"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text)'
              }}
            />
            <span style={{ color: 'var(--text-soft)' }}>/ {numPages}</span>
          </form>

          <button
            onClick={() => scrollToPage(currentPage + 1)}
            disabled={currentPage >= numPages}
            className="grid place-items-center w-[24px] h-[24px] rounded-[6px] cursor-pointer disabled:opacity-40"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            <ChevronRight size={13} />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative">
            <Search
              size={12}
              className="absolute left-2 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--text-soft)' }}
            />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="PDF 内搜索..."
              className="pl-6 pr-2 py-0.5 rounded-[6px] text-[11px] outline-none w-[125px]"
              style={{
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                color: 'var(--text)'
              }}
            />
          </div>
          {matchingPages.length > 0 && (
            <span className="text-[10.5px]" style={{ color: 'var(--accent)' }}>
              {matchingPages.length} 页命中
            </span>
          )}

          <button
            onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))}
            title="缩小"
            className="grid place-items-center w-[24px] h-[24px] rounded-[6px] cursor-pointer"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            <ZoomOut size={12} />
          </button>
          <span className="text-[11px] w-[38px] text-center" style={{ color: 'var(--text-muted)' }}>
            {Math.round(scale * 100)}%
          </span>
          <button
            onClick={() => setScale((s) => Math.min(2.6, Number((s + 0.15).toFixed(2))))}
            title="放大"
            className="grid place-items-center w-[24px] h-[24px] rounded-[6px] cursor-pointer"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            <ZoomIn size={12} />
          </button>

          <button
            onClick={() => void window.learningAssist.shell.openExternalEditor(relPath)}
            title="使用系统默认 PDF 阅读器打开"
            className="grid place-items-center w-[24px] h-[24px] rounded-[6px] cursor-pointer"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            <ExternalLink size={12} />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex min-h-0">
        {showOutline && (
          <div
            className="w-[200px] shrink-0 overflow-y-auto p-2.5 flex flex-col gap-1"
            style={{
              background: 'var(--surface-alt)',
              borderRight: '1px solid var(--border)'
            }}
          >
            <div className="text-[11px] font-semibold mb-1" style={{ color: 'var(--text-soft)' }}>
              PDF 目录书签
            </div>
            {outline.length === 0 ? (
              <div className="text-[11.5px]" style={{ color: 'var(--text-soft)' }}>
                此文档无内嵌书签，可直接输入页码跳转。
              </div>
            ) : (
              outline.map((item, i) => (
                <button
                  key={i}
                  onClick={() => item.page && scrollToPage(item.page)}
                  className="text-left px-2 py-1 rounded text-[11.5px] cursor-pointer border-none bg-transparent hover:bg-black/5 truncate"
                  style={{ color: 'var(--text)' }}
                >
                  {item.title}
                </button>
              ))
            )}
          </div>
        )}

        <div
          ref={scrollRef}
          onScroll={() => setSelectionPopup(null)}
          className="flex-1 overflow-auto p-4"
          style={{ background: 'var(--surface-alt)' }}
        >
          {loading && (
            <div className="text-center py-12 text-[13px]" style={{ color: 'var(--text-soft)' }}>
              正在解析 PDF：{fileName}...
            </div>
          )}
          {errorMsg && (
            <div className="text-center py-12 text-[13px] text-red-500">
              PDF 加载失败：{errorMsg}
            </div>
          )}
          {!loading &&
            !errorMsg &&
            pdfDoc &&
            Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
              <PdfPageView
                key={pageNum}
                pdfDoc={pdfDoc}
                pageNumber={pageNum}
                scale={scale}
                searchQuery={debouncedSearchQuery}
                annotationCount={annCountByPage.get(pageNum) ?? 0}
                onVisible={handleVisible}
                onTextSelected={handleTextSelected}
                onDoubleClick={onPageDoubleClick}
              />
            ))}
        </div>
      </div>

      {/* 划词悬浮工具条 */}
      {selectionPopup && (
        <div
          className="fixed z-50 flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] shadow-xl"
          style={{
            left: Math.min(Math.max(16, selectionPopup.x - 110), window.innerWidth - 280),
            top: Math.max(54, selectionPopup.y - 36),
            background: 'var(--surface)',
            border: '1px solid var(--accent)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.2)'
          }}
        >
          <button
            onClick={() => {
              const snippet = `\n> 摘自 [${fileName}#page=${selectionPopup.page}](${relPath}#page=${selectionPopup.page})：\n> ${selectionPopup.text}\n`;
              insertQuoteIntoNote(snippet);
              setSelectionPopup(null);
              window.getSelection()?.removeAllRanges();
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold text-white cursor-pointer border-none"
            style={{ background: 'var(--accent)' }}
          >
            <Quote size={12} />
            <span>摘录引用到笔记 (P.{selectionPopup.page})</span>
          </button>

          <button
            onClick={() => {
              void addPdfAnnotation(relPath, {
                pdfRelPath: relPath,
                page: selectionPopup.page,
                text: selectionPopup.text,
                comment: '',
                color: defaultHighlightColor
              });
              setSelectionPopup(null);
              window.getSelection()?.removeAllRanges();
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold cursor-pointer"
            style={{
              background: 'var(--amber-soft)',
              color: 'var(--amber)',
              border: '1px solid var(--amber)'
            }}
          >
            <Highlighter size={12} />
            <span>高亮批注</span>
          </button>

          <button
            onClick={() => {
              useWorkspaceStore
                .getState()
                .askAiWithSelection(
                  selectionPopup.text,
                  `${fileName} (P.${selectionPopup.page})`,
                  `请结合《${fileName}》第 ${selectionPopup.page} 页的这段原文，为我详细解释核心概念与推导细节：`
                );
              setSelectionPopup(null);
              window.getSelection()?.removeAllRanges();
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold cursor-pointer"
            style={{
              background: 'var(--accent-soft)',
              color: 'var(--accent)',
              border: '1px solid var(--accent)'
            }}
          >
            <Sparkles size={12} />
            <span>问 AI</span>
          </button>

          <button
            onClick={() => {
              void navigator.clipboard.writeText(selectionPopup.text);
              showToast('已复制选中文本');
              setSelectionPopup(null);
            }}
            className="px-2 py-1 rounded-[7px] text-[11.5px] cursor-pointer"
            style={{
              background: 'var(--surface-alt)',
              color: 'var(--text-muted)',
              border: '1px solid var(--border)'
            }}
          >
            复制
          </button>
        </div>
      )}
    </div>
  );
};
