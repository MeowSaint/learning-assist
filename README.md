# learningAssist

> **本地优先（Local-First）一站式学习与科研工作台** —— 面向深度学习者、高校学生与技术从业者，将多格式课件阅读、Markdown / LaTeX 笔记写作、知识双链、学习项目规划与 AI 辅助整合于同一浮岛工作台。

- 详细产品与架构设计：[plan/plan.md](./plan/plan.md)
- 浮岛式界面交互原型：[plan/ui-demo.html](./plan/ui-demo.html)

---

## 核心特性（当前已实现：Phase 0 + Phase 1 + Phase 2 + Phase 3 + Phase 4）

### 1. 浮岛卡片式工作台（Floating Island Workbench）
- **独立圆角模块 + 留白呼吸感**：顶栏、活动栏、左侧边栏、主分屏卡片、右侧面板与底部状态栏边界互不相连，支持**透明缝隙拖拽手柄**调节栏宽与左右分屏比例。
- **6 套护眼与暗色主题（默认「暮光靛蓝」）**：支持晴空微蓝、羊皮纸护眼、豆沙护眼绿、深空曜石、森林深苔、暮光靛蓝及自定义画布取色器。
- **三档间距密度与专注模式**：支持紧凑 / 舒适 / 宽松密度切换，按 `F11` 一键进入沉浸专注模式。
- **统一软件设置中心（`Ctrl+,`）**：集中管理外观、字号、Vim 开关、自动保存延迟、图片归档目录、PDF 默认缩放与高亮色、番茄钟时长以及本地工具链路径。
- **工作区切换与一键示例库**：支持随时返回初始欢迎页、快速切换最近工作区，或一键生成包含 PDF / Markdown / LaTeX / DOCX / PPTX 的示例学习库。

### 2. Markdown + Vim 键位笔记与知识网络
- **CodeMirror 6 内置 Vim 模式**：完整支持 `Normal` / `Insert` / `Visual` / `Command-line` 与 `:w` 保存，可在底部状态栏一键切换 `Vim` / `标准键位`。
- **丰富排版与科学渲染**：支持 **KaTeX** 行内（`$...$`）与块级（`$$...$$`）公式、**Mermaid** 流程图/时序图、代码块语法高亮与一键复制。
- **剪贴板图片自动归档**：在编辑器内 `Ctrl+V` 粘贴截图时自动保存到同级 `assets/`（可在设置中自定义目录名）并生成相对路径引用。
- **双向链接与自动断链修复**：支持 `[[笔记名称]]`、`[锚点](file.pdf#page=12)` 与右侧反向链接面板；**在文件树重命名或拖拽移动文件/文件夹时，自动扫描并修复工作区内所有 Markdown 的相对路径与双链**。

### 3. LaTeX 科研写作与 SyncTeX 双向定位
- **专业编辑体验**：基于 `@codemirror/legacy-modes` (`stex`) 语法高亮、常用环境与公式补全（`\section`, `\begin{equation}`, `\begin{theorem}`, `\frac` 等）及 Vim 键位支持。
- **双模预览管线**：
  - **完整本地编译**：自动探测本机 `XeLaTeX` / `Latexmk` / `Tectonic` / `pdfLaTeX`，编译产物隔离缓存在 `.learningAssist/cache/latex/`，不污染源码目录，并支持点击编译错误行直接跳转源码。
  - **SyncTeX 正反向定位**：点击「正向定位」跳转到 PDF 对应页；**双击编译后的 PDF 任意位置反向定位回 `.tex` 源码对应行**。
  - **纯前端公式草稿兜底**：未安装 TeX 环境时也可即时渲染章节结构、定理/证明环境与 KaTeX 公式。

### 4. 多格式课件阅读器（PDF / DOCX / PPTX）
- **PDF.js 深度阅读器**：HiDPI 渲染、目录书签、缩放、页内全文检索、划词一键「**摘录引用到笔记**（附带 `#page=N` 可点击跳转锚点）」以及非破坏式高亮批注（独立存储在 `.learningAssist/annotations/` 侧车 JSON）。
- **DOCX & PPTX 预览与索引**：
  - **DOCX**：`mammoth` 纯前端秒开排版渲染，支持一键切换本机 LibreOffice 高保真 PDF 视图。
  - **PPTX / PPT**：优先调用本机可选 **LibreOffice** 静默转换为高保真缓存 PDF（按文件哈希防重复转换）；未安装时自动使用 OOXML 纯前端解析每页标题、正文要点、内嵌图片与**演讲者备注**，并支持一键摘录到笔记。
  - **统一全文检索**：基于 Electron 内置 `node:sqlite` + **FTS5 (`trigram`)** 对 Markdown、LaTeX、DOCX 与 PPTX 内部正文进行中英文毫秒级全文搜索。

