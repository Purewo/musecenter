import React, { useEffect, useRef } from 'react';
import { Check, CheckCircle2, Copy, ShieldCheck } from 'lucide-react';
import type { McpToken } from '../../types';
import type { ToastType } from '../common/Toast';
import { copyTextWithFallback, formatTokenExpiryLabel, resolveTokenScopeDisplay } from './mcpUiModel';

export interface McpSecretRevealViewProps {
    /** Read directly from shared hook snapshot; never duplicate into persistent component state. */
    secret: string | null;
    token: McpToken | null;
    hasCopied: boolean;
    onCopySuccess: () => void;
    onRequestDone: () => void;
    showToast: (message: string, type?: ToastType) => void;
}

export const McpSecretRevealView: React.FC<McpSecretRevealViewProps> = ({
    secret,
    token,
    hasCopied,
    onCopySuccess,
    onRequestDone,
    showToast,
}) => {
    const headingRef = useRef<HTMLHeadingElement>(null);
    const secretBoxRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        headingRef.current?.focus();
    }, []);

    const handleCopySecret = async () => {
        if (!secret) return;
        const ok = await copyTextWithFallback(secret, secretBoxRef.current);
        if (ok) {
            onCopySuccess();
            showToast('密钥已复制', 'success');
        } else {
            showToast('自动复制失败，请手动选中复制', 'warning');
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex items-center gap-2">
                <CheckCircle2 size={20} className="text-emerald-600 shrink-0" />
                <h3 ref={headingRef} tabIndex={-1} className="text-base font-bold text-slate-800 focus:outline-none">
                    令牌已创建
                </h3>
            </div>

            {secret ? (
                <>
                    <div className="rounded-xl bg-blue-50 border border-blue-200/80 p-3 text-xs text-blue-800 flex items-start gap-2">
                        <ShieldCheck size={16} className="shrink-0 mt-0.5 text-blue-600" />
                        <span>令牌已加密保存，后续可在令牌列表中验证当前账号密码后再次复制；为保障安全，当前明文将在短时间后自动隐藏。</span>
                    </div>

                    <div className="space-y-2.5">
                        <div
                            ref={secretBoxRef}
                            className="font-mono text-sm break-all bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-slate-900 select-all"
                        >
                            {secret}
                        </div>
                        <button
                            type="button"
                            onClick={() => void handleCopySecret()}
                            className={`w-full min-h-11 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 ${
                                hasCopied
                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                            }`}
                        >
                            {hasCopied ? <Check size={16} /> : <Copy size={16} />}
                            <span>{hasCopied ? '已复制' : '复制密钥'}</span>
                        </button>
                    </div>
                </>
            ) : (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600">
                    当前明文已自动隐藏（为保障安全，仅短暂展示）。可在令牌列表中点击「复制令牌」并验证当前账号密码后再次获取。
                </div>
            )}

            {token ? (
                <div className="rounded-xl bg-slate-50 border border-slate-100 px-3.5 py-2.5 text-xs text-slate-600 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>
                        名称：<strong className="text-slate-800">{token.name}</strong>
                    </span>
                    <span>
                        {token.expires_at === null
                            ? '有效期：永久有效'
                            : formatTokenExpiryLabel(token.expires_at).replace('有效期至 ', '有效期至：')}
                    </span>
                    <span>
                        {(() => {
                            const scopeDisplay = resolveTokenScopeDisplay(token);
                            if (scopeDisplay.kind === 'account_library') {
                                return '曲库范围：默认全部账号可见曲库';
                            }
                            if (scopeDisplay.kind === 'legacy_empty') {
                                return `曲库范围：${scopeDisplay.summaryLabel}`;
                            }
                            return `已选目录：${token.scopes.length} 个`;
                        })()}
                    </span>
                </div>
            ) : null}

            <div className="pt-2 flex justify-end">
                <button
                    type="button"
                    onClick={onRequestDone}
                    className="w-full sm:w-auto min-h-11 sm:min-h-10 px-5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
                >
                    返回列表
                </button>
            </div>
        </div>
    );
};
