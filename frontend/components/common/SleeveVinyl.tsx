import React, { useEffect, useState } from 'react';
import { VinylDisc } from './VinylDisc';

export interface SleeveVinylProps {
    trackKey: string;
    coverUrl: string | null;
    alt: string;
    isPlaying: boolean;
    isBuffering: boolean;
    onCoverError?: () => void;
}
/** Original NowPlayingBackgrounds vinyl mode (40418c7), scaled into its full
 * 450x320 travel footprint. No audio/context or network ownership. */
export const SleeveVinyl: React.FC<SleeveVinylProps> = ({ trackKey, coverUrl, alt, isPlaying, isBuffering, onCoverError }) => {
    const [mountedTrack, setMountedTrack] = useState<string | null>(null);
    useEffect(() => {
        setMountedTrack(null);
        if (isBuffering) return;
        // Original entrance timing only; artwork renders immediately, independently.
        const timer = setTimeout(() => setMountedTrack(trackKey), 100);
        return () => clearTimeout(timer);
    }, [trackKey, isBuffering]);
    const active = mountedTrack === trackKey && isPlaying && !isBuffering;
    return <div className="relative w-full aspect-[45/32] select-none" data-record-active={active}>
        <div className="absolute left-[2.222222%] top-[3.125%] w-2/3 rounded-full transition-transform duration-1000 motion-reduce:transition-none shadow-[1px_4px_10px_rgba(55,40,35,0.19),0_1px_3px_rgba(55,40,35,0.12)]" style={{ transitionTimingFunction: 'cubic-bezier(0.18, 0.89, 0.32, 1.28)', transform: `translateX(${active ? 46.666667 : 13.333333}%)` }}>
            <VinylDisc appearance="share" coverUrl={coverUrl} alt={alt} isPlaying={active} isBuffering={isBuffering} />
        </div>
        <div className="relative z-20 w-[71.111111%] h-full drop-shadow-[-3px_2px_8px_rgba(55,40,35,0.18)]">
            <div className="w-full h-full bg-slate-900 relative rounded-md overflow-hidden" style={{ WebkitMaskImage: 'radial-gradient(circle at 100% 50%, transparent 5%, black 5.15625%)', maskImage: 'radial-gradient(circle at 100% 50%, transparent 5%, black 5.15625%)' }}>
                {coverUrl && <img src={coverUrl} alt={alt} referrerPolicy="no-referrer" loading="eager" decoding="async" onError={onCoverError} className="w-full h-full object-cover" />}
                <div className="absolute inset-0 border border-white/10 pointer-events-none rounded-md" />
                <div className="absolute inset-0 bg-gradient-to-br from-white/10 via-transparent to-black/20 pointer-events-none" />
            </div>
            <div className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-[2px] w-3 h-6 bg-slate-300/20 rounded-l-full backdrop-blur-sm border-l border-white/10 shadow-sm pointer-events-none" />
            <div className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-[50%] w-2 h-2 bg-black/60 rounded-full border border-white/20 shadow pointer-events-none" />
        </div>
    </div>;
};
