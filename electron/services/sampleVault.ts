import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Generate a valid 2-page PDF 1.4 binary document with selectable Helvetica text
 * so users can immediately test PDF.js rendering, text selection, quoting, and annotations.
 */
function buildSamplePdfBuffer(): Buffer {
  const page1Ops = [
    'BT',
    '/F1 18 Tf 54 750 Td (Chapter 3: Eigenvalues and Diagonalization) Tj',
    '/F1 11 Tf 0 -28 Td (Section 3.1 Characteristic Equation) Tj',
    '0 -22 Td (For an n x n matrix A, a scalar lambda is an eigenvalue if there exists a non-zero) Tj',
    '0 -16 Td (eigenvector x such that A x = lambda x. Equivalently, det(A - lambda I) = 0.) Tj',
    '0 -28 Td (Key Observation:) Tj',
    '0 -18 Td (1. Similar matrices B = P^(-1) A P share the exact same eigenvalues.) Tj',
    '0 -16 Td (2. The trace tr(A) equals the sum of all eigenvalues counted with multiplicity.) Tj',
    '0 -16 Td (3. The determinant det(A) equals the product of all eigenvalues.) Tj',
    '0 -28 Td (Try selecting any sentence on this page and click Quote to Note!) Tj',
    'ET'
  ].join('\n');

  const page2Ops = [
    'BT',
    '/F1 18 Tf 54 750 Td (Section 3.2 Real Symmetric Matrices - Page 2) Tj',
    '/F1 12 Tf 0 -30 Td (Theorem 3.4 (Orthogonality of Eigenvectors)) Tj',
    '/F1 11 Tf 0 -20 Td (Let A be an n x n real symmetric matrix (A^T = A). If lambda_1 != lambda_2) Tj',
    '0 -16 Td (are two distinct eigenvalues with eigenvectors p_1 and p_2, then p_1^T p_2 = 0.) Tj',
    '0 -28 Td (Theorem 3.5 (Spectral Theorem)) Tj',
    '0 -18 Td (Every real symmetric matrix A is orthogonally diagonalizable: there exists an) Tj',
    '0 -16 Td (orthogonal matrix Q (Q^T Q = I) such that Q^T A Q = diag(lambda_1, ..., lambda_n).) Tj',
    '0 -26 Td (Proof Sketch: Use induction on n and invariant orthogonal complements.) Tj',
    'ET'
  ].join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `6 0 obj\n<< /Length ${Buffer.byteLength(page1Ops, 'ascii')} >>\nstream\n${page1Ops}\nendstream\nendobj\n`,
    `7 0 obj\n<< /Length ${Buffer.byteLength(page2Ops, 'ascii')} >>\nstream\n${page2Ops}\nendstream\nendobj\n`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  void escapePdfText;
  return Buffer.from(pdf, 'ascii');
}

const SAMPLE_NOTE_MD = `# 第3章 特征值与实对称矩阵对角化

> 欢迎使用 **learningAssist v0.1**！你可以在上方切换「源码 / 分屏 / 预览」，也可以在底部状态栏点击 \`VIM\` 切换键位模式。

## 1. 核心定义

设 $A$ 为 $n$ 阶方阵，若存在数 $\\lambda$ 与非零向量 $x$，使得：

$$Ax = \\lambda x$$

则称 $\\lambda$ 为 $A$ 的特征值，$x$ 为对应的特征向量。特征多项式为：

$$\\det(A - \\lambda I) = 0$$

## 2. 实对称矩阵谱定理

- 关联课件第 1 页：[第1页：特征方程定义](01_线性代数强化/resources/线性代数第3章.pdf#page=1)
- 关联课件第 2 页：[第2页：正交对角化定理](01_线性代数强化/resources/线性代数第3章.pdf#page=2)
- 延伸阅读：[[快速入门指南]]

\`\`\`mermaid
flowchart LR
  A["实对称矩阵 A (A^T = A)"] --> B["不同特征值特征向量正交"]
  B --> C["构造标准正交基 Q"]
  C --> D["Q^T A Q = diag(λ₁, ..., λₙ)"]
\`\`\`

## 3. 代码验证（Python / NumPy）

\`\`\`python
import numpy as np

A = np.array([[4.0, 2.0], [2.0, 1.0]])
eigvals, Q = np.linalg.eigh(A)
print("Eigenvalues:", eigvals)
print("Q^T A Q:\\n", np.round(Q.T @ A @ Q, 6))
\`\`\`
`;

