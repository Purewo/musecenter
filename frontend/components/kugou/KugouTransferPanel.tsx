import React, { useEffect, useRef, useState } from 'react';
import {
    AlertCircle,
    CheckCircle2,
    CloudDownload,
    Globe,
    Loader2,
    Music,
    Play,
    RefreshCw,
    RotateCcw,
    Trash2,
} from 'lucide-react';
import { useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useKugouTransferTasks } from '../../hooks/useWebUpgradeQueries';
import { isTransferActive } from '../../utils/webUpgradeWorkflows';
import type { Song } from '../../types';
import type { KugouTransferTask, TransferItem } from '../../webUpgradeTypes';
import { LazyImage } from '../common/LazyImage';
import { KugouTransferModal, formatTransferError } from './KugouTransferModal';

export interface KugouTransferPanelProps {
    isOpen: boolean;
    canTransfer: boolean;
    onPlay: (song: Song) => void;
    showToast?: (msg: string, type?: any) => void;
}

const STATUS_LABEL: Record<KugouTransferTask['status'], string> = {
    queued: '等待中',
    downloading: '下载中',
    tagging: '写入标签',
    uploading: '上传入库中',
    completed: '已入库',
    failed: '失败',
};

const QUALITY_DISPLAY: Record<string, string> = {
    viper_clear: '蝰蛇超清',
    high: 'Hi-Res 无损',
    flac: 'FLAC 无损',
    '320': 'HQ 320k',
    '128': '标准 128k',
};

function formatQualityBadge(q?: string | null): string | null {
    if (!q) return null;
    const key = q.trim().toLowerCase();
    return QUALITY_DISPLAY[key] || q;
}

