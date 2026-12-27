import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KugouArtwork } from '../common/KugouArtwork';
import {
    AlertCircle,
    ArrowUp,
    CheckCircle2,
    CloudUpload,
    Folder,
    HardDrive,
    Loader2,
    Music,
    X,
} from 'lucide-react';
import { useKugouStatus, useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useBoundWebDavDirectories } from '../../hooks/useWebUpgradeQueries';
import { useToast } from '../../contexts/ToastContext';
import { formatDuration } from '../../utils/formatters';
import { ApiError } from '../../utils/apiErrors';
import type { KugouBatchTransfer, TransferItem } from '../../webUpgradeTypes';

export interface KugouTransferModalProps {
    isOpen: boolean;
    items: TransferItem[];
    onClose: () => void;
    onSubmitted?: (result: KugouBatchTransfer) => void;
    onNavigateTransfers?: () => void;
}

export function formatTransferError(codeOrMessage: string | null | undefined): string {
    if (!codeOrMessage) return '转存失败';
    if (codeOrMessage === 'TRACK_DOWNLOAD_NOT_AUTHORIZED') {
        return '提供方未授权下载，当前仅支持在线试听';
    }
    if (codeOrMessage === 'ADMIN_REQUIRED') return '需要管理员权限才能执行转存';
    if (codeOrMessage === 'TRANSFER_DISABLED') return '服务端未开启云端转存功能';
    if (codeOrMessage === 'PROVIDER_UNBOUND') return '外部音乐源尚未绑定';
    if (codeOrMessage === 'NO_WRITABLE_SOURCE') return '暂无可写存储源，请先在云盘添加本地或 WebDAV 源';
    return codeOrMessage;
}

const DEFAULT_QUALITIES = ['viper_clear', 'high', 'flac', '320', '128'];
const FALLBACK_LABELS: Record<string, string> = {
    viper_clear: '蝰蛇清晰',
    high: '高品',
    flac: '无损 FLAC',
    '320': 'HQ 320k',
    '128': '标准 128k',
};

