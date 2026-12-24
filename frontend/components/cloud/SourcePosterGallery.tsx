import React from 'react';
import { Music } from 'lucide-react';
import type { Song } from '../../types';
import { LazyImage } from '../common/LazyImage';

export interface SourcePosterPalette {
    id: string;
    surfaceClassName: string;
    borderClassName: string;
    iconClassName: string;
    badgeClassName: string;
}

export const SOURCE_POSTER_PALETTES: readonly SourcePosterPalette[] = [
    {
        id: 'sky',
        surfaceClassName: 'bg-gradient-to-br from-sky-100 via-blue-100 to-indigo-200',
        borderClassName: 'border-sky-200/80',
        iconClassName: 'text-blue-600',
        badgeClassName: 'bg-white/65 ring-1 ring-white/70',
    },
    {
        id: 'rose',
        surfaceClassName: 'bg-gradient-to-br from-rose-100 via-pink-100 to-fuchsia-200',
        borderClassName: 'border-rose-200/80',
        iconClassName: 'text-rose-600',
        badgeClassName: 'bg-white/65 ring-1 ring-white/70',
    },
    {
        id: 'emerald',
        surfaceClassName: 'bg-gradient-to-br from-emerald-100 via-teal-100 to-cyan-200',
        borderClassName: 'border-emerald-200/80',
        iconClassName: 'text-teal-600',
        badgeClassName: 'bg-white/65 ring-1 ring-white/70',
    },
    {
        id: 'amber',
        surfaceClassName: 'bg-gradient-to-br from-amber-100 via-orange-100 to-rose-200',
        borderClassName: 'border-amber-200/80',
        iconClassName: 'text-orange-600',
        badgeClassName: 'bg-white/65 ring-1 ring-white/70',
    },
    {
        id: 'violet',
        surfaceClassName: 'bg-gradient-to-br from-violet-100 via-purple-100 to-indigo-200',
        borderClassName: 'border-violet-200/80',
        iconClassName: 'text-violet-600',
        badgeClassName: 'bg-white/65 ring-1 ring-white/70',
    },
    {
        id: 'cyan',
        surfaceClassName: 'bg-gradient-to-br from-cyan-100 via-sky-100 to-blue-200',
        borderClassName: 'border-cyan-200/80',
        iconClassName: 'text-cyan-700',
        badgeClassName: 'bg-white/65 ring-1 ring-white/70',
    },
    {
        id: 'fuchsia',
        surfaceClassName: 'bg-gradient-to-br from-fuchsia-100 via-pink-100 to-violet-200',
        borderClassName: 'border-fuchsia-200/80',
        iconClassName: 'text-fuchsia-600',
        badgeClassName: 'bg-white/65 ring-1 ring-white/70',
    },
    {
        id: 'lime',
        surfaceClassName: 'bg-gradient-to-br from-lime-100 via-emerald-100 to-teal-200',
        borderClassName: 'border-lime-200/80',
        iconClassName: 'text-emerald-700',
        badgeClassName: 'bg-white/65 ring-1 ring-white/70',
    },
] as const;

