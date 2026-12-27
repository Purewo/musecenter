import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, Loader2, Play, Sparkles, Square, X } from 'lucide-react';
import { useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useScrapeDirectories, useScrapeProgress } from '../../hooks/useWebUpgradeQueries';
import type { ScrapeDirectory } from '../../webUpgradeTypes';

interface MobileBatchScrapeSheetProps {
    isOpen: boolean;
    onClose: () => void;
    onBatchFinished?: () => void;
    onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const MobileBatchScrapeSheet: React.FC<MobileBatchScrapeSheetProps> = ({
    isOpen,
    onClose,
    onBatchFinished,
    onToast,
}) => {
    const core = useWebUpgrade();
    const directoriesQuery = useScrapeDirectories(null, isOpen);
    const progressQuery = useScrapeProgress(isOpen);

    const [selectedDir, setSelectedDir] = useState<ScrapeDirectory | null>(null);
    const [mode, setMode] = useState<'fill_missing' | 'overwrite'>('fill_missing');
    const [includeCover, setIncludeCover] = useState(true);
    const [includeLyrics, setIncludeLyrics] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);

    const wasScrapingRef = useRef(false);
    const progress = progressQuery.data;
    const isScraping = Boolean(progress?.isScraping);

    useEffect(() => {
        if (wasScrapingRef.current && !isScraping && progress && progress.totalCount > 0) {
            onBatchFinished?.();
            onToast?.(`批量刮削已完成：更新 ${progress.updatedCount} 首`, 'success');
        }
        wasScrapingRef.current = isScraping;
    }, [isScraping, progress?.updatedCount, progress?.totalCount]);

    useEffect(() => {
        if (!isOpen) {
            setActionError(null);
            return;
        }
        const list = directoriesQuery.data?.list ?? [];
        if (list.length > 0 && !selectedDir) {
            setSelectedDir(list[0]);
        }
    }, [isOpen, directoriesQuery.data?.list?.length]);

    if (!isOpen) return null;

    const directories = directoriesQuery.data?.list ?? [];
    const percent = progress && progress.totalCount > 0
        ? Math.min(100, Math.round((progress.processedCount / progress.totalCount) * 100))
        : 0;

