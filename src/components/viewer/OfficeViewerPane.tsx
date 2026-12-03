import React, { useEffect, useState } from 'react';
import { ExternalLink, FileText, Layers, Presentation, Quote } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspaceStore, type PaneId } from '../../stores/useWorkspaceStore';
import type { OfficeFallbackData } from '../../types/ipc';
import { PdfViewerPane } from './PdfViewerPane';

interface OfficeViewerPaneProps {
  paneId: PaneId;
  relPath: string;
}

export const OfficeViewerPane: React.FC<OfficeViewerPaneProps> = ({ paneId, relPath }) => {
  const { settings, setActivePane, insertQuoteIntoNote, showToast } = useWorkspaceStore(
    useShallow((s) => ({
      settings: s.settings,
      setActivePane: s.setActivePane,
      insertQuoteIntoNote: s.insertQuoteIntoNote,
      showToast: s.showToast
    }))
  );

  const ext = relPath.split('.').pop()?.toLowerCase() ?? '';
  const isPpt = ext === 'ppt' || ext === 'pptx';

  const [mode, setMode] = useState<'fast' | 'pdf'>('fast');
  const [pdfCachePath, setPdfCachePath] = useState<string | null>(null);
  const [cachedHit, setCachedHit] = useState(false);
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [fallbackData, setFallbackData] = useState<OfficeFallbackData | null>(null);
  const [loadingFallback, setLoadingFallback] = useState(true);
  const [libreOfficeReady, setLibreOfficeReady] = useState(false);

  const loadFallback = async () => {
    if (ext === 'ppt') {
      setLoadingFallback(false);
      return;
    }
    setLoadingFallback(true);
    try {
      const parsed = await window.learningAssist.toolchain.parseOffice(relPath);
      setFallbackData(parsed);
    } catch (err) {
      showToast(`文档解析失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingFallback(false);
    }
  };

  const triggerPdfConvert = async () => {
    setConverting(true);
    setConvertError(null);
    try {
      const res = await window.learningAssist.toolchain.convertOfficeToPdf(relPath);
      if (res.ok && res.pdfCacheRelPath) {
        setPdfCachePath(res.pdfCacheRelPath);
        setCachedHit(res.cached);
        setMode('pdf');
      } else {
        setConvertError(res.error ?? '转换失败');
        setMode('fast');
      }
    } catch (err) {
      setConvertError(err instanceof Error ? err.message : String(err));
      setMode('fast');
    } finally {
      setConverting(false);
    }
  };

  useEffect(() => {
    setPdfCachePath(null);
    setConvertError(null);
    setFallbackData(null);
    void loadFallback();

    let cancelled = false;
    void window.learningAssist.toolchain.detect().then((status) => {
      if (cancelled) return;
      setLibreOfficeReady(status.libreoffice.available);
      const pref = settings.toolchain.officeDefaultView;
      const shouldPreferPdf =
        pref === 'pdf' || (pref === 'auto' && isPpt && status.libreoffice.available);
      if (shouldPreferPdf && status.libreoffice.available) {
        void triggerPdfConvert();
      } else {
        setMode('fast');
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relPath]);

  const fileName = relPath.split('/').pop() ?? relPath;

  return (
    <div className="flex-1 flex flex-col min-h-0" onMouseDown={() => setActivePane(paneId)}>
      {/* Toolbar */}
      <div
        className="flex items-center justify-between gap-2 px-3 py-1.5 shrink-0 flex-wrap"
        style={{
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface)'
        }}
      >
        <div className="flex items-center gap-2 text-[12px]">
          {isPpt ? (
            <Presentation size={14} style={{ color: 'var(--accent)' }} />
          ) : (
            <FileText size={14} style={{ color: 'var(--accent)' }} />
          )}
          <span className="font-semibold truncate max-w-[200px]">{fileName}</span>
          <span
            className="text-[10.5px] px-2 py-0.5 rounded-full"
            style={{
              background: mode === 'pdf' ? 'var(--green-soft)' : 'var(--accent-soft)',
              color: mode === 'pdf' ? 'var(--green)' : 'var(--accent)'
            }}
          >
            {mode === 'pdf'
              ? cachedHit
                ? '高保真 PDF（缓存）'
                : '高保真 PDF'
              : '纯前端极速大纲视图'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {ext !== 'ppt' && (
            <button
              onClick={() => setMode('fast')}
              className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer"
              style={{
                background: mode === 'fast' ? 'var(--accent)' : 'var(--surface)',
                color: mode === 'fast' ? '#fff' : 'var(--text-muted)',
                border: `1px solid ${mode === 'fast' ? 'var(--accent)' : 'var(--border)'}`
              }}
            >
              <Layers size={12} />
              <span>{isPpt ? '大纲与备注' : '极速视图'}</span>
            </button>
          )}

          <button
            disabled={converting}
            onClick={() => {
              if (pdfCachePath) setMode('pdf');
              else void triggerPdfConvert();
            }}
            title={
              libreOfficeReady
                ? '使用本机 LibreOffice 转为高保真 PDF 缓存渲染'
                : '需本机安装 LibreOffice'
            }
            className="flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer disabled:opacity-50"
            style={{
              background: mode === 'pdf' ? 'var(--accent)' : 'var(--surface)',
              color: mode === 'pdf' ? '#fff' : 'var(--text-muted)',
              border: `1px solid ${mode === 'pdf' ? 'var(--accent)' : 'var(--border)'}`
            }}
          >
            <span>{converting ? 'LibreOffice 转换中...' : '高保真 PDF 视图'}</span>
          </button>

          <button
            onClick={() => void window.learningAssist.shell.openExternalEditor(relPath)}
            title="使用系统默认 Office/WPS 打开"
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

      {/* Body */}
      {mode === 'pdf' && pdfCachePath ? (
        <PdfViewerPane paneId={paneId} relPath={pdfCachePath} sourceKind="cache" />
      ) : converting ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
          <div>正在通过 LibreOffice 后台静默转换 {fileName} 为高保真 PDF...</div>
          <div className="text-[11.5px]" style={{ color: 'var(--text-soft)' }}>
            转换结果按文件哈希缓存，后续打开将秒开
          </div>
        </div>
      ) : loadingFallback ? (
        <div className="flex-1 flex items-center justify-center text-[13px]" style={{ color: 'var(--text-soft)' }}>
          正在解析文档内容...
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4" style={{ background: 'var(--surface-alt)' }}>
          {convertError && (
            <div
              className="p-2.5 rounded-[8px] text-[12px]"
              style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
            >
              {convertError}
            </div>
          )}

          {fallbackData?.kind === 'docx' && (
            <div
              className="island p-6 md-preview"
              style={{ background: 'var(--surface)' }}
              dangerouslySetInnerHTML={{ __html: fallbackData.html }}
            />
          )}

          {fallbackData?.kind === 'pptx' && (
            <div className="flex flex-col gap-3.5 max-w-[820px] w-full mx-auto">
              {fallbackData.slides.map((slide) => (
                <div
                  key={slide.index}
                  className="island p-4 flex flex-col gap-2.5"
                  style={{ background: 'var(--surface)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0"
                        style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        Slide {slide.index}
                      </span>
                      <h3 className="m-0 text-[15px] font-bold truncate">{slide.title}</h3>
                    </div>

                    <button
                      onClick={() => {
                        const body = [slide.title, ...slide.paragraphs].join('\n> ');
                        insertQuoteIntoNote(`\n> 摘自 [${fileName} · Slide ${slide.index}](${relPath})：\n> ${body}\n`);
                      }}
                      className="flex items-center gap-1 px-2 py-1 rounded-[6px] text-[11px] cursor-pointer shrink-0"
                      style={{
                        background: 'var(--surface-alt)',
                        border: '1px solid var(--border)',
                        color: 'var(--accent)'
                      }}
                    >
                      <Quote size={11} />
                      <span>摘录到笔记</span>
                    </button>
                  </div>

                  {slide.paragraphs.length > 0 && (
                    <ul className="m-0 pl-5 flex flex-col gap-1 text-[13px]" style={{ color: 'var(--text)' }}>
                      {slide.paragraphs.map((p, idx) => (
                        <li key={idx}>{p}</li>
                      ))}
                    </ul>
                  )}

                  {slide.images.length > 0 && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {slide.images.map((img, i) => (
                        <img
                          key={i}
                          src={img.dataUrl}
                          alt={img.name}
                          className="max-h-[200px] object-contain rounded-lg"
                          style={{ border: '1px solid var(--border)' }}
                        />
                      ))}
                    </div>
                  )}

                  {slide.notes && (
                    <div
                      className="p-2.5 rounded-[8px] text-[12px]"
                      style={{
                        background: 'var(--surface-alt)',
                        borderLeft: '3px solid var(--accent)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      <strong>演讲者备注：</strong>
                      {slide.notes}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {!fallbackData && ext === 'ppt' && (
            <div className="text-center py-10 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              旧版二进制 `.ppt` 格式需要通过上方「高保真 PDF 视图」（LibreOffice）转换预览。
            </div>
          )}
        </div>
      )}
    </div>
  );
};
