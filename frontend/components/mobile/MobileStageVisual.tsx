import React, { useMemo } from 'react';
import { Disc, Music, Sparkles } from 'lucide-react';
import { BackgroundMode, Song } from '../../types';
import { LazyImage } from '../common/LazyImage';
import { generateCoverStyle } from '../../utils/generativeArt';

interface MobileStageVisualProps {
    song: Song;
    bgMode: BackgroundMode;
    isPlaying: boolean;
    activeLyricText?: string;
    onOpenLyrics: () => void;
    onPointerDown?: (e: React.PointerEvent) => void;
}

export const MobileStageVisual: React.FC<MobileStageVisualProps> = ({
    song,
    bgMode,
    isPlaying,
    activeLyricText,
    onOpenLyrics,
    onPointerDown,
}) => {
    const genStyle = useMemo(
        () => (!song.coverUrl ? generateCoverStyle(song.id, song.title) : {}),
        [song.id, song.title],
    );

    const renderCoverMedia = (roundedClass: string, compactFallback = false) =>
        song.coverUrl ? (
            <LazyImage
                src={song.coverUrl}
                className={`w-full h-full object-cover ${roundedClass}`}
                fallback={
                    <div className="w-full h-full flex items-center justify-center" style={genStyle}>
                        <Music size={compactFallback ? 36 : 56} className="text-white/60" />
                    </div>
                }
            />
        ) : (
            <div
                className="w-full h-full flex flex-col items-center justify-center p-4 text-center relative"
                style={genStyle}
            >
                <div className="absolute inset-0 bg-black/10" />
                <Music size={compactFallback ? 36 : 64} className="text-white/60 mb-2 drop-shadow-sm relative z-10" />
                {!compactFallback && (
                    <>
                        <h3 className="text-xl font-black text-white drop-shadow-md line-clamp-2 opacity-95 relative z-10 leading-tight">
                            {song.title}
                        </h3>
                        <p className="text-xs font-bold text-white/80 mt-1 truncate max-w-full relative z-10">
                            {song.artist}
                        </p>
                    </>
                )}
            </div>
        );

    const commonProps = {
        onClick: onOpenLyrics,
        onPointerDown,
        'data-testid': 'mobile-stage-visual',
        'data-stage-mode': bgMode,
    };

    // 1. PORTRAIT (歌手写真)
    if (bgMode === BackgroundMode.PORTRAIT || bgMode === BackgroundMode.AI_ART) {
        return (
            <div
                {...commonProps}
                className="w-[62vw] max-w-[260px] aspect-[3/4] max-h-[42dvh] [@media(max-height:660px)]:max-h-[30dvh] rounded-[28px] overflow-hidden relative shadow-[0_20px_50px_-12px_rgba(0,0,0,0.7)] border border-white/15 cursor-pointer group"
            >
                {renderCoverMedia('')}
                <div className="absolute inset-0 bg-gradient-to-b from-transparent via-black/15 to-black/85 pointer-events-none" />
                <div className="absolute bottom-4 left-4 right-4 text-left pointer-events-none">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-white/70 truncate">
                        {song.artist}
                    </div>
                    <div className="text-lg font-black text-white leading-tight line-clamp-2 drop-shadow">
                        {song.title}
                    </div>
                    <div className="mt-2 flex gap-1.5">
                        <span className="h-1 w-8 rounded-full bg-sky-400" />
                        <span className="h-1 w-2 rounded-full bg-white/30" />
                    </div>
                </div>
            </div>
        );
    }

    // 2. COLOR_VINYL (流彩彩胶)
    if (bgMode === BackgroundMode.COLOR_VINYL) {
        const palettes = [
            { base: '#7dd3fc', vibrant: '#0ea5e9', deep: '#0369a1', highlight: '#e0f2fe' },
            { base: '#fda4af', vibrant: '#f43f5e', deep: '#9f1239', highlight: '#ffe4e6' },
            { base: '#fcd34d', vibrant: '#f97316', deep: '#9a3412', highlight: '#fef3c7' },
            { base: '#c4b5fd', vibrant: '#8b5cf6', deep: '#4c1d95', highlight: '#ede9fe' },
            { base: '#6ee7b7', vibrant: '#10b981', deep: '#065f46', highlight: '#d1fae5' },
        ];
        let h = 2166136261;
        for (let i = 0; i < song.id.length; i++) {
            h ^= song.id.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        const pal = palettes[(h >>> 0) % palettes.length];
        return (
            <div
                {...commonProps}
                className="w-[78vw] max-w-[300px] aspect-square max-h-[38dvh] [@media(max-height:660px)]:max-h-[28dvh] relative flex items-center justify-center cursor-pointer"
            >
                <div className="absolute left-2 w-[62%] aspect-square rounded-xl overflow-hidden border border-white/20 shadow-2xl -rotate-2">
                    {renderCoverMedia('')}
                </div>
                <div className="relative z-10 ml-12 w-[68%] aspect-square rounded-full overflow-hidden shadow-[0_20px_50px_-10px_rgba(0,0,0,0.75)]">
                    <div
                        className="w-full h-full rounded-full flex items-center justify-center animate-[spin_9s_linear_infinite]"
                        style={{
                            animation: 'spin 9s linear infinite',
                            animationPlayState: isPlaying ? 'running' : 'paused',
                            background: `radial-gradient(circle, ${pal.highlight} 0%, ${pal.base} 46%, ${pal.vibrant} 82%, ${pal.deep} 100%)`,
                        }}
                    >
                        <div className="absolute inset-0 opacity-55" style={{ backgroundImage: `repeating-conic-gradient(from 0deg, ${pal.deep}55 0deg 8deg, transparent 8deg 22deg, ${pal.vibrant}66 22deg 28deg, transparent 28deg 40deg)` }} />
                        <div className="relative w-[38%] h-[38%] rounded-full overflow-hidden border-2 border-white/60 shadow-lg flex items-center justify-center">
                            {renderCoverMedia('rounded-full', true)}
                            <div className="absolute w-3.5 h-3.5 rounded-full bg-slate-950/90 border border-white/70" />
                        </div>
                    </div>
                    <div
                        className="absolute inset-0 rounded-full pointer-events-none border border-white/45"
                        style={{ background: 'conic-gradient(from 45deg, transparent, rgba(255,255,255,0.34) 45deg, transparent 95deg, transparent 180deg, rgba(255,255,255,0.26) 225deg, transparent 275deg)' }}
                    />
                </div>
            </div>
        );
    }

    // 3. VINYL (炫胶唱片 - translucent cover-tinted vinyl + sleeve)
    if (bgMode === BackgroundMode.VINYL) {
        return (
            <div
                {...commonProps}
                className="w-[78vw] max-w-[300px] aspect-square max-h-[38dvh] [@media(max-height:660px)]:max-h-[28dvh] relative flex items-center justify-center cursor-pointer"
            >
                <div
                    className="absolute right-2 w-[66%] aspect-square rounded-full overflow-hidden bg-slate-900 border border-white/15 shadow-[0_20px_50px_-10px_rgba(0,0,0,0.85)] flex items-center justify-center motion-safe:animate-[spin_10s_linear_infinite]"
                    style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                >
                    <div className="absolute inset-0 scale-125 opacity-80 blur-md pointer-events-none">
                        {renderCoverMedia('rounded-full', true)}
                    </div>
                    <div className="absolute inset-0 bg-black/25 pointer-events-none" />
                    <div className="absolute inset-3 rounded-full border border-white/10 pointer-events-none" />
                    <div className="absolute inset-6 rounded-full border border-black/25 pointer-events-none" />
                    <div className="relative z-10 w-[56%] h-[56%] rounded-full overflow-hidden border-2 border-black/50 shadow-inner">
                        {renderCoverMedia('rounded-full', true)}
                    </div>
                </div>
                <div className="relative z-20 -ml-14 w-[66%] aspect-square rounded-xl overflow-hidden border border-white/20 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.75)]">
                    {renderCoverMedia('')}
                    <div className="absolute inset-0 bg-gradient-to-br from-white/15 via-transparent to-black/20 pointer-events-none" />
                </div>
            </div>
        );
    }

    // 3. LIGHT_DISC (光晕封面)
    if (bgMode === BackgroundMode.LIGHT_DISC) {
        return (
            <div
                {...commonProps}
                className="w-[70vw] max-w-[280px] aspect-square max-h-[40dvh] [@media(max-height:660px)]:max-h-[29dvh] relative flex items-center justify-center cursor-pointer"
            >
                <div
                    className={`absolute -inset-3 rounded-full bg-gradient-to-tr from-cyan-400/35 via-sky-400/20 to-blue-500/35 blur-2xl pointer-events-none transition-opacity duration-700 ${
                        isPlaying ? 'opacity-100 motion-safe:animate-pulse' : 'opacity-45'
                    }`}
                />
                <div className="relative w-full h-full rounded-full overflow-hidden border-2 border-cyan-200/35 shadow-[0_0_45px_rgba(56,189,248,0.35)]">
                    {renderCoverMedia('rounded-full', true)}
                </div>
            </div>
        );
    }

    // 4. RHYTHM (炫音律动)
    if (bgMode === BackgroundMode.RHYTHM) {
        return (
            <div
                {...commonProps}
                className="w-[72vw] max-w-[280px] aspect-square max-h-[40dvh] [@media(max-height:660px)]:max-h-[29dvh] relative flex items-center justify-center cursor-pointer"
            >
                <div
                    className={`absolute -inset-2 rounded-[36px] border-2 border-rose-400/40 pointer-events-none transition-transform duration-500 ${
                        isPlaying ? 'scale-105 motion-safe:animate-pulse' : 'scale-100 opacity-40'
                    }`}
                />
                <div
                    className={`absolute -inset-5 rounded-[42px] border border-pink-400/20 pointer-events-none transition-transform duration-700 ${
                        isPlaying ? 'scale-105 opacity-75' : 'scale-95 opacity-20'
                    }`}
                />
                <div className="relative w-full h-full rounded-[30px] overflow-hidden border border-rose-300/25 shadow-[0_20px_50px_-10px_rgba(244,63,94,0.4)]">
                    {renderCoverMedia('')}
                </div>
            </div>
        );
    }

    // 5. STARRY (弥散星空)
    if (bgMode === BackgroundMode.STARRY) {
        return (
            <div
                {...commonProps}
                className="w-[68vw] max-w-[270px] aspect-square max-h-[40dvh] [@media(max-height:660px)]:max-h-[29dvh] relative flex items-center justify-center cursor-pointer"
            >
                <div className="absolute -inset-4 rounded-full bg-indigo-500/25 blur-2xl pointer-events-none" />
                <div className="absolute -inset-1.5 rounded-full border border-indigo-200/25 pointer-events-none" />
                <Sparkles
                    size={16}
                    className="absolute -top-2 right-4 text-sky-200/80 pointer-events-none motion-safe:animate-pulse"
                />
                <div className="relative w-full h-full rounded-full overflow-hidden border border-white/20 shadow-[0_18px_50px_-8px_rgba(99,102,241,0.45)]">
                    {renderCoverMedia('rounded-full', true)}
                </div>
            </div>
        );
    }

    // 6. LYRICS (风中信笺)
    if (bgMode === BackgroundMode.LYRICS) {
        return (
            <div
                {...commonProps}
                className="w-[82vw] max-w-[320px] max-h-[40dvh] [@media(max-height:660px)]:max-h-[30dvh] rounded-[28px] bg-white/10 backdrop-blur-xl border border-amber-200/25 p-4 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.55)] flex flex-col gap-3 cursor-pointer"
            >
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-16 h-16 rounded-2xl overflow-hidden shrink-0 border border-white/20 shadow-md">
                        {renderCoverMedia('rounded-2xl', true)}
                    </div>
                    <div className="min-w-0 flex-1 text-left">
                        <div className="text-sm font-black text-white truncate">{song.title}</div>
                        <div className="text-xs text-amber-100/75 truncate mt-0.5">{song.artist}</div>
                    </div>
                    <Disc size={18} className="text-amber-200/60 shrink-0" />
                </div>
                <div className="border-t border-white/10 pt-3 text-left">
                    <p className="text-sm font-semibold text-amber-50/90 leading-relaxed line-clamp-3">
                        {activeLyricText || `${song.title} · ${song.artist}`}
                    </p>
                </div>
            </div>
        );
    }

    // 7. SQUARE (方形封面 - default)
    return (
        <div
            {...commonProps}
            className="w-full max-w-[78vw] max-h-[40dvh] [@media(max-height:660px)]:max-h-[30dvh] aspect-square relative flex items-center justify-center"
        >
            <div className="w-full h-full rounded-[32px] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.6)] overflow-hidden border border-white/10 relative cursor-pointer group">
                {renderCoverMedia('transition-transform duration-700 group-active:scale-105')}
            </div>
        </div>
    );
};