    const handleStart = async () => {
        if (!selectedDir) {
            setActionError('请先选择要刮削的存储源目录');
            return;
        }
        setActionError(null);
        try {
            await core.startScrape({
                sourceId: selectedDir.sourceId,
                targetPath: selectedDir.path,
                mode,
                includeCover,
                includeLyrics,
            });
            await progressQuery.refresh();
            onToast?.('已启动批量刮削任务', 'info');
        } catch (err: any) {
            if (err?.status === 409) {
                await progressQuery.refresh();
                onToast?.('已有运行中的刮削任务，已切换至实时进度', 'info');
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
            onToast?.('已请求停止批量刮削', 'info');
        } catch (err: any) {
            setActionError(err?.message || '停止刮削失败');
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
                aria-label="目录批量刮削"
                data-testid="mobile-batch-scrape-sheet"
                className="w-full max-w-lg rounded-t-[28px] bg-white text-slate-900 shadow-2xl max-h-[88dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-center pt-3 pb-1">
                    <div className="w-10 h-1 rounded-full bg-slate-200" />
                </div>

                <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                        <Sparkles size={18} className="text-blue-600" />
                        <h2 className="text-base font-black text-slate-800">批量刮削</h2>
                    </div>
                    <button
                        type="button"
                        aria-label="关闭批量刮削"
                        onClick={onClose}
                        className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                    {(actionError || directoriesQuery.error || progressQuery.error) && (
                        <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-600">
                            {actionError || directoriesQuery.error || progressQuery.error}
                        </div>
                    )}

                    {/* Active Progress Panel */}
                    {progress && (isScraping || progress.processedCount > 0) && (
                        <div data-testid="batch-scrape-progress-panel" className="rounded-2xl bg-slate-900 text-white p-4 space-y-3">
                            <div className="flex items-center justify-between text-xs">
                                <span className="font-bold">
                                    {isScraping
                                        ? (progress.stopRequested ? '正在停止...' : '正在批量刮削')
                                        : '上次刮削结果'}
                                </span>
                                <span className="font-mono text-blue-300">
                                    {progress.processedCount} / {progress.totalCount} ({percent}%)
                                </span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                                <div className="h-full bg-blue-500 transition-all duration-300" style={{ width: `${percent}%` }} />
                            </div>
                            {progress.currentSongTitle && isScraping && (
                                <div className="text-xs text-white/70 truncate">当前：{progress.currentSongTitle}</div>
                            )}
                            <div className="grid grid-cols-3 gap-2 text-center text-xs">
                                <div className="rounded-xl bg-white/5 py-2">
                                    <div className="font-black text-emerald-400">{progress.updatedCount}</div>
                                    <div className="text-[10px] text-white/50">已更新</div>
                                </div>
                                <div className="rounded-xl bg-white/5 py-2">
                                    <div className="font-black text-slate-300">{progress.skippedCount}</div>
                                    <div className="text-[10px] text-white/50">已跳过</div>
                                </div>
                                <div className="rounded-xl bg-white/5 py-2">
                                    <div className="font-black text-rose-400">{progress.failedCount}</div>
                                    <div className="text-[10px] text-white/50">失败</div>
                                </div>
                            </div>
                        </div>
                    )}

                    {!isScraping && (
                        <>
                            {/* Directory List */}
                            <div>
                                <div className="text-xs font-bold text-slate-600 mb-2">选择刮削目录</div>
                                {directoriesQuery.loading ? (
                                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                                        <Loader2 size={16} className="animate-spin" />
                                        加载目录列表中...
                                    </div>
                                ) : directories.length === 0 ? (
                                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-center text-xs text-slate-400">
                                        暂无可刮削目录
                                    </div>
                                ) : (
                                    <div className="space-y-2 max-h-52 overflow-y-auto">
                                        {directories.map(dir => {
                                            const active = selectedDir?.sourceId === dir.sourceId && selectedDir?.path === dir.path;
                                            return (
                                                <button
                                                    key={`${dir.sourceId}:${dir.path}`}
                                                    type="button"
                                                    onClick={() => setSelectedDir(dir)}
                                                    className={`w-full min-h-12 p-3 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                                                        active
                                                            ? 'bg-blue-50 border-blue-400 text-blue-800'
                                                            : 'bg-white border-slate-200 text-slate-700 active:bg-slate-50'
                                                    }`}
                                                >
                                                    <FolderOpen size={16} className="shrink-0 text-amber-500" />
                                                    <div className="flex-1 min-w-0">
                                                        <div className="text-xs font-bold truncate">{dir.sourceName} · {dir.path}</div>
                                                        <div className="text-[11px] opacity-70">
                                                            共 {dir.songCount} 首 · 缺失元数据 {dir.missingMetaCount} 首
                                                        </div>
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Options */}
                            <div className="space-y-2">
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setMode('fill_missing')}
                                        className={`min-h-11 rounded-xl border text-xs font-bold ${
                                            mode === 'fill_missing'
                                                ? 'bg-blue-600 text-white border-blue-600'
                                                : 'bg-white text-slate-600 border-slate-200'
                                        }`}
                                    >
                                        仅补全缺失
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setMode('overwrite')}
                                        className={`min-h-11 rounded-xl border text-xs font-bold ${
                                            mode === 'overwrite'
                                                ? 'bg-blue-600 text-white border-blue-600'
                                                : 'bg-white text-slate-600 border-slate-200'
                                        }`}
                                    >
                                        覆盖已有
                                    </button>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <label className="min-h-11 px-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-700">
                                        <span>同步封面</span>
                                        <input
                                            type="checkbox"
                                            checked={includeCover}
                                            onChange={e => setIncludeCover(e.target.checked)}
                                            className="w-4 h-4 accent-blue-600"
                                        />
                                    </label>
                                    <label className="min-h-11 px-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-700">
                                        <span>同步歌词</span>
                                        <input
                                            type="checkbox"
                                            checked={includeLyrics}
                                            onChange={e => setIncludeLyrics(e.target.checked)}
                                            className="w-4 h-4 accent-blue-600"
                                        />
                                    </label>
                                </div>
                            </div>
                        </>
                    )}
                </div>

                <div className="px-5 py-3 border-t border-slate-100 bg-white">
                    {isScraping ? (
                        <button
                            type="button"
                            data-testid="batch-scrape-stop-btn"
                            disabled={core.busy || progress?.stopRequested}
                            onClick={handleStop}
                            className="w-full min-h-12 rounded-2xl bg-rose-600 text-white text-sm font-bold active:bg-rose-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
                        >
                            <Square size={15} fill="currentColor" />
                            {progress?.stopRequested ? '正在停止...' : '停止批量刮削'}
                        </button>
                    ) : (
                        <button
                            type="button"
                            data-testid="batch-scrape-start-btn"
                            disabled={core.busy || !selectedDir}
                            onClick={handleStart}
                            className="w-full min-h-12 rounded-2xl bg-blue-600 text-white text-sm font-bold active:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
                        >
                            {core.busy ? <Loader2 size={16} className="animate-spin" /> : <Play size={15} fill="currentColor" />}
                            开始批量刮削
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};
