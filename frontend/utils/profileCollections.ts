import { View } from '../types';
import type { CollectionKey, CollectionState, DataStatus, AccountCollectionSummary } from '../types';

export const PROFILE_DATA_CONTRACT_VERSION = 'profile-data-1.0.0';
export function collectionState(status: DataStatus, count: number | null, error: string | null = null, reason: string | null = null): CollectionState {
    if (status === 'ready' && (!Number.isSafeInteger(count) || count! < 0)) return { status: 'error', count: null, error: '无效的完整统计值', reason: null };
    return { status, count: status === 'ready' ? count : null, error, reason };
}
export function validateCollectionSummary(data: AccountCollectionSummary, userId: string) {
    if (!data || data.userId !== userId) throw new Error('统计响应账号不匹配');
    for (const key of ['favorites', 'playlists', 'history', 'downloads', 'cloud'] as const) {
        const metric = data.collections?.[key];
        if (!metric || (metric.status !== 'ready' && metric.status !== 'unavailable') ||
            (metric.status === 'ready' && (!Number.isSafeInteger(metric.count) || metric.count! < 0)) ||
            (metric.status === 'unavailable' && metric.count !== null)) throw new Error('统计响应契约不匹配');
    }
    if (data.collections.cloud.status !== 'unavailable' || data.collections.cloud.reason !== 'NO_ACCOUNT_CLOUD_OWNERSHIP') throw new Error('云盘归属契约不匹配');
    return data;
}
export function profileCollectionEntry(key: CollectionKey) {
    switch (key) {
        case 'favorites': return { view: View.FAVORITES, scope: 'account' as const };
        case 'playlists': return { view: View.PLAYLISTS, scope: 'account' as const };
        case 'history': return { view: View.RECENTLY_PLAYED, scope: 'account' as const };
        case 'downloads': return { view: View.LOCAL_DOWNLOADS, initialTab: 'downloaded' as const, scope: 'account_device' as const };
        case 'cloud': return { view: View.CLOUD_DISK, scope: 'unattributed_shared_library' as const, explanation: '共享云盘视图；当前接口无法确定个人歌曲归属，个人数量不可获取。' };
    }
}
