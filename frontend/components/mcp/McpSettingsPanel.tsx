import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { AlertCircle, Loader2, Plus, RefreshCw } from 'lucide-react';
import { useMcpManagement } from '../../hooks/useMcpManagement';
import { mcpManagement } from '../../utils/mcpManagement';
import { SESSION_CHANGED } from '../../utils/profileEvents';
import type { McpCreateToken, McpToken } from '../../types';
import { useToast } from '../../contexts/ToastContext';
import { McpAuditList } from './McpAuditList';
import { McpConfirmDialog } from './McpConfirmDialog';
import { McpConnectionCard } from './McpConnectionCard';
import { McpCreateTokenView } from './McpCreateTokenView';
import { McpSecretRevealView } from './McpSecretRevealView';
import { McpTokenList } from './McpTokenList';
import { McpTokenSecretDialog, type McpSecretDialogMode } from './McpTokenSecretDialog';
import { mapMcpError } from './mcpUiModel';

export type McpPanelView = 'main' | 'create' | 'secret_reveal';
export type McpSubTab = 'tokens' | 'audits';

export interface McpPanelHandle {
    /** Returns true if Escape was consumed by an inner dialog or sub-view. */
    handleEscape: () => boolean;
    /** Cleans up transient sensitive states before leaving the MCP settings panel. */
    requestProtectedExit: (proceed: () => void) => void;
}

export interface McpSettingsPanelProps {
    /** Actual panel visibility passed directly to the shared useMcpManagement hook. */
    isOpen: boolean;
    /** Optional notification for container-level layout or mobile wrappers. */
    onViewChange?: (view: McpPanelView) => void;
    /** Optional className for mobile or host container spacing adjustments. */
    className?: string;
}

