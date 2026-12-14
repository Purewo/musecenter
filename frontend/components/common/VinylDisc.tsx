import React, { useState } from 'react';

export interface VinylDiscProps {
    coverUrl?: string | null;
    appearance?: 'original' | 'share';
    alt?: string;
    isPlaying: boolean;
    isBuffering?: boolean;
    className?: string;
    fallbackStyle?: React.CSSProperties;
}

/** Disc face extracted from NowPlayingBackgrounds' existing vinyl mode.
 * Pure presentation: no player context, analyser, account, audio or URL lookup.
 * Parent owns sizing/position and supplies the already-authorized cover URL.
 */
export const VinylDisc: React.FC<VinylDiscProps> = ({ coverUrl, alt = '歌曲封面', isPlaying, isBuffering = false, className = '', fallbackStyle, appearance = 'original' }) => {
    const [failed, setFailed] = useState<string | null>(null);
    const cover = coverUrl && failed !== coverUrl ? coverUrl : null;
    const soft = appearance === 'share';
    return <div className={`relative aspect-square w-full rounded-full flex items-center justify-center overflow-hidden border border-white/5 bg-slate-900 animate-[spin_6s_linear_infinite] motion-reduce:animate-none ${className}`} style={{ animationPlayState: isPlaying && !isBuffering ? 'running' : 'paused', ...(soft ? { containerType: 'inline-size' as const } : {}) }}>
        <div aria-hidden="true" className={soft ? 'absolute inset-0 scale-[1.08]' : 'absolute inset-0 blur-2xl scale-125 opacity-80'} style={soft ? { ...(!cover ? fallbackStyle : {}), filter: 'blur(2cqw) brightness(1.12) saturate(1.05)' } : cover ? undefined : fallbackStyle}>
            {cover && <img src={cover} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" onError={() => setFailed(cover)} />}
        </div>
        <div aria-hidden="true" className={soft ? 'absolute inset-0 bg-black/[0.06]' : 'absolute inset-0 bg-black/20'} />
        <div aria-hidden="true" className={soft ? 'absolute inset-0 rounded-full opacity-60' : 'absolute inset-0 rounded-full opacity-60 mix-blend-overlay'} style={{ background: soft ? 'repeating-radial-gradient(rgba(255,255,255,0.5) 0%, rgba(255,255,255,0.5) 0.18%, rgba(0,0,0,0.22) 0.32%, transparent 0.6%, transparent 0.9%)' : 'repeating-radial-gradient(#000 0px, #000 2px, transparent 3px, transparent 4px)' }} />
        <div aria-hidden="true" className={soft ? 'absolute inset-0 rounded-full opacity-25 mix-blend-plus-lighter' : 'absolute inset-0 rounded-full opacity-40 mix-blend-plus-lighter'} style={{ background: 'conic-gradient(from 45deg, transparent 0%, rgba(255,255,255,0.3) 25%, transparent 50%, rgba(255,255,255,0.3) 75%, transparent 100%)' }} />
        <div className={`relative z-10 w-3/5 h-3/5 rounded-full overflow-hidden bg-slate-800 ${soft ? 'border-2 border-black/35 shadow-md' : 'border-4 border-black/80 shadow-2xl'}`} style={cover ? undefined : fallbackStyle}>
            {cover ? <img src={cover} alt={alt} referrerPolicy="no-referrer" className="w-full h-full object-cover" onError={() => setFailed(cover)} /> : <span role="img" aria-label={alt} className="absolute inset-0 rounded-full border border-white/10" />}
        </div>
    </div>;
};
