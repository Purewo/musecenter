import React, { useEffect, useRef, useState } from 'react';
import {
    AlertCircle,
    CheckCircle2,
    Folder,
    Loader2,
    Sparkles,
    Square,
    X,
} from 'lucide-react';
import { useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useScrapeDirectories, useScrapeProgress } from '../../hooks/useWebUpgradeQueries';
import { useToast } from '../../contexts/ToastContext';
import { ApiError } from '../../utils/apiErrors';
import type { ScrapeDirectory, ScrapeOptions } from '../../webUpgradeTypes';

export interface BatchScrapeModalProps {
    isOpen: boolean;
    onClose: () => void;
    onCompleted?: () => void;
}

export const BatchScrapeModal: React.FC<BatchScrapeModalProps> = ({
    isOpen,
    onClose,
    onCompleted,
}) => {
    const core = useWebUpgrade();
    const { showToast } = useToast();
    const directoriesQuery = useScrapeDirectories(null, isOpen);
    const progressQuery = useScrapeProgress(isOpen);

    const [selectedDirKey, setSelectedDirKey] = useState<string>('');
    const [mode, setMode] = useState<NonNullable<ScrapeOptions['mode']>>('fill_missing');
    const [includeCover, setIncludeCover] = useState(true);
    const [includeLyrics, setIncludeLyrics] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);
    const wasScrapingRef = useRef(false);

    const progress = progressQuery.data;
    const isScraping = progress?.isScraping === true;
    const directories = directoriesQuery.data ?? [];

    useEffect(() => {
        if (!isOpen) {
            setActionError(null);
            wasScrapingRef.current = false;
            return;
        }
        if (wasScrapingRef.current && progress && !progress.isScraping) {
            showToast(`批量刮削完成：更新 ${progress.updatedCount} 首，跳过 ${progress.skippedCount} 首`, 'success');
            onCompleted?.();
        }
        wasScrapingRef.current = isScraping;
    }, [isOpen, isScraping, progress, onCompleted, showToast]);

    useEffect(() => {
        if (!isOpen || directories.length === 0) return;
        setSelectedDirKey(prev => {
            if (prev && directories.some(d => `${d.sourceId}::${d.path}` === prev)) return prev;
            const first = directories[0];
            return `${first.sourceId}::${first.path}`;
        });
    }, [isOpen, directories]);

    if (!isOpen) return null;

    const selectedDirectory: ScrapeDirectory | null =
        directories.find(d => `${d.sourceId}::${d.path}` === selectedDirKey) ?? null;

    const handleStart = async () => {
        if (!selectedDirectory) {
            setActionError('请先选择要刮削的目录范围');
            return;
        }
        setActionError(null);
        try {
            await core.startScrape({
                sourceId: selectedDirectory.sourceId,
                targetPath: selectedDirectory.path,
                mode,
                includeCover,
                includeLyrics,
            });
            await progressQuery.refresh();
            showToast('已启动目录批量刮削', 'info');
        } catch (err: any) {
            if (err instanceof ApiError && err.status === 409) {
                await progressQuery.refresh();
                showToast('已有刮削任务正在运行，已切换至实时进度', 'info');
                return;
            }
            setActionError(err?.message || '启动批量刮削失败');
        }
    };

    const handleStop = async () => {
        setActionError(null);
        try {
            await core.stopScrape();
            await progressQuery.refresh();
            showToast('已请求停止批量刮削', 'info');
        } catch (err: any) {
            setActionError(err?.message || '停止刮削失败');
        }
    };

    const total = progress?.totalCount ?? 0;
    const processed = progress?.processedCount ?? 0;
    const percent = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

    return (
        <div className="fixed inset-0 z-[140] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
            <div
                role="dialog"
                aria-modal="true"
                aria-label="目录批量刮削"
                className="relative w-full max-w-xl overflow-hidden rounded-[28px] bg-white shadow-2xl border border-slate-100 flex flex-col max-h-[86dvh]"
            >
                <header className="flex items-center justify-between border-b border-slate-100 px-6 py-4 shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                            <Sparkles size={18} />
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-slate-800">目录批量刮削</h2>
                            <p className="text-[11px] text-slate-400">按存储源与目录批量补全元数据、封面与歌词</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="关闭批量刮削弹窗"
                        onClick={onClose}
                        className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    >
                        <X size={18} />
                    </button>
                </header>

                <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
                    {isScraping && progress ? (
                        <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-5 space-y-4">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2 text-sm font-bold text-blue-700">
                                    <Loader2 size={16} className="animate-spin" />
                                    {progress.stopRequested ? '正在停止刮削…' : '批量刮削进行中'}
                                </div>
                                <span className="font-mono text-xs font-bold text-blue-600">
                                    {processed} / {total}（{percent}%）
                                </span>
                            </div>

                            <div className="relative h-2 w-full overflow-hidden rounded-full bg-white">
                                <div
                                    className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-blue-500 to-cyan-500 transition-all duration-300"
                                    style={{ width: `${percent}%` }}
                                />
                            </div>

                            {progress.currentSongTitle && (
                                <div className="truncate text-xs text-slate-600">
                                    当前处理：<span className="font-semibold text-slate-800">{progress.currentSongTitle}</span>
                                </div>
                            )}

                            <div className="grid grid-cols-3 gap-3 text-center">
                                <div className="rounded-xl bg-white p-2.5 border border-slate-100">
                                    <div className="text-lg font-black text-emerald-600">{progress.updatedCount}</div>
                                    <div className="text-[11px] text-slate-400">已更新</div>
                                </div>
                                <div className="rounded-xl bg-white p-2.5 border border-slate-100">
                                    <div className="text-lg font-black text-slate-600">{progress.skippedCount}</div>
                                    <div className="text-[11px] text-slate-400">已跳过</div>
                                </div>
                                <div className="rounded-xl bg-white p-2.5 border border-slate-100">
                                    <div className="text-lg font-black text-rose-500">{progress.failedCount}</div>
                                    <div className="text-[11px] text-slate-400">失败</div>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className="space-y-2">
                                <div className="text-xs font-bold text-slate-600">选择目录范围</div>
                                {directoriesQuery.loading ? (
                                    <div role="status" className="flex items-center gap-2 py-4 text-xs text-slate-400">
                                        <Loader2 size={14} className="animate-spin text-blue-500" /> 正在加载可刮削目录…
                                    </div>
                                ) : directoriesQuery.error ? (
                                    <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-600">
                                        读取目录失败：{directoriesQuery.error}
                                    </div>
                                ) : directories.length === 0 ? (
                                    <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">
                                        暂无可刮削的曲库目录
                                    </div>
                                ) : (
                                    <div className="max-h-56 overflow-y-auto space-y-1.5 rounded-2xl border border-slate-100 bg-slate-50/70 p-2">
                                        {directories.map(dir => {
                                            const key = `${dir.sourceId}::${dir.path}`;
                                            const active = key === selectedDirKey;
                                            return (
                                                <button
                                                    key={key}
                                                    type="button"
                                                    onClick={() => setSelectedDirKey(key)}
                                                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                                                        active
                                                            ? 'bg-blue-600 text-white shadow-sm'
                                                            : 'bg-white text-slate-700 hover:bg-blue-50'
                                                    }`}
                                                >
                                                    <div className="min-w-0 flex items-center gap-2.5">
                                                        <Folder size={15} className={active ? 'text-blue-100 shrink-0' : 'text-blue-500 shrink-0'} />
                                                        <div className="min-w-0">
                                                            <div className="truncate text-xs font-bold">{dir.sourceName} · {dir.path}</div>
                                                            <div className={`text-[11px] ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                                                                共 {dir.songCount} 首 · 缺失元数据 {dir.missingMetaCount} 首
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {active && <CheckCircle2 size={15} className="shrink-0" />}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            <div className="rounded-2xl bg-slate-50 p-4 space-y-3 border border-slate-100">
                                <div className="text-xs font-bold text-slate-600">刮削选项</div>
                                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="radio"
                                            name="batch-scrape-mode"
                                            checked={mode === 'fill_missing'}
                                            onChange={() => setMode('fill_missing')}
                                        />
                                        仅补全缺失
                                    </label>
                                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="radio"
                                            name="batch-scrape-mode"
                                            checked={mode === 'overwrite'}
                                            onChange={() => setMode('overwrite')}
                                        />
                                        覆盖已有元数据
                                    </label>
                                </div>
                                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={includeCover}
                                            onChange={e => setIncludeCover(e.target.checked)}
                                        />
                                        同步封面
                                    </label>
                                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={includeLyrics}
                                            onChange={e => setIncludeLyrics(e.target.checked)}
                                        />
                                        同步歌词
                                    </label>
                                </div>
                            </div>
                        </>
                    )}

                    {actionError && (
                        <div role="alert" className="flex items-center gap-2 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-600">
                            <AlertCircle size={15} className="shrink-0" />
                            <span>{actionError}</span>
                        </div>
                    )}
                </div>

                <footer className="flex items-center justify-end gap-2.5 border-t border-slate-100 px-6 py-4 bg-white shrink-0">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-xl px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100"
                    >
                        关闭
                    </button>
                    {isScraping ? (
                        <button
                            type="button"
                            disabled={core.busy || progress?.stopRequested}
                            onClick={() => void handleStop()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                            <Square size={13} className="fill-current" />
                            停止刮削
                        </button>
                    ) : (
                        <button
                            type="button"
                            disabled={core.busy || !selectedDirectory}
                            onClick={() => void handleStart()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                        >
                            {core.busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                            开始刮削
                        </button>
                    )}
                </footer>
            </div>
        </div>
    );
};
