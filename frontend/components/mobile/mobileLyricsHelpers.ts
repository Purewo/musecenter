import type { LyricLine } from '../../types';
import { parseLrc } from '../../utils/lyrics';
import { LYRICS_MAX_BYTES, type LyricsData } from '../../utils/lyricsState';

export type ExistingLyricsStatus = 'existing' | 'none' | 'unknown';

export interface LyricsReaderSnapshot {
    data: LyricsData | null;
    lines: readonly LyricLine[];
    plainText: string;
    loading: boolean;
    error: string | null;
}

export interface LyricsDraftAnalysis {
    mode: 'empty' | 'lrc' | 'plain';
    hasContent: boolean;
    lines: LyricLine[];
    plainLines: string[];
    lineCount: number;
    bytes: number;
    overLimit: boolean;
}

/**
 * Derive whether the target song already has lyrics strictly from real reader data.
 * Loading, error, or absent data always yields 'unknown' so UI never fabricates state.
 */
export function resolveExistingLyricsStatus(reader: LyricsReaderSnapshot): ExistingLyricsStatus {
    if (reader.loading || reader.error || !reader.data) return 'unknown';
    if (reader.lines.length > 0 || reader.plainText.trim().length > 0) return 'existing';
    if (reader.data.format !== 'none' && typeof reader.data.lrcContent === 'string' && reader.data.lrcContent.trim().length > 0) {
        return 'existing';
    }
    return 'none';
}

/**
 * Analyze draft lyrics using the shared LRC parser and UTF-8 byte limit.
 */
export function analyzeLyricsDraft(text: string): LyricsDraftAnalysis {
    const bytes = new TextEncoder().encode(text).length;
    const overLimit = bytes > LYRICS_MAX_BYTES;
    if (!text.trim()) {
        return {
            mode: 'empty',
            hasContent: false,
            lines: [],
            plainLines: [],
            lineCount: 0,
            bytes,
            overLimit,
        };
    }
    const parsed = parseLrc(text);
    if (parsed.length > 0) {
        return {
            mode: 'lrc',
            hasContent: true,
            lines: parsed,
            plainLines: [],
            lineCount: parsed.length,
            bytes,
            overLimit,
        };
    }
    const plainLines = text
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean);
    return {
        mode: 'plain',
        hasContent: true,
        lines: [],
        plainLines,
        lineCount: plainLines.length,
        bytes,
        overLimit,
    };
}

export function formatLyricTimestamp(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const totalSeconds = Math.floor(seconds);
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatLyricsByteSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(bytes >= 100 * 1024 ? 0 : 1)} KiB`;
}
