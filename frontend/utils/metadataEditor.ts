import type { ApiSong, PlaylistCoverConfig, SongMetadataEditorData, SongMetadataSave, SongMetadataPatch } from '../types';
import { ApiError, PlaylistEditError } from './apiErrors';
import { validatePlaylistCoverFile } from './playlistCover';

export const METADATA_COVER_CONTRACT = 'metadata-cover-1.0.0';
export const METADATA_IMAGE_LIMITS: PlaylistCoverConfig = {
    allowedExtensions: ['.jpg', '.jpeg', '.png'], allowedMimeTypes: ['image/jpeg', 'image/png'],
    maxBytes: 10485760, maxPixels: 25000000,
};
export type MetadataEditorErrorKind = 'validation' | 'auth' | 'forbidden' | 'not_found' | 'conflict' | 'too_large' | 'server' | 'network' | 'contract';
export class MetadataEditorError extends Error {
    constructor(message: string, public kind: MetadataEditorErrorKind, public status = 0, public code?: number) { super(message); this.name = 'MetadataEditorError'; }
}
export const toMetadataEditorError = (error: unknown): MetadataEditorError => {
    if (error instanceof MetadataEditorError) return error;
    if (error instanceof PlaylistEditError) return new MetadataEditorError(error.message, error.kind === 'too_large' ? 'too_large' : 'validation');
    if (error instanceof ApiError) {
        const status = error.status, code = error.code;
        if (status === 409 || code === 40901) return new MetadataEditorError('歌曲已更新，请重新加载', 'conflict', status, code);
        if (status === 401 || code === 41001) return new MetadataEditorError('请先登录', 'auth', status, code);
        if (status === 403 || code === 41003) return new MetadataEditorError('没有编辑权限', 'forbidden', status, code);
        if (status === 404) return new MetadataEditorError('歌曲不存在', 'not_found', status, code);
        if (status === 413) return new MetadataEditorError('图片过大', 'too_large', status, code);
        if (status === 400) return new MetadataEditorError('请检查填写内容或图片', 'validation', status, code);
        if (status >= 500) return new MetadataEditorError('保存失败，请重试', 'server', status, code);
    }
    return new MetadataEditorError('暂时无法连接，请重试', 'network');
};
export const metadataSongId = (id: string) => {
    if (typeof id !== 'string' || !/^[1-9][0-9]{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) throw new MetadataEditorError('歌曲不可用', 'validation');
    return id;
};
export type MetadataForm = Record<'title' | 'artist' | 'album' | 'genre' | 'year' | 'trackNumber', string>;
export const metadataForm = (song: Partial<ApiSong>): MetadataForm => ({
    title: song.title ?? '', artist: song.artist ?? '', album: song.album ?? '', genre: song.genre ?? '',
    year: song.year == null ? '' : String(song.year), trackNumber: song.trackNumber == null ? '' : String(song.trackNumber),
});
const fields = ['title', 'artist', 'album', 'genre', 'year', 'trackNumber'] as const;
export function metadataDirtyPatch(form: MetadataForm, song: ApiSong): SongMetadataPatch {
    const previous = metadataForm(song), patch: SongMetadataPatch = {};
    for (const field of fields) if (form[field] !== previous[field]) patch[field] = form[field];
    return patch;
}
export function metadataEditorBody(save: SongMetadataSave): string | FormData {
    if (!Number.isSafeInteger(save.expectedVersion) || save.expectedVersion < 1 || !save.cover || !['keep', 'upload', 'clear', 'restore'].includes(save.cover.action)) throw new MetadataEditorError('编辑状态无效，请重新加载', 'validation');
    const patch = save.patch;
    if (!patch || typeof patch !== 'object' || Array.isArray(patch) || Object.keys(patch).some(key => !fields.includes(key as typeof fields[number]))) throw new MetadataEditorError('无效元数据字段', 'validation');
    for (const field of ['title', 'artist', 'album', 'genre'] as const) {
        const value = patch[field];
        if (value !== undefined && value !== null && (typeof value !== 'string' || [...value].length > (field === 'genre' ? 64 : 256))) throw new MetadataEditorError('填写内容过长或无效', 'validation');
    }
    if (patch.year != null && patch.year !== '' && !/^[1-9][0-9]{3}$/.test(String(patch.year))) throw new MetadataEditorError('请输入有效年份', 'validation');
    if (patch.trackNumber != null && (!/^[0-9]{0,3}$/.test(String(patch.trackNumber)) || Number(patch.trackNumber) > 999)) throw new MetadataEditorError('请输入有效音轨号', 'validation');
    const payload = JSON.stringify({ mode: 'db_only', expectedVersion: save.expectedVersion, patch, coverAction: save.cover.action });
    if (save.cover.action !== 'upload') return payload;
    if (!(save.cover.file instanceof Blob) || !save.cover.file.size) throw new MetadataEditorError('请选择有效图片', 'validation');
    const form = new FormData(); form.append('payload', payload); form.append('cover', save.cover.file);
    return form;
}
export async function validateMetadataImage(file: File, limits = METADATA_IMAGE_LIMITS) {
    try { await validatePlaylistCoverFile(file, limits); } catch (error) { throw toMetadataEditorError(error); }
}
export function validateMetadataEditorData(data: SongMetadataEditorData, expectedId: string): SongMetadataEditorData {
    const cover = data?.cover, song = data?.song;
    if (!song || song.id !== expectedId || !cover || !['legacy', 'manual', 'cleared', 'original', 'first_upload'].includes(cover.state) ||
        !Number.isSafeInteger(cover.version) || cover.version < 1 || typeof cover.canRestore !== 'boolean' ||
        ![null, 'embedded', 'first_upload'].includes(cover.restoreSource) ||
        !(cover.url === null || typeof cover.url === 'string') || !(cover.restoreUrl === null || typeof cover.restoreUrl === 'string') ||
        typeof cover.source !== 'string' || song.coverSource !== cover.source ||
        cover.canRestore !== (cover.restoreSource !== null && cover.restoreUrl !== null) ||
        (!cover.canRestore && (cover.restoreSource !== null || cover.restoreUrl !== null)) ||
        song.coverVersion !== cover.version || song.coverState !== cover.state || song.coverUrl !== cover.url ||
        (cover.state === 'cleared' && cover.url !== null)) throw new MetadataEditorError('编辑接口版本不匹配，请重新加载', 'contract');
    return data;
}
