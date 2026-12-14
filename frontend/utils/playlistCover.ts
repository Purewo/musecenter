import type { PlaylistCoverConfig, PlaylistEdit, Song } from '../types';
import { PlaylistEditError } from './apiErrors';

export const PLAYLIST_COVER_CONTRACT_VERSION = 'playlist-cover-1.0.0';

export function playlistEditBody(edit: PlaylistEdit): string | FormData {
    // Python validates Unicode code points rather than UTF-16 code units.
    if (edit.name !== undefined && (typeof edit.name !== 'string' || !edit.name.trim() || [...edit.name].length > 100)) {
        throw new PlaylistEditError('歌单名称须为 1–100 个字符', 'validation', 'name');
    }
    if (edit.description !== undefined && (typeof edit.description !== 'string' || [...edit.description].length > 255)) {
        throw new PlaylistEditError('描述最多 255 个字符', 'validation', 'description');
    }
    const cover = edit.cover;
    const text: { name?: string; description?: string; coverSource?: 'song' | 'auto'; coverSongId?: string } = {};
    if (edit.name !== undefined) text.name = edit.name;
    if (edit.description !== undefined) text.description = edit.description;
    if (cover?.source === 'upload') {
        if (!(cover.file instanceof Blob) || !cover.file.size) {
            throw new PlaylistEditError('请选择有效图片', 'validation', 'cover');
        }
        const form = new FormData();
        if (edit.name !== undefined) form.append('name', edit.name);
        if (edit.description !== undefined) form.append('description', edit.description);
        form.append('cover', cover.file);
        return form;
    }
    if (cover?.source === 'song') {
        if (!/^[0-9]+$/.test(cover.songId) || BigInt(cover.songId) <= 0n || BigInt(cover.songId) > 9223372036854775807n) {
            throw new PlaylistEditError('请选择有效的歌单歌曲封面', 'validation', 'cover');
        }
        text.coverSource = 'song';
        text.coverSongId = cover.songId;
    } else if (cover?.source === 'auto') {
        text.coverSource = 'auto';
    } else if (cover && cover.source !== 'keep') {
        throw new PlaylistEditError('无效封面来源', 'validation', 'cover');
    }
    return JSON.stringify(text);
}

// The complete detail.tracks array is the picker source; no library/storage scan.
export const playlistCoverChoices = (songs: Song[]): Song[] => {
    const seen = new Set<string>();
    return songs.filter(song => {
        const id = song.song_id || song.id;
        if (!song.coverUrl?.trim() || seen.has(id)) return false;
        seen.add(id);
        return true;
    });
};

export async function validatePlaylistCoverFile(file: File, config: PlaylistCoverConfig): Promise<void> {
    const declared = config.allowedMimeTypes.includes(file.type.toLowerCase()) ||
        config.allowedExtensions.some(ext => file.name.toLowerCase().endsWith(ext.toLowerCase()));
    if (!declared || !file.size) throw new PlaylistEditError('请选择 JPEG 或 PNG 图片', 'validation', 'cover');
    if (file.size > config.maxBytes) throw new PlaylistEditError(`图片不能超过 ${config.maxBytes} 字节`, 'too_large', 'cover');
    const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    const png = [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!png && !jpeg) throw new PlaylistEditError('图片内容必须是 JPEG 或 PNG', 'validation', 'cover');
    try {
        let width: number, height: number;
        if (typeof createImageBitmap === 'function') {
            const image = await createImageBitmap(file);
            width = image.width;
            height = image.height;
            image.close();
        } else {
            const url = URL.createObjectURL(file);
            try {
                const image = new Image();
                await new Promise<void>((resolve, reject) => {
                    image.onload = () => resolve();
                    image.onerror = () => reject(new Error('decode'));
                    image.src = url;
                });
                width = image.naturalWidth;
                height = image.naturalHeight;
            } finally { URL.revokeObjectURL(url); }
        }
        if (!width || !height || width * height > config.maxPixels) {
            throw new PlaylistEditError(`图片像素不能超过 ${config.maxPixels}`, 'validation', 'cover');
        }
    } catch (error) {
        if (error instanceof PlaylistEditError) throw error;
        throw new PlaylistEditError('图片损坏或无法解码，请重新选择', 'validation', 'cover');
    }
    // Server repeats full JPEG/PNG verification and decoding; client checks are advisory.
}
