import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  FilePlus2,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  X
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  PLANNER_TAB_ID,
  useWorkspaceStore,
  type AiChatMessage
} from '../../stores/useWorkspaceStore';
import type { AiProviderId, PlannerSnapshot } from '../../types/ipc';
import { createMarkdownRenderer } from '../../utils/markdown';
import {
  extractPlannerActionProposal,
  type PlannerActionProposal
} from '../../utils/plannerAiActions';
import { calculateProjectProgress } from '../../utils/progressEngine';
import { PlannerActionCard } from './PlannerActionCard';
import type MarkdownIt from 'markdown-it';

const PROMPT_TEMPLATES: Array<{
  id: string;
  label: string;
  prompt: string;
  needsProject?: boolean;
}> = [
  {
    id: 'explain',
    label: '概念精讲',
    prompt: '请用直观的几何/物理直觉与严谨推导，逐步精讲当前上下文中的核心概念与公式：'
  },
  {
    id: 'notes',
    label: '提炼笔记',
    prompt:
      '请将当前学习资料提炼为结构化 Markdown 学习笔记（含核心结论、KaTeX 公式与易错提示），方便我直接插入笔记：'
  },
  {
    id: 'quiz',
    label: 'Feynman 自测',
    prompt:
      '请基于当前上下文出 3 道自测题（2 道概念选择题 + 1 道推导或代码思考题），并在最后给出详细解析：'
  },
  {
    id: 'plan',
    label: '规划诊断',
    prompt:
      '请结合我当前学习项目的计划与实际进度偏差、估时偏差比及剩余工作量，诊断规划是否激进；如需调整排期或任务拆解，请附上学习规划执行卡片：',
    needsProject: true
  },
  {
    id: 'task_plan',
    label: 'AI 调整任务',
    prompt:
      '请根据我的目标帮我拆解或调整当前学习规划（项目、里程碑与任务排期），并输出一键执行卡片：',
    needsProject: true
  }
];

interface AiMessageItemProps {
  msg: AiChatMessage;
  isStreamingThis: boolean;
  md: MarkdownIt;
  plannerSnapshot: PlannerSnapshot;
  onExecuteProposal: (
    messageId: string,
    proposal: PlannerActionProposal,
    selectedIndices: number[]
  ) => Promise<void>;
  onOpenPlanner: (projectId?: string) => void;
  onInsertQuote: (text: string) => void;
  onCopy: (text: string) => void;
}