export const KugouTransferModal: React.FC<KugouTransferModalProps> = ({
    isOpen,
    items,
    onClose,
    onSubmitted,
    onNavigateTransfers,
}) => {
    const core = useWebUpgrade();
    const statusQuery = useKugouStatus(isOpen);
    const { showToast } = useToast();

    const status = statusQuery.data;
    const writableSources = status?.writableSources ?? [];
    const canTransfer = status?.capabilities.canTransfer === true;
    const transferReason = status?.capabilities.transferReason ?? null;

    const qualityOptions = useMemo(() => {
        const raw = status?.qualityFallback?.length ? status.qualityFallback : DEFAULT_QUALITIES;
        const filtered = raw.filter(q => q && q !== 'viper_tape');
        if (status?.defaultQuality && status.defaultQuality !== 'viper_tape' && !filtered.includes(status.defaultQuality)) {
            filtered.unshift(status.defaultQuality);
        }
        return filtered.length ? filtered : DEFAULT_QUALITIES;
    }, [status?.defaultQuality, status?.qualityFallback]);

    const [sourceId, setSourceId] = useState('');
    const [targetPath, setTargetPath] = useState('/');
    const [quality, setQuality] = useState('viper_clear');
    const [autoLyrics, setAutoLyrics] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [itemErrors, setItemErrors] = useState<KugouBatchTransfer['errors']>([]);
    const submitControllerRef = useRef<AbortController | null>(null);

    useEffect(() => {
        if (!isOpen) {
            submitControllerRef.current?.abort();
            submitControllerRef.current = null;
            setSubmitting(false);
            setSubmitError(null);
            setItemErrors([]);
            return;
        }
        return () => {
            submitControllerRef.current?.abort();
            submitControllerRef.current = null;
        };
    }, [isOpen, core.session.generation]);

    useEffect(() => {
        if (!isOpen || !status) return;
        setSourceId(prev => {
            if (prev && writableSources.some(s => s.id === prev)) return prev;
            return writableSources[0]?.id || '';
        });
        setTargetPath(prev => (prev && prev.startsWith('/') ? prev : (status.defaultTargetPath || '/')));
        setQuality(prev => {
            if (prev && qualityOptions.includes(prev)) return prev;
            const preferred = status.defaultQuality && status.defaultQuality !== 'viper_tape'
                ? status.defaultQuality
                : qualityOptions[0];
            return preferred || 'viper_clear';
        });
    }, [isOpen, status, writableSources, qualityOptions]);

    const selectedSource = writableSources.find(s => s.id === sourceId) ?? null;
    const isWebDav = selectedSource?.type === 'webdav';
    const webdavDirs = useBoundWebDavDirectories(isOpen && isWebDav ? selectedSource.id : null, targetPath || '/');

    if (!isOpen || items.length === 0) return null;

    const first = items[0];

    const navigateParentDir = () => {
        const normalized = (targetPath || '/').replace(/\/+$/, '');
        if (!normalized || normalized === '/') {
            setTargetPath('/');
            return;
        }
        const idx = normalized.lastIndexOf('/');
        setTargetPath(idx <= 0 ? '/' : normalized.slice(0, idx));
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!canTransfer) {
            setSubmitError(formatTransferError(transferReason));
            return;
        }
        if (!sourceId) {
            setSubmitError('请先选择目标存储源');
            return;
        }
        const cleanPath = targetPath.trim().startsWith('/') ? targetPath.trim() : `/${targetPath.trim()}`;
        submitControllerRef.current?.abort();
        const controller = new AbortController();
        submitControllerRef.current = controller;
        setSubmitting(true);
        setSubmitError(null);
        setItemErrors([]);
        try {
            const payload = items.map(item => ({ ...item, quality }));
            const result = await core.submitTransfers(
                payload,
                { sourceId, targetPath: cleanPath, autoLyrics },
                controller.signal,
            );
            if (controller.signal.aborted) return;
            if (result.tasks.length > 0 && typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('kugou-transfer:enqueued', {
                    detail: { count: result.tasks.length },
                }));
            }
            onSubmitted?.(result);
            if (result.tasks.length > 0 && result.errors.length === 0) {
                showToast(`已加入转存队列（${result.tasks.length} 首）`, 'success');
                onClose();
            } else if (result.tasks.length > 0 && result.errors.length > 0) {
                setItemErrors(result.errors);
                showToast(`已提交 ${result.tasks.length} 首，${result.errors.length} 首未获授权或不可转存`, 'warning');
            } else {
                setItemErrors(result.errors);
                setSubmitError(
                    result.errors[0]
                        ? formatTransferError(result.errors[0].error)
                        : '所选曲目均未获得提供方下载许可',
                );
            }
        } catch (err: any) {
            if (controller.signal.aborted) return;
            const msg = err instanceof ApiError ? formatTransferError(err.message) : (err?.message || '提交转存失败');
            setSubmitError(msg);
        } finally {
            if (submitControllerRef.current === controller) {
                submitControllerRef.current = null;
                setSubmitting(false);
            }
        }
    };

    const submitDisabled =
        submitting ||
        core.busy ||
        statusQuery.loading ||
        !canTransfer ||
        writableSources.length === 0 ||
        !sourceId;

    return (
        <div className="fixed inset-0 z-[140] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
            <div
                role="dialog"
                aria-modal="true"
                aria-label="转存到个人库"
                className="relative w-full max-w-lg overflow-hidden rounded-[28px] bg-white shadow-2xl border border-slate-100 flex flex-col max-h-[88dvh]"
            >
                <header className="flex items-center justify-between border-b border-slate-100 px-6 py-4 shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                            <CloudUpload size={18} />
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-slate-800">转存到个人库</h2>
                            <p className="text-[11px] text-slate-400">仅保存获提供方明确下载授权的完整音频</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="关闭转存弹窗"
                        onClick={onClose}
                        className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    >
                        <X size={18} />
                    </button>
                </header>

                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
                    {/* Track Summary */}
                    <div className="flex items-center gap-3.5 rounded-2xl bg-slate-50 p-3.5 border border-slate-100">
                        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-200/70 flex items-center justify-center text-slate-400">
                            {first.coverUrl ? (
                                <KugouArtwork src={first.coverUrl} alt="" className="h-full w-full object-cover" />
                            ) : (
                                <Music size={20} />
                            )}
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-bold text-slate-800">
                                {items.length === 1 ? first.title : `${first.title} 等 ${items.length} 首曲目`}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 truncate">
                                <span className="truncate">{first.artist}</span>
                                {first.duration ? (
                                    <>
                                        <span className="text-slate-300">·</span>
                                        <span className="font-mono">{formatDuration(first.duration)}</span>
                                    </>
                                ) : null}
                            </div>
                        </div>
                    </div>

                    {statusQuery.loading && !status ? (
                        <div role="status" className="flex items-center gap-2 text-xs text-slate-500 py-3">
                            <Loader2 size={15} className="animate-spin text-blue-500" />
                            正在读取可用存储源与转存权限…
                        </div>
                    ) : !canTransfer ? (
                        <div role="alert" className="rounded-2xl bg-amber-50 border border-amber-100 p-4 text-xs text-amber-800 flex items-start gap-2.5">
                            <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
                            <span>{formatTransferError(transferReason)}</span>
                        </div>
                    ) : writableSources.length === 0 ? (
                        <div role="alert" className="rounded-2xl bg-amber-50 border border-amber-100 p-4 text-xs text-amber-800 flex items-start gap-2.5">
                            <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
                            <span>暂无可写存储源，请先在云盘添加本地或 WebDAV 源。</span>
                        </div>
                    ) : (
                        <>
                            {/* Target Storage Source */}
                            <div>
                                <label htmlFor="transfer-source" className="block text-xs font-bold text-slate-600 mb-1.5">
                                    目标存储源
                                </label>
                                <select
                                    id="transfer-source"
                                    value={sourceId}
                                    onChange={e => {
                                        setSourceId(e.target.value);
                                        setTargetPath(status?.defaultTargetPath || '/');
                                    }}
                                    disabled={submitting}
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                                >
                                    {writableSources.map(src => (
                                        <option key={src.id} value={src.id}>
                                            {src.name}（{src.type === 'webdav' ? 'WebDAV' : '本地存储'}）
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Target Directory */}
                            <div className="space-y-2">
                                <label htmlFor="transfer-path" className="block text-xs font-bold text-slate-600">
                                    目标路径
                                </label>
                                <div className="flex items-center gap-2">
                                    <input
                                        id="transfer-path"
                                        type="text"
                                        value={targetPath}
                                        onChange={e => setTargetPath(e.target.value)}
                                        disabled={submitting}
                                        placeholder="/"
                                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-mono text-slate-700 focus:border-blue-500 focus:bg-white focus:outline-none"
                                    />
                                    {isWebDav && targetPath !== '/' && (
                                        <button
                                            type="button"
                                            onClick={navigateParentDir}
                                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                                            title="返回上一级目录"
                                        >
                                            <ArrowUp size={14} /> 上级
                                        </button>
                                    )}
                                </div>

                                {isWebDav && (
                                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 max-h-36 overflow-y-auto space-y-1">
                                        {webdavDirs.loading ? (
                                            <div className="flex items-center gap-2 px-2 py-1.5 text-xs text-slate-400">
                                                <Loader2 size={13} className="animate-spin" /> 读取 WebDAV 目录…
                                            </div>
                                        ) : webdavDirs.error ? (
                                            <div className="px-2 py-1 text-xs text-rose-500">目录浏览失败：{webdavDirs.error}</div>
                                        ) : (webdavDirs.data?.length ?? 0) === 0 ? (
                                            <div className="px-2 py-1 text-xs text-slate-400">当前目录下无子文件夹</div>
                                        ) : (
                                            webdavDirs.data!.map(dir => (
                                                <button
                                                    key={dir.path}
                                                    type="button"
                                                    onClick={() => setTargetPath(dir.path)}
                                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-white hover:text-blue-600 transition-colors"
                                                >
                                                    <Folder size={14} className="text-blue-400 shrink-0" />
                                                    <span className="truncate">{dir.name}</span>
                                                </button>
                                            ))
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Quality Selector */}
                            <div>
                                <label htmlFor="transfer-quality" className="block text-xs font-bold text-slate-600 mb-1.5">
                                    期望音质
                                </label>
                                <select
                                    id="transfer-quality"
                                    value={quality}
                                    onChange={e => setQuality(e.target.value)}
                                    disabled={submitting}
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                                >
                                    {qualityOptions.map(q => (
                                        <option key={q} value={q}>
                                            {status?.qualityLabels?.[q] || FALLBACK_LABELS[q] || q}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Auto Lyrics Toggle */}
                            <div className="flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3 border border-slate-100">
                                <div>
                                    <div className="text-xs font-bold text-slate-700">自动匹配歌词</div>
                                    <div className="text-[11px] text-slate-400 mt-0.5">入库时尝试同步保存 LRC 歌词</div>
                                </div>
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={autoLyrics}
                                    onClick={() => setAutoLyrics(v => !v)}
                                    className={`relative h-6 w-11 rounded-full transition-colors ${autoLyrics ? 'bg-blue-600' : 'bg-slate-300'}`}
                                >
                                    <span
                                        className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${autoLyrics ? 'translate-x-5' : ''}`}
                                    />
                                </button>
                            </div>
                        </>
                    )}

                    {submitError && (
                        <div role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-medium text-rose-600">
                            {submitError}
                        </div>
                    )}

                    {itemErrors.length > 0 && (
                        <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-3 space-y-1.5 text-xs text-rose-700">
                            <div className="font-bold">未提交曲目说明：</div>
                            {itemErrors.map((err, idx) => (
                                <div key={`${err.hash || idx}`} className="flex items-start gap-1.5">
                                    <span className="font-semibold shrink-0">{err.title || err.hash || '曲目'}：</span>
                                    <span>{formatTransferError(err.error)}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </form>

                <footer className="flex items-center justify-between gap-3 border-t border-slate-100 px-6 py-4 bg-white shrink-0">
                    {onNavigateTransfers ? (
                        <button
                            type="button"
                            onClick={() => {
                                onClose();
                                onNavigateTransfers();
                            }}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
                        >
                            <HardDrive size={14} /> 查看转存进度
                        </button>
                    ) : (
                        <span />
                    )}
                    <div className="flex items-center gap-2.5">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-xl px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100"
                        >
                            取消
                        </button>
                        <button
                            type="button"
                            onClick={handleSubmit}
                            disabled={submitDisabled}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                        >
                            {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                            开始转存
                        </button>
                    </div>
                </footer>
            </div>
        </div>
    );
};