function formatFileSize(bytes?: number | null): string | null {
    if (!bytes || bytes <= 0) return null;
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} B`;
}

export const KugouTransferPanel: React.FC<KugouTransferPanelProps> = ({
    isOpen,
    canTransfer,
    onPlay,
    showToast,
}) => {
    const core = useWebUpgrade();
    const tasksQuery = useKugouTransferTasks(isOpen && canTransfer);
    const [playingTaskId, setPlayingTaskId] = useState<string | null>(null);
    const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
    const [retryItem, setRetryItem] = useState<TransferItem | null>(null);
    const playControllerRef = useRef<AbortController | null>(null);
    const stableCoversRef = useRef<Map<string, string>>(new Map());

    useEffect(() => {
        if (!isOpen) {
            playControllerRef.current?.abort();
            playControllerRef.current = null;
            setPlayingTaskId(null);
        }
        return () => {
            playControllerRef.current?.abort();
            playControllerRef.current = null;
        };
    }, [isOpen, core.session.generation]);

    useEffect(() => {
        stableCoversRef.current.clear();
    }, [core.session.generation]);

    const getStableCoverUrl = (task: KugouTransferTask): string | null => {
        const raw = task.coverUrl || null;
        if (!raw) return stableCoversRef.current.get(task.id) ?? null;
        const cached = stableCoversRef.current.get(task.id);
        // Permanent library cover always wins once ingested; for rotating /api/kugou/media/<fernet> tokens,
        // keep the first resolved token per task so 2.5s polling never causes poster reload flicker.
        if (raw.startsWith('/api/library/covers/')) {
            if (cached !== raw) stableCoversRef.current.set(task.id, raw);
            return raw;
        }
        if (cached) return cached;
        stableCoversRef.current.set(task.id, raw);
        return raw;
    };

    if (!canTransfer) {
        return (
            <div className="flex flex-col items-center justify-center h-64 text-slate-400 gap-2">
                <CloudDownload size={48} className="text-slate-200" />
                <p className="text-sm font-semibold">当前账号无云端转存权限</p>
            </div>
        );
    }

    const tasks = tasksQuery.data?.list ?? [];
    const activeCount = tasks.filter(isTransferActive).length;

    const handlePlayTransferred = async (task: KugouTransferTask) => {
        if (!task.songId || task.status !== 'completed') return;
        playControllerRef.current?.abort();
        const controller = new AbortController();
        playControllerRef.current = controller;
        setPlayingTaskId(task.id);
        try {
            const song = await core.getTransferredSong(task, controller.signal);
            if (controller.signal.aborted) return;
            onPlay(song);
            showToast?.(`开始播放已入库曲目：${song.title}`, 'success');
        } catch (err: any) {
            if (controller.signal.aborted) return;
            showToast?.(err?.message || '读取入库歌曲失败', 'error');
        } finally {
            if (playControllerRef.current === controller) {
                playControllerRef.current = null;
                setPlayingTaskId(null);
            }
        }
    };

    const handleDeleteTask = async (task: KugouTransferTask) => {
        if (isTransferActive(task)) {
            showToast?.('进行中的转存任务无法取消，请等待结束后删除记录', 'warning');
            return;
        }
        setDeletingTaskId(task.id);
        try {
            await core.deleteTransfer(task.id);
            await tasksQuery.refresh();
            showToast?.('已删除转存记录（已入库文件已保留）', 'info');
        } catch (err: any) {
            showToast?.(err?.message || '删除转存记录失败', 'error');
        } finally {
            setDeletingTaskId(null);
        }
    };

    const handleRetryTask = (task: KugouTransferTask) => {
        setRetryItem({
            hash: task.hash,
            title: task.title,
            artist: task.artist,
            album: task.album || '',
            coverUrl: task.coverUrl || null,
            quality: task.requestedQuality || undefined,
        });
    };

    return (
        <div className="space-y-3.5">
            <KugouTransferModal
                isOpen={!!retryItem}
                items={retryItem ? [retryItem] : []}
                onClose={() => setRetryItem(null)}
                onSubmitted={() => {
                    void tasksQuery.refresh();
                }}
            />

            <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span className="font-semibold text-slate-500">
                        {activeCount > 0 ? `正在转存 ${activeCount} 首 · ` : ''}共 {tasks.length} 条记录
                    </span>
                    <span className="hidden sm:inline text-slate-300">·</span>
                    <span className="hidden sm:inline">删除记录不会移除云盘歌曲文件</span>
                </div>
                <button
                    type="button"
                    onClick={() => void tasksQuery.refresh()}
                    disabled={tasksQuery.loading}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-slate-600 border border-slate-200/80 shadow-sm hover:border-blue-200 hover:text-blue-600 transition-colors disabled:opacity-50"
                >
                    <RefreshCw size={13} className={tasksQuery.loading ? 'animate-spin' : ''} />
                    刷新队列
                </button>
            </div>

            {tasksQuery.error && (
                <div role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-xs font-medium text-rose-600">
                    {tasksQuery.error}
                </div>
            )}

            {tasksQuery.loading && tasks.length === 0 ? (
                <div role="status" className="flex items-center justify-center h-56 text-slate-400 gap-2 text-sm">
                    <Loader2 size={18} className="animate-spin text-blue-500" />
                    正在加载云端转存记录…
                </div>
            ) : tasks.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-64 text-slate-300">
                    <CloudDownload size={64} className="mb-4 text-slate-200" />
                    <p className="font-medium">暂无云端转存任务</p>
                </div>
            ) : (
                tasks.map((task, index) => {
                    const active = isTransferActive(task);
                    const pct = Math.max(0, Math.min(100, Math.round(task.progress || 0)));
                    const qualityLabel = formatQualityBadge(task.resolvedQuality || task.requestedQuality);
                    const sizeText = formatFileSize(task.fileSize);
                    const extText = task.resolvedExt ? task.resolvedExt.toUpperCase() : null;
                    const canQuickPlay = task.status === 'completed' && !!task.songId;
                    const coverUrl = getStableCoverUrl(task);

                    return (
                        <div
                            key={task.id}
                            className={`group relative overflow-hidden flex flex-col md:flex-row items-stretch md:items-center gap-3.5 md:gap-5 p-4 md:px-5 bg-white rounded-[24px] shadow-sm border transition-all duration-300 ${
                                active
                                    ? 'border-blue-200/80 shadow-[0_10px_28px_-14px_rgba(37,99,235,0.28)]'
                                    : 'border-slate-100 hover:border-slate-200/80 hover:shadow-md'
                            }`}
                        >
                            {/* Soft ambient poster tint wash on the left */}
                            {coverUrl && (
                                <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute -left-8 top-1/2 -translate-y-1/2 h-36 w-36 rounded-full opacity-[0.14] blur-2xl transition-opacity duration-500 group-hover:opacity-[0.22]"
                                >
                                    <LazyImage src={coverUrl} className="h-full w-full rounded-full object-cover" />
                                </div>
                            )}

                            {/* Index + Album Poster */}
                            <div className="relative z-10 flex items-center gap-3.5 shrink-0">
                                <div className="w-6 text-center text-xs font-black text-slate-300 hidden md:block tabular-nums">
                                    {(index + 1).toString().padStart(2, '0')}
                                </div>

                                <div
                                    onClick={() => canQuickPlay && void handlePlayTransferred(task)}
                                    className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-slate-100 to-blue-50/70 shadow-sm ${
                                        active ? 'ring-2 ring-blue-400/50' : 'ring-1 ring-black/5'
                                    } ${canQuickPlay ? 'cursor-pointer' : ''}`}
                                >
                                    {coverUrl ? (
                                        <LazyImage
                                            src={coverUrl}
                                            alt={task.title}
                                            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                                            fallback={
                                                <div className="flex h-full w-full items-center justify-center text-slate-300">
                                                    <Music size={22} />
                                                </div>
                                            }
                                        />
                                    ) : (
                                        <div className="flex h-full w-full items-center justify-center text-slate-300">
                                            <Music size={22} />
                                        </div>
                                    )}

                                    {active && (
                                        <div className="absolute bottom-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600/90 shadow-md ring-2 ring-white">
                                            <Loader2 size={10} className="animate-spin text-white" />
                                        </div>
                                    )}

                                    {canQuickPlay && (
                                        <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-blue-600 shadow-md">
                                                <Play size={14} className="fill-current ml-0.5" />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Metadata & Progress */}
                            <div className="relative z-10 flex-1 min-w-0 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0 flex items-center gap-2">
                                        <span className="truncate text-sm font-extrabold text-slate-800">{task.title}</span>
                                        <span className="truncate text-xs font-semibold text-slate-400">{task.artist}</span>
                                        {qualityLabel && (
                                            <span className="shrink-0 rounded-md border border-blue-200/70 bg-gradient-to-r from-blue-50 to-sky-50 px-2 py-0.5 text-[10px] font-bold text-blue-600">
                                                {qualityLabel}
                                            </span>
                                        )}
                                    </div>
                                    <span
                                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                                            task.status === 'completed'
                                                ? 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/60'
                                                : task.status === 'failed'
                                                    ? 'bg-rose-50 text-rose-600 ring-1 ring-rose-200/60'
                                                    : 'bg-blue-50 text-blue-600 ring-1 ring-blue-200/70'
                                        }`}
                                    >
                                        {task.status === 'completed' ? (
                                            <CheckCircle2 size={12} />
                                        ) : task.status === 'failed' ? (
                                            <AlertCircle size={12} />
                                        ) : (
                                            <Loader2 size={12} className="animate-spin" />
                                        )}
                                        {STATUS_LABEL[task.status]}
                                        {active && pct > 0 ? ` · ${pct}%` : ''}
                                    </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100/80 px-2.5 py-0.5 font-medium text-slate-500">
                                        <Globe size={11} className="text-slate-400" />
                                        {task.sourceName || task.sourceId} · {task.targetPath}
                                    </span>
                                    {(sizeText || extText) && (
                                        <span className="font-mono text-[10px] font-semibold text-slate-400 tabular-nums">
                                            {[sizeText, extText].filter(Boolean).join(' · ')}
                                        </span>
                                    )}
                                    {task.stageMessage && (
                                        <span className="truncate text-slate-400">{task.stageMessage}</span>
                                    )}
                                </div>

                                {active && (
                                    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                        <div
                                            className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-blue-500 via-sky-400 to-cyan-400 shadow-[0_0_10px_rgba(56,189,248,0.55)] transition-all duration-300"
                                            style={{ width: `${Math.max(4, pct)}%` }}
                                        />
                                    </div>
                                )}

                                {task.status === 'failed' && task.error && (
                                    <div className="text-xs font-medium text-rose-600">
                                        {formatTransferError(task.error)}
                                    </div>
                                )}
                            </div>

                            {/* Actions */}
                            <div className="relative z-10 flex items-center justify-end gap-2 shrink-0">
                                {canQuickPlay && (
                                    <button
                                        type="button"
                                        disabled={playingTaskId === task.id}
                                        onClick={() => void handlePlayTransferred(task)}
                                        className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-blue-600 to-blue-500 px-4 py-2 text-xs font-bold text-white shadow-[0_6px_16px_-4px_rgba(37,99,235,0.5)] hover:from-blue-700 hover:to-blue-600 active:scale-95 transition-all disabled:opacity-50"
                                    >
                                        {playingTaskId === task.id ? (
                                            <Loader2 size={13} className="animate-spin" />
                                        ) : (
                                            <Play size={13} className="fill-current" />
                                        )}
                                        立即播放
                                    </button>
                                )}

                                {task.status === 'failed' && (
                                    <button
                                        type="button"
                                        onClick={() => handleRetryTask(task)}
                                        className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-600 hover:bg-blue-600 hover:text-white transition-colors"
                                    >
                                        <RotateCcw size={13} />
                                        重选重试
                                    </button>
                                )}

                                <button
                                    type="button"
                                    disabled={active || deletingTaskId === task.id}
                                    title={active ? '进行中的任务无法删除' : '删除记录（保留已入库文件）'}
                                    aria-label={`删除记录 ${task.title}`}
                                    onClick={() => void handleDeleteTask(task)}
                                    className="rounded-full p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-500 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400 transition-colors"
                                >
                                    {deletingTaskId === task.id ? (
                                        <Loader2 size={16} className="animate-spin" />
                                    ) : (
                                        <Trash2 size={16} />
                                    )}
                                </button>
                            </div>
                        </div>
                    );
                })
            )}
        </div>
    );
};
