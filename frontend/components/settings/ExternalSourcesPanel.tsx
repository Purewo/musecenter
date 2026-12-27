import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Cloud, KeyRound, Loader2, RefreshCw, ShieldAlert, Unlink, Wifi, WifiOff } from 'lucide-react';
import { useExternalSources, useKugouStatus, useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useToast } from '../../contexts/ToastContext';
import { ApiError } from '../../utils/apiErrors';
import { canConfigureKugouSource, validateKugouSourceAddress } from '../../utils/kugouSourceAddress';
import type { ProviderProbe } from '../../webUpgradeTypes';

export interface ExternalSourcesPanelProps {
    isOpen: boolean;
}

export const ExternalSourcesPanel: React.FC<ExternalSourcesPanelProps> = ({ isOpen }) => {
    const { session } = useWebUpgrade();
    return <ExternalSourcesForm key={session.generation} isOpen={isOpen} />;
};

const ExternalSourcesForm: React.FC<ExternalSourcesPanelProps> = ({ isOpen }) => {
    const core = useWebUpgrade();
    const sourcesQuery = useExternalSources(isOpen);
    const statusQuery = useKugouStatus(isOpen);
    const { showToast } = useToast();

    const kugou = sourcesQuery.data?.list.find(item => item.provider === 'kugou') ?? null;
    const canConfigure = canConfigureKugouSource(kugou);

    const [baseUrl, setBaseUrl] = useState('');
    const [urlTouched, setUrlTouched] = useState(false);
    const [testing, setTesting] = useState(false);
    const [probeResult, setProbeResult] = useState<ProviderProbe | null>(null);
    const [formError, setFormError] = useState<string | null>(null);
    const [confirmUnbind, setConfirmUnbind] = useState(false);
    const testControllerRef = useRef<AbortController | null>(null);

    useEffect(() => {
        if (!isOpen) {
            testControllerRef.current?.abort();
            testControllerRef.current = null;
            setTesting(false);
            setConfirmUnbind(false);
        }
        return () => {
            testControllerRef.current?.abort();
            testControllerRef.current = null;
        };
    }, [isOpen]);

    useEffect(() => {
        if (!urlTouched && kugou) {
            setBaseUrl(kugou.baseUrl || kugou.defaultBaseUrl || '');
        }
    }, [kugou?.baseUrl, kugou?.defaultBaseUrl, urlTouched]);

    const bound = statusQuery.data?.bound ?? kugou?.bound ?? false;
    const online = statusQuery.data?.online ?? false;
    const latencyMs = statusQuery.data?.latencyMs ?? null;
    const statusError = canConfigure ? statusQuery.data?.error : null;
    const loading = (sourcesQuery.loading && !kugou) || (statusQuery.loading && !statusQuery.data);

    const handleTest = async () => {
        const address = validateKugouSourceAddress(baseUrl);
        if ('error' in address) {
            setFormError(address.error);
            return;
        }
        testControllerRef.current?.abort();
        const controller = new AbortController();
        testControllerRef.current = controller;
        setTesting(true);
        setFormError(null);
        setProbeResult(null);
        try {
            const res = await core.testSource(address.baseUrl, controller.signal);
            if (controller.signal.aborted || !core.isCurrent()) return;
            setProbeResult(res);
            if (!res.online) {
                setFormError(res.error || '提供方当前离线或不可达');
            }
        } catch (err: any) {
            if (controller.signal.aborted || !core.isCurrent()) return;
            const message = err instanceof ApiError ? err.message : (err?.message || '连接测试失败');
            setFormError(message);
        } finally {
            if (testControllerRef.current === controller) {
                testControllerRef.current = null;
                setTesting(false);
            }
        }
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();
        const address = validateKugouSourceAddress(baseUrl);
        if ('error' in address) {
            setFormError(address.error);
            return;
        }
        setFormError(null);
        setProbeResult(null);
        try {
            await core.saveSource(address.baseUrl);
            if (!core.isCurrent()) return;
            setUrlTouched(false);
            setConfirmUnbind(false);
            showToast(bound ? '外部源配置已更新' : '酷狗音乐外部源已绑定', 'success');
        } catch (err: any) {
            if (!core.isCurrent()) return;
            const message = err instanceof ApiError
                ? (err.status === 401 || err.status === 403 ? '需要管理员权限才能修改外部源配置' : err.message)
                : (err?.message || '保存外部源失败');
            setFormError(message);
        }
    };

    const handleUnbind = async () => {
        setFormError(null);
        setProbeResult(null);
        try {
            await core.unbindSource();
            if (!core.isCurrent()) return;
            setConfirmUnbind(false);
            setUrlTouched(false);
            showToast('已解绑酷狗音乐外部源', 'info');
        } catch (err: any) {
            if (!core.isCurrent()) return;
            const message = err instanceof ApiError
                ? (err.status === 401 || err.status === 403 ? '需要管理员权限才能解绑外部源' : err.message)
                : (err?.message || '解绑失败');
            setFormError(message);
        }
    };

    const handleRefresh = () => {
        setFormError(null);
        setProbeResult(null);
        void sourcesQuery.refresh();
        void statusQuery.refresh();
    };

    const renderStatusBadge = () => {
        if (!bound) {
            return (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-500">
                    <span className="h-2 w-2 rounded-full bg-slate-400" />
                    {canConfigure ? '未绑定' : '未启用'}
                </span>
            );
        }
        if (online) {
            return (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    在线{latencyMs != null ? ` · ${latencyMs}ms` : ''}
                </span>
            );
        }
        return (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-600">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                离线
            </span>
        );
    };

    return (
        <div className="md:max-w-[540px] space-y-5">
            <div className="flex items-center justify-between">
                <div>
                    <h3 className="text-xs font-semibold text-slate-500">外部音乐源</h3>
                    <p className="text-xs text-slate-400 mt-1">用于在线搜索、授权试听、评论、歌词与元数据匹配</p>
                </div>
                <button
                    type="button"
                    onClick={handleRefresh}
                    disabled={sourcesQuery.loading || statusQuery.loading}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                    <RefreshCw size={13} className={sourcesQuery.loading || statusQuery.loading ? 'animate-spin' : ''} />
                    刷新状态
                </button>
            </div>

            {loading ? (
                <div role="status" className="flex items-center gap-2 rounded-2xl bg-slate-50 p-5 text-sm text-slate-500">
                    <Loader2 size={16} className="animate-spin text-blue-500" />
                    正在读取外部源状态…
                </div>
            ) : (sourcesQuery.error && statusQuery.error) ? (
                <div role="alert" className="rounded-2xl border border-rose-100 bg-rose-50/70 p-4 text-xs text-rose-600 space-y-2">
                    <div className="flex items-center gap-2 font-semibold">
                        <ShieldAlert size={15} />
                        读取外部源状态失败
                    </div>
                    <p>{sourcesQuery.error || statusQuery.error}</p>
                    <button
                        type="button"
                        onClick={handleRefresh}
                        className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 border border-rose-200 hover:bg-rose-50"
                    >
                        重试
                    </button>
                </div>
            ) : (
                <section className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/10 text-blue-600">
                                <Cloud size={20} />
                            </div>
                            <div>
                                <div className="flex items-center gap-2">
                                    <h4 className="text-sm font-bold text-slate-800">{kugou?.name || '酷狗音乐'}</h4>
                                    {canConfigure && kugou?.hasSessionCookie && (
                                        <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-600">
                                            <KeyRound size={11} />
                                            已载入会话
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    {kugou?.subtitle || '在线曲库检索、试听、评论与歌词服务'}
                                </p>
                            </div>
                        </div>
                        {renderStatusBadge()}
                    </div>

                    {!canConfigure ? (
                        <div className="rounded-xl bg-white px-4 py-3 text-xs text-slate-500 border border-slate-100 flex items-center gap-2">
                            {bound ? (
                                online ? <Wifi size={14} className="text-emerald-500 shrink-0" /> : <WifiOff size={14} className="text-rose-500 shrink-0" />
                            ) : (
                                <WifiOff size={14} className="text-slate-400 shrink-0" />
                            )}
                            <span>
                                {bound
                                    ? (online ? '外部音乐源已启用，可在搜索、评论与播放页使用。' : '外部音乐源当前离线，在线功能将自动降级。')
                                    : '管理员尚未启用外部音乐源。'}
                            </span>
                        </div>
                    ) : (
                        <form noValidate onSubmit={handleSave} className="space-y-4 border-t border-slate-200/70 pt-4">
                            <div>
                                <label htmlFor="kugou-base-url" className="block text-xs font-bold text-slate-600 mb-1.5">
                                    服务地址
                                </label>
                                <input
                                    id="kugou-base-url"
                                    type="url"
                                    value={baseUrl}
                                    onChange={event => {
                                        testControllerRef.current?.abort();
                                        setBaseUrl(event.target.value);
                                        setUrlTouched(true);
                                        setFormError(null);
                                        setProbeResult(null);
                                    }}
                                    placeholder={kugou?.defaultBaseUrl}
                                    disabled={core.busy}
                                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-60"
                                />
                                <p className="mt-1.5 text-[11px] text-slate-400">
                                    仅接受服务端获准的地址，未绑定时在线搜索与评论自动隐藏。
                                </p>
                            </div>

                            {probeResult?.online && (
                                <div role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700">
                                    <CheckCircle2 size={15} className="shrink-0" />
                                    <span>连接正常{probeResult.latencyMs != null ? `（延迟 ${probeResult.latencyMs}ms）` : ''}</span>
                                </div>
                            )}

                            {(formError || (bound && !online && statusError)) && (
                                <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-600">
                                    {formError || statusError}
                                </div>
                            )}

                            <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                <button
                                    type="button"
                                    onClick={handleTest}
                                    disabled={testing || core.busy}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                >
                                    {testing ? <Loader2 size={14} className="animate-spin" /> : <Wifi size={14} />}
                                    测试连接
                                </button>
                                <button
                                    type="submit"
                                    disabled={core.busy || testing}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                                >
                                    {core.busy ? <Loader2 size={14} className="animate-spin" /> : null}
                                    {bound ? '保存' : '绑定'}
                                </button>

                                {bound && !confirmUnbind && (
                                    <button
                                        type="button"
                                        onClick={() => setConfirmUnbind(true)}
                                        disabled={core.busy}
                                        className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                                    >
                                        <Unlink size={14} />
                                        解绑
                                    </button>
                                )}
                            </div>

                            {bound && confirmUnbind && (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-3 text-xs">
                                    <span className="font-medium text-rose-700">确认解绑酷狗音乐外部源？解绑后在线搜索与评论将隐藏。</span>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setConfirmUnbind(false)}
                                            disabled={core.busy}
                                            className="rounded-lg bg-white px-3 py-1.5 font-semibold text-slate-600 border border-slate-200 hover:bg-slate-50"
                                        >
                                            取消
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleUnbind}
                                            disabled={core.busy}
                                            className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                                        >
                                            确认解绑
                                        </button>
                                    </div>
                                </div>
                            )}
                        </form>
                    )}
                </section>
            )}
        </div>
    );
};
