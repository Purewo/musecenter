import type { LyricLine } from '../../types';
import { parseLrc } from '../../utils/lyrics';
import { LYRICS_MAX_BYTES, type LyricsData } from '../../utils/lyricsState';
import type { ManualLyricsState } from '../../utils/manualLyricsEditor';

export type ExistingLyricsStatus = 'unknown' | 'has_lyrics' | 'none';

export interface LyricsDraftSummary {
    hasContent: boolean;
    mode: 'empty' | 'synced' | 'plain';
    syncedLines: LyricLine[];
    plainLines: string[];
    lineCount: number;
    byteLength: number;
    exceedsLimit: boolean;
}

const utf8Encoder = new TextEncoder();

export function resolveExistingLyricsStatus(state: {
    loading: boolean;
    error: string | null;
    data: LyricsData | null;
}): ExistingLyricsStatus {
    if (state.loading || state.error || !state.data) return 'unknown';
    if (state.data.status === 'found' && state.data.format !== 'none' && Boolean(state.data.lrcContent?.trim())) {
        return 'has_lyrics';
    }
    if (state.data.status === 'not_found' || state.data.format === 'none' || !state.data.lrcContent?.trim()) {
        return 'none';
    }
    return 'unknown';
}

export function analyzeLyricsDraft(text: string): LyricsDraftSummary {
    const byteLength = utf8Encoder.encode(text).length;
    const exceedsLimit = byteLength > LYRICS_MAX_BYTES;
    if (!text.trim()) {
        return {
            hasContent: false,
            mode: 'empty',
            syncedLines: [],
            plainLines: [],
            lineCount: 0,
            byteLength,
            exceedsLimit,
        };
    }

    const syncedLines = parseLrc(text);
    if (syncedLines.length > 0) {
        return {
            hasContent: true,
            mode: 'synced',
            syncedLines,
            plainLines: [],
            lineCount: syncedLines.length,
            byteLength,
            exceedsLimit,
        };
    }

    const plainLines = text
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map(line => line.trimEnd())
        .filter(line => line.trim().length > 0);

    return {
        hasContent: true,
        mode: 'plain',
        syncedLines: [],
        plainLines,
        lineCount: plainLines.length,
        byteLength,
        exceedsLimit,
    };
}

export function formatLyricsTimestamp(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const totalSeconds = Math.floor(seconds);
    const minutes = Math.floor(totalSeconds / 60);
    const remainder = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

export function formatByteSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(bytes >= 100 * 1024 ? 0 : 1)} KiB`;
}

export function getSaveActionLabel(
    phase: ManualLyricsState['phase'],
    existingStatus: ExistingLyricsStatus,
): string {
    if (phase === 'reading') return '读取中…';
    if (phase === 'saving') return '保存中…';
    return existingStatus === 'has_lyrics' ? '替换并保存' : '保存歌词';
}
