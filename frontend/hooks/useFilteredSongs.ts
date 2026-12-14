
import { useMemo } from 'react';
import { View, Song } from '../types';

export const useFilteredSongs = (
    currentView: View,
    activePlaylistId: string | null,
    searchQuery: string,
    librarySongs: Song[],
    favoritesSongs: Song[],
    freshSongs: Song[],
    historySongs: Song[],
    playlistManager: any,
    favoriteSet: Set<string>,
    albumSongs?: Song[] // New optional prop for album view
) => {
    return useMemo(() => {
        let songs: Song[] = [];
  
        if (currentView === View.PLAYLIST_DETAIL) {
            if (albumSongs) {
                // If we are viewing an album, use the passed album songs directly
                songs = albumSongs;
            } else if (activePlaylistId) {
                const pl = playlistManager.getPlaylist(activePlaylistId);
                songs = pl ? pl.songs : [];
            }
        } else if (currentView === View.FAVORITES) {
            // Use Favorites hook for Collection View
            songs = favoritesSongs;
        } else if (currentView === View.FRESH_ARRIVALS) {
            songs = freshSongs;
        } else if (currentView === View.RECENTLY_PLAYED) {
            songs = historySongs;
        } else {
            // Default to library songs for other views or fallback
            songs = librarySongs;
        }
  
        // Sync isFavorite status from the favorites list
        songs = songs.map(s => {
            let isFav = s.isFavorite; // Default to existing status from source
            
            // Only force TRUE if it exists in our loaded favorites (optimistic update from toggle)
            if (s.song_id && favoriteSet.has(s.song_id.toString())) {
                isFav = true;
            } else if (!s.song_id) {
                // Legacy check
                const key = (s.sourceId && s.path) ? `${s.sourceId}:${s.path}` : s.url;
                if (key && favoriteSet.has(key)) isFav = true;
            }
            
            // Only return new object if status changed to avoid unnecessary re-renders
            if (s.isFavorite !== isFav) {
                return { ...s, isFavorite: isFav };
            }
            return s;
        });
  
        // Apply Global Search Filtering ONLY for list-based views (Collection, Playlist)
        // We use the COMMITTED searchQuery here, so filtering happens on Enter too.
        if (searchQuery.trim() && currentView !== View.CLOUD_DISK && currentView !== View.SEARCH_RESULT) {
            const lower = searchQuery.toLowerCase();
            return songs.filter(s => 
                s.title.toLowerCase().includes(lower) || 
                s.artist.toLowerCase().includes(lower) ||
                s.album?.toLowerCase().includes(lower)
            );
        }
  
        return songs;
    }, [currentView, activePlaylistId, playlistManager.playlists, librarySongs, favoritesSongs, freshSongs, historySongs, searchQuery, favoriteSet, albumSongs]);
};
