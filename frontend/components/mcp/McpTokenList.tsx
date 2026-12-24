import React, { useMemo, useState } from 'react';
import { Ban, Copy, Folder, KeyRound, Plus } from 'lucide-react';
import type { McpCapabilities, McpToken } from '../../types';
import {
    formatLocalDate,
    formatLocalDateTime,
    formatTokenExpiryLabel,
    getTokenStatus,
    resolveTokenScopeDisplay,
    sortTokens,
    summarizeTokenPermissions,
    type McpTokenStatus,
} from './mcpUiModel';

export interface McpTokenListProps {
    tokens: McpToken[];
    sources: McpCapabilities['sources'];
    isBusy: boolean;
    onCreateClick: () => void;
    onCopyClick: (token: McpToken) => void;
    onBackfillClick: (token: McpToken) => void;
    onRevokeClick: (token: McpToken) => void;
}

const STATUS_BADGE_MAP: Record<McpTokenStatus, { label: string; className: string }> = {
    active: {
        label: '生效中',
        className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/70',
    },
    expired: {
        label: '已过期',
        className: 'bg-slate-100 text-slate-500 border border-slate-200/70',
    },
    revoked: {
        label: '已撤销',
        className: 'bg-rose-50 text-rose-600 border border-rose-200/70',
    },
};