export function hashSourceKey(key: string): number {
    let hash = 2166136261;
    for (let i = 0; i < key.length; i += 1) {
        hash ^= key.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

export function getSourcePosterPalette(sourceKey?: string): SourcePosterPalette {
    const normalized = sourceKey?.trim() || 'default-source';
    return SOURCE_POSTER_PALETTES[hashSourceKey(normalized) % SOURCE_POSTER_PALETTES.length];
}

export function uniqueSourcePosters(songs: Song[]) {
    const seen = new Set<string>();
    return songs.filter(song => {
        const url = song.coverUrl?.trim();
        if (!url || seen.has(url)) return false;
        seen.add(url);
        return true;
    }).slice(0, 3);
}

const PosterPlaceholderFace: React.FC<{ palette: SourcePosterPalette; iconSize: number }> = ({ palette, iconSize }) => (
    <div
        data-poster-placeholder={palette.id}
        className={`flex h-full w-full items-center justify-center rounded-2xl ${palette.surfaceClassName}`}
    >
        <div className={`flex h-11 w-11 items-center justify-center rounded-2xl shadow-sm ${palette.badgeClassName}`}>
            <Music size={iconSize} strokeWidth={1.8} className={palette.iconClassName} />
        </div>
    </div>
);

interface FanSlotSpec {
    slot: 'left' | 'center' | 'right';
    song: Song;
    positionClassName: string;
}

function buildFanSlots(posters: Song[]): FanSlotSpec[] {
    if (posters.length === 1) {
        return [
            {
                slot: 'center',
                song: posters[0],
                positionClassName:
                    'z-30 translate-x-0 translate-y-0 rotate-0 scale-100 motion-safe:group-hover:-translate-y-1.5',
            },
        ];
    }
    if (posters.length === 2) {
        return [
            {
                slot: 'left',
                song: posters[1],
                positionClassName:
                    'z-10 -translate-x-[28px] translate-y-1.5 -rotate-[9deg] scale-[0.9] motion-safe:group-hover:-translate-x-[34px] motion-safe:group-hover:-rotate-[11deg]',
            },
            {
                slot: 'center',
                song: posters[0],
                positionClassName:
                    'z-30 translate-x-[18px] translate-y-0 rotate-[4deg] scale-100 motion-safe:group-hover:translate-x-[22px] motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:rotate-[5deg]',
            },
        ];
    }
    return [
        {
            slot: 'left',
            song: posters[1],
            positionClassName:
                'z-10 -translate-x-[48px] translate-y-2 -rotate-[10deg] scale-[0.88] motion-safe:group-hover:-translate-x-[54px] motion-safe:group-hover:-rotate-[12deg]',
        },
        {
            slot: 'center',
            song: posters[0],
            positionClassName:
                'z-30 translate-x-0 translate-y-0 rotate-0 scale-100 motion-safe:group-hover:-translate-y-1.5',
        },
        {
            slot: 'right',
            song: posters[2],
            positionClassName:
                'z-20 translate-x-[48px] translate-y-2 rotate-[10deg] scale-[0.88] motion-safe:group-hover:translate-x-[54px] motion-safe:group-hover:rotate-[12deg]',
        },
    ];
}

// Artwork is decorative; the card's named button is the entry.
export const SourcePosterGallery: React.FC<{ songs: Song[]; sourceKey?: string }> = ({ songs, sourceKey }) => {
    const posters = uniqueSourcePosters(songs);
    const palette = getSourcePosterPalette(sourceKey || posters[0]?.sourceId || posters[0]?.id);
    if (!posters.length) {
        return (
            <div
                aria-hidden="true"
                data-poster-layout="fan"
                className="pointer-events-none relative mx-auto mb-3.5 flex h-[136px] w-full max-w-[236px] items-center justify-center"
            >
                <div className="pointer-events-none absolute inset-x-10 bottom-2 h-6 rounded-full bg-slate-900/[0.06] blur-xl" />
                <div
                    data-poster-slot="center"
                    className="relative z-30 aspect-square w-[104px] overflow-hidden rounded-2xl ring-1 ring-white/85 shadow-[0_14px_26px_-14px_rgba(15,23,42,0.26)] motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:-translate-y-1.5"
                >
                    <PosterPlaceholderFace palette={palette} iconSize={24} />
                    <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/35 bg-gradient-to-br from-white/20 via-transparent to-slate-900/[0.04]" />
                </div>
            </div>
        );
    }

    const fanSlots = buildFanSlots(posters);
    return (
        <div
            aria-hidden="true"
            data-poster-layout="fan"
            className="pointer-events-none relative mx-auto mb-3.5 flex h-[136px] w-full max-w-[236px] items-center justify-center"
        >
            <div className="pointer-events-none absolute inset-x-8 bottom-2 h-6 rounded-full bg-slate-900/[0.07] blur-xl" />
            {fanSlots.map(({ slot, song, positionClassName }) => (
                <div
                    key={song.coverUrl}
                    data-poster-slot={slot}
                    className={`absolute aspect-square w-[104px] overflow-hidden rounded-2xl bg-white/80 ring-1 ring-white/85 shadow-[0_14px_26px_-14px_rgba(15,23,42,0.3)] motion-safe:transition-transform motion-safe:duration-300 ${positionClassName}`}
                >
                    <LazyImage
                        src={song.coverUrl!}
                        alt=""
                        className="h-full w-full rounded-2xl"
                        placeholderClassName="bg-slate-100/80"
                        fallback={<PosterPlaceholderFace palette={palette} iconSize={22} />}
                    />
                    <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/30 bg-gradient-to-br from-white/15 via-transparent to-slate-900/[0.05]" />
                </div>
            ))}
        </div>
    );
};
