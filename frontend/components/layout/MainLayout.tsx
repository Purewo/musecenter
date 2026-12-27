import type { PlaybackCollectionDetail } from '../../types';
import type { AlbumNavigate } from '../../utils/albumCover';
import type { useProfileCollections } from '../../hooks/useProfileCollections';
import type { CollectionKey } from '../../types';

import React, { useEffect, useRef, useState } from 'react';
import { DesktopLyricsDialog } from '../DesktopLyricsDialog';
import { Sidebar } from '../Sidebar';
import { Header } from '../Header';
import { SubscribedPlayerControl as PlayerControl } from '../PlayerControl';
import { SubscribedNowPlaying as NowPlaying } from '../NowPlaying';
import { SubscribedPlaybackQueue as PlaybackQueue } from '../PlaybackQueue';
import { ViewContainer } from './ViewContainer';
import { usePlayerShell } from '../../hooks/usePlayerSubscriptions';
import { useToast } from '../../contexts/ToastContext';
import { startDesktopDownloadWithFeedback } from '../transfer/transferIndicatorHelpers';

import { View, Song } from '../../types';

interface MainLayoutProps {
  profileData: ReturnType<typeof useProfileCollections>;
  onProfileCollection: (key: CollectionKey) => void;
  downloadEntry: { tab: 'downloading' | 'downloaded'; sequence: number };
  // Navigation State
  currentView: View;
  activePlaylistId: string | null;
  activeAlbum: PlaybackCollectionDetail | null;
  activeCloudSource: any;
  isFullScreen: boolean;
  isImmersive: boolean;
  isQueueOpen: boolean;
  isSearchOpen: boolean;
  isProfileOpen: boolean;
  searchQuery: string;
  committedSearchQuery: string;

  // Setters / Actions
  onNavigate: (view: View) => void;
  onNavigatePlaylist: (id: string) => void;
  onPlayAlbum: AlbumNavigate;
  setSearchQuery: (val: string) => void;
  setCommittedSearchQuery: (val: string) => void;
  setIsSearchOpen: (val: boolean) => void;
  setIsProfileOpen: (val: boolean) => void;
  setIsQueueOpen: (val: boolean) => void;
  setIsFullScreen: (val: boolean) => void;
  setIsImmersive: (val: boolean) => void;
  setActiveCloudSource: (val: any) => void;
  executeSearch: (term?: string) => void;

  // Data (Passed from App)
  playlists: any;
  favorites: any;
  history: any;
  webDavLibrary: any;
  downloads: any;
  uploads: any;
  freshSongs: any;
  sortedSongs: Song[];

  // Handlers
  openCreateModal: () => void;
  openDeleteModal: (id: string) => void;
  openEditModal: (id: string) => void;
  handlePlaySong: (song: Song, openPlayer?: boolean, context?: Song[]) => void;
  handleContextMenu: (e: React.MouseEvent, song: Song, context?: Song[], theme?: 'light' | 'dark') => void;
  handleToggleLike: (song: Song) => Promise<boolean | null>;
  executePlaylistAction: (id: string, action: string, cb: (s: Song[]) => void) => void;

  // Sort
  sortType: any;
  sortDirection: any;
  toggleSort: any;
}

