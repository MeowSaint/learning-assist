import katex from 'katex';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineLatex(text: string): string {
  // Extract inline math $...$ and \(...\) first
  const parts: string[] = [];
  let cursor = 0;
  const mathRe = /(?<!\\)\$(?!\$)([\s\S]+?)(?<!\\)\$|\\\(([\s\S]+?)\\\)/g;
  let m: RegExpExecArray | null;

  while ((m = mathRe.exec(text)) !== null) {
    if (m.index > cursor) {
      parts.push(formatInlineText(text.slice(cursor, m.index)));
    }
    const expr = (m[1] ?? m[2] ?? '').trim();
    try {
      parts.push(katex.renderToString(expr, { displayMode: false, throwOnError: false }));
    } catch {
      parts.push(`<code>${escapeHtml(expr)}</code>`);
    }
    cursor = m.index + m[0].length;
  }
  if (cursor < text.length) {
    parts.push(formatInlineText(text.slice(cursor)));
  }
  return parts.join('');
}

function formatInlineText(raw: string): string {
  let out = escapeHtml(raw);
  out = out.replace(/\\textbf\{([^{}]*)\}/g, '<strong>$1</strong>');
  out = out.replace(/\\emph\{([^{}]*)\}/g, '<em>$1</em>');
  out = out.replace(/\\textit\{([^{}]*)\}/g, '<em>$1</em>');
  out = out.replace(/\\texttt\{([^{}]*)\}/g, '<code>$1</code>');
  out = out.replace(/\\underline\{([^{}]*)\}/g, '<u>$1</u>');
  out = out.replace(/``/g, '“').replace(/''/g, '”');
  return out;
}

function renderDisplayMath(expr: string): string {
  try {
    return `<div class="katex-block-wrap">${katex.renderToString(expr.trim(), {
      displayMode: true,
      throwOnError: false
    })}</div>`;
  } catch {
    return `<pre class="md-code-block"><code>${escapeHtml(expr)}</code></pre>`;
  }
}

/**
 * Lightweight client-side LaTeX draft previewer (used when local TeX is not installed
 * or as an instant zero-latency preview mode).
 */
export function renderLatexDraftHtml(source: string): string {
  const titleMatch = source.match(/\\title\{([^{}]*)\}/);
  const authorMatch = source.match(/\\author\{([^{}]*)\}/);

  let body = source;
  const docStart = source.indexOf('\\begin{document}');
  if (docStart >= 0) {
    body = source.slice(docStart + '\\begin{document}'.length);
  }
  const docEnd = body.indexOf('\\end{document}');
  if (docEnd >= 0) {
    body = body.slice(0, docEnd);
  }

  // Strip comments
  body = body.replace(/(?<!\\)%.*$/gm, '');

  // Replace display math blocks before splitting paragraphs
  const mathTokens: string[] = [];
  const holdMath = (expr: string) => {
    const idx = mathTokens.length;
    mathTokens.push(renderDisplayMath(expr));
    return `\n\n@@LATEX_BLOCK_${idx}@@\n\n`;
  };

  body = body.replace(/\$\$([\s\S]*?)\$\$/g, (_m, g1: string) => holdMath(g1));
  body = body.replace(/\\\[([\s\S]*?)\\\]/g, (_m, g1: string) => holdMath(g1));
  body = body.replace(
    /\\begin\{(equation\*?|align\*?|gather\*?|multline\*?)\}([\s\S]*?)\\end\{\1\}/g,
    (_m, env: string, inner: string) => {
      const wrapped = env.startsWith('align') ? `\\begin{aligned}${inner}\\end{aligned}` : inner;
      return holdMath(wrapped);
    }
  );

  // Convert environments like theorem/lemma/definition/proof
  body = body.replace(
    /\\begin\{(theorem|lemma|definition|corollary|proposition|remark|proof)\}(?:\[([^\]]*)\])?([\s\S]*?)\\end\{\1\}/g,
    (_m, env: string, optTitle: string | undefined, inner: string) => {
      const labelMap: Record<string, string> = {
        theorem: '定理',
        lemma: '引理',
        definition: '定义',
        corollary: '推论',
        proposition: '命题',
        remark: '注记',
        proof: '证明'
      };
      const heading = `${labelMap[env] ?? env}${optTitle ? `（${escapeHtml(optTitle)}）` : ''}`;
      return `\n\n<blockquote><strong>${heading}.</strong> ${renderInlineLatex(inner.trim())}</blockquote>\n\n`;
    }
  );

  // Convert itemize / enumerate
  body = body.replace(
    /\\begin\{(itemize|enumerate)\}([\s\S]*?)\\end\{\1\}/g,
    (_m, env: string, inner: string) => {
      const tag = env === 'enumerate' ? 'ol' : 'ul';
      const items = inner
        .split(/\\item\b/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => `<li>${renderInlineLatex(s)}</li>`)
        .join('');
      return `\n\n<${tag}>${items}</${tag}>\n\n`;
    }
  );

  const chunks: string[] = [];
  if (titleMatch) {
    chunks.push(`<h1>${renderInlineLatex(titleMatch[1])}</h1>`);
  }
  if (authorMatch) {
    chunks.push(
      `<p style="color:var(--text-muted);font-size:12.5px;margin-top:-4px;">${renderInlineLatex(authorMatch[1])}</p>`
    );
  }

  const blocks = body
    .replace(/\\maketitle\b/g, '')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  for (const blk of blocks) {
    const tokenMatch = blk.match(/^@@LATEX_BLOCK_(\d+)@@$/);
    if (tokenMatch) {
      chunks.push(mathTokens[Number(tokenMatch[1])]);
      continue;
    }
    if (blk.startsWith('<blockquote>') || blk.startsWith('<ul>') || blk.startsWith('<ol>')) {
      chunks.push(blk.replace(/@@LATEX_BLOCK_(\d+)@@/g, (_m, i) => mathTokens[Number(i)]));
      continue;
    }
    const sec = blk.match(/^\\(section|subsection|subsubsection)\*?\{([^{}]*)\}$/);
    if (sec) {
      const tag = sec[1] === 'section' ? 'h2' : sec[1] === 'subsection' ? 'h3' : 'h4';
      chunks.push(`<${tag}>${renderInlineLatex(sec[2])}</${tag}>`);
      continue;
    }
    const expanded = blk.replace(/@@LATEX_BLOCK_(\d+)@@/g, (_m, i) => mathTokens[Number(i)]);
    chunks.push(`<p>${renderInlineLatex(expanded)}</p>`);
  }

  return chunks.join('\n');
}
