import { usePlaybackTransportMode } from '../hooks/usePlaybackTransportMode';
import React, { useState, useEffect, useRef, useId } from 'react';
import { X, Key, Loader2 } from 'lucide-react';
import { apiClient } from '../utils/apiClient';
import { useToast } from '../contexts/ToastContext';

export const SettingsModal: React.FC<{ onClose: () => void; user?: any }> = ({ onClose, user }) => {
    const { isProxyEnabled, setProxyEnabled } = usePlaybackTransportMode();
    const dialogRef = useRef<HTMLDivElement>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const titleId = useId();
    const hintId = useId();
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        const panel = dialogRef.current;
        const focusable = () => Array.from<HTMLElement>(panel?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary, [tabindex="0"]') || []).filter(el => el.getClientRects().length > 0);
        focusable()[0]?.focus();
        const keydown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCloseRef.current(); }
            if (event.key === 'Tab') {
                const items = focusable();
                const first = items[0], last = items[items.length - 1];
                if (!first) { event.preventDefault(); panel?.focus(); }
                else if (event.shiftKey && (document.activeElement === first || !panel?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
                else if (!event.shiftKey && (document.activeElement === last || !panel?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
            }
        };
        document.addEventListener('keydown', keydown, true);
        return () => { document.removeEventListener('keydown', keydown, true); if (previous?.isConnected) previous.focus(); };
    }, []);
    const { showToast } = useToast();

    // --- Profile State ---
    const [oldPassword, setOldPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handlePasswordChange = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!oldPassword || !newPassword) return showToast("请输入完整密码信息", "warning");

        setIsSubmitting(true);
        try {
            await apiClient.changePassword(oldPassword, newPassword);
            showToast("密码修改成功，请重新登录", "success");
            setTimeout(() => apiClient.logout(), 1500); // Trigger logout
        } catch (e: any) {
            showToast(e.message || "修改密码失败", "error");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center sm:p-4">
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
            <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="relative bg-white rounded-t-3xl sm:rounded-3xl shadow-xl w-full sm:max-w-[480px] max-h-[85dvh] flex flex-col pb-[env(safe-area-inset-bottom)]">
                <div aria-hidden="true" className="sm:hidden w-9 h-1 rounded-full bg-slate-200 mx-auto mt-3" />

                <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100">
                    <h2 id={titleId} className="text-lg font-bold text-slate-800">设置</h2>
                    <button type="button" aria-label="关闭设置" onClick={onClose} className="p-2 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-blue-500"><X size={20} /></button>
                </div>

                {/* Content */}
                <div className="p-6 overflow-y-auto">
                    <section aria-labelledby={hintId} className="mb-6">
                        <h3 id={hintId} className="text-xs font-semibold text-slate-500 mb-3">播放与网络</h3>
                        <div className="flex items-center justify-between gap-4 rounded-2xl bg-slate-50 p-4">
                            <div><span id={`${hintId}-label`} className="text-sm font-semibold text-slate-800">中转播放模式</span><p id={`${hintId}-help`} className="text-xs text-slate-500 mt-1.5">播放不畅时可尝试开启</p></div>
                            <button type="button" role="switch" aria-checked={isProxyEnabled} aria-labelledby={`${hintId}-label`} aria-describedby={`${hintId}-help`} onClick={() => setProxyEnabled(!isProxyEnabled)} className={`relative shrink-0 w-11 h-6 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500 ${isProxyEnabled ? 'bg-blue-600' : 'bg-slate-300'}`}><span aria-hidden="true" className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${isProxyEnabled ? 'translate-x-5' : ''}`} /></button>
                        </div>
                    </section>
                    <details className="border-t border-slate-100 pt-4">
                        <summary className="text-sm font-semibold text-slate-700 cursor-pointer rounded focus-visible:outline-blue-500">账号与安全</summary>
                        <h3 className="text-sm font-bold text-slate-800 mt-5 mb-4 flex items-center gap-2">
                            <Key size={16} className="text-blue-500" /> 修改密码
                        </h3>
                        <form onSubmit={handlePasswordChange} className="space-y-4">
                            <div>
                                <label htmlFor={`${titleId}-old`} className="block text-xs font-bold text-slate-500 mb-1">当前密码</label>
                                <input
                                    id={`${titleId}-old`} autoComplete="current-password" type="password"
                                    value={oldPassword}
                                    onChange={e => setOldPassword(e.target.value)}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors"
                                    placeholder="输入当前密码"
                                />
                            </div>
                            <div>
                                <label htmlFor={`${titleId}-new`} className="block text-xs font-bold text-slate-500 mb-1">新密码</label>
                                <input
                                    id={`${titleId}-new`} autoComplete="new-password" type="password"
                                    value={newPassword}
                                    onChange={e => setNewPassword(e.target.value)}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors"
                                    placeholder="输入新密码 (至少6位)"
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-sm shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                            >
                                {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : null}
                                确认修改
                            </button>
                        </form>
                    </details>
                </div>
            </div>
        </div>
    );
};
