import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Check, Copy, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, X } from 'lucide-react';
import { McpError, mcpClient } from '../../utils/mcpClient';
import { SESSION_CHANGED } from '../../utils/profileEvents';
import type { McpToken } from '../../types';
import type { ToastType } from '../common/Toast';
import {
    MCP_SECRET_REVEAL_TIMEOUT_MS,
    copyTextWithFallback,
    mapSecretActionError,
    selectElementContents,
    validateAgentTokenSecretInput,
    type MappedSecretActionError,
} from './mcpUiModel';

export type McpSecretDialogMode = 'reveal' | 'backfill';

export interface McpTokenSecretDialogProps {
    isOpen: boolean;
    mode: McpSecretDialogMode;
    token: McpToken | null;
    onClose: () => void;
    onSwitchMode: (mode: McpSecretDialogMode) => void;
    onBackfillSuccess: (updatedToken: McpToken) => void;
    onNeedRefresh: () => void;
    showToast: (message: string, type?: ToastType) => void;
}

export const McpTokenSecretDialog: React.FC<McpTokenSecretDialogProps> = ({
    isOpen,
    mode,
    token,
    onClose,
    onSwitchMode,
    onBackfillSuccess,
    onNeedRefresh,
    showToast,
}) => {
    const titleId = useId();
    const descId = useId();
    const passwordInputRef = useRef<HTMLInputElement>(null);
    const backfillInputRef = useRef<HTMLInputElement>(null);
    const secretBoxRef = useRef<HTMLDivElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [backfillSecret, setBackfillSecret] = useState('');
    const [showBackfillSecret, setShowBackfillSecret] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
    const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
    const [secretAutoCleared, setSecretAutoCleared] = useState(false);
    const [errorState, setErrorState] = useState<MappedSecretActionError | null>(null);

    const clearRevealTimer = useCallback(() => {
        if (timerRef.current !== null) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    }, []);

    const clearSensitiveState = useCallback(() => {
        abortRef.current?.abort();
        abortRef.current = null;
        clearRevealTimer();
        setPassword('');
        setShowPassword(false);
        setBackfillSecret('');
        setShowBackfillSecret(false);
        setRevealedSecret(null);
        setCopyState('idle');
        setSecretAutoCleared(false);
        setErrorState(null);
        setIsSubmitting(false);
    }, [clearRevealTimer]);

    const handleClose = useCallback(() => {
        clearSensitiveState();
        onClose();
    }, [clearSensitiveState, onClose]);

    // Reset sensitive fields whenever dialog opens/closes, switches mode, or changes target token.
    useEffect(() => {
        clearSensitiveState();
        if (!isOpen || !token) return;
        const focusTimer = setTimeout(() => {
            if (mode === 'backfill') {
                backfillInputRef.current?.focus();
            } else {
                passwordInputRef.current?.focus();
            }
        }, 0);
        return () => clearTimeout(focusTimer);
    }, [isOpen, mode, token?.id, clearSensitiveState]);

    // Clear sensitive inputs and abort in-flight calls on session/account change, visibility hide, or unmount.
    useEffect(() => {
        if (!isOpen) return;
        const onSecurityReset = () => {
            clearSensitiveState();
            onClose();
        };
        const onVisibilityChange = () => {
            if (document.visibilityState !== 'visible') {
                clearSensitiveState();
                onClose();
            }
        };
        window.addEventListener(SESSION_CHANGED, onSecurityReset);
        window.addEventListener('auth:expired', onSecurityReset);
        window.addEventListener('storage', onSecurityReset);
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => {
            window.removeEventListener(SESSION_CHANGED, onSecurityReset);
            window.removeEventListener('auth:expired', onSecurityReset);
            window.removeEventListener('storage', onSecurityReset);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            clearSensitiveState();
        };
    }, [isOpen, clearSensitiveState, onClose]);

    // Auto-select revealed secret text when clipboard copy fails so manual copy is one keypress away.
    useEffect(() => {
        if (revealedSecret && copyState === 'manual') {
            selectElementContents(secretBoxRef.current);
        }
    }, [revealedSecret, copyState]);

    const startRevealAutoClearTimer = useCallback(() => {
        clearRevealTimer();
        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            setRevealedSecret(null);
            setCopyState('idle');
            setSecretAutoCleared(true);
        }, MCP_SECRET_REVEAL_TIMEOUT_MS);
    }, [clearRevealTimer]);

    const handleManualOrRetryCopy = async () => {
        if (!revealedSecret) return;
        const ok = await copyTextWithFallback(revealedSecret, secretBoxRef.current);
        if (ok) {
            setCopyState('copied');
            showToast('已复制完整令牌', 'success');
        } else {
            setCopyState('manual');
            showToast('自动复制失败，请手动选中下方令牌复制', 'warning');
        }
    };

    const handleRevealSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!token || isSubmitting) return;
        if (!password) {
            setErrorState({ field: 'password', message: '请输入当前账号密码' });
            passwordInputRef.current?.focus();
            return;
        }

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setIsSubmitting(true);
        setErrorState(null);
        setSecretAutoCleared(false);

        try {
            const result = await mcpClient.reveal(token.id, { password }, controller.signal);
            if (controller.signal.aborted) return;

            setPassword('');
            setShowPassword(false);
            setRevealedSecret(result.secret);
            startRevealAutoClearTimer();

            const copied = await copyTextWithFallback(result.secret);
            if (controller.signal.aborted) return;

            if (copied) {
                setCopyState('copied');
                showToast('已复制完整令牌', 'success');
            } else {
                setCopyState('manual');
                showToast('自动复制失败，请手动选中下方令牌复制', 'warning');
            }
        } catch (err) {
            if (controller.signal.aborted) return;
            const mcpErr = err instanceof McpError ? err : new McpError('network');
            const mapped = mapSecretActionError({ kind: mcpErr.kind, code: mcpErr.code, status: mcpErr.status });
            if (!mapped || mapped.isStale) return;

            if (mapped.shouldRefreshList) {
                onNeedRefresh();
            }
            if (mapped.isAuthExpired) {
                showToast(mapped.message, 'warning');
                handleClose();
                return;
            }
            setErrorState(mapped);
            if (mapped.field === 'password') {
                setPassword('');
                passwordInputRef.current?.focus();
            }
        } finally {
            if (abortRef.current === controller) {
                abortRef.current = null;
                setIsSubmitting(false);
            }
        }
    };

    const handleBackfillSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!token || isSubmitting) return;

        const secretCheck = validateAgentTokenSecretInput(backfillSecret);
        if (!secretCheck.valid) {
            setErrorState({ field: 'secret', message: secretCheck.error ?? '请输入有效的令牌原文' });
            backfillInputRef.current?.focus();
            return;
        }
        if (!password) {
            setErrorState({ field: 'password', message: '请输入当前账号密码' });
            passwordInputRef.current?.focus();
            return;
        }

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setIsSubmitting(true);
        setErrorState(null);

        try {
            const updatedToken = await mcpClient.backfill(
                token.id,
                { password, secret: backfillSecret },
                controller.signal,
            );
            if (controller.signal.aborted) return;

            clearSensitiveState();
            onBackfillSuccess(updatedToken);
            showToast('已补录令牌原文，现在可验证密码复制', 'success');
            onClose();
        } catch (err) {
            if (controller.signal.aborted) return;
            const mcpErr = err instanceof McpError ? err : new McpError('network');
            const mapped = mapSecretActionError({ kind: mcpErr.kind, code: mcpErr.code, status: mcpErr.status });
            if (!mapped || mapped.isStale) return;

            if (mapped.shouldRefreshList) {
                onNeedRefresh();
            }
            if (mapped.isAuthExpired) {
                showToast(mapped.message, 'warning');
                handleClose();
                return;
            }
            setErrorState(mapped);
            if (mapped.field === 'password') {
                setPassword('');
                passwordInputRef.current?.focus();
            } else if (mapped.field === 'secret') {
                backfillInputRef.current?.focus();
            }
        } finally {
            if (abortRef.current === controller) {
                abortRef.current = null;
                setIsSubmitting(false);
            }
        }
    };

    if (!isOpen || !token) return null;

    const isRevealMode = mode === 'reveal';

    return (
        <div
            className="fixed inset-0 z-[160] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descId}
        >
            <div
                className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]"
                onClick={handleClose}
            />
            <div className="relative w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-slate-100">
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                            {isRevealMode ? <ShieldCheck size={18} /> : <KeyRound size={18} />}
                        </div>
                        <div className="min-w-0">
                            <h3 id={titleId} className="text-sm font-bold text-slate-800">
                                {isRevealMode ? '复制令牌' : '补录旧令牌原文'}
                            </h3>
                            <p id={descId} className="mt-0.5 text-xs text-slate-500 truncate">
                                令牌：{token.name}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="关闭弹窗"
                        onClick={handleClose}
                        className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 inline-flex items-center justify-center transition-colors shrink-0"
                    >
                        <X size={16} />
                    </button>
                </div>

                {isRevealMode ? (
                    revealedSecret ? (
                        <div className="mt-4 space-y-3.5">
                            {copyState === 'copied' ? (
                                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-xs text-emerald-800 flex items-start gap-2">
                                    <Check size={15} className="shrink-0 mt-0.5 text-emerald-600" />
                                    <span>完整令牌已复制到剪贴板，明文将在 60 秒后或关闭弹窗时自动清除。</span>
                                </div>
                            ) : (
                                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-800 flex items-start gap-2">
                                    <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                                    <span>自动复制失败，请手动选中下方完整令牌并复制（60 秒后或关闭时自动清除）。</span>
                                </div>
                            )}

                            <div
                                ref={secretBoxRef}
                                className="font-mono text-xs sm:text-sm break-all bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 select-all"
                            >
                                {revealedSecret}
                            </div>

                            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={handleClose}
                                    className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                                >
                                    完成并清除
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleManualOrRetryCopy()}
                                    className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                                >
                                    {copyState === 'copied' ? <Check size={14} /> : <Copy size={14} />}
                                    <span>{copyState === 'copied' ? '再次复制' : '重试复制'}</span>
                                </button>
                            </div>
                        </div>
                    ) : secretAutoCleared ? (
                        <div className="mt-4 space-y-4">
                            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 leading-relaxed">
                                明文已自动清除（为保障安全，仅短暂展示）。如需再次复制，请重新验证当前账号密码。
                            </div>
                            <div className="flex items-center justify-end gap-2.5">
                                <button
                                    type="button"
                                    onClick={handleClose}
                                    className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                                >
                                    关闭
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSecretAutoCleared(false);
                                        setTimeout(() => passwordInputRef.current?.focus(), 0);
                                    }}
                                    className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                                >
                                    重新验证
                                </button>
                            </div>
                        </div>
                    ) : (
                        <form onSubmit={e => void handleRevealSubmit(e)} className="mt-4 space-y-3.5">
                            <p className="text-xs leading-relaxed text-slate-500">
                                请输入当前登录账号的密码以验证本人身份，验证通过后将复制完整令牌原文。
                            </p>

                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                    当前账号密码
                                </label>
                                <div className="relative">
                                    <input
                                        ref={passwordInputRef}
                                        type={showPassword ? 'text' : 'password'}
                                        value={password}
                                        disabled={isSubmitting}
                                        autoComplete="current-password"
                                        placeholder="输入当前登录密码"
                                        onChange={e => {
                                            setPassword(e.target.value);
                                            if (errorState?.field === 'password') setErrorState(null);
                                        }}
                                        className="w-full min-h-11 sm:min-h-10 rounded-xl bg-slate-50 border border-slate-200 pl-3.5 pr-10 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-60"
                                    />
                                    <button
                                        type="button"
                                        tabIndex={-1}
                                        aria-label={showPassword ? '隐藏密码' : '显示密码'}
                                        onClick={() => setShowPassword(prev => !prev)}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600 inline-flex items-center justify-center"
                                    >
                                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                                    </button>
                                </div>
                            </div>

                            {errorState ? (
                                <div
                                    role="alert"
                                    className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2.5 text-xs text-rose-700 space-y-2"
                                >
                                    <p className="leading-relaxed">{errorState.message}</p>
                                    {errorState.canOfferBackfill ? (
                                        <button
                                            type="button"
                                            onClick={() => onSwitchMode('backfill')}
                                            className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors"
                                        >
                                            去补录旧令牌原文
                                        </button>
                                    ) : null}
                                </div>
                            ) : null}

                            <div className="pt-1 flex items-center justify-end gap-2.5">
                                <button
                                    type="button"
                                    onClick={handleClose}
                                    className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                                >
                                    取消
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                                >
                                    {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
                                    <span>{isSubmitting ? '验证中…' : '验证并复制'}</span>
                                </button>
                            </div>
                        </form>
                    )
                ) : (
                    <form onSubmit={e => void handleBackfillSubmit(e)} className="mt-4 space-y-3.5">
                        <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2.5 text-xs text-slate-600 leading-relaxed">
                            该旧令牌创建时尚未保存密文，服务端仅保留摘要，无法从摘要还原原文。若您仍持有完整原文，可在此验证密码后主动补录，补录后即可随时再次复制。
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                原始令牌（mcpa_ 开头）
                            </label>
                            <div className="relative">
                                <input
                                    ref={backfillInputRef}
                                    type={showBackfillSecret ? 'text' : 'password'}
                                    value={backfillSecret}
                                    disabled={isSubmitting}
                                    autoComplete="off"
                                    spellCheck={false}
                                    placeholder="粘贴完整 mcpa_... 原文"
                                    onChange={e => {
                                        setBackfillSecret(e.target.value);
                                        if (errorState?.field === 'secret') setErrorState(null);
                                    }}
                                    className="w-full min-h-11 sm:min-h-10 rounded-xl bg-slate-50 border border-slate-200 pl-3.5 pr-10 py-2 font-mono text-xs sm:text-sm text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-60"
                                />
                                <button
                                    type="button"
                                    tabIndex={-1}
                                    aria-label={showBackfillSecret ? '隐藏令牌原文' : '显示令牌原文'}
                                    onClick={() => setShowBackfillSecret(prev => !prev)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600 inline-flex items-center justify-center"
                                >
                                    {showBackfillSecret ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                当前账号密码
                            </label>
                            <div className="relative">
                                <input
                                    ref={passwordInputRef}
                                    type={showPassword ? 'text' : 'password'}
                                    value={password}
                                    disabled={isSubmitting}
                                    autoComplete="current-password"
                                    placeholder="输入当前登录密码"
                                    onChange={e => {
                                        setPassword(e.target.value);
                                        if (errorState?.field === 'password') setErrorState(null);
                                    }}
                                    className="w-full min-h-11 sm:min-h-10 rounded-xl bg-slate-50 border border-slate-200 pl-3.5 pr-10 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-60"
                                />
                                <button
                                    type="button"
                                    tabIndex={-1}
                                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                                    onClick={() => setShowPassword(prev => !prev)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600 inline-flex items-center justify-center"
                                >
                                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                            </div>
                        </div>

                        {errorState ? (
                            <div
                                role="alert"
                                className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2.5 text-xs text-rose-700 leading-relaxed"
                            >
                                {errorState.message}
                            </div>
                        ) : null}

                        <div className="pt-1 flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={handleClose}
                                className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                            >
                                取消
                            </button>
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                            >
                                {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
                                <span>{isSubmitting ? '校验并保存…' : '验证并补录'}</span>
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
};
