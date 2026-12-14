import React from 'react';
import { Music } from 'lucide-react';
import type { Song } from '../../types';
import { LazyImage } from '../common/LazyImage';

export function uniqueSourcePosters(songs: Song[]) {
    const seen = new Set<string>();
    return songs.filter(song => {
        const url = song.coverUrl?.trim();
        if (!url || seen.has(url)) return false;
        seen.add(url);
        return true;
    }).slice(0, 3);
}

// Artwork and reflections are decorative; the card's named button is the entry.
export const SourcePosterGallery: React.FC<{ songs: Song[] }> = ({ songs }) => {
    const posters = uniqueSourcePosters(songs);
    if (!posters.length) return <div aria-hidden="true" className="h-32 flex items-center justify-center text-slate-300"><Music size={48} strokeWidth={1} /></div>;
    return <div aria-hidden="true" className="pointer-events-none mx-auto flex w-full max-w-[340px] justify-center gap-3 px-1 pt-2">
        {posters.map(song => <div key={song.coverUrl} className="min-w-0 flex-1 max-w-[100px] pb-10 relative">
            <div className="relative aspect-[4/5] rounded-lg border border-slate-200/70 bg-slate-100 shadow-[0_8px_14px_-5px_rgba(55,25,70,0.3)] motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:-translate-y-1">
                <LazyImage src={song.coverUrl!} alt="" className="h-full w-full rounded-lg" placeholderClassName="bg-slate-100" fallback={<Music size={22} className="text-slate-400" />} />
                <div className="absolute inset-0 rounded-lg ring-1 ring-inset ring-white/15 bg-gradient-to-br from-white/15 via-transparent to-black/10" />
                <div className="absolute left-0 right-0 top-full mt-1 h-[30%] overflow-hidden opacity-25" style={{ maskImage: 'linear-gradient(to bottom, black, transparent)', WebkitMaskImage: 'linear-gradient(to bottom, black, transparent)' }}>
                    <div className="aspect-[4/5] -scale-y-100">
                        <LazyImage src={song.coverUrl!} alt="" className="h-full w-full rounded-lg" placeholderClassName="bg-transparent" fallback={<span />} />
                    </div>
                </div>
            </div>
        </div>)}
    </div>;
};
