/** Song revisions invalidate in-flight readers; session reset invalidates all readers. */
let generation = 0;
const revisions = new Map<string, number>();
const listeners = new Set<() => void>();
export const lyricsState = {
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    version(id: string) { return `${generation}:${revisions.get(id) || 0}`; },
    session() { return generation; },
    invalidate(id: string) { revisions.set(id, (revisions.get(id) || 0) + 1); listeners.forEach(fn => fn()); },
    reset() { generation++; revisions.clear(); listeners.forEach(fn => fn()); },
};
export interface LyricsData {
    status: string; lrcContent: string | null; source: string | null;
    format?: 'lrc' | 'text' | 'none';
}
export const LYRICS_MAX_BYTES = 500 * 1024;
export function validateLyricsText(text: string) {
    if (!text.trim()) throw new Error('Lyrics cannot be empty');
    if (text.includes('\0') || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(text)) throw new Error('Lyrics contain invalid Unicode or NUL');
    if (new TextEncoder().encode(text).length > LYRICS_MAX_BYTES) throw new Error('Lyrics exceed 500 KiB UTF-8');
}
export async function readLyricsFile(file: File) {
    if (!/\.(lrc|txt)$/i.test(file.name)) throw new Error('Choose a .lrc or .txt file');
    if (file.size > LYRICS_MAX_BYTES) throw new Error('Lyrics exceed 500 KiB UTF-8');
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw new Error('File must be valid UTF-8'); }
    validateLyricsText(text);
    return text;
}