### 5. 学习项目三级规划、看板甘特图与进度诊断引擎（Phase 3）
- **三级规划结构与多维联动**：基于 SQLite (`projects` -> `milestones` -> `tasks` -> `study_sessions`) 管理学习目标；任务可直接绑定本地 PDF 页码（`#page=N`）、DOCX/PPTX 课件与 Markdown/LaTeX 笔记，支持**按章节/页码区间批量生成学习任务**并一键分屏进入学习工作区。
- **四视图规划工作台**：
  - **大纲树**：按阶段里程碑组织任务，支持进度滑块微调、状态勾选与聚焦计时联动；
  - **四列看板**：`待学习` -> `进行中` -> `复习巩固` -> `已掌握` 原生拖拽流转；
  - **甘特时间轴**：标注阶段里程碑菱形节点与今日竖线（Today Line），直观识别逾期任务；
  - **进度与诊断仪表盘**：纯 SVG **燃尽图 / 燃起图**切换，实时对比计划进度 $P_{\text{plan}}$ 与实际进度 $P_{\text{actual}}$，计算偏差 $\Delta P$、估时准确度系数、预计完成日期（ETA）与四级健康状态（超前 / 正常 / 滞后 / 风险预警）。
- **一键智能重排与专注计时回写**：提供「逾期任务顺延重排」与「按当前真实速度重算排期」；底部状态栏集成**番茄钟 / 正计时秒表**，点击「记录」可将本次专注时长原子写入 `study_sessions` 并自动累加至当前聚焦任务的 `actualHours`。

### 6. AI 双通道助教与内置学习浏览器（Phase 4）
- **双通道统一 AI 网关（`LLMProvider`）**：
  - **DeepSeek 官方直连**：支持 `deepseek-chat` 与 `deepseek-reasoner`（流式展示并折叠 `reasoning_content` 深度思考过程、上下文缓存命中与 Token/费用统计）；
  - **Magpie 本地统一网关（`yetone/magpie`，默认 `127.0.0.1:3425/v1`）**：支持服务健康检测与 `/v1/models` 动态模型及路由组拉取。
- **操作系统级凭据安全存储**：通过 Electron `safeStorage`（Windows DPAPI）加密保存 API Key（测试/回退环境使用 AES-256-GCM），绝不以明文形式写入工作区目录或 Git 仓库。
- **跨窗格「上下文胶囊」与场景模板**：右侧 AI 栏自动汇聚当前激活笔记、PDF 批注/划词、内置浏览器网页正文与项目进度诊断报告为可勾选胶囊，提供**概念精讲 / 提炼笔记 / Feynman 自测 / 规划诊断**模板及回答一键插入笔记。
- **内置多标签学习浏览器（`WebContentsView`）与 Web Clipper**：
  - 开启严格沙箱隔离（`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`）与独立登录会话，支持多标签、SQLite 书签栏、页内查找、缩放与开发者工具；
  - **项目定向下载**：自动拦截下载事件并保存至工作区 `resources/`（可切换任意子目录）并自动触发全文索引；
  - **一键网页剪藏（Web Clipper）**：净化导航/广告 DOM 并转换为带 YAML Frontmatter 的干净 Markdown 归档到 `clips/`；网页右键划词支持直接「发送到 AI 助手」或「摘录引用到当前笔记」。

---

## 技术栈

- **桌面容器**：Electron 35（无边框窗口、`contextIsolation`、`sandbox`、`la-asset://` 安全本协议）
- **前端界面**：React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Zustand
- **编辑器内核**：CodeMirror 6 + `@replit/codemirror-vim` + `@codemirror/legacy-modes`
- **文档与公式**：`pdfjs-dist` (legacy build for Chromium 134) · `markdown-it` · `katex` · `mermaid` · `highlight.js` · `mammoth` · `jszip`
- **数据与监听**：Electron 内置 `node:sqlite`（FTS5 `trigram`）+ `chokidar`

---

## 快速开始

### 环境要求
- Node.js >= 22（推荐 LTS v24）
- Windows 10 / 11（一期首发目标平台；无需 Visual Studio C++ Build Tools，直接使用 Electron 35 内置 `node:sqlite`）
- **可选本地工具链**：
  - LaTeX 编译预览：TeX Live / MiKTeX / Tectonic（提供 `xelatex`、`latexmk`、`tectonic`、`synctex`）
  - Office 高保真 PDF 渲染：LibreOffice（提供 `soffice.exe`）

### 安装与启动

```bash
# 1. 克隆仓库并安装依赖
git clone https://github.com/MeowSaint/learning-assist.git
cd learning-assist
npm install

# 2. 启动开发模式（Vite + Electron 热重载）
npm run dev
```

### 构建与验证

