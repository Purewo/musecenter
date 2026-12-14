import React from 'react';
import type { CollectionState, Song } from '../../types';
import type { SortDirection, SortType } from '../../hooks/useSongSort';
import type { useFavorites } from '../../hooks/useFavorites';
import { PlaylistDetail } from '../PlaylistDetail';
import { RecentlyPlayed } from '../RecentlyPlayed';
import { AccountCollectionStatus } from './AccountCollectionStatus';

export const ProfileSongCollection: React.FC<{
    kind: 'favorites' | 'history';
    onRetry: () => void;
    currentSongId: string | null;
    isPlaying: boolean;
    state: CollectionState;
    manager: Pick<ReturnType<typeof useFavorites>, 'songs' | 'total' | 'hasMore' | 'isLoading' | 'isLoadingMore' | 'error' | 'refresh' | 'loadMore'>;
    songs?: Song[];
    onPlay: (song: Song, openPlayer?: boolean, context?: Song[]) => void;
    onContextMenu: (event: React.MouseEvent, song: Song) => void;
    onToggleLike: (song: Song) => any;
    onPlayNext?: (song: Song) => void;
    onBack: () => void;
    currentSort: SortType;
    sortDirection: SortDirection;
    onSort: (type: SortType) => void;
}> = ({ kind, state, manager, onRetry, currentSongId, isPlaying, songs = manager.songs, onPlay, onContextMenu, onToggleLike, onPlayNext, onBack, ...sort }) => {
    if (state.status !== 'ready') return <AccountCollectionStatus state={state} onRetry={onRetry} />;
    if (kind === 'history') return <RecentlyPlayed songs={songs} total={manager.total} isLoading={manager.isLoading} isLoadingMore={manager.isLoadingMore} hasMore={manager.hasMore} error={manager.error} currentSongId={currentSongId} isPlaying={isPlaying} onPlay={onPlay} onContextMenu={onContextMenu} onToggleLike={onToggleLike} onLoadMore={manager.loadMore} onRefresh={manager.refresh} onBack={onBack} {...sort} />;
    return <div className="flex flex-col h-full min-h-0">
        {manager.error && <div role="alert" className="shrink-0 px-6 text-sm text-red-500">{manager.error} <button type="button" onClick={manager.loadMore} className="min-h-11 text-blue-600">重试加载</button></div>}
        <div className="flex-1 min-h-0"><PlaylistDetail playlist={{ id: 'favorites', name: '我喜欢的音乐', trackCount: manager.total, songs }} songs={songs} currentSongId={currentSongId} isPlaying={isPlaying} onPlay={(song, open) => onPlay(song, open, songs)} onContextMenu={onContextMenu} onToggleLike={onToggleLike} onPlayNext={onPlayNext} onUpdate={async () => false} onBack={onBack} onLoadMore={manager.loadMore} hasMore={manager.hasMore} isLoadingMore={manager.isLoadingMore} {...sort} /></div>
    </div>;
};
