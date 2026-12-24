import React, { useMemo } from 'react';
import { History, Loader2, RefreshCw } from 'lucide-react';
import type { McpAudits, McpToken } from '../../types';
import {
    formatAuditOperation,
    formatLocalDateTime,
    getAuditOutcomeMeta,
} from './mcpUiModel';

export interface McpAuditListProps {
    audits: McpAudits;
    tokens: McpToken[];
    selectedTokenId: string;
    isLoading: boolean;
    onFilterChange: (tokenId: string) => void;
    onRefresh: () => void;
    onLoadMore: () => void;
}

export const McpAuditList: React.FC<McpAuditListProps> = ({
    audits,
    tokens,
    selectedTokenId,
    isLoading,
    onFilterChange,
    onRefresh,
    onLoadMore,
}) => {
    const tokenNameById = useMemo(
        () => new Map(tokens.map(t => [t.id, t.name] as const)),
        [tokens],
    );

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
                <select
                    aria-label="按令牌筛选调用记录"
                    value={selectedTokenId}
                    disabled={isLoading}
                    onChange={e => onFilterChange(e.target.value)}
                    className="min-h-11 sm:min-h-9 flex-1 sm:flex-none sm:w-56 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white disabled:opacity-60"
                >
                    <option value="">全部令牌</option>
                    {tokens.map(t => (
                        <option key={t.id} value={t.id}>
                            {t.name}
                            {t.revoked_at ? '（已撤销）' : ''}
                        </option>
                    ))}
                </select>
                <button
                    type="button"
                    aria-label="刷新调用记录"
                    disabled={isLoading}
                    onClick={onRefresh}
                    className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 shrink-0 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 inline-flex items-center justify-center transition-colors disabled:opacity-50"
                >
                    <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
                </button>
            </div>

            {audits.items.length === 0 ? (
                <div className="rounded-2xl bg-slate-50 border border-slate-100 py-10 px-4 text-center flex flex-col items-center">
                    <History size={20} className="text-slate-300 mb-2" />
                    <p className="text-xs text-slate-500">
                        {selectedTokenId ? '该令牌暂无调用记录' : '暂无调用记录'}
                    </p>
                </div>
            ) : (
                <div className="rounded-2xl bg-slate-50 border border-slate-100 divide-y divide-slate-200/60 overflow-hidden">
                    {audits.items.map(item => {
                        const outcome = getAuditOutcomeMeta(item.outcome);
                        const outcomeBadgeClass =
                            outcome.tone === 'success'
                                ? 'bg-emerald-50 text-emerald-700'
                                : outcome.tone === 'danger'
                                  ? 'bg-rose-50 text-rose-600'
                                  : 'bg-slate-200/70 text-slate-600';
                        const tokenLabel = tokenNameById.get(item.token_id) ?? '已删除或未知令牌';

                        return (
                            <div
                                key={item.id}
                                className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                            >
                                <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
                                    <span className="text-xs font-semibold text-slate-800 truncate">
                                        {formatAuditOperation(item.operation)}
                                    </span>
                                    <span
                                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${outcomeBadgeClass}`}
                                    >
                                        {outcome.label}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between sm:justify-end gap-3 text-[11px] text-slate-400">
                                    <span className="truncate max-w-[160px] sm:max-w-[180px] text-slate-500">
                                        {tokenLabel}
                                    </span>
                                    <span className="font-mono shrink-0">
                                        {formatLocalDateTime(item.created_at, true)}
                                    </span>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {audits.next_before !== null ? (
                <div className="flex justify-center pt-1">
                    <button
                        type="button"
                        disabled={isLoading}
                        onClick={onLoadMore}
                        className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                    >
                        {isLoading ? <Loader2 size={14} className="animate-spin" /> : null}
                        <span>加载更多</span>
                    </button>
                </div>
            ) : null}
        </div>
    );
};