export const McpTokenList: React.FC<McpTokenListProps> = ({
    tokens,
    sources,
    isBusy,
    onCreateClick,
    onCopyClick,
    onBackfillClick,
    onRevokeClick,
}) => {
    const [hideInactive, setHideInactive] = useState(false);
    const [expandedPerms, setExpandedPerms] = useState<Record<string, boolean>>({});
    const [expandedScopes, setExpandedScopes] = useState<Record<string, boolean>>({});

    const sourceNameById = useMemo(
        () => new Map(sources.map(s => [s.source_id, s.name] as const)),
        [sources],
    );

    const sortedTokens = useMemo(() => sortTokens(tokens), [tokens]);
    const inactiveCount = useMemo(
        () => sortedTokens.filter(t => getTokenStatus(t) !== 'active').length,
        [sortedTokens],
    );
    const visibleTokens = useMemo(
        () => (hideInactive ? sortedTokens.filter(t => getTokenStatus(t) === 'active') : sortedTokens),
        [hideInactive, sortedTokens],
    );

    if (tokens.length === 0) {
        return (
            <div className="rounded-2xl bg-slate-50 border border-slate-100 py-10 px-4 text-center flex flex-col items-center">
                <div className="h-11 w-11 rounded-2xl bg-white border border-slate-200/80 flex items-center justify-center text-slate-400 mb-3">
                    <KeyRound size={20} />
                </div>
                <p className="text-sm font-semibold text-slate-700">暂无访问令牌</p>
                <button
                    type="button"
                    disabled={isBusy}
                    onClick={onCreateClick}
                    className="mt-4 min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                    <Plus size={15} />
                    <span>新建令牌</span>
                </button>
            </div>
        );
    }

    return (
        <div className="space-y-3">
            {inactiveCount > 0 ? (
                <div className="flex items-center justify-end">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-500 cursor-pointer select-none min-h-9 sm:min-h-7">
                        <input
                            type="checkbox"
                            checked={hideInactive}
                            onChange={e => setHideInactive(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>隐藏已失效（{inactiveCount}）</span>
                    </label>
                </div>
            ) : null}

            {visibleTokens.length === 0 ? (
                <div className="rounded-2xl bg-slate-50 border border-slate-100 py-8 px-4 text-center text-xs text-slate-500">
                    暂无生效中的访问令牌
                </div>
            ) : (
                <div className="space-y-2.5">
                    {visibleTokens.map(token => {
                        const status = getTokenStatus(token);
                        const badge = STATUS_BADGE_MAP[status];
                        const permChips = summarizeTokenPermissions(token.permissions);
                        const permsExpanded = Boolean(expandedPerms[token.id]);
                        const shownPerms = permsExpanded ? permChips : permChips.slice(0, 4);
                        const hiddenPermCount = permChips.length - shownPerms.length;

                        const scopesExpanded = Boolean(expandedScopes[token.id]);
                        const shownScopes = scopesExpanded ? token.scopes : token.scopes.slice(0, 2);
                        const hiddenScopeCount = token.scopes.length - shownScopes.length;
                        const scopeDisplay = resolveTokenScopeDisplay(token);

                        return (
                            <article
                                key={token.id}
                                className={`rounded-2xl bg-slate-50 border border-slate-100 p-4 transition-opacity ${
                                    status === 'active' ? '' : 'opacity-75'
                                }`}
                            >
                                {/* Row 1: Name + Status + Desktop Revoke */}
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0 flex items-center flex-wrap gap-2">
                                        <h4 className="text-sm font-semibold text-slate-800 truncate max-w-[220px] sm:max-w-[360px]">
                                            {token.name}
                                        </h4>
                                        <span
                                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${badge.className}`}
                                        >
                                            {badge.label}
                                        </span>
                                        {token.expires_at === null && status === 'active' ? (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 bg-blue-50 text-blue-700 border border-blue-200/70">
                                                永久
                                            </span>
                                        ) : null}
                                        {status === 'active' && token.secret_available === false ? (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 bg-amber-50 text-amber-700 border border-amber-200/70">
                                                未存原文
                                            </span>
                                        ) : null}
                                    </div>
                                    {status === 'active' ? (
                                        <div className="hidden sm:flex items-center gap-1 shrink-0">
                                            {token.secret_available ? (
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => onCopyClick(token)}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-blue-600 hover:bg-blue-50 transition-colors shrink-0 disabled:opacity-50"
                                                >
                                                    <Copy size={13} />
                                                    <span>复制令牌</span>
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => onBackfillClick(token)}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-200/70 transition-colors shrink-0 disabled:opacity-50"
                                                >
                                                    <KeyRound size={13} />
                                                    <span>补录原文</span>
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => onRevokeClick(token)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors shrink-0 disabled:opacity-50"
                                            >
                                                <Ban size={13} />
                                                <span>撤销</span>
                                            </button>
                                        </div>
                                    ) : null}
                                </div>

                                {/* Row 2: Permission summary chips */}
                                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                    {shownPerms.length > 0 ? (
                                        shownPerms.map(chip => (
                                            <span
                                                key={chip.key}
                                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                                    chip.sensitive
                                                        ? 'bg-amber-50 text-amber-700 border border-amber-200/80'
                                                        : 'bg-white text-slate-600 border border-slate-200/80'
                                                }`}
                                            >
                                                {chip.label}
                                            </span>
                                        ))
                                    ) : (
                                        <span className="text-[11px] text-slate-400">无权限</span>
                                    )}
                                    {hiddenPermCount > 0 ? (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setExpandedPerms(prev => ({ ...prev, [token.id]: true }))
                                            }
                                            className="px-2 py-0.5 rounded-md text-[11px] font-medium text-blue-600 hover:bg-blue-50 transition-colors"
                                        >
                                            +{hiddenPermCount} 项
                                        </button>
                                    ) : permsExpanded && permChips.length > 4 ? (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setExpandedPerms(prev => ({ ...prev, [token.id]: false }))
                                            }
                                            className="px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-500 hover:bg-slate-200/60 transition-colors"
                                        >
                                            收起
                                        </button>
                                    ) : null}
                                </div>

                                {/* Row 3: Directory scopes */}
                                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                                    <Folder size={13} className="text-slate-400 shrink-0" />
                                    {scopeDisplay.kind === 'account_library' ? (
                                        <>
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/80 text-[11px] font-medium">
                                                {scopeDisplay.summaryLabel}
                                            </span>
                                            {scopeDisplay.detailHint ? (
                                                <span className="text-[11px] text-slate-400">
                                                    {scopeDisplay.detailHint}
                                                </span>
                                            ) : null}
                                        </>
                                    ) : scopeDisplay.kind === 'legacy_empty' ? (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200/80 text-[11px] font-medium">
                                            {scopeDisplay.summaryLabel}
                                        </span>
                                    ) : scopeDisplay.kind === 'unspecified_empty' || token.scopes.length === 0 ? (
                                        <span className="text-slate-400">{scopeDisplay.summaryLabel}</span>
                                    ) : (
                                        <>
                                            {shownScopes.map((scope, idx) => {
                                                const sourceName =
                                                    sourceNameById.get(scope.source_id) ?? scope.source_id;
                                                return (
                                                    <span
                                                        key={`${scope.source_id}:${scope.path}:${idx}`}
                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200/80 font-mono text-[11px] text-slate-700 max-w-full truncate"
                                                    >
                                                        <span className="font-sans text-slate-500">{sourceName}</span>
                                                        <span className="truncate">{scope.path}</span>
                                                    </span>
                                                );
                                            })}
                                            {hiddenScopeCount > 0 ? (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setExpandedScopes(prev => ({ ...prev, [token.id]: true }))
                                                    }
                                                    className="px-1.5 py-0.5 rounded-md text-[11px] font-medium text-blue-600 hover:bg-blue-50 transition-colors"
                                                >
                                                    共 {token.scopes.length} 个目录
                                                </button>
                                            ) : scopesExpanded && token.scopes.length > 2 ? (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setExpandedScopes(prev => ({ ...prev, [token.id]: false }))
                                                    }
                                                    className="px-1.5 py-0.5 rounded-md text-[11px] font-medium text-slate-500 hover:bg-slate-200/60 transition-colors"
                                                >
                                                    收起
                                                </button>
                                            ) : null}
                                        </>
                                    )}
                                </div>

                                {status === 'active' && token.secret_available === false ? (
                                    <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500">
                                        旧令牌未保存原文，无法直接还原；若仍保留原令牌，可主动补录后再次复制。
                                    </p>
                                ) : null}

                                {/* Row 4: Meta + Mobile Actions */}
                                <div className="mt-3 pt-2.5 border-t border-slate-200/60 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                                    <span>
                                        创建于 {formatLocalDate(token.created_at)} ·{' '}
                                        {formatTokenExpiryLabel(token.expires_at)}
                                        {token.revoked_at
                                            ? ` · 撤销于 ${formatLocalDateTime(token.revoked_at)}`
                                            : ''}
                                    </span>
                                    {status === 'active' ? (
                                        <div className="sm:hidden flex items-center gap-1.5">
                                            {token.secret_available ? (
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => onCopyClick(token)}
                                                    className="min-h-11 px-3 py-1.5 rounded-xl text-xs font-semibold text-blue-600 hover:bg-blue-50 inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                                                >
                                                    <Copy size={13} />
                                                    <span>复制令牌</span>
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => onBackfillClick(token)}
                                                    className="min-h-11 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                                                >
                                                    <KeyRound size={13} />
                                                    <span>补录原文</span>
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => onRevokeClick(token)}
                                                className="min-h-11 px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                                            >
                                                <Ban size={13} />
                                                <span>撤销</span>
                                            </button>
                                        </div>
                                    ) : null}
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
};
