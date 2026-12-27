import { usePlaybackTransportMode } from '../hooks/usePlaybackTransportMode';
import React, { useState, useEffect, useRef, useId, useCallback } from 'react';
import { X, Key, Loader2 } from 'lucide-react';
import { apiClient } from '../utils/apiClient';
import { useToast } from '../contexts/ToastContext';
import { McpSettingsPanel, type McpPanelHandle, type McpPanelView } from './mcp/McpSettingsPanel';
import { ExternalSourcesPanel } from './settings/ExternalSourcesPanel';

export type SettingsTab = 'general' | 'external' | 'mcp';

const SETTINGS_TABS: ReadonlyArray<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: '常规' },
    { id: 'external', label: '外部源' },
    { id: 'mcp', label: 'AI 与 MCP' },
];

export interface SettingsModalProps {
    onClose: () => void;
    user?: any;
    initialTab?: SettingsTab;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose, initialTab = 'general' }) => {
    const { isProxyEnabled, setProxyEnabled } = usePlaybackTransportMode();
    const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
    const [isDesktop, setIsDesktop] = useState<boolean>(() =>
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            ? window.matchMedia('(min-width: 768px)').matches
            : false,
    );
    const activeTabRef = useRef<SettingsTab>(activeTab);
    activeTabRef.current = activeTab;
    const mcpPanelRef = useRef<McpPanelHandle>(null);
    const contentScrollRef = useRef<HTMLDivElement>(null);
    const tabRefs = useRef<Record<SettingsTab, HTMLButtonElement | null>>({
        general: null,
        external: null,
        mcp: null,
    });

    const dialogRef = useRef<HTMLDivElement>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const titleId = useId();
    const hintId = useId();

    const resetContentScroll = useCallback(() => {
        const el = contentScrollRef.current;
        if (!el) return;
        if (typeof el.scrollTo === 'function') {
            el.scrollTo({ top: 0 });
        } else {
            el.scrollTop = 0;
        }
    }, []);

    const handleMcpViewChange = useCallback((_view: McpPanelView) => {
        resetContentScroll();
    }, [resetContentScroll]);

    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
        const mql = window.matchMedia('(min-width: 768px)');
        const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
        setIsDesktop(mql.matches);
        if (typeof mql.addEventListener === 'function') {
            mql.addEventListener('change', onChange);
            return () => mql.removeEventListener('change', onChange);
        }
        mql.addListener(onChange);
        return () => mql.removeListener(onChange);
    }, []);

    useEffect(() => {
        resetContentScroll();
    }, [activeTab, resetContentScroll]);

    const requestClose = () => {
        if (activeTabRef.current === 'mcp' && mcpPanelRef.current) {
            mcpPanelRef.current.requestProtectedExit(() => onCloseRef.current());
            return;
        }
        onCloseRef.current();
    };

    const requestTabChange = (nextTab: SettingsTab, focusTarget = false) => {
        if (nextTab === activeTab) {
            if (focusTarget) tabRefs.current[nextTab]?.focus();
            return;
        }
        const applyChange = () => {
            setActiveTab(nextTab);
            if (focusTarget) tabRefs.current[nextTab]?.focus();
        };
        if (activeTab === 'mcp' && mcpPanelRef.current) {
            mcpPanelRef.current.requestProtectedExit(applyChange);
            return;
        }
        applyChange();
    };

    const handleTabListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        const currentIndex = SETTINGS_TABS.findIndex(tab => tab.id === activeTab);
        if (currentIndex < 0) return;

        let nextIndex: number | null = null;
        if (event.key === 'Home') {
            nextIndex = 0;
        } else if (event.key === 'End') {
            nextIndex = SETTINGS_TABS.length - 1;
        } else if (isDesktop && event.key === 'ArrowDown') {
            nextIndex = (currentIndex + 1) % SETTINGS_TABS.length;
        } else if (isDesktop && event.key === 'ArrowUp') {
            nextIndex = (currentIndex - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
        } else if (!isDesktop && event.key === 'ArrowRight') {
            nextIndex = (currentIndex + 1) % SETTINGS_TABS.length;
        } else if (!isDesktop && event.key === 'ArrowLeft') {
            nextIndex = (currentIndex - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
        }

        if (nextIndex === null) return;
        event.preventDefault();
        requestTabChange(SETTINGS_TABS[nextIndex].id, true);
    };

    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        const panel = dialogRef.current;
        const focusable = () =>
            Array.from<HTMLElement>(
                panel?.querySelectorAll<HTMLElement>(
                    'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]',
                ) || [],
            ).filter(el => el.getClientRects().length > 0);
        focusable()[0]?.focus();
        const keydown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                if (activeTabRef.current === 'mcp' && mcpPanelRef.current?.handleEscape()) {
                    return;
                }
                requestClose();
            }
            if (event.key === 'Tab') {
                const items = focusable();
                const first = items[0],
                    last = items[items.length - 1];
                if (!first) {
                    event.preventDefault();
                    panel?.focus();
                } else if (
                    event.shiftKey &&
                    (document.activeElement === first || !panel?.contains(document.activeElement))
                ) {
                    event.preventDefault();
                    last.focus();
                } else if (
                    !event.shiftKey &&
                    (document.activeElement === last || !panel?.contains(document.activeElement))
                ) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };
        document.addEventListener('keydown', keydown, true);
        return () => {
            document.removeEventListener('keydown', keydown, true);
            if (previous?.isConnected) previous.focus();
        };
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

    const activeTabLabel = activeTab === 'general' ? '常规' : activeTab === 'external' ? '外部源' : 'AI 与 MCP';

    return (
        <div className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center sm:p-4">
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={requestClose} />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                className="mobile-mcp-settings-dialog relative bg-white rounded-t-3xl sm:rounded-3xl shadow-xl w-full sm:max-w-[680px] md:max-w-[840px] max-h-[90dvh] sm:h-[min(640px,85dvh)] sm:max-h-[85dvh] flex flex-col md:flex-row overflow-hidden pb-[env(safe-area-inset-bottom)] sm:pb-0"
            >
                <div aria-hidden="true" className="sm:hidden w-9 h-1 rounded-full bg-slate-200 mx-auto mt-3 shrink-0" />

                <div className="mobile-mcp-settings-header shrink-0 border-b border-slate-100 px-6 pt-4 pb-3.5 sm:pt-5 md:w-[200px] md:bg-slate-50/80 md:border-r md:border-slate-100 md:border-b-0 md:px-3 md:py-5 md:flex md:flex-col md:overflow-y-auto">
                    <div className="flex items-center justify-between md:block">
                        <h2 id={titleId} className="text-lg font-bold text-slate-800 md:px-3 md:mb-4">设置</h2>
                        <button
                            type="button"
                            aria-label="关闭设置"
                            onClick={requestClose}
                            className="md:hidden min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    <div
                        role="tablist"
                        aria-label="设置分类"
                        aria-orientation={isDesktop ? 'vertical' : 'horizontal'}
                        onKeyDown={handleTabListKeyDown}
                        className="mt-3 grid grid-cols-3 rounded-xl bg-slate-100 p-1 gap-1 md:mt-0 md:flex md:flex-col md:gap-1 md:bg-transparent md:p-0"
                    >
                        {SETTINGS_TABS.map(tab => {
                            const isSelected = activeTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    ref={el => { tabRefs.current[tab.id] = el; }}
                                    type="button"
                                    role="tab"
                                    id={`${titleId}-tab-${tab.id}`}
                                    aria-selected={isSelected}
                                    aria-controls={`${titleId}-panel-${tab.id}`}
                                    onClick={() => requestTabChange(tab.id)}
                                    className={`min-h-11 sm:min-h-9 md:min-h-10 w-full rounded-lg md:rounded-xl md:px-3 md:py-2 flex items-center justify-center md:justify-start gap-2.5 text-xs sm:text-sm md:text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
                                        isSelected
                                            ? 'bg-white text-slate-800 shadow-sm font-semibold md:bg-blue-50 md:text-blue-600 md:shadow-none md:ring-1 md:ring-inset md:ring-blue-100'
                                            : 'text-slate-500 hover:text-slate-700 font-semibold md:font-medium md:text-slate-600 md:hover:bg-slate-100/80 md:hover:text-slate-900'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Right Content Area */}
                <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-white">
                    <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-slate-100 shrink-0">
                        <span className="text-base font-bold text-slate-800">{activeTabLabel}</span>
                        <button
                            type="button"
                            aria-label="关闭设置"
                            onClick={requestClose}
                            className="min-h-9 min-w-9 flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    <div
                        ref={contentScrollRef}
                        className="mobile-mcp-settings-body flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 sm:py-6 md:px-6 md:py-5"
                    >
                        {activeTab === 'general' ? (
                            <div
                                id={`${titleId}-panel-general`}
                                role="tabpanel"
                                aria-labelledby={`${titleId}-tab-general`}
                                className="md:max-w-[520px]"
                            >
                                <section aria-labelledby={hintId} className="mb-6">
                                    <h3 id={hintId} className="text-xs font-semibold text-slate-500 mb-3">播放与网络</h3>
                                    <div className="flex items-center justify-between gap-4 rounded-2xl bg-slate-50 p-4">
                                        <div><span id={`${hintId}-label`} className="text-sm font-semibold text-slate-800">中转播放模式</span><p id={`${hintId}-help`} className="text-xs text-slate-500 mt-1.5">播放不畅时可尝试开启</p></div>
                                        <button type="button" role="switch" aria-checked={isProxyEnabled} aria-labelledby={`${hintId}-label`} aria-describedby={`${hintId}-help`} onClick={() => setProxyEnabled(!isProxyEnabled)} className={`relative shrink-0 w-11 h-6 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500 ${isProxyEnabled ? 'bg-blue-600' : 'bg-slate-300'}`}><span aria-hidden="true" className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${isProxyEnabled ? 'translate-x-5' : ''}`} /></button>
                                    </div>
                                </section>
                                <section aria-labelledby={`${titleId}-password-heading`} className="border-t border-slate-100 pt-4">
                                    <h3 id={`${titleId}-password-heading`} className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                                        <Key size={16} className="text-blue-500 shrink-0" />
                                        修改密码
                                    </h3>
                                    <form onSubmit={handlePasswordChange} className="mt-4 space-y-4">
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
                                </section>
                            </div>
                        ) : activeTab === 'external' ? (
                            <div
                                id={`${titleId}-panel-external`}
                                role="tabpanel"
                                aria-labelledby={`${titleId}-tab-external`}
                            >
                                <ExternalSourcesPanel isOpen={activeTab === 'external'} />
                            </div>
                        ) : (
                            <div
                                id={`${titleId}-panel-mcp`}
                                role="tabpanel"
                                aria-labelledby={`${titleId}-tab-mcp`}
                            >
                                <McpSettingsPanel
                                    ref={mcpPanelRef}
                                    isOpen={activeTab === 'mcp'}
                                    onViewChange={handleMcpViewChange}
                                />
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
