import React, { useEffect, useRef, useState } from 'react';
import { KugouArtwork } from '../common/KugouArtwork';
import { Check, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import type { Song } from '../../types';
import type { ScrapeApplied, ScrapeCandidate, ScrapeOptions, ScrapePreview } from '../../webUpgradeTypes';
import { useWebUpgrade } from '../../contexts/WebUpgradeContext';

interface MobileScrapeConfirmSheetProps {
    isOpen: boolean;
    song: Song | null;
    onClose: () => void;
    onApplied?: (applied: ScrapeApplied) => void;
    onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const PATCH_LABELS: Record<string, string> = {
    title: '歌曲名',
    artist: '歌手',
    album: '专辑',
    genre: '流派',
    year: '年份',
    trackNumber: '音轨号',
};

export const MobileScrapeConfirmSheet: React.FC<MobileScrapeConfirmSheetProps> = ({
    isOpen,
    song,
    onClose,
    onApplied,
    onToast,
}) => {
    const core = useWebUpgrade();
    const [mode, setMode] = useState<'fill_missing' | 'overwrite'>('fill_missing');
    const [includeCover, setIncludeCover] = useState(true);
    const [includeLyrics, setIncludeLyrics] = useState(true);
    const [preview, setPreview] = useState<ScrapePreview | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const abortRef = useRef<AbortController | null>(null);
    const previewRef = useRef<ScrapePreview | null>(null);
    previewRef.current = preview;

    const songId = song ? String(song.song_id || song.id || '') : '';

    const runPreview = async (opts: ScrapeOptions, candidate?: ScrapeCandidate) => {
        if (!songId) return;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setLoading(true);
        setError(null);
        try {
            const previous = previewRef.current;
            const res = await core.previewScrape(
                { songId, options: opts, candidate },
                controller.signal,
            );
            if (previous && previous !== res) {
                core.discardScrapePreview(previous);
            }
            setPreview(res);
        } catch (err: any) {
            if (err?.name === 'AbortError') return;
            setError(err?.message || '智能匹配预览失败');
        } finally {
            if (abortRef.current === controller) {
                abortRef.current = null;
                setLoading(false);
            }
        }
    };

    useEffect(() => {
        if (!isOpen || !songId) {
            abortRef.current?.abort();
            abortRef.current = null;
            if (previewRef.current) {
                core.discardScrapePreview(previewRef.current);
                setPreview(null);
            }
            setError(null);
            setLoading(false);
            return;
        }
        void runPreview({ mode, includeCover, includeLyrics });
    }, [isOpen, songId, core.session.generation]);

    useEffect(() => {
        return () => {
            abortRef.current?.abort();
            if (previewRef.current) {
                core.discardScrapePreview(previewRef.current);
            }
        };
    }, []);

    if (!isOpen || !song) return null;

    const handleOptionChange = (next: Partial<ScrapeOptions>) => {
        const nextMode = next.mode ?? mode;
        const nextCover = next.includeCover ?? includeCover;
        const nextLyrics = next.includeLyrics ?? includeLyrics;
        setMode(nextMode);
        setIncludeCover(nextCover);
        setIncludeLyrics(nextLyrics);
        void runPreview(
            { mode: nextMode, includeCover: nextCover, includeLyrics: nextLyrics },
            preview?.matched ?? undefined,
        );
    };

    const handleSelectCandidate = (candidate: ScrapeCandidate) => {
        void runPreview({ mode, includeCover, includeLyrics }, candidate);
    };

    const handleConfirm = async () => {
        if (!preview || preview.status !== 'preview' || !preview.matched) return;
        setError(null);
        try {
            const applied = await core.confirmScrape(preview);
            setPreview(null);
            onApplied?.(applied);
            onToast?.(applied.status === 'updated' ? '已应用智能匹配结果' : '未产生字段变更', 'success');
            onClose();
        } catch (err: any) {
            setError(err?.message || '应用匹配失败，请重新预览后再确认');
        }
    };

    const patchEntries = Object.entries(preview?.previewPatch ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== '');

    return (
        <div
            className="fixed inset-0 z-[260] flex items-end justify-center bg-black/55 backdrop-blur-sm"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="单曲智能匹配确认"
                data-testid="mobile-scrape-confirm-sheet"
                className="w-full max-w-lg rounded-t-[28px] bg-white text-slate-900 shadow-2xl max-h-[88dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-center pt-3 pb-1">
                    <div className="w-10 h-1 rounded-full bg-slate-200" />
                </div>

                <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                        <Sparkles size={18} className="text-blue-600" />
                        <h2 className="text-base font-black text-slate-800">智能匹配确认</h2>
                    </div>
                    <button
                        type="button"
                        aria-label="关闭智能匹配"
                        onClick={onClose}
                        className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                    <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3">
                        <div className="text-sm font-bold text-slate-800 truncate">{song.title}</div>
                        <div className="text-xs text-slate-500 truncate mt-0.5">{song.artist} · {song.album || '未知专辑'}</div>
                    </div>

                    {/* Options */}
                    <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={() => handleOptionChange({ mode: 'fill_missing' })}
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
                                onClick={() => handleOptionChange({ mode: 'overwrite' })}
                                className={`min-h-11 rounded-xl border text-xs font-bold ${
                                    mode === 'overwrite'
                                        ? 'bg-blue-600 text-white border-blue-600'
                                        : 'bg-white text-slate-600 border-slate-200'
                                }`}
                            >
                                覆盖已有字段
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <label className="min-h-11 px-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-700">
                                <span>同步封面</span>
                                <input
                                    type="checkbox"
                                    checked={includeCover}
                                    onChange={e => handleOptionChange({ includeCover: e.target.checked })}
                                    className="w-4 h-4 accent-blue-600"
                                />
                            </label>
                            <label className="min-h-11 px-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-700">
                                <span>同步歌词</span>
                                <input
                                    type="checkbox"
                                    checked={includeLyrics}
                                    onChange={e => handleOptionChange({ includeLyrics: e.target.checked })}
                                    className="w-4 h-4 accent-blue-600"
                                />
                            </label>
                        </div>
                    </div>

                    {loading && (
                        <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                            <Loader2 size={18} className="animate-spin" />
                            正在匹配并生成字段改动预览...
                        </div>
                    )}

                    {error && (
                        <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-600 flex items-center justify-between gap-2">
                            <span>{error}</span>
                            <button
                                type="button"
                                onClick={() => { void runPreview({ mode, includeCover, includeLyrics }); }}
                                className="px-2.5 py-1 rounded-lg bg-white text-rose-600 font-bold shrink-0 inline-flex items-center gap-1"
                            >
                                <RefreshCw size={12} /> 重试
                            </button>
                        </div>
                    )}

                    {!loading && preview?.status === 'not_found' && (
                        <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-center text-xs text-slate-500">
                            未找到高匹配结果，可关闭后手动编辑歌曲资料。
                        </div>
                    )}

                    {!loading && preview?.status === 'preview' && (
                        <>
                            {/* Candidates */}
                            {preview.candidates.length > 0 && (
                                <div>
                                    <div className="text-xs font-bold text-slate-500 mb-2">
                                        候选匹配（共 {Math.min(5, preview.candidates.length)} 条）
                                    </div>
                                    <div className="space-y-2">
                                        {preview.candidates.slice(0, 5).map(candidate => {
                                            const selected = preview.matched?.hash === candidate.hash;
                                            return (
                                                <button
                                                    key={candidate.hash}
                                                    type="button"
                                                    data-testid={`scrape-candidate-${candidate.hash}`}
                                                    onClick={() => handleSelectCandidate(candidate)}
                                                    className={`w-full p-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                                                        selected
                                                            ? 'bg-blue-50 border-blue-400'
                                                            : 'bg-white border-slate-200 active:bg-slate-50'
                                                    }`}
                                                >
                                                    <div className="w-10 h-10 rounded-lg bg-slate-100 overflow-hidden shrink-0">
                                                        {candidate.coverUrl && (
                                                            <KugouArtwork src={candidate.coverUrl} alt="" className="w-full h-full object-cover" />
                                                        )}
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="text-xs font-bold text-slate-800 truncate">{candidate.title}</div>
                                                        <div className="text-[11px] text-slate-500 truncate">
                                                            {candidate.artist} · {candidate.album || '未知专辑'}
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                                            {Math.round(candidate.matchScore * 100)}%
                                                        </span>
                                                        {selected && <Check size={16} className="text-blue-600" />}
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Patch Diff Preview */}
                            <div className="rounded-2xl bg-blue-50/70 border border-blue-100 p-3.5 space-y-2">
                                <div className="text-xs font-bold text-blue-800">预计写入改动</div>
                                {patchEntries.length === 0 && !preview.willUpdateCover && !includeLyrics ? (
                                    <div className="text-xs text-slate-500">当前所选模式无字段变更。</div>
                                ) : (
                                    <div className="space-y-1.5 text-xs">
                                        {patchEntries.map(([field, nextVal]) => (
                                            <div key={field} className="flex items-center justify-between gap-2 text-slate-700">
                                                <span className="text-slate-500 shrink-0">{PATCH_LABELS[field] || field}</span>
                                                <span className="font-semibold truncate">{String(nextVal)}</span>
                                            </div>
                                        ))}
                                        {preview.willUpdateCover && (
                                            <div className="text-blue-700 font-medium">将同步更新歌曲封面</div>
                                        )}
                                        {includeLyrics && (
                                            <div className="text-blue-700 font-medium">将同步匹配并刷新歌词缓存</div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </>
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
                        data-testid="scrape-confirm-apply-btn"
                        disabled={loading || core.busy || preview?.status !== 'preview' || !preview.matched}
                        onClick={handleConfirm}
                        className="min-h-12 rounded-2xl bg-blue-600 text-white text-sm font-bold active:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
                    >
                        {core.busy && <Loader2 size={16} className="animate-spin" />}
                        应用所选匹配
                    </button>
                </div>
            </div>
        </div>
    );
};
