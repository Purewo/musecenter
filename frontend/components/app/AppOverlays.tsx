import { SettingsModal } from '../SettingsModal';
import { useSettingsNavigation } from '../../contexts/SettingsNavigationContext';
import type { PlaySong } from '../../utils/playbackInteractions';
import type { ToastType } from '../common/Toast';
import React from 'react';
import { SongContextMenu } from '../SongContextMenu';
import { SongInfoModal } from '../SongInfoModal';
import { ShareModal } from '../ShareModal';
import { MetadataEditModal } from '../MetadataEditModal';
import { ConfirmModal } from '../common/ConfirmModal';
import { startDesktopDownloadWithFeedback } from '../transfer/transferIndicatorHelpers';
import { View, type Song } from '../../types';
import type { useAppOverlays } from '../../hooks/useAppOverlays';
import type { usePlaylists } from '../../hooks/usePlaylists';
import type { useDownloads } from '../../hooks/useDownloads';
import type { useLibrary } from '../../hooks/useLibrary';
import type { usePlaylistOperations } from '../../hooks/usePlaylistOperations';
import type { PlayerActions } from '../../utils/playerSubscriptions';
interface Props {
 overlays: ReturnType<typeof useAppOverlays>; generation: number; isMobile: boolean; player: PlayerActions;
 syncWithFavorites: (song: Song) => Song; showToast: (message: string, type?: ToastType) => void;
 downloads: ReturnType<typeof useDownloads>; playlists: ReturnType<typeof usePlaylists>; webDavLibrary: ReturnType<typeof useLibrary>;
 openCreateModal: () => void; currentView: View; activePlaylistId: string | null;
 handleToggleLike: (song: Song) => Promise<boolean | null>; handlePlaySong: PlaySong;
 deletePlaylistState: ReturnType<typeof usePlaylistOperations>['deletePlaylistState']; closeModals: () => void; executeDeletePlaylist: () => void;
}
export function AppOverlays({ overlays, generation, isMobile, player, syncWithFavorites, showToast, downloads, playlists, openCreateModal, currentView, activePlaylistId, webDavLibrary, handleToggleLike, handlePlaySong, deletePlaylistState, closeModals, executeDeletePlaylist }: Props) {
 const { isSettingsOpen, onCloseSettings } = useSettingsNavigation();
 const { contextMenu, setContextMenu, infoModalState, setInfoModalState, shareModalState, setShareModalState, metadataModalState, setMetadataModalState } = overlays;
 return <>
      {isSettingsOpen && <SettingsModal onClose={onCloseSettings} />}
      {/* Global Overlays */}
      {contextMenu.isOpen && contextMenu.song && (
          <SongContextMenu
              x={contextMenu.x} y={contextMenu.y} song={contextMenu.song} theme={contextMenu.theme}
              onClose={() => setContextMenu({ ...contextMenu, isOpen: false })}
              onPlay={() => handlePlaySong(contextMenu.song!, false, contextMenu.context ?? undefined)}
              onPlayNext={(s) => { player.handlePlayNext(syncWithFavorites(s)); showToast("下一首播放", "play_next"); }}
              onAddToQueue={(s) => { player.handleAddToQueue([syncWithFavorites(s)]); showToast("已加入播放队列", "success"); }}
              onAccompaniment={(s) => {
                  const activeId = (player as { currentSong?: Song | null }).currentSong?.id;
                  if (activeId !== s.id) {
                      handlePlaySong(s, false, contextMenu.context ?? undefined);
                      window.setTimeout(() => { void player.setAccompanimentEnabled(true); }, 120);
                  } else {
                      void player.setAccompanimentEnabled(true);
                  }
              }}
              onDownload={(s) => startDesktopDownloadWithFeedback(s, downloads, showToast)}
              playlists={playlists.playlists}
              onAddToPlaylist={(pid, s) => playlists.addToPlaylist(pid, s).then(ok => ok && showToast("已添加到歌单", "success"))}
              onCreatePlaylist={openCreateModal}
              onRemoveFromPlaylist={
                  (contextMenu.theme !== 'dark' && currentView === View.PLAYLIST_DETAIL && activePlaylistId && !activePlaylistId.startsWith('album-'))
                  ? (s) => playlists.removeFromPlaylist(activePlaylistId!, s).then(ok => ok && showToast("已移出歌单", "success")) : undefined
              }
              onRemoveLocal={currentView === View.CLOUD_DISK ? (s) => {
                  if (currentView === View.CLOUD_DISK) { webDavLibrary.removeSong(s.id); window.dispatchEvent(new CustomEvent('delete-local-song', { detail: { id: s.id } })); }
                  showToast("已从列表移除", "success");
              } : undefined}
              onToggleLike={handleToggleLike}
              onInfo={(s) => { setInfoModalState({ isOpen: true, song: s }); setContextMenu(prev => ({ ...prev, isOpen: false })); }}
              onShare={(s) => { setShareModalState({ isOpen: true, song: s }); setContextMenu(prev => ({ ...prev, isOpen: false })); }}
              onEdit={(s) => { setMetadataModalState({ isOpen: true, song: s }); setContextMenu(prev => ({ ...prev, isOpen: false })); }}
              isMobile={isMobile}
          />
      )}

      {infoModalState.isOpen && infoModalState.song && <SongInfoModal key={generation + ':' + (infoModalState.song.song_id || infoModalState.song.id)} song={infoModalState.song} onClose={() => setInfoModalState({ ...infoModalState, isOpen: false })} />}
      {shareModalState.isOpen && shareModalState.song && <ShareModal song={shareModalState.song} onClose={() => setShareModalState({ ...shareModalState, isOpen: false })} />}
      {metadataModalState.isOpen && metadataModalState.song && <MetadataEditModal key={generation + ':' + (metadataModalState.song.song_id || metadataModalState.song.id)} song={metadataModalState.song} onClose={() => setMetadataModalState({ ...metadataModalState, isOpen: false })} />}

      <ConfirmModal isOpen={deletePlaylistState.isOpen} onClose={closeModals} onConfirm={executeDeletePlaylist} title="确定删除歌单？" message="此操作无法撤销。" isDanger />
 </>;
}
import '../mobile/MobileMcpSettings.css';
