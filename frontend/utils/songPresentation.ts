// Presentation only: keep API metadata intact for editing, identity and file info.
export function metadataText(value: unknown, field: 'artist' | 'album'): string {
    if (typeof value !== 'string') return '';
    const text = value.trim();
    return new RegExp(`^(unknown|unkown) ${field}$`, 'i').test(text) ? '' : text;
}

export function filenameTitle(filename: string): string {
    const stem = filename.replace(/\.(mp3|flac|m4a|wav)$/i, '');
    return stem.trim() ? stem : filename;
}

export function songPresentation(song: { title?: unknown; artist?: unknown; album?: unknown }, filename?: string) {
    // Only an actual filename fallback is safe to strip. Equality with a filename,
    // missing artist/album or codec alone cannot prove a stored title's origin.
    const title = typeof song.title === 'string' && song.title.trim() ? song.title : '';
    const artist = metadataText(song.artist, 'artist');
    const album = metadataText(song.album, 'album');
    return { title: title || (filename ? filenameTitle(filename) : ''), artist, album,
        subtitle: [artist, album].filter(Boolean).join(' · ') };
}
