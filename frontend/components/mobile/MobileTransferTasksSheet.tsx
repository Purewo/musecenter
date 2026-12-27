import React, { useEffect, useRef, useState } from 'react';
import { CloudDownload, ListPlus, Loader2, Music, Play, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react';
import type { Song } from '../../types';
import type { KugouTransferTask, TransferItem } from '../../webUpgradeTypes';
import { useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useKugouTransferTasks } from '../../hooks/useWebUpgradeQueries';
import { LazyImage } from '../common/LazyImage';
import {
    buildTransferItemFromTask,
    formatTransferStatusLabel,
    getTransferReasonText,
    isTransferTaskTerminal,
} from './mobileWebUpgradeHelpers';

const MOBILE_QUALITY_LABELS: Record<string, string> = {
    viper_clear: '蝰蛇超清',
    high: 'Hi-Res',
    flac: 'FLAC',
    '320': 'HQ 320k',
    '128': '标准 128k',
};

interface MobileTransferTasksSheetProps {
    isOpen: boolean;
    onClose: () => void;
    onPlayTransferred: (song: Song) => void;
    onQueueTransferred?: (song: Song) => void;
    onRetryTask?: (item: TransferItem) => void;
    onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const MobileTransferTasksSheet: React.FC<MobileTransferTasksSheetProps> = ({
    isOpen,
    onClose,
    onPlayTransferred,
    onQueueTransferred,
    onRetryTask,
    onToast,
}) => {
    const core = useWebUpgrade();
    const tasksQuery = useKugouTransferTasks(isOpen);
    const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const stableCoversRef = useRef<Map<string, string>>(new Map());

    const getStableCoverUrl = (task: KugouTransferTask): string | null => {
        const raw = task.coverUrl || null;
        if (!raw) return stableCoversRef.current.get(task.id) ?? null;
        const cached = stableCoversRef.current.get(task.id);
        if (raw.startsWith('/api/library/covers/')) {
            if (cached !== raw) stableCoversRef.current.set(task.id, raw);
            return raw;
        }
        if (cached) return cached;
        stableCoversRef.current.set(task.id, raw);
        return raw;
    };

    useEffect(() => {
        if (!isOpen) {
            abortRef.current?.abort();
            abortRef.current = null;
            setBusyTaskId(null);
            setActionError(null);
        }
    }, [isOpen]);

    useEffect(() => () => { abortRef.current?.abort(); }, []);

    if (!isOpen) return null;

    const tasks = tasksQuery.data?.list ?? [];

    const handleLoadAndPlay = async (task: KugouTransferTask, queueOnly = false) => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setBusyTaskId(task.id);
        setActionError(null);
        try {
            const song = await core.getTransferredSong(task, controller.signal);
            if (queueOnly && onQueueTransferred) {
                onQueueTransferred(song);
                onToast?.('已加入播放队列', 'success');
            } else {
                onPlayTransferred(song);
                onClose();
            }
        } catch (err: any) {
            if (err?.name === 'AbortError') return;
            setActionError(err?.message || '读取已入库歌曲失败');
        } finally {
            if (abortRef.current === controller) abortRef.current = null;
            setBusyTaskId(null);
        }
    };

    const handleDelete = async (task: KugouTransferTask) => {
        if (!isTransferTaskTerminal(task)) return;
        setBusyTaskId(task.id);
        setActionError(null);
        try {
            await core.deleteTransfer(task.id);
            await tasksQuery.refresh();
            onToast?.('已删除转存记录（已入库文件已保留）', 'info');
        } catch (err: any) {
            setActionError(err?.message || '删除记录失败');
        } finally {
            setBusyTaskId(null);
        }
    };

    return (
        <div
            className="fixed inset-0 z-[245] flex items-end justify-center bg-black/55 backdrop-blur-sm"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="云端转存队列"
                data-testid="mobile-transfer-tasks-sheet"
                className="w-full max-w-lg rounded-t-[28px] bg-white text-slate-900 shadow-2xl max-h-[85dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-center pt-3 pb-1">
                    <div className="w-10 h-1 rounded-full bg-slate-200" />
                </div>

                <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                        <CloudDownload size={18} className="text-blue-600" />
                        <h2 className="text-base font-black text-slate-800">云端转存</h2>
                        {tasks.length > 0 && (
                            <span className="text-xs text-slate-400 font-bold">{tasks.length}</span>
                        )}
                    </div>
                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            aria-label="刷新转存任务"
                            onClick={() => { void tasksQuery.refresh(); }}
                            className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
                        >
                            <RefreshCw size={18} className={tasksQuery.loading ? 'animate-spin' : ''} />
                        </button>
                        <button
                            type="button"
                            aria-label="关闭转存任务列表"
                            onClick={onClose}
                            className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
                        >
                            <X size={20} />
                        </button>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
                    {(tasksQuery.error || actionError) && (
                        <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-600 flex items-center justify-between gap-2">
                            <span>{actionError || tasksQuery.error}</span>
                            <button
                                type="button"
                                onClick={() => {
                                    setActionError(null);
                                    void tasksQuery.refresh();
                                }}
                                className="px-2.5 py-1 rounded-lg bg-white text-rose-600 font-bold shrink-0"
                            >
                                重试
                            </button>
                        </div>
                    )}

                    {tasksQuery.loading && tasks.length === 0 ? (
                        <div className="py-12 flex flex-col items-center gap-2 text-slate-400 text-xs">
                            <Loader2 size={22} className="animate-spin" />
                            加载转存任务中...
                        </div>
                    ) : tasks.length === 0 ? (
                        <div className="py-12 text-center text-slate-400 text-sm font-medium">
                            暂无云端转存记录
                        </div>
                    ) : (
                        tasks.map(task => {
                            const terminal = isTransferTaskTerminal(task);
                            const isBusy = busyTaskId === task.id;
                            const pct = Math.max(0, Math.min(100, Math.round(task.progress || 0)));
                            const coverUrl = getStableCoverUrl(task);

                            return (
                                <div
                                    key={task.id}
                                    data-testid={`transfer-task-${task.id}`}
                                    className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 space-y-2.5"
                                >
                                    <div className="flex items-center gap-3">
                                        <div className={`relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-slate-200/70 flex items-center justify-center ${!terminal ? 'ring-2 ring-blue-400/50' : 'ring-1 ring-black/5'}`}>
                                            {coverUrl ? (
                                                <LazyImage
                                                    src={coverUrl}
                                                    alt={task.title}
                                                    className="w-full h-full object-cover"
                                                    fallback={<Music size={18} className="text-slate-400" />}
                                                />
                                            ) : (
                                                <Music size={18} className="text-slate-400" />
                                            )}
                                            {!terminal && (
                                                <div className="absolute bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600/90 ring-2 ring-white">
                                                    <Loader2 size={9} className="animate-spin text-white" />
                                                </div>
                                            )}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <span className="text-sm font-bold text-slate-800 truncate">{task.title}</span>
                                                {(task.resolvedQuality || task.requestedQuality) && (
                                                    <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">
                                                        {MOBILE_QUALITY_LABELS[(task.resolvedQuality || task.requestedQuality).toLowerCase()] || task.resolvedQuality || task.requestedQuality}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-xs text-slate-500 truncate mt-0.5">
                                                {task.artist} · {task.sourceName}{task.targetPath ? ` (${task.targetPath})` : ''}
                                            </div>
                                        </div>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                                                task.status === 'completed'
                                                    ? 'bg-emerald-50 text-emerald-700'
                                                    : task.status === 'failed'
                                                        ? 'bg-rose-50 text-rose-600'
                                                        : 'bg-blue-50 text-blue-600'
                                            }`}
                                        >
                                            {formatTransferStatusLabel(task.status)}
                                        </span>
                                    </div>

                                    {!terminal && (
                                        <div className="space-y-1">
                                            <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                                <div
                                                    className="h-full bg-blue-600 transition-all duration-300"
                                                    style={{ width: `${pct}%` }}
                                                />
                                            </div>
                                            <div className="flex justify-between text-[11px] text-slate-500">
                                                <span className="truncate">{task.stageMessage || '处理中...'}</span>
                                                <span className="font-mono shrink-0">{pct}%</span>
                                            </div>
                                        </div>
                                    )}

                                    {task.status === 'failed' && (
                                        <div className="rounded-xl bg-rose-50 px-2.5 py-2 text-xs text-rose-600">
                                            {getTransferReasonText(task.error)}
                                        </div>
                                    )}

                                    <div className="flex items-center justify-end gap-2 pt-1">
                                        {task.status === 'completed' && task.songId && (
                                            <>
                                                <button
                                                    type="button"
                                                    data-testid={`transfer-play-${task.id}`}
                                                    disabled={isBusy}
                                                    onClick={() => handleLoadAndPlay(task, false)}
                                                    className="min-h-10 px-3.5 rounded-xl bg-blue-600 text-white text-xs font-bold active:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                                                >
                                                    {isBusy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} fill="currentColor" />}
                                                    立即播放
                                                </button>
                                                {onQueueTransferred && (
                                                    <button
                                                        type="button"
                                                        disabled={isBusy}
                                                        onClick={() => handleLoadAndPlay(task, true)}
                                                        className="min-h-10 px-3 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold active:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1"
                                                    >
                                                        <ListPlus size={14} />
                                                        入队
                                                    </button>
                                                )}
                                            </>
                                        )}

                                        {task.status === 'failed' && onRetryTask && (
                                            <button
                                                type="button"
                                                data-testid={`transfer-retry-${task.id}`}
                                                onClick={() => onRetryTask(buildTransferItemFromTask(task))}
                                                className="min-h-10 px-3.5 rounded-xl bg-amber-500 text-white text-xs font-bold active:bg-amber-600 inline-flex items-center gap-1"
                                            >
                                                <RotateCcw size={14} />
                                                重试转存
                                            </button>
                                        )}

                                        <button
                                            type="button"
                                            data-testid={`transfer-delete-${task.id}`}
                                            disabled={!terminal || isBusy || core.busy}
                                            title={terminal ? '删除记录（保留已入库文件）' : '进行中的任务无法取消'}
                                            onClick={() => handleDelete(task)}
                                            className="min-h-10 px-3 rounded-xl bg-white border border-slate-200 text-slate-500 text-xs font-bold active:text-rose-600 disabled:opacity-40 inline-flex items-center gap-1"
                                        >
                                            <Trash2 size={14} />
                                            {terminal ? '删除记录' : '进行中'}
                                        </button>
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
};