const AiMessageItem: React.FC<AiMessageItemProps> = React.memo(
  ({
    msg,
    isStreamingThis,
    md,
    plannerSnapshot,
    onExecuteProposal,
    onOpenPlanner,
    onInsertQuote,
    onCopy
  }) => {
    const [reasoningOpenManual, setReasoningOpenManual] = useState<boolean | null>(null);
    const isUser = msg.role === 'user';
    const hasReasoning = Boolean(msg.reasoning?.trim());
    const reasoningOpen =
      reasoningOpenManual ?? (isStreamingThis && !msg.content);

    const extracted = useMemo(() => {
      if (isUser || !msg.content) {
        return { displayMarkdown: msg.content, proposal: null, isIncompleteBlock: false };
      }
      return extractPlannerActionProposal(msg.content);
    }, [isUser, msg.content]);

    const renderedHtml = useMemo(() => {
      if (isUser || !extracted.displayMarkdown) return '';
      return md.render(extracted.displayMarkdown);
    }, [isUser, extracted.displayMarkdown, md]);

    const exportText = extracted.displayMarkdown || msg.content;

    return (
      <div
        className="p-2.5 rounded-[10px] flex flex-col gap-1.5"
        style={{
          background: isUser ? 'var(--accent-soft)' : 'var(--surface-alt)',
          border: `1px solid ${isUser ? 'var(--accent)' : 'var(--border)'}`
        }}
      >
        <div
          className="flex items-center justify-between text-[10.5px]"
          style={{ color: 'var(--text-soft)' }}
        >
          <span
            className="font-semibold"
            style={{ color: isUser ? 'var(--accent)' : 'var(--text-muted)' }}
          >
            {isUser
              ? '你'
              : `${msg.provider === 'magpie' ? 'Magpie' : 'DeepSeek'} · ${msg.model ?? ''}`}
          </span>
          {msg.contextLabels && msg.contextLabels.length > 0 && (
            <span className="truncate max-w-[140px]" title={msg.contextLabels.join(', ')}>
              +{msg.contextLabels.length} 上下文
            </span>
          )}
        </div>

        {hasReasoning && (
          <div
            className="rounded-[8px] px-2.5 py-1.5 text-[11px]"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)'
            }}
          >
            <button
              onClick={() => setReasoningOpenManual(!reasoningOpen)}
              className="flex items-center gap-1 w-full text-left font-semibold cursor-pointer border-none bg-transparent p-0"
              style={{ color: 'var(--text-muted)' }}
            >
              {reasoningOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <span>深度思考过程 ({msg.reasoning!.length} 字)</span>
            </button>
            {reasoningOpen && (
              <div
                className="mt-1.5 whitespace-pre-wrap leading-relaxed"
                style={{ color: 'var(--text-soft)' }}
              >
                {msg.reasoning}
              </div>
            )}
          </div>
        )}

        {isUser ? (
          <div
            className="text-[12.5px] whitespace-pre-wrap leading-relaxed"
            style={{ color: 'var(--text)' }}
          >
            {msg.content}
          </div>
        ) : msg.error ? (
          <div className="text-[12px]" style={{ color: '#dc2626' }}>
            请求失败：{msg.error}
          </div>
        ) : (
          <>
            {renderedHtml && (
              <div
                className="md-preview text-[12.5px] leading-relaxed overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            )}
            {isStreamingThis && extracted.isIncompleteBlock && (
              <div
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11px] animate-pulse"
                style={{
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                  border: '1px dashed var(--accent)'
                }}
              >
                <Sparkles size={12} />
                <span>正在生成学习规划执行卡片...</span>
              </div>
            )}
            {!isStreamingThis && extracted.proposal && (
              <PlannerActionCard
                messageId={msg.id}
                proposal={extracted.proposal}
                snapshot={plannerSnapshot}
                actionState={msg.plannerActionState}
                onExecute={(selected) => onExecuteProposal(msg.id, extracted.proposal!, selected)}
                onOpenPlanner={onOpenPlanner}
              />
            )}
            {!isStreamingThis && extracted.parseError && (
              <div
                className="px-2 py-1 rounded text-[11px]"
                style={{
                  background: 'var(--amber-soft)',
                  color: 'var(--amber)',
                  border: '1px solid var(--amber)'
                }}
              >
                规划操作卡片解析失败：{extracted.parseError}
              </div>
            )}
            {isStreamingThis && !msg.content && (
              <div className="text-[12px] animate-pulse" style={{ color: 'var(--text-soft)' }}>
                正在思考并生成回答...
              </div>
            )}
          </>
        )}

        {!isUser && msg.content && !isStreamingThis && (
          <div
            className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 mt-0.5 text-[10.5px]"
            style={{ borderTop: '1px solid var(--border)', color: 'var(--text-soft)' }}
          >
            <div className="flex items-center gap-1">
              <button
                onClick={() => onInsertQuote(`\n${exportText}\n`)}
                title="将 AI 回答插入当前笔记光标位置"
                className="flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer border-none"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <FilePlus2 size={10} />
                <span>插入笔记</span>
              </button>
              <button
                onClick={() => onCopy(exportText)}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer border-none"
                style={{ background: 'var(--surface)', color: 'var(--text-muted)' }}
              >
                <Copy size={10} />
                <span>复制</span>
              </button>
            </div>

            {msg.usage && (
              <span className="font-mono text-[10px]">
                In {msg.usage.promptTokens} / Out {msg.usage.completionTokens}
                {msg.usage.cacheHitTokens !== undefined && msg.usage.cacheHitTokens > 0
                  ? ` · 命中 ${msg.usage.cacheHitTokens}`
                  : ''}
                {msg.usage.estimatedCostCny !== undefined
                  ? ` · ≈¥${msg.usage.estimatedCostCny.toFixed(4)}`
                  : ''}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }
);

export const AiAssistantPanel: React.FC = () => {
  const {
    settings,
    panes,
    activePane,
    liveNoteContents,
    annotationsByPdf,
    plannerSnapshot,
    activeProjectId,
    aiSecretStatus,
    aiHealth,
    aiModels,
    aiMessages,
    aiStreamingRequestId,
    aiSelectionContext,
    aiDraftPrompt,
    updateSettings,
    setSettingsModalOpen,
    refreshAiStatus,
    checkAiHealth,
    refreshAiModels,
    setAiSelectionContext,
    setAiDraftPrompt,
    sendAiMessage,
    abortAiMessage,
    clearAiChat,
    executeAiPlannerProposal,
    openPlanner,
    setActiveProjectId,
    insertQuoteIntoNote,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      settings: s.settings,
      panes: s.panes,
      activePane: s.activePane,
      liveNoteContents: s.liveNoteContents,
      annotationsByPdf: s.annotationsByPdf,
      plannerSnapshot: s.plannerSnapshot,
      activeProjectId: s.activeProjectId,
      aiSecretStatus: s.aiSecretStatus,
      aiHealth: s.aiHealth,
      aiModels: s.aiModels,
      aiMessages: s.aiMessages,
      aiStreamingRequestId: s.aiStreamingRequestId,
      aiSelectionContext: s.aiSelectionContext,
      aiDraftPrompt: s.aiDraftPrompt,
      updateSettings: s.updateSettings,
      setSettingsModalOpen: s.setSettingsModalOpen,
      refreshAiStatus: s.refreshAiStatus,
      checkAiHealth: s.checkAiHealth,
      refreshAiModels: s.refreshAiModels,
      setAiSelectionContext: s.setAiSelectionContext,
      setAiDraftPrompt: s.setAiDraftPrompt,
      sendAiMessage: s.sendAiMessage,
      abortAiMessage: s.abortAiMessage,
      clearAiChat: s.clearAiChat,
      executeAiPlannerProposal: s.executeAiPlannerProposal,
      openPlanner: s.openPlanner,
      setActiveProjectId: s.setActiveProjectId,
      insertQuoteIntoNote: s.insertQuoteIntoNote,
      showToast: s.showToast
    }))
  );

  const [input, setInput] = useState('');
  const [useNoteCtx, setUseNoteCtx] = useState(true);
  const [usePdfCtx, setUsePdfCtx] = useState(true);
  const [useProjectCtx, setUseProjectCtx] = useState(false);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const provider = settings.ai.activeProvider;
  const currentModels = aiModels[provider];
  const activeModel =
    provider === 'deepseek'
      ? settings.ai.deepseekModel
      : settings.ai.magpieModel || currentModels[0]?.id || '';

  const md = useMemo(() => createMarkdownRenderer(''), []);

  useEffect(() => {
    void refreshAiStatus();
  }, [refreshAiStatus]);

  useEffect(() => {
    if (aiDraftPrompt) {
      setInput(aiDraftPrompt);
      setAiDraftPrompt('');
    }
  }, [aiDraftPrompt, setAiDraftPrompt]);

  useEffect(() => {
    const el = feedRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [aiMessages.length, aiMessages[aiMessages.length - 1]?.content, aiMessages[aiMessages.length - 1]?.reasoning]);

  const activeTab = panes[activePane].activeTab;
  const otherTab = panes[activePane === 'left' ? 'right' : 'left'].activeTab;

  const isNotePath = (p: string | null) =>
    Boolean(
      p &&
        p !== PLANNER_TAB_ID &&
        !p.toLowerCase().endsWith('.pdf') &&
        /\.(md|markdown|tex|txt)$/i.test(p)
    );

  const noteFile =
    (isNotePath(activeTab) ? activeTab : null) ?? (isNotePath(otherTab) ? otherTab : null);

  const pdfFile =
    (activeTab && activeTab.toLowerCase().endsWith('.pdf') ? activeTab : null) ??
    (otherTab && otherTab.toLowerCase().endsWith('.pdf') ? otherTab : null);

  const activeProject = useMemo(
    () =>
      plannerSnapshot.projects.find((p) => p.id === activeProjectId) ??
      plannerSnapshot.projects[0] ??
      null,
    [plannerSnapshot.projects, activeProjectId]
  );

  const projectReport = useMemo(() => {
    if (!activeProject) return null;
    const ms = plannerSnapshot.milestones.filter((m) => m.projectId === activeProject.id);
    const ts = plannerSnapshot.tasks.filter((t) => t.projectId === activeProject.id);
    const ss = plannerSnapshot.sessions.filter((s) => s.projectId === activeProject.id);
    return calculateProjectProgress(activeProject, ms, ts, ss);
  }, [activeProject, plannerSnapshot]);

  const handleSend = async (customText?: string, forceProjectCtx = false) => {
    const query = (customText ?? input).trim();
    if (!query || aiStreamingRequestId) return;

    const blocks: Array<{ label: string; content: string }> = [];

    if (aiSelectionContext) {
      blocks.push({
        label: `划词选区: ${aiSelectionContext.source}`,
        content: aiSelectionContext.text
      });
    }

    if (useNoteCtx && noteFile) {
      let noteText = liveNoteContents[noteFile];
      if (noteText === undefined) {
        try {
          noteText = await window.learningAssist.fs.readText(noteFile);
        } catch {
          noteText = '';
        }
      }
      if (noteText.trim()) {
        blocks.push({
          label: `笔记: ${noteFile.split('/').pop()}`,
          content: noteText
        });
      }
    }

    if (usePdfCtx && pdfFile) {
      const anns = annotationsByPdf[pdfFile] ?? [];
      const pdfSummary =
        anns.length > 0
          ? anns
              .slice(0, 12)
              .map((a) => `- P.${a.page}: ${a.text}${a.comment ? ` (批注: ${a.comment})` : ''}`)
              .join('\n')
          : `当前正在阅读 PDF 文件: ${pdfFile}`;
      blocks.push({
        label: `PDF: ${pdfFile.split('/').pop()}`,
        content: pdfSummary
      });
    }

    if ((useProjectCtx || forceProjectCtx) && activeProject && projectReport) {
      const pendingTasks = plannerSnapshot.tasks
        .filter((t) => t.projectId === activeProject.id && t.status !== 'done')
        .slice(0, 10)
        .map(
          (t) =>
            `- [${t.status}] ${t.title} (截止 ${t.dueDate}, 预估 ${t.estimatedHours}h / 实际 ${t.actualHours}h, 进度 ${Math.round(t.progress)}%)`
        )
        .join('\n');
      blocks.push({
        label: `项目进度: ${activeProject.name}`,
        content: [
          `项目: ${activeProject.name} (${activeProject.startDate} ~ ${activeProject.endDate})`,
          `计划进度: ${projectReport.planPct}% | 实际进度: ${projectReport.actualPct}% | 偏差 ΔP: ${projectReport.deltaPct}% (${projectReport.gradeLabel})`,
          `超前/落后天数: ${projectReport.deltaDays} 天 | 学时盈亏: ${projectReport.deltaHours} h`,
          `估时偏差比: ${projectReport.estimationRatio}x | 近期日均: ${projectReport.recentDailyHours}h/天 | 需日均: ${projectReport.requiredDailyHours}h/天`,
          `预计完工日 ETA: ${projectReport.etaDate}`,
          `系统诊断结论: ${projectReport.diagnosisTitle} — ${projectReport.diagnosisSummary}`,
          pendingTasks ? `未完成任务:\n${pendingTasks}` : '无未完成任务'
        ].join('\n')
      });
    }

    if (!customText) {
      setInput('');
    }
    await sendAiMessage(query, blocks);
  };

  const health = aiHealth[provider];
  const needsDeepSeekKey = provider === 'deepseek' && !aiSecretStatus?.deepseekHasKey;

  const pillBtn = (active: boolean, label: string, onClick: () => void) => (
    <button
      key={label}
      onClick={onClick}
      className="px-2 py-0.5 rounded-full text-[10.5px] cursor-pointer truncate max-w-[140px] transition-colors"
      style={{
        background: active ? 'var(--accent-soft)' : 'var(--surface-alt)',
        color: active ? 'var(--accent)' : 'var(--text-soft)',
        border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`
      }}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col h-full min-h-0 gap-2">
      {/* 通道与模型选择头部 */}
      <div
        className="p-2 rounded-[10px] flex flex-col gap-1.5 shrink-0"
        style={{ background: 'var(--surface-alt)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            {(['deepseek', 'magpie'] as AiProviderId[]).map((pid) => {
              const active = provider === pid;
              return (
                <button
                  key={pid}
                  onClick={() => void updateSettings({ ai: { activeProvider: pid } })}
                  className="px-2 py-0.5 rounded-[6px] text-[11px] font-semibold cursor-pointer"
                  style={{
                    background: active ? 'var(--accent)' : 'var(--surface)',
                    color: active ? '#fff' : 'var(--text-muted)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`
                  }}
                >
                  {pid === 'deepseek' ? 'DeepSeek' : 'Magpie'}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                void checkAiHealth(provider).then((res) => {
                  showToast(res.ok ? `${provider} 在线 (${res.latencyMs}ms)` : res.error || '连接失败');
                });
              }}
              title="检测连接健康度与刷新模型列表"
              className="grid place-items-center w-6 h-6 rounded-[6px] cursor-pointer"
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                color: health ? (health.ok ? 'var(--green)' : '#dc2626') : 'var(--text-muted)'
              }}
            >
              <RefreshCw size={11} />
            </button>
            <button
              onClick={() => setSettingsModalOpen(true)}
              title="打开 AI 密钥与网关设置"
              className="grid place-items-center w-6 h-6 rounded-[6px] cursor-pointer"
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)'
              }}
            >
              <Settings size={11} />
            </button>
            <button
              onClick={clearAiChat}
              title="清空当前对话"
              className="grid place-items-center w-6 h-6 rounded-[6px] cursor-pointer"
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)'
              }}
            >
              <Trash2 size={11} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={activeModel}
            onChange={(e) => {
              const val = e.target.value;
              void updateSettings({
                ai: provider === 'deepseek' ? { deepseekModel: val } : { magpieModel: val }
              });
            }}
            className="flex-1 min-w-0 px-2 py-1 rounded-[7px] text-[11.5px] outline-none cursor-pointer"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              color: 'var(--text)'
            }}
          >
            {currentModels.length === 0 ? (
              <option value="">请点击右侧刷新按钮拉取 Magpie 模型</option>
            ) : (
              currentModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))
            )}
          </select>

          {provider === 'magpie' && currentModels.length === 0 && (
            <button
              onClick={() => void refreshAiModels('magpie')}
              className="px-2 py-1 rounded-[7px] text-[11px] font-semibold text-white cursor-pointer border-none shrink-0"
              style={{ background: 'var(--accent)' }}
            >
              拉取
            </button>
          )}
        </div>
      </div>

      {/* 跨窗格上下文胶囊 */}
      <div className="flex flex-wrap items-center gap-1 shrink-0">
        {aiSelectionContext && (
          <span
            className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold max-w-full"
            style={{
              background: 'var(--accent-soft)',
              color: 'var(--accent)',
              border: '1px solid var(--accent)'
            }}
            title={aiSelectionContext.text}
          >
            <Sparkles size={10} className="shrink-0" />
            <span className="truncate max-w-[160px]">划词: {aiSelectionContext.source}</span>
            <button
              onClick={() => setAiSelectionContext(null)}
              className="border-none bg-transparent cursor-pointer p-0 text-inherit"
            >
              <X size={10} />
            </button>
          </span>
        )}
        {noteFile &&
          pillBtn(useNoteCtx, `笔记: ${noteFile.split('/').pop()}`, () => setUseNoteCtx((v) => !v))}
        {pdfFile &&
          pillBtn(usePdfCtx, `PDF: ${pdfFile.split('/').pop()}`, () => setUsePdfCtx((v) => !v))}
        {activeProject &&
          pillBtn(useProjectCtx, `进度: ${activeProject.name}`, () =>
            setUseProjectCtx((v) => !v)
          )}
      </div>

      {/* 对话消息流 */}
      <div ref={feedRef} className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2.5 pr-0.5">
        {needsDeepSeekKey && (
          <div
            className="p-2.5 rounded-[9px] text-[11.5px] flex items-center justify-between gap-2"
            style={{
              background: 'var(--amber-soft)',
              color: 'var(--amber)',
              border: '1px solid var(--amber)'
            }}
          >
            <span>尚未配置 DeepSeek API Key</span>
            <button
              onClick={() => setSettingsModalOpen(true)}
              className="px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer border-none text-white shrink-0"
              style={{ background: 'var(--accent)' }}
            >
              去配置
            </button>
          </div>
        )}

        {aiMessages.length === 0 ? (
          <div className="py-6 px-2 text-center flex flex-col items-center gap-2">
            <Sparkles size={22} style={{ color: 'var(--accent)' }} />
            <div className="text-[12.5px] font-semibold" style={{ color: 'var(--text)' }}>
              AI 学习助手就绪
            </div>
            <div className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-soft)' }}>
              勾选上方「上下文胶囊」可针对笔记、PDF 或项目进度提问；支持输出「学习规划执行卡片」，在对话中一键创建或修改项目、里程碑与任务。
            </div>
          </div>
        ) : (
          aiMessages.map((msg) => (
            <AiMessageItem
              key={msg.id}
              msg={msg}
              isStreamingThis={aiStreamingRequestId === msg.id}
              md={md}
              plannerSnapshot={plannerSnapshot}
              onExecuteProposal={executeAiPlannerProposal}
              onOpenPlanner={(projId) => {
                if (projId) setActiveProjectId(projId);
                openPlanner();
              }}
              onInsertQuote={insertQuoteIntoNote}
              onCopy={(text) => {
                void navigator.clipboard.writeText(text);
                showToast('已复制回答内容');
              }}
            />
          ))
        )}
      </div>

      {/* 学习场景预设提示词 */}
      <div className="flex flex-wrap gap-1 shrink-0">
        {PROMPT_TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            disabled={Boolean(aiStreamingRequestId)}
            onClick={() => {
              if (tpl.needsProject) setUseProjectCtx(true);
              void handleSend(tpl.prompt, Boolean(tpl.needsProject));
            }}
            className="px-2 py-0.5 rounded-[6px] text-[11px] cursor-pointer disabled:opacity-40"
            style={{
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)'
            }}
          >
            {tpl.label}
          </button>
        ))}
      </div>

      {/* 输入与发送栏 */}
      <div className="flex flex-col gap-1.5 shrink-0">
        <textarea
          rows={3}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder="结合勾选的上下文提问（Enter 发送，Shift+Enter 换行）..."
          className="w-full px-2.5 py-2 rounded-[9px] text-[12px] outline-none resize-none"
          style={{
            background: 'var(--surface-alt)',
            border: '1px solid var(--border-strong)',
            color: 'var(--text)'
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] flex items-center gap-1" style={{ color: 'var(--text-soft)' }}>
            <span>可点击模板一键开问</span>
          </span>
          {aiStreamingRequestId ? (
            <button
              onClick={() => void abortAiMessage()}
              className="flex items-center gap-1 px-3 py-1 rounded-[7px] text-[12px] font-semibold text-white cursor-pointer border-none"
              style={{ background: '#dc2626' }}
            >
              <Square size={11} />
              <span>停止生成</span>
            </button>
          ) : (
            <button
              onClick={() => void handleSend()}
              disabled={!input.trim()}
              className="flex items-center gap-1 px-3 py-1 rounded-[7px] text-[12px] font-semibold text-white cursor-pointer border-none disabled:opacity-45"
              style={{ background: 'var(--accent)' }}
            >
              <Send size={11} />
              <span>发送</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