export const MainLayout: React.FC<MainLayoutProps> = (props) => {
  const player = usePlayerShell();
  const { showToast } = useToast();
  const [isSleepTimerOpen, setIsSleepTimerOpen] = useState(false);
  const prevSleepModeRef = useRef(player.sleepTimer.mode);
  const wasPlayingRef = useRef(player.isPlaying);
  const userCancelledTimerRef = useRef(false);

  useEffect(() => {
      if (props.isQueueOpen) setIsSleepTimerOpen(false);
  }, [props.isQueueOpen]);

  useEffect(() => {
      if (!player.currentSong) setIsSleepTimerOpen(false);
  }, [player.currentSong]);

  useEffect(() => {
      const prevMode = prevSleepModeRef.current;
      const nextMode = player.sleepTimer.mode;
      if (prevMode !== 'off' && nextMode === 'off') {
          if (userCancelledTimerRef.current) {
              userCancelledTimerRef.current = false;
          } else if (player.currentSong) {
              showToast(
                  wasPlayingRef.current ? '睡眠定时已到期，播放已暂停' : '睡眠定时已到期',
                  'info',
              );
          }
      } else if (nextMode !== 'off') {
          userCancelledTimerRef.current = false;
      }
      prevSleepModeRef.current = nextMode;
      wasPlayingRef.current = player.isPlaying;
  }, [player.sleepTimer.mode, player.isPlaying, player.currentSong, showToast]);

  const handleToggleSleepTimer = (e: React.MouseEvent) => {
      e.stopPropagation();
      setIsSleepTimerOpen(open => {
          const next = !open;
          if (next) props.setIsQueueOpen(false);
          return next;
      });
  };

  const handleCancelSleepTimer = () => {
      userCancelledTimerRef.current = true;
      player.cancelSleepTimer();
  };

  // Match the normal player's showBar condition; fullscreen/immersive own their layout.
  const reserveSearchPlayerSpace = props.currentView === View.SEARCH_RESULT
    && !!player.currentSong && !props.isFullScreen && !props.isImmersive;

  // Helper to handle play next logic which interacts with player context
  const handlePlayNext = (song: Song) => {
      // Sync like logic is handled in App.tsx wrapper if needed,
      // but here we just call player method directly for simplicity if no sync needed,
      // OR we call a passed handler if we need to sync favorites state first.
      // For now, direct:
      player.handlePlayNext(song);
  };

  return (
    <div className="flex flex-col h-screen bg-white text-slate-800 font-sans overflow-x-auto overflow-y-hidden min-w-[960px]">
        <DesktopLyricsDialog />
        <div className="flex flex-1 overflow-hidden min-w-[960px]">
            <Sidebar
                activeView={props.currentView}
                onNavigate={props.onNavigate}
                playlists={props.playlists.playlists}
                activePlaylistId={props.activePlaylistId}
                onNavigatePlaylist={props.onNavigatePlaylist}
                onCreatePlaylist={props.openCreateModal}
                onPlayPlaylist={(id) => props.executePlaylistAction(id, 'Play', (songs) => props.handlePlaySong(songs[0], true, songs))}
                onPlayNext={(id) => props.executePlaylistAction(id, 'Play Next', (songs) => player.handlePlayNextBatch(songs))}
                onAddToQueue={(id) => props.executePlaylistAction(id, 'Add to Queue', (songs) => player.handleAddToQueue(songs))}
                onDeletePlaylist={props.openDeleteModal}
                onRenamePlaylist={props.openEditModal}
                showUndevelopedNavToast={showToast}
                playingPlaylistId={null}
                isPlaying={player.isPlaying}
                onReorderPlaylist={props.playlists.reorderPlaylists}
            />

            <div className="flex-1 flex flex-col min-w-0 bg-slate-50 relative">
                <Header
                    profileData={props.profileData}
                    onProfileCollection={props.onProfileCollection}
                    currentView={props.currentView}
                    onNavigate={props.onNavigate}
                    inputValue={props.searchQuery}
                    setInputValue={props.setSearchQuery}
                    isSearchOpen={props.isSearchOpen}
                    setIsSearchOpen={props.setIsSearchOpen}
                    executeSearch={props.executeSearch}
                    isProfileOpen={props.isProfileOpen}
                    setIsProfileOpen={props.setIsProfileOpen}
                />

                <main className="flex-1 min-h-0 overflow-hidden relative" style={reserveSearchPlayerSpace ? { marginBottom: '5rem' } : undefined}>
                    <ViewContainer
                        {...props}
                        historySongs={props.history.songs}
                        historyLoading={props.history.isLoading}
                        isLibrarySyncing={props.webDavLibrary.isLoading}
                    />
                </main>

                <PlayerControl
                    currentSong={player.currentSong}
                    isPlaying={player.isPlaying}
                    onPlayPause={() => player.setIsPlaying(!player.isPlaying)}
                    isFullScreen={props.isFullScreen}
                    isImmersive={props.isImmersive}
                    onToggleFullScreen={() => props.setIsFullScreen(!props.isFullScreen)}
                    volume={player.volume}
                    onSeek={player.handleSeek}
                    onVolumeChange={player.handleVolumeChange}
                    playMode={player.playMode}
                    onToggleMode={player.togglePlayMode}
                    onNext={player.handleNext}
                    onPrev={player.handlePrev}
                    isBuffering={player.isBuffering}
                    onToggleQueue={(e) => {
                        e.stopPropagation();
                        const next = !props.isQueueOpen;
                        if (next) setIsSleepTimerOpen(false);
                        props.setIsQueueOpen(next);
                    }}
                    onToggleLike={props.handleToggleLike}
                    onDownload={(s) => startDesktopDownloadWithFeedback(s, props.downloads, showToast)}
                    onMoreOptions={(e, song) => props.handleContextMenu(e, song, undefined, 'dark')}
                    sleepTimer={player.sleepTimer}
                    isSleepTimerOpen={isSleepTimerOpen}
                    onToggleSleepTimer={handleToggleSleepTimer}
                    onCloseSleepTimer={() => setIsSleepTimerOpen(false)}
                    onStartSleepTimer={player.startSleepTimer}
                    onStopAfterCurrentTrack={player.stopAfterCurrentTrack}
                    onCancelSleepTimer={handleCancelSleepTimer}
                    onSleepTimerToast={showToast}
                />

                {props.isFullScreen && player.currentSong && (
                    <NowPlaying
                        song={player.currentSong}
                        onPlay={(s) => props.handlePlaySong(s, true)}
                        onClose={() => { props.setIsFullScreen(false); props.setIsImmersive(false); }}
                        isPlaying={player.isPlaying}
                        isBuffering={player.isBuffering}
                        onSeek={player.handleSeek}
                        isImmersive={props.isImmersive}
                        onToggleImmersive={() => props.setIsImmersive(!props.isImmersive)}
                    />
                )}

                <PlaybackQueue
                    isOpen={props.isQueueOpen}
                    onClose={() => props.setIsQueueOpen(false)}
                    currentSong={player.currentSong}
                    isPlaying={player.isPlaying}
                    onPlay={(s) => props.handlePlaySong(s)}
                    onRemove={player.handleRemoveFromQueue}
                    onClear={player.handleClearQueue}
                    playMode={player.playMode}
                    onToggleMode={player.togglePlayMode}
                    onPlayNext={handlePlayNext}
                    theme={props.isFullScreen ? 'dark' : 'light'}
                />
            </div>
        </div>
    </div>
  );
};
