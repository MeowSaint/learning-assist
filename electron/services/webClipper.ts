import fs from 'node:fs/promises';
import path from 'node:path';
import type { WebClipResult } from '../../src/types/ipc.js';
import { resolveSafePath, toPosixRel } from './fileService.js';

export const DOM_CLIP_SCRIPT = `(() => {
  const title = (document.title || location.hostname || '网页剪藏').trim();
  const url = location.href;
  const candidate =
    document.querySelector('article') ||
    document.querySelector('main') ||
    document.querySelector('[role="main"]') ||
    document.body;
  const clone = candidate.cloneNode(true);
  clone.querySelectorAll('script, style, noscript, svg, nav, footer, aside, iframe').forEach((el) => el.remove());
  clone.querySelectorAll('a[href]').forEach((a) => {
    try { a.setAttribute('href', new URL(a.getAttribute('href'), url).href); } catch {}
  });
  clone.querySelectorAll('img[src]').forEach((img) => {
    try { img.setAttribute('src', new URL(img.getAttribute('src'), url).href); } catch {}
  });
  return {
    title,
    url,
    html: clone.innerHTML || '',
    plainText: (clone.innerText || '').trim()
  };
})()`;

export const DOM_CONTEXT_SCRIPT = `(() => {
  const title = (document.title || location.hostname || '当前网页').trim();
  const url = location.href;
  const sel = window.getSelection ? String(window.getSelection().toString() || '').trim() : '';
  const target =
    document.querySelector('article') ||
    document.querySelector('main') ||
    document.querySelector('[role="main"]') ||
    document.body;
  const bodyText = (target?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim();
  const text = (sel ? ('[页面选区]\\n' + sel + '\\n\\n[页面正文]\\n') : '') + bodyText;
  return {
    title,
    url,
    text: text.slice(0, 6000)
  };
})()`;

function decodeEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));
}

function resolveMaybeUrl(href: string, baseUrl: string): string {
  const trimmed = href.trim();
  if (!trimmed || /^(javascript:|mailto:|#)/i.test(trimmed)) return trimmed;
  try {
    return new URL(trimmed, baseUrl).href;
  } catch {
    return trimmed;
  }
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ''));
}

function inlineHtmlToMarkdown(html: string, baseUrl: string): string {
  let s = html;
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<img\b([^>]*)>/gi, (_m, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    const altMatch = attrs.match(/\balt\s*=\s*["']([^"']*)["']/i);
    if (!srcMatch) return '';
    const src = resolveMaybeUrl(srcMatch[1], baseUrl);
    const alt = decodeEntities((altMatch?.[1] ?? 'image').trim());
    return `![${alt}](${src})`;
  });
  s = s.replace(
    /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, text: string) => {
      const label = inlineHtmlToMarkdown(text, baseUrl).trim() || href;
      return `[${label}](${resolveMaybeUrl(href, baseUrl)})`;
    }
  );
  s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => {
    const clean = inlineHtmlToMarkdown(inner, baseUrl).trim();
    return clean ? `**${clean}**` : '';
  });
  s = s.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => {
    const clean = inlineHtmlToMarkdown(inner, baseUrl).trim();
    return clean ? `*${clean}*` : '';
  });
  s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
    return `\`${stripTags(inner).trim()}\``;
  });
  s = s.replace(/<[^>]+>/g, '');
  return decodeEntities(s).replace(/[ \t]+/g, ' ');
}

