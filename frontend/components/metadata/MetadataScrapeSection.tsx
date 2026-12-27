import React, { useEffect, useRef, useState } from 'react';
import { KugouArtwork } from '../common/KugouArtwork';
import { Check, ChevronDown, ChevronUp, Loader2, Music, Sparkles, Wand2 } from 'lucide-react';
import { useKugouStatus, useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useToast } from '../../contexts/ToastContext';
import { apiClient } from '../../utils/apiClient';
import type { ScrapeCandidate, ScrapeOptions, ScrapePreview } from '../../webUpgradeTypes';

export interface MetadataScrapeSectionProps {
    songId: string;
    currentValues: {
        title: string;
        artist: string;
        album: string;
        year: string;
    };
    disabled?: boolean;
    onApplied: () => void;
}

const PATCH_LABELS: Record<string, string> = {
    title: '标题',
    artist: '艺术家',
    album: '专辑',
    genre: '流派',
    year: '年份',
    trackNumber: '音轨号',
};

export const MetadataScrapeSection: React.FC<MetadataScrapeSectionProps> = ({
    songId,
    currentValues,
    disabled = false,
    onApplied,
}) => {
    const core = useWebUpgrade();
    const statusQuery = useKugouStatus(true);
    const { showToast } = useToast();

    const isAdmin = core.session.identity?.role === 'admin';
    const isBound = statusQuery.data?.bound === true;
    const isLibrarySong = /^\d+$/.test(songId);

    const [expanded, setExpanded] = useState(false);
    const [mode, setMode] = useState<NonNullable<ScrapeOptions['mode']>>('fill_missing');
    const [includeCover, setIncludeCover] = useState(true);
    const [includeLyrics, setIncludeLyrics] = useState(true);
    const [loading, setLoading] = useState(false);
    const [applying, setApplying] = useState(false);
    const [preview, setPreview] = useState<ScrapePreview | null>(null);
    const [error, setError] = useState<string | null>(null);

    const previewRef = useRef<ScrapePreview | null>(null);
    previewRef.current = preview;
    const controllerRef = useRef<AbortController | null>(null);

    const discardCurrent = () => {
        controllerRef.current?.abort();
        controllerRef.current = null;
        if (previewRef.current) {
            core.discardScrapePreview(previewRef.current);
            previewRef.current = null;
        }
        setPreview(null);
    };

    useEffect(() => {
        return () => {
            discardCurrent();
        };
    }, [songId, core.session.generation]);

    if (!isAdmin || !isBound || !isLibrarySong) return null;

    const runPreview = async (
        nextOptions: ScrapeOptions = { mode, includeCover, includeLyrics },
        candidate?: ScrapeCandidate,
    ) => {
        discardCurrent();
        const controller = new AbortController();
        controllerRef.current = controller;
        setExpanded(true);
        setLoading(true);
        setError(null);
        try {
            const res = await core.previewScrape(
                { songId, options: nextOptions, candidate },
                controller.signal,
            );
            if (controller.signal.aborted) return;
            setPreview(res);
            if (res.status === 'not_found') {
                setError('未找到高匹配结果，可继续手动编辑下方表单。');
            }
        } catch (err: any) {
            if (controller.signal.aborted) return;
            setError(err?.message || '智能匹配预览失败');
        } finally {
            if (controllerRef.current === controller) {
                controllerRef.current = null;
                setLoading(false);
            }
        }
    };

    const handleOptionChange = (patch: Partial<ScrapeOptions>) => {
        const nextMode = patch.mode ?? mode;
        const nextCover = patch.includeCover ?? includeCover;
        const nextLyrics = patch.includeLyrics ?? includeLyrics;
        setMode(nextMode);
        setIncludeCover(nextCover);
        setIncludeLyrics(nextLyrics);
        if (preview?.matched) {
            void runPreview(
                { mode: nextMode, includeCover: nextCover, includeLyrics: nextLyrics },
                preview.matched,
            );
        }
    };

    const handleConfirm = async () => {
        if (!preview || preview.status !== 'preview') return;
        setApplying(true);
        setError(null);
        try {
            const result = await core.confirmScrape(preview);
            previewRef.current = null;
            setPreview(null);
            if (result.status === 'updated') {
                if (includeLyrics || result.lyricsUpdated) {
                    apiClient.refreshSongLyrics?.(songId);
                }
                showToast('智能刮削已应用', 'success');
                onApplied();
            } else if (result.status === 'skipped') {
                showToast('当前字段已完整，未产生改动', 'info');
            } else {
                setError('未能应用匹配结果，请重试');
            }
        } catch (err: any) {
            setError(err?.message || '应用智能匹配失败');
        } finally {
            setApplying(false);
        }
    };

    const patchEntries = preview?.previewPatch
        ? Object.entries(preview.previewPatch).filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
        : [];

    return (
        <section className="rounded-2xl border border-blue-100 bg-blue-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
                <button
                    type="button"
                    onClick={() => {
                        if (expanded) {
                            discardCurrent();
                            setExpanded(false);
                        } else {
                            setExpanded(true);
                            if (!preview && !loading) void runPreview();
                        }
                    }}
                    className="flex items-center gap-2 text-xs font-bold text-blue-700"
                >
                    <Sparkles size={14} className="text-blue-500" />
                    智能刮削
                    {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                <button
                    type="button"
                    disabled={disabled || loading || applying}
                    onClick={() => void runPreview()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                    {loading ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />}
                    开始刮削
                </button>
            </div>

            {expanded && (
                <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                                type="radio"
                                name={`scrape-mode-${songId}`}
                                checked={mode === 'fill_missing'}
                                onChange={() => handleOptionChange({ mode: 'fill_missing' })}
                                disabled={loading || applying}
                            />
                            仅补全缺失
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                                type="radio"
                                name={`scrape-mode-${songId}`}
                                checked={mode === 'overwrite'}
                                onChange={() => handleOptionChange({ mode: 'overwrite' })}
                                disabled={loading || applying}
                            />
                            覆盖已有
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeCover}
                                onChange={e => handleOptionChange({ includeCover: e.target.checked })}
                                disabled={loading || applying}
                            />
                            同步封面
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeLyrics}
                                onChange={e => handleOptionChange({ includeLyrics: e.target.checked })}
                                disabled={loading || applying}
                            />
                            同步歌词
                        </label>
                    </div>

                    {error && (
                        <div role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-600">
                            {error}
                        </div>
                    )}

                    {preview && preview.candidates.length > 0 && (
                        <div className="space-y-2">
                            <div className="text-[11px] font-bold text-slate-500">候选匹配（点选切换预览）</div>
                            <div className="space-y-1.5 max-h-44 overflow-y-auto">
                                {preview.candidates.slice(0, 5).map(candidate => {
                                    const selected = preview.matched?.hash === candidate.hash;
                                    return (
                                        <button
                                            key={candidate.hash}
                                            type="button"
                                            disabled={loading || applying}
                                            onClick={() => void runPreview({ mode, includeCover, includeLyrics }, candidate)}
                                            className={`flex w-full items-center gap-2.5 rounded-xl border p-2 text-left transition-colors ${
                                                selected
                                                    ? 'border-blue-400 bg-white shadow-sm'
                                                    : 'border-slate-200/70 bg-white/60 hover:bg-white'
                                            }`}
                                        >
                                            <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-slate-100 flex items-center justify-center text-slate-300">
                                                {candidate.coverUrl ? (
                                                    <KugouArtwork src={candidate.coverUrl} alt="" className="h-full w-full object-cover" />
                                                ) : (
                                                    <Music size={15} />
                                                )}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="truncate text-xs font-bold text-slate-800">{candidate.title}</div>
                                                <div className="truncate text-[11px] text-slate-500">
                                                    {candidate.artist}{candidate.album ? ` · ${candidate.album}` : ''}
                                                </div>
                                            </div>
                                            <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-600">
                                                {Math.round(candidate.matchScore)}分
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {preview && preview.status === 'preview' && (
                        <div className="rounded-xl bg-white p-3 border border-blue-100 space-y-2">
                            <div className="text-[11px] font-bold text-slate-600">预计改动</div>
                            {patchEntries.length === 0 && !preview.willUpdateCover && !includeLyrics ? (
                                <div className="text-xs text-slate-400">当前模式无可更新字段</div>
                            ) : (
                                <ul className="space-y-1 text-xs text-slate-700">
                                    {patchEntries.map(([key, nextVal]) => {
                                        const prevVal = (currentValues as Record<string, string>)[key] || '空';
                                        return (
                                            <li key={key} className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-semibold text-slate-500">{PATCH_LABELS[key] || key}：</span>
                                                <span className="text-slate-400 line-through">{prevVal}</span>
                                                <span>→</span>
                                                <span className="font-bold text-blue-700">{String(nextVal)}</span>
                                            </li>
                                        );
                                    })}
                                    {preview.willUpdateCover && (
                                        <li className="text-blue-700 font-semibold">· 将更新歌曲封面</li>
                                    )}
                                    {includeLyrics && (
                                        <li className="text-blue-700 font-semibold">· 将同步匹配歌词</li>
                                    )}
                                </ul>
                            )}

                            <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                    type="button"
                                    disabled={applying}
                                    onClick={discardCurrent}
                                    className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100"
                                >
                                    放弃预览
                                </button>
                                <button
                                    type="button"
                                    disabled={applying || core.busy}
                                    onClick={() => void handleConfirm()}
                                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                                >
                                    {applying ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                                    应用所选匹配
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </section>
    );
};
