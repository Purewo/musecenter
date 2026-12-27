import type { LyricLine } from '../types';

/** Extracted from the desktop/mobile players; supports all timestamp tags per row.
 * Metadata is not a lyric line. Plain text must not receive invented timestamps.
 */
export function parseLrc(content: string): LyricLine[] {
    const lines: LyricLine[] = [];
    const rows = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
    const offsets = rows.flatMap(row => [...row.matchAll(/^\s*\[offset\s*:\s*([+-]?\d+)\]\s*$/gi)]);
    const offsetMs = Number(offsets.at(-1)?.[1] ?? 0);
    const offset = Number.isSafeInteger(offsetMs) ? offsetMs / 1000 : 0;
    for (const row of rows) {
        const tags = [...row.matchAll(/\[(\d{1,3}):([0-5]\d(?:[.:]\d{1,3})?)\]/g)];
        const text = row.replace(/\[(\d{1,3}):([0-5]\d(?:[.:]\d{1,3})?)\]/g, '').trim();
        for (const tag of tags) lines.push({ time: Math.max(0, Number(tag[1]) * 60 + Number(tag[2].replace(':', '.')) - offset), text });
    }
    return lines.sort((a, b) => a.time - b.time);
}

/** Last line at/before the same audio time, including backward seeks and end.
 * -1 means no timed line has begun. Caller can clamp for legacy first-line UI.
 */
export function activeLyricIndex(lines: readonly LyricLine[], seconds: number, offset = .25): number {
    if (!Number.isFinite(seconds)) return -1;
    const time = Math.max(0, seconds) + offset;
    let low = 0, high = lines.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (lines[middle].time <= time) low = middle + 1;
        else high = middle;
    }
    return low - 1;
}
