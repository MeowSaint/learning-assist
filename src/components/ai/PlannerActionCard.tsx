import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  ListChecks,
  Loader2,
  Play,
  XCircle
} from 'lucide-react';
import type { PlannerSnapshot } from '../../types/ipc';
import {
  describePlannerAction,
  type AiPlannerActionState,
  type PlannerActionProposal
} from '../../utils/plannerAiActions';

interface PlannerActionCardProps {
  messageId: string;
  proposal: PlannerActionProposal;
  snapshot: PlannerSnapshot;
  actionState?: AiPlannerActionState;
  onExecute: (selectedIndices: number[]) => Promise<void>;
  onOpenPlanner: (projectId?: string) => void;
}

const TONE_STYLES: Record<
  'create' | 'update' | 'delete' | 'schedule',
  { bg: string; color: string; border: string }
> = {
  create: {
    bg: 'var(--green-soft)',
    color: 'var(--green)',
    border: 'rgba(22, 163, 74, 0.25)'
  },
  update: {
    bg: 'var(--accent-soft)',
    color: 'var(--accent)',
    border: 'rgba(99, 102, 241, 0.25)'
  },
  schedule: {
    bg: 'var(--accent-soft)',
    color: 'var(--accent)',
    border: 'rgba(99, 102, 241, 0.25)'
  },
  delete: {
    bg: 'rgba(220, 38, 38, 0.12)',
    color: '#ef4444',
    border: 'rgba(220, 38, 38, 0.3)'
  }
};

export const PlannerActionCard: React.FC<PlannerActionCardProps> = React.memo(
  ({ messageId, proposal, snapshot, actionState, onExecute, onOpenPlanner }) => {
    const [selectedMap, setSelectedMap] = useState<Record<number, boolean>>(() => {
      const init: Record<number, boolean> = {};
      proposal.actions.forEach((_, idx) => {
        init[idx] = true;
      });
      return init;
    });

    const isRunning = actionState?.status === 'running';
    const isApplied = actionState?.status === 'applied';

    const descriptions = useMemo(
      () => proposal.actions.map((act) => describePlannerAction(act, snapshot)),
      [proposal.actions, snapshot]
    );

    const actionableIndices = useMemo(
      () =>
        proposal.actions
          .map((_, idx) => idx)
          .filter((idx) => {
            const doneOk = actionState?.results[idx]?.ok === true;
            return !doneOk && (selectedMap[idx] ?? true);
          }),
      [proposal.actions, actionState, selectedMap]
    );

    const hasDeleteSelected = useMemo(
      () => actionableIndices.some((idx) => proposal.actions[idx]?.type.startsWith('delete_')),
      [actionableIndices, proposal.actions]
    );

    const succeededCount = useMemo(
      () =>
        Object.values(actionState?.results ?? {}).filter((item) => item.ok).length,
      [actionState]
    );

    return (
      <div
        data-planner-card={messageId}
        className="mt-2 rounded-[10px] p-2.5 flex flex-col gap-2"
        style={{
          background: 'var(--surface)',
          border: `1px solid ${isApplied ? 'var(--green)' : 'var(--accent)'}`,
          boxShadow: '0 2px 10px rgba(15, 23, 42, 0.06)'
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <ListChecks size={14} className="shrink-0" style={{ color: 'var(--accent)' }} />
            <span className="text-[12px] font-bold truncate" style={{ color: 'var(--text)' }}>
              学习规划执行卡片
            </span>
          </div>
          <span
            className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold shrink-0"
            style={{
              background: isApplied ? 'var(--green-soft)' : 'var(--accent-soft)',
              color: isApplied ? 'var(--green)' : 'var(--accent)'
            }}
          >
            {isApplied ? `已执行 ${succeededCount} 项` : `${proposal.actions.length} 项操作`}
          </span>
        </div>

        <div className="text-[11.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
          {proposal.summary}
        </div>

        <div className="flex flex-col gap-1.5">
          {proposal.actions.map((action, idx) => {
            const desc = descriptions[idx];
            const toneStyle = TONE_STYLES[desc.tone];
            const itemResult = actionState?.results[idx];
            const itemDoneOk = itemResult?.ok === true;
            const checked = itemDoneOk ? true : selectedMap[idx] ?? true;

            return (
              <label
                key={`${messageId}_${idx}_${action.type}`}
                className="flex items-start gap-2 p-2 rounded-[8px] cursor-pointer transition-colors"
                style={{
                  background: 'var(--surface-alt)',
                  border: `1px solid ${
                    itemResult
                      ? itemResult.ok
                        ? 'rgba(22, 163, 74, 0.35)'
                        : 'rgba(220, 38, 38, 0.45)'
                      : 'var(--border)'
                  }`
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={isRunning || itemDoneOk}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setSelectedMap((prev) => ({ ...prev, [idx]: next }));
                  }}
                  className="mt-0.5 cursor-pointer accent-[var(--accent)]"
                />

                <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className="px-1.5 py-[1px] rounded text-[10px] font-semibold shrink-0"
                      style={{
                        background: toneStyle.bg,
                        color: toneStyle.color,
                        border: `1px solid ${toneStyle.border}`
                      }}
                    >
                      {desc.badge}
                    </span>
                    <span
                      className="text-[11.5px] font-semibold truncate"
                      style={{ color: 'var(--text)' }}
                    >
                      {desc.title}
                    </span>
                  </div>

                  <div className="text-[10.5px]" style={{ color: 'var(--text-soft)' }}>
                    {desc.detail}
                  </div>

                  {itemResult && (
                    <div
                      className="flex items-center gap-1 text-[10.5px] mt-0.5"
                      style={{ color: itemResult.ok ? 'var(--green)' : '#ef4444' }}
                    >
                      {itemResult.ok ? (
                        <CheckCircle2 size={11} className="shrink-0" />
                      ) : (
                        <XCircle size={11} className="shrink-0" />
                      )}
                      <span className="truncate">
                        {itemResult.ok ? itemResult.summary : itemResult.error || '执行失败'}
                      </span>
                    </div>
                  )}
                </div>
              </label>
            );
          })}
        </div>

        <div
          className="flex items-center justify-between gap-2 pt-1.5"
          style={{ borderTop: '1px solid var(--border)' }}
        >
          {succeededCount > 0 ? (
            <button
              type="button"
              onClick={() => onOpenPlanner(actionState?.touchedProjectId ?? undefined)}
              className="flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11px] font-medium cursor-pointer border-none"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <CalendarCheck2 size={12} />
              <span>查看学习规划</span>
              <ArrowRight size={11} />
            </button>
          ) : (
            <span className="text-[10.5px]" style={{ color: 'var(--text-soft)' }}>
              仅修改学习规划，确认后生效
            </span>
          )}

          {!isApplied && (
            <button
              type="button"
              disabled={isRunning || actionableIndices.length === 0}
              onClick={() => void onExecute(actionableIndices)}
              className="flex items-center gap-1.5 px-3 py-1 rounded-[7px] text-[11.5px] font-semibold text-white cursor-pointer border-none disabled:opacity-45 shrink-0"
              style={{
                background: hasDeleteSelected ? '#dc2626' : 'var(--accent)'
              }}
            >
              {isRunning ? (
                <>
                  <Loader2 size={12} className="animate-spin" />
                  <span>执行中...</span>
                </>
              ) : hasDeleteSelected ? (
                <>
                  <AlertTriangle size={12} />
                  <span>确认执行 ({actionableIndices.length} 项，含删除)</span>
                </>
              ) : (
                <>
                  <Play size={11} />
                  <span>一键执行 ({actionableIndices.length} 项)</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    );
  }
);