const GUIDE_MD = `# learningAssist v0.1 快速入门指南

## 已实现的核心能力（Phase 0 + Phase 1）

1. **浮岛卡片工作台（Floating Island）**
   - 顶栏支持一键切换 **6 套精选配色主题**（晴空微蓝 / 羊皮纸护眼 / 豆沙护眼绿 / 深空曜石 / 森林深苔 / 暮光靛蓝）及自定义画布色。
   - 支持 **紧凑 / 舒适 / 宽松** 三档密度调节，以及透明缝隙拖拽调整栏宽与分屏比例。
   - 按 \`Ctrl+K\` 打开全局命令面板，按 \`F11\` 进入沉浸专注模式。

2. **CodeMirror 6 + Vim 键位笔记编辑器**
   - 支持 \`Normal / Insert / Visual / Command-line\` 模式，状态栏实时显示当前 Vim 状态，支持 \`:w\` 保存。
   - 支持 **KaTeX 数学公式**（\`$...$\` 与 \`$$...$$\`）、**Mermaid 流程图**、代码高亮与一键复制。
   - **剪贴板图片粘贴**：截图后在编辑器内按 \`Ctrl+V\`，自动保存至同级 \`assets/\` 并插入相对路径引用。

3. **PDF 深度阅读与跨窗格联动**
   - 点击左侧 \`01_线性代数强化/resources/线性代数第3章.pdf\` 可在左侧浮岛卡片打开 PDF，与右侧笔记同屏联动。
   - 在 PDF 中选中英文段落，即可一键「摘录引用到笔记」或添加「高亮批注」（保存在 \`.learningAssist/annotations/\`）。
   - 点击笔记中的 \`#page=2\` 链接可直接跳转 PDF 对应页！

4. **SQLite FTS5 全文检索与标签系统**
   - 左侧栏支持文件树、文件夹拖拽归档、标签筛选以及中英文全文检索。
   - 参考关联笔记：[[特征值笔记]]
`;

const SAMPLE_TEX = `\\documentclass[11pt]{article}
\\usepackage{amsmath, amssymb, amsthm}
\\newtheorem{theorem}{Theorem}

\\title{Spectral Theorem and Orthogonal Diagonalization}
\\author{learningAssist Sample Note}

\\begin{document}
\\maketitle

\\section{Real Symmetric Matrices}
Let $A \\in \\mathbb{R}^{n \\times n}$ be a real symmetric matrix ($A^T = A$).

\\begin{theorem}[Orthogonality of Eigenvectors]
If $\\lambda_1 \\neq \\lambda_2$ are distinct eigenvalues of $A$ with corresponding eigenvectors $p_1$ and $p_2$, then $p_1^T p_2 = 0$.
\\end{theorem}

\\begin{proof}
Observe that $\\lambda_1 (p_1^T p_2) = (A p_1)^T p_2 = p_1^T A^T p_2 = p_1^T (A p_2) = \\lambda_2 (p_1^T p_2)$.
Since $\\lambda_1 \\neq \\lambda_2$, it follows immediately that $p_1^T p_2 = 0$.
\\end{proof}

\\section{Spectral Decomposition}
There exists an orthogonal matrix $Q$ ($Q^T Q = I$) such that:
\\begin{equation}
  Q^T A Q = \\Lambda = \\operatorname{diag}(\\lambda_1, \\dots, \\lambda_n)
\\end{equation}

\\end{document}
`;

async function buildSamplePptxBuffer(): Promise<Buffer> {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
  <Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
  <Override PartName="/ppt/notesSlides/notesSlide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>
  <Override PartName="/ppt/notesSlides/notesSlide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
  );

  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId1"/>
    <p:sldId id="257" r:id="rId2"/>
  </p:sldIdLst>
  <p:sldSz cx="9144000" cy="6858000"/>