export function htmlToClippedMarkdown(
  html: string,
  meta: { title: string; url: string; clippedAt?: string }
): string {
  let source = html;

  // Prefer <article> or <main> if present in raw HTML
  const articleMatch = source.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = !articleMatch ? source.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) : null;
  if (articleMatch) {
    source = articleMatch[1];
  } else if (mainMatch) {
    source = mainMatch[1];
  }

  // Strip non-content tags
  source = source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|nav|footer|aside|header)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  // Preserve <pre><code> blocks with placeholders
  const codeBlocks: string[] = [];
  source = source.replace(
    /<pre\b[^>]*>\s*(?:<code\b([^>]*)>)?([\s\S]*?)(?:<\/code>)?\s*<\/pre>/gi,
    (_m, attrs = '', inner: string) => {
      const langMatch = String(attrs).match(/language-([a-zA-Z0-9_-]+)/i);
      const lang = langMatch?.[1] ?? '';
      const code = decodeEntities(inner.replace(/<[^>]+>/g, '')).trimEnd();
      const idx = codeBlocks.length;
      codeBlocks.push(`\n\`\`\`${lang}\n${code}\n\`\`\`\n`);
      return `\n@@CODEBLOCK_${idx}@@\n`;
    }
  );

  // Headings h1-h6
  source = source.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl, inner) => {
    const text = inlineHtmlToMarkdown(inner, meta.url).trim();
    return text ? `\n${'#'.repeat(Number(lvl))} ${text}\n\n` : '\n';
  });

  // Blockquotes
  source = source.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner) => {
    const text = inlineHtmlToMarkdown(inner, meta.url).trim();
    if (!text) return '\n';
    const quoted = text
      .split(/\r?\n/)
      .map((line) => `> ${line.trim()}`)
      .join('\n');
    return `\n${quoted}\n\n`;
  });

  // Lists (ol/ul)
  source = source.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_m, inner: string) => {
    let n = 0;
    const items = inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_lm, li: string) => {
      n += 1;
      const text = inlineHtmlToMarkdown(li, meta.url).trim();
      return text ? `${n}. ${text}\n` : '';
    });
    return `\n${stripTags(items)}\n`;
  });

  source = source.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => {
    const text = inlineHtmlToMarkdown(inner, meta.url).trim();
    return text ? `- ${text}\n` : '';
  });

  // Horizontal rules & paragraphs/divs
  source = source.replace(/<hr\s*\/?>/gi, '\n---\n\n');
  source = source.replace(/<(p|div|section|tr)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => {
    const text = inlineHtmlToMarkdown(inner, meta.url).trim();
    return text ? `${text}\n\n` : '';
  });

  // Remaining inline fragments
  let body = inlineHtmlToMarkdown(source, meta.url);
  for (let i = 0; i < codeBlocks.length; i++) {
    body = body.replace(`@@CODEBLOCK_${i}@@`, codeBlocks[i]);
  }
  body = body
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const clippedAt = meta.clippedAt ?? new Date().toISOString();
  const safeTitle = meta.title.replace(/"/g, '\\"') || '网页剪藏';

  return [
    '---',
    `title: "${safeTitle}"`,
    `source_url: ${meta.url}`,
    `clipped_at: ${clippedAt}`,
    'tags: [web-clip]',
    '---',
    '',
    `# ${meta.title || '网页剪藏'}`,
    '',
    `> 来源：[${meta.url}](${meta.url}) · 剪藏于 ${clippedAt.slice(0, 16).replace('T', ' ')}`,
    '',
    body,
    ''
  ].join('\n');
}

function sanitizeClipFilename(title: string): string {
  const cleaned = title
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  return cleaned || `clip-${Date.now()}`;
}

export async function saveClippedMarkdown(
  workspaceRoot: string,
  clipsDirRel: string,
  title: string,
  url: string,
  markdown: string
): Promise<WebClipResult> {
  const cleanDir = (clipsDirRel || 'clips').replace(/^[/\\]+|[/\\]+$/g, '') || 'clips';
  const targetDirAbs = resolveSafePath(workspaceRoot, cleanDir);
  await fs.mkdir(targetDirAbs, { recursive: true });

  const baseName = sanitizeClipFilename(title);
  let candidateRel = toPosixRel(path.join(cleanDir, `${baseName}.md`));
  let candidateAbs = resolveSafePath(workspaceRoot, candidateRel);

  try {
    await fs.access(candidateAbs);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    candidateRel = toPosixRel(path.join(cleanDir, `${baseName}_${stamp}.md`));
    candidateAbs = resolveSafePath(workspaceRoot, candidateRel);
  } catch {
    // file does not exist yet
  }

  await fs.writeFile(candidateAbs, markdown, 'utf8');
  return {
    relPath: candidateRel,
    title,
    url,
    charCount: markdown.length
  };
}
