import React, { useEffect, useRef, useState } from 'react';
import { KugouArtwork } from '../common/KugouArtwork';
import { ArrowUp, CloudDownload, Folder, HardDrive, Globe, Loader2, ShieldAlert, X } from 'lucide-react';
import { useKugouStatus, useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useBoundWebDavDirectories } from '../../hooks/useWebUpgradeQueries';
import type { KugouBatchTransfer, TransferItem } from '../../webUpgradeTypes';
import {
    ALLOWED_TRANSFER_QUALITIES,
    canTransferFromStatus,
    getTransferReasonText,
    normalizeTargetPath,
} from './mobileWebUpgradeHelpers';

interface MobileTransferSheetProps {
    isOpen: boolean;
    item: TransferItem | null;
    onClose: () => void;
    onSubmitted?: (batch: KugouBatchTransfer) => void;
    onViewTasks?: () => void;
    onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const MobileTransferSheet: React.FC<MobileTransferSheetProps> = ({
    isOpen,
    item,
    onClose,
    onSubmitted,
    onViewTasks,
    onToast,
}) => {
    const core = useWebUpgrade();
    const statusQuery = useKugouStatus(isOpen);
    const status = statusQuery.data;
    const writableSources = status?.writableSources ?? [];
    const canTransfer = canTransferFromStatus(status);

    const [sourceId, setSourceId] = useState('');
    const [targetPath, setTargetPath] = useState('/');
    const [quality, setQuality] = useState('viper_clear');
    const [autoLyrics, setAutoLyrics] = useState(true);
    const [browsingWebDav, setBrowsingWebDav] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [submittedSummary, setSubmittedSummary] = useState<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    const selectedSource = writableSources.find(src => src.id === sourceId) ?? null;
    const isWebDav = selectedSource?.type === 'webdav';
    const webdavDirs = useBoundWebDavDirectories(
        isOpen && browsingWebDav && isWebDav ? selectedSource.id : null,
        normalizeTargetPath(targetPath),
    );

    useEffect(() => {
        if (!isOpen) {
            abortRef.current?.abort();
            abortRef.current = null;
            setBrowsingWebDav(false);
            setSubmitError(null);
            setSubmittedSummary(null);
            return;
        }
        if (item?.quality && ALLOWED_TRANSFER_QUALITIES.some(q => q.value === item.quality)) {
            setQuality(item.quality);
        } else if (status?.defaultQuality && ALLOWED_TRANSFER_QUALITIES.some(q => q.value === status.defaultQuality)) {
            setQuality(status.defaultQuality);
        } else {
            setQuality('viper_clear');
        }
        if (status?.defaultTargetPath) {
            setTargetPath(normalizeTargetPath(status.defaultTargetPath));
        }
        if (writableSources.length > 0 && !writableSources.some(s => s.id === sourceId)) {
            setSourceId(writableSources[0].id);
        }
    }, [isOpen, item?.hash, item?.quality, status?.defaultQuality, status?.defaultTargetPath, writableSources.length]);

    useEffect(() => () => { abortRef.current?.abort(); }, []);

    if (!isOpen || !item) return null;

    const handleParentDir = () => {
        const normalized = normalizeTargetPath(targetPath).replace(/\/+$/, '');
        if (!normalized || normalized === '/') {
            setTargetPath('/');
            return;
        }
        const idx = normalized.lastIndexOf('/');
        setTargetPath(idx <= 0 ? '/' : normalized.slice(0, idx));
    };

    const handleSubmit = async () => {
        if (!canTransfer) {
            setSubmitError(getTransferReasonText(status?.capabilities?.transferReason));
            return;
        }
        if (!sourceId) {
            setSubmitError('请选择可写目标存储源');
            return;
        }
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setSubmitError(null);
        setSubmittedSummary(null);
        try {
            const batch = await core.submitTransfers(
                [{ ...item, quality }],
                {
                    sourceId,
                    targetPath: normalizeTargetPath(targetPath),
                    autoLyrics,
                },
                controller.signal,
            );
            onSubmitted?.(batch);
            if (batch.tasks.length > 0 && batch.errors.length === 0) {
                onToast?.('已加入云端转存队列', 'success');
                onClose();
                return;
            }
            if (batch.tasks.length > 0 && batch.errors.length > 0) {
                const reason = getTransferReasonText(batch.errors[0].error);
                setSubmittedSummary(`已提交 ${batch.tasks.length} 项，部分未通过：${reason}`);
                return;
            }
            const firstErr = batch.errors[0]?.error;
            setSubmitError(getTransferReasonText(firstErr));
        } catch (err: any) {
            if (err?.name === 'AbortError') return;
            setSubmitError(err?.message || '提交转存失败，请先刷新转存队列确认状态');
        } finally {
            if (abortRef.current === controller) abortRef.current = null;
        }
    };

    return (
        <div
            className="fixed inset-0 z-[250] flex items-end justify-center bg-black/55 backdrop-blur-sm"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="转存到个人库"
                data-testid="mobile-transfer-sheet"
                className="w-full max-w-lg rounded-t-[28px] bg-white text-slate-900 shadow-2xl max-h-[88dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-center pt-3 pb-1">
                    <div className="w-10 h-1 rounded-full bg-slate-200" />
                </div>

                <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                        <CloudDownload size={18} className="text-blue-600" />
                        <h2 className="text-base font-black text-slate-800">转存到个人库</h2>
                    </div>
                    <button
                        type="button"
                        aria-label="关闭转存弹窗"
                        onClick={onClose}
                        className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                    {/* Track Summary */}
                    <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-500 flex items-center justify-center shrink-0 overflow-hidden">
                            {item.coverUrl ? (
                                <KugouArtwork src={item.coverUrl} alt="" className="w-full h-full object-cover" />
                            ) : (
                                <CloudDownload size={20} />
                            )}
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="font-bold text-sm text-slate-800 truncate">{item.title}</div>
                            <div className="text-xs text-slate-500 truncate mt-0.5">{item.artist}</div>
                        </div>
                    </div>

                    {statusQuery.loading && (
                        <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                            <Loader2 size={16} className="animate-spin" />
                            正在核验转存权限与可写存储源...
                        </div>
                    )}

                    {!statusQuery.loading && !canTransfer && (
                        <div role="alert" data-testid="transfer-disabled-notice" className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800 flex items-start gap-2">
                            <ShieldAlert size={16} className="shrink-0 mt-0.5" />
                            <span>{getTransferReasonText(status?.capabilities?.transferReason)}</span>
                        </div>
                    )}

                    {!statusQuery.loading && canTransfer && (
                        <>
                            {/* Writable Sources */}
                            <div>
                                <div className="text-xs font-bold text-slate-600 mb-2">目标存储源</div>
                                {writableSources.length === 0 ? (
                                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
                                        暂无可写存储源，请先在云存储中添加本地或 WebDAV 存储源。
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {writableSources.map(src => {
                                            const active = src.id === sourceId;
                                            return (
                                                <button
                                                    key={src.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setSourceId(src.id);
                                                        setBrowsingWebDav(false);
                                                    }}
                                                    className={`w-full min-h-11 px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                                                        active
                                                            ? 'bg-blue-50 border-blue-400 text-blue-700'
                                                            : 'bg-white border-slate-200 text-slate-700 active:bg-slate-50'
                                                    }`}
                                                >
                                                    {src.type === 'webdav' ? <Globe size={16} /> : <HardDrive size={16} />}
                                                    <div className="flex-1 min-w-0">
                                                        <div className="text-sm font-bold truncate">{src.name}</div>
                                                        <div className="text-[11px] opacity-70 uppercase">{src.type}</div>
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Target Path + Bound WebDAV Directory Browser */}
                            <div>
                                <div className="flex items-center justify-between mb-1.5">
                                    <label htmlFor="mobile-transfer-target-path" className="text-xs font-bold text-slate-600">
                                        目标路径
                                    </label>
                                    {isWebDav && (
                                        <button
                                            type="button"
                                            onClick={() => setBrowsingWebDav(v => !v)}
                                            className="text-xs font-bold text-blue-600 px-2 py-1 rounded-lg active:bg-blue-50"
                                        >
                                            {browsingWebDav ? '收起目录' : '浏览 WebDAV 目录'}
                                        </button>
                                    )}
                                </div>
                                <input
                                    id="mobile-transfer-target-path"
                                    type="text"
                                    value={targetPath}
                                    onChange={e => setTargetPath(e.target.value)}
                                    placeholder="/"
                                    className="w-full min-h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-blue-500"
                                />

                                {browsingWebDav && isWebDav && (
                                    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5 max-h-44 overflow-y-auto">
                                        <div className="flex items-center justify-between text-xs text-slate-500 pb-1 border-b border-slate-200/70">
                                            <span className="truncate font-mono">{normalizeTargetPath(targetPath)}</span>
                                            {normalizeTargetPath(targetPath) !== '/' && (
                                                <button
                                                    type="button"
                                                    onClick={handleParentDir}
                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white text-slate-600 font-bold"
                                                >
                                                    <ArrowUp size={12} /> 上级
                                                </button>
                                            )}
                                        </div>
                                        {webdavDirs.loading ? (
                                            <div className="py-3 text-center text-xs text-slate-400">加载目录中...</div>
                                        ) : webdavDirs.error ? (
                                            <div className="py-2 text-xs text-rose-500">{webdavDirs.error}</div>
                                        ) : (webdavDirs.data?.length ?? 0) === 0 ? (
                                            <div className="py-2 text-xs text-slate-400 text-center">当前目录下无子文件夹</div>
                                        ) : (
                                            webdavDirs.data!.filter(d => d.type === 'dir').map(dir => (
                                                <button
                                                    key={dir.path}
                                                    type="button"
                                                    onClick={() => setTargetPath(normalizeTargetPath(dir.path))}
                                                    className="w-full min-h-10 px-2.5 rounded-lg bg-white text-left text-xs font-semibold text-slate-700 flex items-center gap-2 active:bg-blue-50"
                                                >
                                                    <Folder size={14} className="text-amber-500 shrink-0" />
                                                    <span className="truncate">{dir.name}</span>
                                                </button>
                                            ))
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Quality */}
                            <div>
                                <div className="text-xs font-bold text-slate-600 mb-2">期望音质</div>
                                <div className="grid grid-cols-2 gap-2">
                                    {ALLOWED_TRANSFER_QUALITIES.map(opt => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setQuality(opt.value)}
                                            className={`min-h-11 px-3 rounded-xl border text-xs font-bold transition-colors ${
                                                quality === opt.value
                                                    ? 'bg-blue-600 text-white border-blue-600'
                                                    : 'bg-white text-slate-600 border-slate-200 active:bg-slate-50'
                                            }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Auto Lyrics */}
                            <label className="flex items-center justify-between min-h-11 px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-100">
                                <span className="text-sm font-semibold text-slate-700">入库时自动匹配歌词</span>
                                <input
                                    type="checkbox"
                                    checked={autoLyrics}
                                    onChange={e => setAutoLyrics(e.target.checked)}
                                    className="w-5 h-5 accent-blue-600"
                                />
                            </label>
                        </>
                    )}

                    {submitError && (
                        <div role="alert" data-testid="transfer-submit-error" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-600">
                            {submitError}
                        </div>
                    )}

                    {submittedSummary && (
                        <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 text-xs text-blue-700 flex items-center justify-between gap-2">
                            <span>{submittedSummary}</span>
                            {onViewTasks && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        onViewTasks();
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-bold shrink-0"
                                >
                                    查看进度
                                </button>
                            )}
                        </div>
                    )}
                </div>

                <div className="px-5 py-3 border-t border-slate-100 grid grid-cols-2 gap-3 bg-white">
                    <button
                        type="button"
                        onClick={onClose}
                        className="min-h-12 rounded-2xl bg-slate-100 text-slate-700 text-sm font-bold active:bg-slate-200"
                    >
                        取消
                    </button>
                    <button
                        type="button"
                        data-testid="transfer-confirm-submit-btn"
                        disabled={!canTransfer || writableSources.length === 0 || core.busy || statusQuery.loading}
                        onClick={handleSubmit}
                        className="min-h-12 rounded-2xl bg-blue-600 text-white text-sm font-bold active:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
                    >
                        {core.busy && <Loader2 size={16} className="animate-spin" />}
                        开始转存
                    </button>
                </div>
            </div>
        </div>
    );
};