```bash
# 类型检查（前端 + Electron 主进程）
npm run typecheck

# 生产构建（dist/ 与 dist-electron/）
npm run build

# Electron 运行时端到端冒烟测试
# （覆盖 SQLite FTS5、标签、双链自动修复、LaTeX/SyncTeX、DOCX/PPTX 解析、PDF.js 解析与设置持久化）
npm run test:smoke
```

---

## 常用快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `Ctrl + K` / `Ctrl + P` | 打开全局命令面板（跳转文件 / 切换主题 / 密度 / 布局） |
| `Ctrl + ,` | 打开 / 关闭软件设置中心 |
| `Ctrl + S` / Vim `:w` | 保存当前 Markdown 或 LaTeX 文档 |
| `Ctrl + B` | 在 `.tex` 编辑器中一键触发 LaTeX 编译 PDF |
| `Ctrl + V` | 在 Markdown 编辑器中粘贴剪贴板图片并归档 |
| `F11` / `Esc` | 进入 / 退出沉浸专注模式 |
| 双击编译后的 PDF | 触发 SyncTeX 反向定位跳转 `.tex` 源码行 |

---

## 开发路线图（Roadmap）

- [x] **Phase 0**：Electron 工程脚手架、浮岛工作台框架、6 套主题与布局持久化
- [x] **Phase 1**：Markdown + Vim + KaTeX/Mermaid、PDF.js 划词锚点与批注、标签与 SQLite FTS5 检索
- [x] **Phase 2**：LaTeX 编译与 SyncTeX 双向定位、DOCX/PPTX 双模预览与索引、移动文件自动修复双链
- [x] **Phase 3**：学习项目三级规划（项目 / 阶段 / 任务）、看板/甘特图、计划 vs 实际进度偏差引擎与燃尽图
- [x] **Phase 4**：AI 双通道接入（DeepSeek 官方 API + Magpie 本地网关）与内置学习浏览器（`WebContentsView` + Web Clipper）
- [ ] **Phase 5**：后台索引优化与 Windows 安装包（NSIS / MSIX）发布
- [ ] **V2.0+**：Linux / macOS 跨平台适配及内嵌伪终端（`node-pty` + `xterm.js` 原生 Vim/Neovim 联动）

---

## 仓库结构

```text
learningAssist/
├── electron/
│   ├── main.ts                      # 主进程、窗口管理、安全协议与 IPC 注册
│   ├── preload.ts                   # contextBridge 安全桥接
│   └── services/
│       ├── dbService.ts             # node:sqlite + FTS5 trigram 索引与反链查询
│       ├── fileService.ts           # 沙箱路径校验、文件 CRUD、chokidar 监听与侧车批注
│       ├── linkService.ts           # 移动/重命名文件时的 Markdown 双链自动修复
│       ├── sampleVault.ts           # 一键生成示例学习工作区（MD/TEX/PDF/DOCX/PPTX）
│       ├── secretService.ts         # safeStorage / AES-256-GCM 加密凭据存储
│       ├── settingsService.ts       # 全局软件默认设置持久化（含 AI 与浏览器配置）
│       ├── toolchainService.ts      # TeX/SyncTeX/LibreOffice 探测、编译、缓存转换与 OOXML 解析
│       ├── browserService.ts        # Electron WebContentsView 多标签浏览器、定向下载与右键菜单
│       ├── webClipper.ts            # 网页 DOM 正文抽取、HTML->Markdown 转换与剪藏归档
│       └── ai/                      # LLMProvider 统一抽象、DeepSeek 与 Magpie 适配器
│           ├── provider.ts
│           ├── deepseekProvider.ts
│           ├── magpieProvider.ts
│           └── aiService.ts
├── src/
│   ├── components/
│   │   ├── ai/                      # AI 助手侧栏（上下文胶囊、思考过程折叠、流式输出）
│   │   ├── browser/                 # 内置浏览器工具条、书签、页内查找与下载管理面板
│   │   ├── editor/                  # Markdown & LaTeX CodeMirror 6 + Vim 编辑器与预览
│   │   ├── planner/                 # 学习规划工作台（大纲树、看板、甘特图与诊断仪表盘）
│   │   ├── viewer/                  # PDF.js 阅读器与 DOCX/PPTX Office 阅读器
│   │   └── layout/                  # 浮岛工作台、设置中心、命令面板、侧栏与状态栏
│   ├── stores/                      # Zustand 全局状态管理
│   ├── styles/                      # 6 套配色主题与浮岛 CSS 样式
│   ├── types/                       # 前后端共享 IPC 类型定义
│   └── utils/                       # Markdown/LaTeX 渲染器与学习进度偏差诊断引擎
├── scripts/                         # Electron 构建、开发启动与运行时冒烟测试脚本
└── plan/                            # 规划文档与交互原型
```