export const McpSettingsPanel = forwardRef<McpPanelHandle, McpSettingsPanelProps>(
    ({ isOpen, onViewChange, className = '' }, ref) => {
        const mcp = useMcpManagement(isOpen);
        const { showToast } = useToast();

        const [view, setView] = useState<McpPanelView>('main');
        const [subTab, setSubTab] = useState<McpSubTab>('tokens');
        const [selectedAuditTokenId, setSelectedAuditTokenId] = useState('');
        const [hasCopiedSecret, setHasCopiedSecret] = useState(false);
        const [lastCreatedTokenId, setLastCreatedTokenId] = useState<string | null>(null);
        const [revokeTarget, setRevokeTarget] = useState<McpToken | null>(null);
        const [isRevoking, setIsRevoking] = useState(false);
        const [secretDialog, setSecretDialog] = useState<{ token: McpToken; mode: McpSecretDialogMode } | null>(null);
        const closeSecretDialog = useCallback(() => setSecretDialog(null), []);
        const [tokenOverrides, setTokenOverrides] = useState<Record<string, McpToken>>({});
        const [formResetSignal, setFormResetSignal] = useState(0);

        useEffect(() => {
            onViewChange?.(view);
        }, [view, onViewChange]);

        // Clear transient dialogs and local overrides when panel closes.
        useEffect(() => {
            if (!isOpen) {
                setSecretDialog(null);
                setRevokeTarget(null);
                setTokenOverrides({});
                setHasCopiedSecret(false);
                setLastCreatedTokenId(null);
                setView('main');
            }
        }, [isOpen]);

        // Clear local overrides once the authoritative token list updates.
        useEffect(() => {
            setTokenOverrides({});
        }, [mcp.tokens]);

        // Clear form drafts and transient UI state on account/session change.
        useEffect(() => {
            const onSessionChange = () => {
                setFormResetSignal(prev => prev + 1);
                setSelectedAuditTokenId('');
                setRevokeTarget(null);
                setSecretDialog(null);
                setTokenOverrides({});
                setHasCopiedSecret(false);
                setLastCreatedTokenId(null);
                setView('main');
            };
            window.addEventListener(SESSION_CHANGED, onSessionChange);
            window.addEventListener('auth:expired', onSessionChange);
            window.addEventListener('storage', onSessionChange);
            return () => {
                window.removeEventListener(SESSION_CHANGED, onSessionChange);
                window.removeEventListener('auth:expired', onSessionChange);
                window.removeEventListener('storage', onSessionChange);
            };
        }, []);

        useEffect(() => {
            if (mcp.status === 'not_authenticated') {
                setFormResetSignal(prev => prev + 1);
                setRevokeTarget(null);
                setSecretDialog(null);
                setTokenOverrides({});
                setHasCopiedSecret(false);
                setLastCreatedTokenId(null);
                setView('main');
            }
        }, [mcp.status]);

        const leaveSecretView = () => {
            mcp.dismissSecret();
            setHasCopiedSecret(false);
            setLastCreatedTokenId(null);
            setView('main');
            setSubTab('tokens');
        };

        const cleanupAndProceed = (proceed: () => void) => {
            setSecretDialog(null);
            setRevokeTarget(null);
            if (view === 'secret_reveal' || mcp.secret) {
                mcp.dismissSecret();
                setHasCopiedSecret(false);
                setLastCreatedTokenId(null);
            }
            proceed();
        };

        useImperativeHandle(
            ref,
            () => ({
                handleEscape: () => {
                    if (secretDialog) {
                        setSecretDialog(null);
                        return true;
                    }
                    if (revokeTarget) {
                        if (!isRevoking) setRevokeTarget(null);
                        return true;
                    }
                    if (view === 'secret_reveal') {
                        leaveSecretView();
                        return true;
                    }
                    if (view === 'create') {
                        if (mcp.status !== 'loading') setView('main');
                        return true;
                    }
                    return false;
                },
                requestProtectedExit: (proceed: () => void) => {
                    cleanupAndProceed(proceed);
                },
            }),
            [secretDialog, revokeTarget, isRevoking, view, mcp.secret, mcp.status],
        );

        const mappedError = useMemo(() => mapMcpError(mcp.error), [mcp.error]);

        const displayTokens = useMemo(
            () => mcp.tokens.map(token => tokenOverrides[token.id] ?? token),
            [mcp.tokens, tokenOverrides],
        );

        const createdTokenRecord = useMemo(() => {
            const targetId = mcp.secretTokenId || lastCreatedTokenId;
            if (!targetId) return null;
            return displayTokens.find(t => t.id === targetId) ?? null;
        }, [mcp.secretTokenId, lastCreatedTokenId, displayTokens]);

        const handleCreateSubmit = async (input: McpCreateToken): Promise<boolean> => {
            const ok = await mcp.create(input);
            const latest = mcpManagement.getSnapshot();
            if (ok) {
                setHasCopiedSecret(false);
                setLastCreatedTokenId(latest.secretTokenId);
                setView('secret_reveal');
                return true;
            }
            const latestErr = mapMcpError(latest.error);
            if (latestErr) {
                if (latestErr.target === 'toast' || latestErr.target === 'banner') {
                    showToast(latestErr.message, latestErr.toastType);
                }
                if (latestErr.shouldRefreshSources) {
                    void mcp.refresh();
                }
            }
            return false;
        };

        const handleConfirmRevoke = async () => {
            if (!revokeTarget || isRevoking) return;
            const targetId = revokeTarget.id;
            setIsRevoking(true);
            try {
                const ok = await mcp.revoke(targetId);
                if (ok) {
                    setRevokeTarget(null);
                    showToast('已撤销令牌', 'success');
                } else {
                    const latest = mcpManagement.getSnapshot();
                    const err = mapMcpError(latest.error);
                    setRevokeTarget(null);
                    if (latest.error?.code === 'token_not_found') {
                        showToast('该令牌已不存在', 'warning');
                        void mcp.refresh();
                    } else if (err) {
                        showToast(err.message, err.toastType);
                    } else {
                        showToast('撤销令牌失败，请重试', 'error');
                    }
                }
            } finally {
                setIsRevoking(false);
            }
        };

        const handleAuditFilterChange = (tokenId: string) => {
            setSelectedAuditTokenId(tokenId);
            void mcp.loadAudits({ token_id: tokenId || undefined, limit: 50 }, false);
        };

        const handleAuditRefresh = () => {
            void mcp.loadAudits({ token_id: selectedAuditTokenId || undefined, limit: 50 }, false);
        };

        const handleAuditLoadMore = () => {
            if (mcp.audits.next_before === null) return;
            void mcp.loadAudits(
                {
                    token_id: selectedAuditTokenId || undefined,
                    limit: 50,
                    before: mcp.audits.next_before,
                },
                true,
            );
        };

        const isBusy = mcp.status === 'loading';
        const hasRetainedData = Boolean(mcp.capabilities || mcp.tokens.length > 0 || mcp.audits.items.length > 0);

        if (mcp.status === 'not_authenticated') {
            return (
                <div className={`rounded-2xl bg-slate-50 border border-slate-100 p-6 text-center space-y-2 ${className}`}>
                    <AlertCircle size={22} className="mx-auto text-amber-500" />
                    <p className="text-sm font-semibold text-slate-700">登录状态已失效，请重新登录</p>
                </div>
            );
        }

        if (view === 'create') {
            return (
                <div className={className}>
                    <McpCreateTokenView
                        capabilities={mcp.capabilities}
                        isSubmitting={isBusy}
                        serverError={mcp.status === 'error' ? mappedError : null}
                        resetSignal={formResetSignal}
                        onBack={() => setView('main')}
                        onSubmit={handleCreateSubmit}
                    />
                </div>
            );
        }

        if (view === 'secret_reveal') {
            return (
                <div className={className}>
                    <McpSecretRevealView
                        secret={mcp.secret}
                        token={createdTokenRecord}
                        hasCopied={hasCopiedSecret}
                        onCopySuccess={() => setHasCopiedSecret(true)}
                        onRequestDone={leaveSecretView}
                        showToast={showToast}
                    />
                </div>
            );
        }

        return (
            <div className={`space-y-4 ${className}`}>
                {/* Top connection address & collapsible examples */}
                <McpConnectionCard
                    endpoint={mcp.capabilities?.endpoint ?? mcp.examples?.endpoint ?? '/mcp'}
                    examples={mcp.examples}
                    isLoading={isBusy}
                    onRequestExamples={() => void mcp.refresh()}
                    showToast={showToast}
                />

                {/* Error banner (distinct from retained prior rows) */}
                {mcp.status === 'error' && mappedError ? (
                    <div
                        role="alert"
                        className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                        <div className="min-w-0">
                            <p className="text-xs font-medium text-rose-700">{mappedError.message}</p>
                            {hasRetainedData ? (
                                <p className="text-[11px] text-rose-500 mt-0.5">
                                    以下为此前加载的数据，可能不是最新结果
                                </p>
                            ) : null}
                        </div>
                        <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void mcp.refresh()}
                            className="min-h-9 shrink-0 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                        >
                            <RefreshCw size={12} />
                            <span>重试</span>
                        </button>
                    </div>
                ) : null}

                {/* Sub-navigation bar: Tokens / Audits + Create CTA */}
                <div className="flex items-center justify-between gap-2">
                    <div
                        role="tablist"
                        aria-label="MCP 管理视图"
                        className="inline-flex rounded-xl bg-slate-100 p-1 gap-1"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={subTab === 'tokens'}
                            onClick={() => setSubTab('tokens')}
                            className={`min-h-10 sm:min-h-8 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                subTab === 'tokens'
                                    ? 'bg-white text-slate-800 shadow-sm'
                                    : 'text-slate-500 hover:text-slate-700'
                            }`}
                        >
                            令牌
                            {mcp.tokens.length > 0 ? (
                                <span className="ml-1 text-[11px] text-slate-400">{mcp.tokens.length}</span>
                            ) : null}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={subTab === 'audits'}
                            onClick={() => setSubTab('audits')}
                            className={`min-h-10 sm:min-h-8 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                subTab === 'audits'
                                    ? 'bg-white text-slate-800 shadow-sm'
                                    : 'text-slate-500 hover:text-slate-700'
                            }`}
                        >
                            记录
                        </button>
                    </div>

                    <button
                        type="button"
                        disabled={isBusy || !mcp.capabilities}
                        onClick={() => setView('create')}
                        className="min-h-11 sm:min-h-9 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 transition-colors shrink-0 disabled:opacity-50"
                    >
                        <Plus size={15} />
                        <span>新建令牌</span>
                    </button>
                </div>

                {/* Initial loading state */}
                {isBusy && !hasRetainedData ? (
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
                        <Loader2 size={16} className="animate-spin text-blue-600" />
                        <span>正在加载…</span>
                    </div>
                ) : subTab === 'tokens' ? (
                    <McpTokenList
                        tokens={displayTokens}
                        sources={mcp.capabilities?.sources ?? []}
                        isBusy={isBusy}
                        onCreateClick={() => setView('create')}
                        onCopyClick={token => setSecretDialog({ token, mode: 'reveal' })}
                        onBackfillClick={token => setSecretDialog({ token, mode: 'backfill' })}
                        onRevokeClick={token => setRevokeTarget(token)}
                    />
                ) : (
                    <McpAuditList
                        audits={mcp.audits}
                        tokens={displayTokens}
                        selectedTokenId={selectedAuditTokenId}
                        isLoading={isBusy}
                        onFilterChange={handleAuditFilterChange}
                        onRefresh={handleAuditRefresh}
                        onLoadMore={handleAuditLoadMore}
                    />
                )}

                {/* Copy / reveal & legacy backfill dialog (z-[160]) */}
                <McpTokenSecretDialog
                    isOpen={Boolean(secretDialog)}
                    mode={secretDialog?.mode ?? 'reveal'}
                    token={secretDialog?.token ?? null}
                    onClose={closeSecretDialog}
                    onSwitchMode={nextMode =>
                        setSecretDialog(prev => (prev ? { ...prev, mode: nextMode } : null))
                    }
                    onBackfillSuccess={updatedToken => {
                        setTokenOverrides(prev => ({ ...prev, [updatedToken.id]: updatedToken }));
                        void mcp.refresh();
                    }}
                    onNeedRefresh={() => void mcp.refresh()}
                    showToast={showToast}
                />

                {/* Revoke confirmation dialog (z-[160]) */}
                <McpConfirmDialog
                    isOpen={Boolean(revokeTarget)}
                    title={revokeTarget ? `撤销令牌「${revokeTarget.name}」？` : '撤销令牌？'}
                    message="撤销后该令牌立即失效，且无法恢复。"
                    confirmLabel="确认撤销"
                    cancelLabel="取消"
                    isDanger
                    isSubmitting={isRevoking}
                    onCancel={() => {
                        if (!isRevoking) setRevokeTarget(null);
                    }}
                    onConfirm={() => void handleConfirmRevoke()}
                />
            </div>
        );
    },
);

McpSettingsPanel.displayName = 'McpSettingsPanel';
