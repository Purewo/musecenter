import React, { useEffect, useRef, useState } from 'react';
import {
    AlertCircle,
    CheckCircle2,
    CloudDownload,
    Globe,
    Loader2,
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

    if (!canTransfer) {
        return (
            <div className="flex flex-col items-center justify-center h-64 text-slate-400 gap-2">
                <CloudDownload size={48} className="text-slate-200" />
                <p className="text-sm font-semibold">当前账号无云端转存权限</p>
            </div>
        );
    }

    const tasks = tasksQuery.data?.list ?? [];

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
            album: '',
            quality: task.requestedQuality || undefined,
        });
    };

    return (
        <div className="space-y-3">
            <KugouTransferModal
                isOpen={!!retryItem}
                items={retryItem ? [retryItem] : []}
                onClose={() => setRetryItem(null)}
                onSubmitted={() => {
                    void tasksQuery.refresh();
                }}
            />

            <div className="flex items-center justify-between px-1">
                <span className="text-xs text-slate-400">
                    进行中的任务无法取消；删除终态记录会保留已入库歌曲文件。
                </span>
                <button
                    type="button"
                    onClick={() => void tasksQuery.refresh()}
                    disabled={tasksQuery.loading}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-slate-500 border border-slate-100 shadow-sm hover:text-blue-600 disabled:opacity-50"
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
                    return (
                        <div
                            key={task.id}
                            className="group flex flex-col md:flex-row items-stretch md:items-center gap-3 md:gap-5 p-4 md:px-6 bg-white rounded-[24px] shadow-sm border border-slate-100 hover:shadow-md transition-shadow"
                        >
                            <div className="w-7 text-xs font-black text-slate-300 hidden md:block shrink-0">
                                {(index + 1).toString().padStart(2, '0')}
                            </div>

                            <div className="flex-1 min-w-0 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0 flex items-center gap-2">
                                        <span className="truncate text-sm font-bold text-slate-800">{task.title}</span>
                                        <span className="truncate text-xs font-semibold text-slate-400">{task.artist}</span>
                                        {task.resolvedQuality && (
                                            <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">
                                                {task.resolvedQuality}
                                            </span>
                                        )}
                                    </div>
                                    <span
                                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                            task.status === 'completed'
                                                ? 'bg-emerald-50 text-emerald-600'
                                                : task.status === 'failed'
                                                    ? 'bg-rose-50 text-rose-600'
                                                    : 'bg-blue-50 text-blue-600'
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
                                    </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                                    <span className="inline-flex items-center gap-1 rounded bg-slate-50 px-2 py-0.5 font-medium text-slate-500">
                                        <Globe size={11} />
                                        {task.sourceName || task.sourceId} · {task.targetPath}
                                    </span>
                                    {task.stageMessage && (
                                        <span className="truncate">{task.stageMessage}</span>
                                    )}
                                </div>

                                {active && (
                                    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                        <div
                                            className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-blue-400 to-cyan-400 transition-all duration-300"
                                            style={{ width: `${pct}%` }}
                                        />
                                    </div>
                                )}

                                {task.status === 'failed' && task.error && (
                                    <div className="text-xs font-medium text-rose-600">
                                        {formatTransferError(task.error)}
                                    </div>
                                )}
                            </div>

                            <div className="flex items-center justify-end gap-2 shrink-0">
                                {task.status === 'completed' && task.songId && (
                                    <button
                                        type="button"
                                        disabled={playingTaskId === task.id}
                                        onClick={() => void handlePlayTransferred(task)}
                                        className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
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
