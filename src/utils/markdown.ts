import MarkdownIt from 'markdown-it';
import type StateInline from 'markdown-it/lib/rules_inline/state_inline.mjs';
import type StateBlock from 'markdown-it/lib/rules_block/state_block.mjs';
import katex from 'katex';
import hljs from 'highlight.js';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isValidDelim(state: StateInline, pos: number) {
  const max = state.posMax;
  const prevChar = pos > 0 ? state.src.charCodeAt(pos - 1) : -1;
  const nextChar = pos + 1 <= max ? state.src.charCodeAt(pos + 1) : -1;

  let canOpen = true;
  let canClose = true;

  if (prevChar === 0x20 || prevChar === 0x09 || (nextChar >= 0x30 && nextChar <= 0x39)) {
    canClose = false;
  }
  if (nextChar === 0x20 || nextChar === 0x09) {
    canOpen = false;
  }
  return { canOpen, canClose };
}

function mathInlineRule(state: StateInline, silent: boolean): boolean {
  if (state.src[state.pos] !== '$') return false;
  if (state.src[state.pos + 1] === '$') return false;

  const res = isValidDelim(state, state.pos);
  if (!res.canOpen) {
    if (!silent) state.pending += '$';
    state.pos += 1;
    return true;
  }

  const start = state.pos + 1;
  let match = start;
  while ((match = state.src.indexOf('$', match)) !== -1) {
    let pos = match - 1;
    let esc = 0;
    while (state.src[pos] === '\\') {
      esc++;
      pos--;
    }
    if (esc % 2 === 0) break;
    match += 1;
  }

  if (match === -1) {
    if (!silent) state.pending += '$';
    state.pos = start;
    return true;
  }

  if (match - start === 0) {
    if (!silent) state.pending += '$$';
    state.pos = start + 1;
    return true;
  }

  const closeDelim = isValidDelim(state, match);
  if (!closeDelim.canClose) {
    if (!silent) state.pending += '$';
    state.pos = start;
    return true;
  }

  if (!silent) {
    const token = state.push('math_inline', 'math', 0);
    token.markup = '$';
    token.content = state.src.slice(start, match);
  }
  state.pos = match + 1;
  return true;
}

function mathBlockRule(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean
): boolean {
  let pos = state.bMarks[startLine] + state.tShift[startLine];
  let max = state.eMarks[startLine];

  if (pos + 2 > max) return false;
  if (state.src.slice(pos, pos + 2) !== '$$') return false;

  pos += 2;
  let firstLine = state.src.slice(pos, max);
  if (silent) return true;

  let nextLine = startLine;
  let found = false;
  let lastLine = '';

  if (firstLine.trim().endsWith('$$')) {
    firstLine = firstLine.trim().slice(0, -2);
    found = true;
  }

  while (!found) {
    nextLine++;
    if (nextLine >= endLine) break;
    pos = state.bMarks[nextLine] + state.tShift[nextLine];
    max = state.eMarks[nextLine];
    if (pos < max && state.tShift[nextLine] < state.blkIndent) break;
    const lineText = state.src.slice(pos, max);
    if (lineText.trim().endsWith('$$')) {
      const lastPos = state.src.slice(0, max).lastIndexOf('$$');
      lastLine = state.src.slice(pos, lastPos);
      found = true;
    }
  }

  state.line = nextLine + 1;
  const token = state.push('math_block', 'math', 0);
  token.block = true;
  token.content =
    (firstLine && firstLine.trim() ? `${firstLine}\n` : '') +
    state.getLines(startLine + 1, nextLine, state.tShift[startLine], true) +
    (lastLine && lastLine.trim() ? lastLine : '');
  token.map = [startLine, state.line];
  token.markup = '$$';
  return true;
}

function wikilinkRule(state: StateInline, silent: boolean): boolean {
  if (state.src.slice(state.pos, state.pos + 2) !== '[[') return false;
  const end = state.src.indexOf(']]', state.pos + 2);
  if (end === -1) return false;
  const inner = state.src.slice(state.pos + 2, end).trim();
  if (!inner || inner.includes('\n')) return false;

  if (!silent) {
    const [target, alias] = inner.split('|');
    const token = state.push('wikilink', 'a', 0);
    token.meta = { target: target.trim(), label: (alias ?? target).trim() };
  }
  state.pos = end + 2;
  return true;
}