</p:presentation>`
  );

  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
</Relationships>`
  );

  const makeSlideXml = (title: string, bullets: string[]) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="609600" y="457200"/><a:ext cx="7924800" cy="1143000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="3200" b="1"/><a:t>${title}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="609600" y="1800000"/><a:ext cx="7924800" cy="4200000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/>
          ${bullets.map((b) => `<a:p><a:r><a:rPr sz="2000"/><a:t>${b}</a:t></a:r></a:p>`).join('')}
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;

  const makeNotesXml = (note: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
    <p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${note}</a:t></a:r></a:p></p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:notes>`;

  zip.file(
    'ppt/slides/slide1.xml',
    makeSlideXml('第3章 矩阵特征值与特征向量复习', [
      '• 特征方程：det(A - λI) = 0，求解特征值 λ',
      '• 相似矩阵 P^(-1)AP 与原矩阵具有完全相同的特征多项式',
      '• 迹的性质：tr(A) = Σλᵢ；行列式：det(A) = Πλᵢ'
    ])
  );
  zip.file(
    'ppt/slides/slide2.xml',
    makeSlideXml('实对称矩阵与正交对角化考点', [
      '• 实对称矩阵的特征值全部为实数',
      '• 不同特征值对应的特征向量必相互正交',
      '• 正交矩阵 Q 满足 Q^T A Q = diag(λ₁, ..., λₙ)'
    ])
  );
  zip.file('ppt/notesSlides/notesSlide1.xml', makeNotesXml('讲义提示：重点强调相似变换不改变矩阵的特征值与秩。'));
  zip.file('ppt/notesSlides/notesSlide2.xml', makeNotesXml('考点提醒：求正交矩阵 Q 时，重根特征向量必须进行施密特正交化。'));

  zip.file(
    'ppt/slides/_rels/slide1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
</Relationships>`
  );
  zip.file(
    'ppt/slides/_rels/slide2.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide2.xml"/>
</Relationships>`
  );

  return zip.generateAsync({ type: 'nodebuffer' });
}

async function buildSampleDocxBuffer(): Promise<Buffer> {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>线性代数第3章 习题精选题纲（DOCX 示例）</w:t></w:r></w:p>
    <w:p><w:r><w:t>1. 判断矩阵 A 是否可对角化：检查每个特征值的代数重数是否等于几何重数 n - r(A - λI)。</w:t></w:r></w:p>
    <w:p><w:r><w:t>2. 已知实对称矩阵 A 的不同特征向量，利用正交性快速补全未知特征向量分量。</w:t></w:r></w:p>
    <w:p><w:r><w:t>3. 结合正交矩阵 Q 完成二次型标准化，并在学习工作台中对照 PDF 讲义复盘。</w:t></w:r></w:p>
  </w:body>
</w:document>`
  );

  return zip.generateAsync({ type: 'nodebuffer' });
}

export async function createSampleWorkspace(targetRoot: string): Promise<void> {
  const notesDir = path.join(targetRoot, '01_线性代数强化', 'notes');
  const resDir = path.join(targetRoot, '01_线性代数强化', 'resources');
  await fs.mkdir(notesDir, { recursive: true });
  await fs.mkdir(resDir, { recursive: true });

  await fs.writeFile(path.join(notesDir, '特征值笔记.md'), SAMPLE_NOTE_MD, 'utf8');
  await fs.writeFile(path.join(notesDir, '快速入门指南.md'), GUIDE_MD, 'utf8');
  await fs.writeFile(path.join(notesDir, '正交对角化证明.tex'), SAMPLE_TEX, 'utf8');
  await fs.writeFile(path.join(resDir, '线性代数第3章.pdf'), buildSamplePdfBuffer());
  await fs.writeFile(path.join(resDir, '矩阵复习讲义.pptx'), await buildSamplePptxBuffer());
  await fs.writeFile(path.join(resDir, '线性代数习题要点.docx'), await buildSampleDocxBuffer());
}
