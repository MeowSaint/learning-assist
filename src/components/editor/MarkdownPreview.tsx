import React, { useEffect, useMemo, useRef } from 'react';
import mermaid from 'mermaid';
import { THEMES } from '../../styles/themes';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { FileNode } from '../../types/ipc';
import { createMarkdownRenderer, resolveNoteRelativePath } from '../../utils/markdown';

interface MarkdownPreviewProps {
  relPath: string;
  content: string;
}

function findFileByTarget(nodes: FileNode[], target: string): string | null {
  const clean = target.split('#')[0].trim();
  const base = clean.split('/').pop() ?? clean;
  const stem = base.replace(/\.[^.]+$/, '');
  const all: FileNode[] = [];
  const walk = (arr: FileNode[]) => {
    for (const n of arr) {
      if (n.kind === 'file') all.push(n);
      if (n.children) walk(n.children);
    }
  };
  walk(nodes);

  const exact = all.find((f) => f.relPath === clean);
  if (exact) return exact.relPath;
  const byBase = all.find((f) => f.name === base);
  if (byBase) return byBase.relPath;
  const byStem = all.find((f) => f.name.replace(/\.[^.]+$/, '') === stem);
  return byStem ? byStem.relPath : null;
}

let mermaidSeq = 1;

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({ relPath, content }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { themeId, tree, openFile, showToast } = useWorkspaceStore();
  const isDark = THEMES[themeId]?.isDark ?? false;

  const html = useMemo(() => {
    const md = createMarkdownRenderer(relPath);
    return md.render(content);
  }, [relPath, content]);

  // Render Mermaid diagrams after HTML commit
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    mermaid.initialize({
      startOnLoad: false,
      theme: isDark ? 'dark' : 'default',
      securityLevel: 'strict'
    });

    const nodes = Array.from(root.querySelectorAll<HTMLElement>('.mermaid-wrap[data-mermaid]'));
    if (nodes.length === 0) return;

    let cancelled = false;
    void (async () => {
      for (const node of nodes) {
        const code = node.dataset.mermaid ?? '';
        if (!code) continue;
        try {
          const id = `la-mermaid-${++mermaidSeq}`;
          const { svg } = await mermaid.render(id, code);
          if (!cancelled) {
            node.innerHTML = svg;
          }
        } catch (err) {
          if (!cancelled) {
            node.innerHTML = `<pre style="color:var(--red);font-size:12px;">Mermaid 渲染失败：${
              err instanceof Error ? err.message : String(err)
            }</pre>`;
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [html, isDark]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    const copyBtn = target.closest<HTMLButtonElement>('[data-copy-code]');
    if (copyBtn) {
      const code = copyBtn.dataset.copyCode ?? '';
      void navigator.clipboard.writeText(code).then(() => {
        copyBtn.textContent = '已复制';
        setTimeout(() => {
          copyBtn.textContent = '复制';
        }, 1200);
      });
      return;
    }

    const linkEl = target.closest<HTMLElement>('[data-internal-link]');
    if (linkEl) {
      e.preventDefault();
      const raw = linkEl.dataset.internalLink ?? '';
      const [filePart, hashPart] = raw.split('#');
      const pageMatch = hashPart?.match(/page=(\d+)/i);
      const page = pageMatch ? Number(pageMatch[1]) : undefined;

      const resolvedRel = resolveNoteRelativePath(relPath, filePart);
      const matched = findFileByTarget(tree, resolvedRel) ?? findFileByTarget(tree, filePart);
      if (matched) {
        openFile(matched, { page });
      } else {
        showToast(`未找到关联文件：${filePart}`);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      onClick={handleClick}
      className="md-preview w-full h-full overflow-y-auto px-6 py-4"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
