import { useState, useEffect } from 'react';
import type { Song } from '../types';
import { useSongMetadataUpdates } from './useSongMetadataUpdates';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';
export function useAppOverlays(generation: number) {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // Modals State
  const [contextMenu, setContextMenu] = useState<{
    isOpen: boolean; x: number; y: number; song: Song | null; context: Song[] | null; theme?: 'light' | 'dark';
  }>({ isOpen: false, x: 0, y: 0, song: null, context: null, theme: 'light' });

  const [infoModalState, setInfoModalState] = useState<{ isOpen: boolean, song: Song | null }>({ isOpen: false, song: null });
  const [shareModalState, setShareModalState] = useState<{ isOpen: boolean, song: Song | null }>({ isOpen: false, song: null });
  const [metadataModalState, setMetadataModalState] = useState<{ isOpen: boolean, song: Song | null }>({ isOpen: false, song: null });


  const reset = () => {
      setIsSettingsOpen(false);
      setContextMenu(prev => ({ ...prev, isOpen: false, song: null, context: null }));
      setInfoModalState({ isOpen: false, song: null }); setShareModalState({ isOpen: false, song: null }); setMetadataModalState({ isOpen: false, song: null });
  };
  useEffect(reset, [generation]);
  useSongMetadataUpdates(event => {
      if (event.kind === 'reset') { reset(); return; }
      setInfoModalState(previous => previous.song ? { ...previous, song: songMetadataUpdates.reconcile(previous.song) } : previous);
      setShareModalState(previous => previous.song ? { ...previous, song: songMetadataUpdates.reconcile(previous.song) } : previous);
      setContextMenu(previous => previous.song ? { ...previous, song: songMetadataUpdates.reconcile(previous.song) } : previous);
  });
  return { isSettingsOpen, setIsSettingsOpen, contextMenu, setContextMenu, infoModalState, setInfoModalState, shareModalState, setShareModalState, metadataModalState, setMetadataModalState };
}
