import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Cloud, Loader2, RefreshCw, ShieldAlert, Unlink, Wifi, WifiOff, X } from 'lucide-react';
import { useExternalSources, useKugouStatus, useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { canConfigureKugouSource, validateKugouSourceAddress } from '../../utils/kugouSourceAddress';
import type { ProviderProbe } from '../../webUpgradeTypes';

interface MobileExternalSourcesSheetProps {
    isOpen: boolean;
    onClose: () => void;
    onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const MobileExternalSourcesSheet: React.FC<MobileExternalSourcesSheetProps> = props => {
    const { session } = useWebUpgrade();
    return <MobileExternalSourcesForm key={session.generation} {...props} />;
};

const MobileExternalSourcesForm: React.FC<MobileExternalSourcesSheetProps> = ({
    isOpen,
    onClose,
    onToast,
}) => {
    const core = useWebUpgrade();
    const sourcesQuery = useExternalSources(isOpen);
    const statusQuery = useKugouStatus(isOpen);

    const kugouSource = sourcesQuery.data?.list?.find(item => item.provider === 'kugou') ?? null;
    const canConfigure = canConfigureKugouSource(kugouSource);
    const [baseUrl, setBaseUrl] = useState('');
    const [urlTouched, setUrlTouched] = useState(false);
    const [probeResult, setProbeResult] = useState<ProviderProbe | null>(null);
    const [testing, setTesting] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);
    const [confirmUnbind, setConfirmUnbind] = useState(false);
    const testAbortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        if (!isOpen) {
            testAbortRef.current?.abort();
            testAbortRef.current = null;
            setTesting(false);
            setProbeResult(null);
            setActionError(null);
            setConfirmUnbind(false);
            return;
        }
        if (!urlTouched) setBaseUrl(kugouSource?.baseUrl || kugouSource?.defaultBaseUrl || '');
    }, [isOpen, kugouSource?.baseUrl, kugouSource?.defaultBaseUrl, urlTouched]);

    useEffect(() => {
        return () => {
            testAbortRef.current?.abort();
        };
    }, []);

    if (!isOpen) return null;

    const bound = Boolean(kugouSource?.bound ?? statusQuery.data?.bound);
    const online = Boolean(
        probeResult
            ? probeResult.online
            : statusQuery.data?.online,
    );
    const latencyMs = probeResult ? probeResult.latencyMs : (statusQuery.data?.latencyMs ?? null);
    const loading = sourcesQuery.loading || statusQuery.loading;

    const handleTest = async () => {
        const address = validateKugouSourceAddress(baseUrl);
        if ('error' in address) {
            setActionError(address.error);
            return;
        }
        testAbortRef.current?.abort();
        const controller = new AbortController();
        testAbortRef.current = controller;
        setTesting(true);
        setActionError(null);
        setProbeResult(null);
        try {
            const res = await core.testSource(address.baseUrl, controller.signal);
            if (controller.signal.aborted || !core.isCurrent()) return;
            setProbeResult(res);
            if (!res.online) {
                setActionError(res.error || '连接测试未通过，服务当前不可用');
            }
        } catch (err: any) {
            if (controller.signal.aborted || !core.isCurrent()) return;
            setActionError(err?.message || '连接测试失败');
        } finally {
            if (testAbortRef.current === controller) {
                testAbortRef.current = null;
                setTesting(false);
            }
        }
    };

    const handleSave = async () => {
        const address = validateKugouSourceAddress(baseUrl);
        if ('error' in address) {
            setActionError(address.error);
            return;
        }
        setActionError(null);
        setProbeResult(null);
        try {
            await core.saveSource(address.baseUrl);
            if (!core.isCurrent()) return;
            setUrlTouched(false);
            setConfirmUnbind(false);
            onToast?.(bound ? '外部源配置已保存' : '外部源已绑定', 'success');
        } catch (err: any) {
            if (!core.isCurrent()) return;
            setActionError(err?.message || '保存外部源失败');
        }
    };

    const handleUnbind = async () => {
        setActionError(null);
        try {
            await core.unbindSource();
            if (!core.isCurrent()) return;
            setUrlTouched(false);
            setProbeResult(null);
            setConfirmUnbind(false);
            onToast?.('已解绑外部音乐源', 'info');
        } catch (err: any) {
            if (!core.isCurrent()) return;
            setActionError(err?.message || '解绑外部源失败');
        }
    };

    return (
        <div
            className="fixed inset-0 z-[240] flex items-end justify-center bg-black/50 backdrop-blur-sm"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="外部音乐源配置"
                data-testid="mobile-external-sources-sheet"
                className="w-full max-w-lg rounded-t-[28px] bg-white text-slate-900 shadow-2xl max-h-[85dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-center pt-3 pb-1">
                    <div className="w-10 h-1 rounded-full bg-slate-200" />
                </div>

                <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                        <Cloud size={18} className="text-blue-600" />
                        <h2 className="text-base font-black text-slate-800">外部音乐源</h2>
                    </div>
                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            aria-label="刷新外部源状态"
                            onClick={() => {
                                void sourcesQuery.refresh();
                                void statusQuery.refresh();
                            }}
                            className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
                        >
                            <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
                        </button>
                        <button
                            type="button"
                            aria-label="关闭外部源设置"
                            onClick={onClose}
                            className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
                        >
                            <X size={20} />
                        </button>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                    {(sourcesQuery.error || statusQuery.error) && (
                        <div role="alert" className="rounded-2xl bg-rose-50 border border-rose-100 p-3 text-xs text-rose-600 flex items-center justify-between gap-2">
                            <span>{sourcesQuery.error || statusQuery.error}</span>
                            <button
                                type="button"
                                onClick={() => {
                                    void sourcesQuery.refresh();
                                    void statusQuery.refresh();
                                }}
                                className="px-3 py-1.5 rounded-xl bg-white text-rose-600 font-bold shrink-0"
                            >
                                重试
                            </button>
                        </div>
                    )}

                    <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <div className="font-bold text-slate-800 text-sm">
                                    {kugouSource?.name || '酷狗音乐'}
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5">
                                    {kugouSource?.subtitle || '在线搜索、授权试听、歌词与评论'}
                                </div>
                            </div>
                            <span
                                data-testid="external-source-status-badge"
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                                    !bound
                                        ? 'bg-slate-200/80 text-slate-600'
                                        : online
                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                            : 'bg-rose-50 text-rose-600 border border-rose-200'
                                }`}
                            >
                                {!bound ? (
                                    <>未绑定</>
                                ) : online ? (
                                    <>
                                        <Wifi size={12} />
                                        在线{latencyMs != null ? ` ${latencyMs}ms` : ''}
                                    </>
                                ) : (
                                    <>
                                        <WifiOff size={12} />
                                        离线
                                    </>
                                )}
                            </span>
                        </div>

                        {canConfigure && kugouSource && (
                            <div className="flex items-center gap-2 text-xs text-slate-500">
                                <CheckCircle2 size={14} className={kugouSource.hasSessionCookie ? 'text-emerald-500' : 'text-slate-300'} />
                                <span>{kugouSource.hasSessionCookie ? '已载入会话' : '未载入会话'}</span>
                            </div>
                        )}

                        {!canConfigure && (
                            <p className="text-xs text-slate-500 leading-relaxed">
                                {bound ? '已由管理员绑定外部音乐源，可使用在线搜索、授权试听与只读评论。' : '外部音乐源当前未启用，如需开启请联系管理员配置。'}
                            </p>
                        )}

                        {canConfigure && (
                            <div className="space-y-3 pt-2 border-t border-slate-200/70">
                                <div>
                                    <label htmlFor="mobile-kugou-base-url" className="block text-xs font-bold text-slate-600 mb-1.5">
                                        服务地址
                                    </label>
                                    <input
                                        id="mobile-kugou-base-url"
                                        type="url"
                                        value={baseUrl}
                                        onChange={e => {
                                            testAbortRef.current?.abort();
                                            setBaseUrl(e.target.value);
                                            setUrlTouched(true);
                                            setActionError(null);
                                            setProbeResult(null);
                                        }}
                                        placeholder={kugouSource?.defaultBaseUrl}
                                        className="w-full min-h-11 px-3.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-blue-500"
                                    />
                                </div>

                                {probeResult && probeResult.online && (
                                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700 font-medium">
                                        连接测试成功{probeResult.latencyMs != null ? `（延迟 ${probeResult.latencyMs}ms）` : ''}
                                    </div>
                                )}

                                {actionError && (
                                    <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-600 flex items-center gap-1.5">
                                        <ShieldAlert size={14} className="shrink-0" />
                                        <span>{actionError}</span>
                                    </div>
                                )}

                                <div className="grid grid-cols-2 gap-2.5">
                                    <button
                                        type="button"
                                        data-testid="external-source-test-btn"
                                        disabled={testing || core.busy}
                                        onClick={handleTest}
                                        className="min-h-11 px-4 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-bold active:bg-slate-100 disabled:opacity-50 flex items-center justify-center gap-1.5"
                                    >
                                        {testing && <Loader2 size={15} className="animate-spin" />}
                                        测试连接
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="external-source-save-btn"
                                        disabled={testing || core.busy}
                                        onClick={handleSave}
                                        className="min-h-11 px-4 rounded-xl bg-blue-600 text-white text-sm font-bold active:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
                                    >
                                        {core.busy && <Loader2 size={15} className="animate-spin" />}
                                        {bound ? '保存配置' : '绑定来源'}
                                    </button>
                                </div>

                                {bound && !confirmUnbind && (
                                    <button
                                        type="button"
                                        data-testid="external-source-unbind-btn"
                                        disabled={core.busy}
                                        onClick={() => setConfirmUnbind(true)}
                                        className="w-full min-h-11 rounded-xl bg-rose-50 text-rose-600 text-sm font-bold active:bg-rose-100 disabled:opacity-50 flex items-center justify-center gap-1.5"
                                    >
                                        <Unlink size={15} />
                                        解绑外部音乐源
                                    </button>
                                )}

                                {bound && confirmUnbind && (
                                    <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 space-y-2.5">
                                        <p className="text-xs text-rose-700 font-medium">
                                            确认解绑酷狗外部源？解绑后在线搜索与在线评论将隐藏。
                                        </p>
                                        <div className="grid grid-cols-2 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setConfirmUnbind(false)}
                                                className="min-h-11 rounded-xl bg-white text-slate-600 text-xs font-bold border border-slate-200"
                                            >
                                                取消
                                            </button>
                                            <button
                                                type="button"
                                                data-testid="external-source-unbind-confirm-btn"
                                                disabled={core.busy}
                                                onClick={handleUnbind}
                                                className="min-h-11 rounded-xl bg-rose-600 text-white text-xs font-bold disabled:opacity-50"
                                            >
                                                确认解绑
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