export function resolveNoteRelativePath(noteRelPath: string, targetPath: string): string {
  if (!targetPath) return '';
  const clean = targetPath.trim();
  if (clean.startsWith('/')) return clean.slice(1);
  if (!clean.startsWith('./') && !clean.startsWith('../')) {
    // Allow direct workspace-relative path if it contains '/' and exists, otherwise resolve relative to note dir
    const noteDir = noteRelPath.includes('/') ? noteRelPath.slice(0, noteRelPath.lastIndexOf('/')) : '';
    if (!clean.startsWith('assets/') && clean.includes('/')) {
      return clean;
    }
    return noteDir ? `${noteDir}/${clean}` : clean;
  }
  const baseParts = noteRelPath.split('/').slice(0, -1);
  for (const seg of clean.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') baseParts.pop();
    else baseParts.push(seg);
  }
  return baseParts.join('/');
}

export function createMarkdownRenderer(noteRelPath: string): MarkdownIt {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: false,
    breaks: false
  });

  md.inline.ruler.after('escape', 'math_inline', mathInlineRule);
  md.inline.ruler.after('math_inline', 'wikilink', wikilinkRule);
  md.block.ruler.after('blockquote', 'math_block', mathBlockRule, {
    alt: ['paragraph', 'reference', 'blockquote', 'list']
  });

  md.renderer.rules.math_inline = (tokens, idx) => {
    try {
      return katex.renderToString(tokens[idx].content, {
        displayMode: false,
        throwOnError: false
      });
    } catch {
      return `<code>${escapeHtml(tokens[idx].content)}</code>`;
    }
  };

  md.renderer.rules.math_block = (tokens, idx) => {
    try {
      const html = katex.renderToString(tokens[idx].content, {
        displayMode: true,
        throwOnError: false
      });
      return `<div class="katex-block-wrap">${html}</div>`;
    } catch {
      return `<pre><code>${escapeHtml(tokens[idx].content)}</code></pre>`;
    }
  };

  md.renderer.rules.wikilink = (tokens, idx) => {
    const meta = tokens[idx].meta as { target: string; label: string };
    return `<a class="md-wikilink" href="#" data-internal-link="${escapeHtml(meta.target)}">[[${escapeHtml(meta.label)}]]</a>`;
  };

  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx];
    const lang = token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    const rawCode = token.content;

    if (lang === 'mermaid') {
      return `<div class="mermaid-wrap" data-mermaid="${escapeHtml(rawCode)}"><div class="text-[12px]" style="color:var(--text-soft)">正在渲染 Mermaid 图表...</div></div>`;
    }

    let highlighted = escapeHtml(rawCode);
    if (lang && hljs.getLanguage(lang)) {
      try {
        highlighted = hljs.highlight(rawCode, { language: lang }).value;
      } catch {
        highlighted = escapeHtml(rawCode);
      }
    } else {
      try {
        highlighted = hljs.highlightAuto(rawCode).value;
      } catch {
        highlighted = escapeHtml(rawCode);
      }
    }

    return `<pre class="md-code-block"><button type="button" class="md-copy-btn" data-copy-code="${escapeHtml(rawCode)}">复制</button><code class="hljs">${highlighted}</code></pre>`;
  };

  const defaultImageRender =
    md.renderer.rules.image ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const src = tokens[idx].attrGet('src');
    if (src && !/^(https?:|data:|la-asset:)/i.test(src)) {
      const resolved = resolveNoteRelativePath(noteRelPath, decodeURIComponent(src));
      tokens[idx].attrSet('src', `la-asset://workspace/${encodeURIComponent(resolved)}`);
    }
    return defaultImageRender(tokens, idx, options, env, self);
  };

  const defaultLinkOpen =
    md.renderer.rules.link_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const href = tokens[idx].attrGet('href');
    if (href && !/^(https?:|mailto:|#)/i.test(href)) {
      tokens[idx].attrSet('data-internal-link', href);
    } else if (href && /^https?:/i.test(href)) {
      tokens[idx].attrSet('target', '_blank');
      tokens[idx].attrSet('rel', 'noreferrer');
    }
    return defaultLinkOpen(tokens, idx, options, env, self);
  };

  return md;
}
