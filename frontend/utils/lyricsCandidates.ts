import type { Song } from '../types';
import type { KugouTrack } from '../webUpgradeTypes';

const normalized = (value: string | undefined) =>
    (value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

function knownArtist(artist: string | undefined) {
    return ['', '未知', '未知歌手', '未知艺术家', 'unknown', 'unknown artist', '<unknown>', 'various artists']
        .includes(normalized(artist)) ? '' : (artist ?? '').trim();
}

export function defaultLyricsQuery(song: Song) {
    return [song.title.trim(), knownArtist(song.artist)].filter(Boolean).join(' ');
}

export function rankLyricsCandidates(song: Song, tracks: readonly KugouTrack[]) {
    const title = normalized(song.title);
    const artist = normalized(knownArtist(song.artist));
    const duration = song.durationSec ?? 0;
    const scores = tracks.map(track => ({
        track,
        title: Number(normalized(track.title) === title),
        artist: Number(Boolean(artist) && normalized(track.artist) === artist),
        duration: duration > 0 && track.duration > 0 ? Math.abs(duration - track.duration) : Infinity,
    }));
    return scores.sort((a, b) => b.title - a.title || b.artist - a.artist || a.duration - b.duration)
        .map(({ track }) => track);
}
