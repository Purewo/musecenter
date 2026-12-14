import { useState, useRef, useEffect } from 'react';
import type { Album, Song } from '../types';
import { albumCoverCandidates, collectionIdentity, createAlbumRequestGuard, type AlbumNavigate } from '../utils/albumCover';
import { apiClient, mapApiSongToSong } from '../utils/apiClient';
import { ApiError } from '../utils/apiErrors';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';
import { useSongMetadataUpdates } from './useSongMetadataUpdates';
interface Options { albums: { albums: Album[]; refresh: () => Promise<void> }; onStart: () => void; onLoaded: () => void; showToast: (message: string, type?: any) => void; }
export function useCollectionDetail({ albums, onStart, onLoaded, showToast }: Options) {
  const [activeAlbum, setActiveAlbum] = useState<{ info: any; songs: Song[] } | null>(null);
  const albumTarget = useRef<{ id: string; collectionId?: string } | null>(null);
  const albumRequest = useRef(createAlbumRequestGuard(() => songMetadataUpdates.getContext()));
  const invalidate = () => { albumRequest.current.invalidate(); albumTarget.current = null; };
  useEffect(() => () => { albumRequest.current.invalidate(); albumTarget.current = null; }, []);
  useSongMetadataUpdates(event => {
      const isCurrent = albumRequest.current.begin();
      if (event.kind === 'reset') { albumTarget.current = null; setActiveAlbum(null); return; }
      setActiveAlbum(previous => {
          if (!previous) return previous;
          const songs = previous.songs.map(songMetadataUpdates.reconcile);
          const covers = albumCoverCandidates(collectionIdentity(previous.info), null, undefined, songs);
          return { info: { ...previous.info, coverUrl: covers[0] || '', coverCandidates: covers }, songs };
      });
      const id = albumTarget.current;
      if (id) {
          void apiClient.getAlbumDetail(id.id, id.collectionId).then(data => {
              if (!isCurrent()) return;
              const songs = data.tracks.map(mapApiSongToSong);
              const covers = albumCoverCandidates(id.collectionId || id.id, data.info?.coverUrl, undefined, songs);
              setActiveAlbum({
                  info: { ...data.info, coverUrl: covers[0] || '', coverCandidates: covers },
                  songs,
              });
              onLoaded();
          }).catch(() => {});
      }
  });
  const handleAlbumNavigate: AlbumNavigate = async (id, preview) => {
      const target = preview && collectionIdentity(preview) === id ? preview : albums.albums.find(album => collectionIdentity(album) === id);
      const identity = target ? collectionIdentity(target) : id;
      albumTarget.current = { id, collectionId: target?.collectionId }; setActiveAlbum(null);
      const isCurrent = albumRequest.current.begin();
      onStart();
      showToast("Loading album...", "info");
      try {
          const data = await apiClient.getAlbumDetail(id, target?.collectionId);
          if (!isCurrent()) return;
          
          // The featured-album response already has a cover, while some
          // detail responses omit it. Preserve the cover across navigation.
          const cachedAlbum = target && collectionIdentity(target) === identity ? target : undefined;
          albumTarget.current = { id: data.info.id, collectionId: data.info.collectionId };
          const mappedSongs = data.tracks.map(mapApiSongToSong);
          const covers = albumCoverCandidates(identity, data.info?.coverUrl, cachedAlbum, mappedSongs);
          setActiveAlbum({ info: { ...data.info, coverUrl: covers[0] || '', coverCandidates: covers }, songs: mappedSongs });
          onLoaded();
      } catch (e) {
          if (isCurrent()) {
              if (e instanceof ApiError && (e.status === 409 || e.code === 40901)) {
                  albumTarget.current = null; void albums.refresh();
                  showToast('集合名称有歧义，请从刷新后的歌手或专辑列表重新选择', 'error');
              } else showToast('Failed to load album', 'error');
          }
      }
  };

  return { activeAlbum, setActiveAlbum, invalidate, handleAlbumNavigate };
}
