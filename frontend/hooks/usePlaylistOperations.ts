
import { useState } from 'react';
import { View } from '../types';

interface PlaylistModalState {
    isOpen: boolean;
    mode: 'create' | 'edit';
    playlistId?: string;
    initialName?: string;
    initialDesc?: string;
}

interface DeletePlaylistState {
    isOpen: boolean;
    id: string | null;
}

export const usePlaylistOperations = (
    playlistManager: any, 
    showToast: (msg: string, type: any) => void,
    onNavigatePlaylist: (id: string) => void,
    onDeleteSuccess: (deletedId: string) => void
) => {
    const [playlistModalState, setPlaylistModalState] = useState<PlaylistModalState>({ isOpen: false, mode: 'create' });
    const [deletePlaylistState, setDeletePlaylistState] = useState<DeletePlaylistState>({ isOpen: false, id: null });

    // Openers
    const openCreateModal = () => {
        setPlaylistModalState({ isOpen: true, mode: 'create' });
    };

    const openEditModal = (id: string) => {
        const pl = playlistManager.getPlaylist(id);
        if (pl) {
            setPlaylistModalState({
                isOpen: true,
                mode: 'edit',
                playlistId: id,
                initialName: pl.name,
                initialDesc: pl.description
            });
        }
    };

    const openDeleteModal = (id: string) => {
        setDeletePlaylistState({ isOpen: true, id });
    };

    const closeModals = () => {
        setPlaylistModalState(prev => ({ ...prev, isOpen: false }));
        setDeletePlaylistState(prev => ({ ...prev, isOpen: false }));
    };

    // Logic Handlers
    const handlePlaylistModalSubmit = async (name: string, description: string) => {
        if (playlistModalState.mode === 'create') {
            const id = await playlistManager.createPlaylist(name, description);
            if (id) {
              showToast("Playlist created successfully", "success");
              onNavigatePlaylist(id);
              return true;
            } else {
              showToast("Failed to create playlist. Connection error.", "error");
              return false;
            }
        } else {
            // Edit Mode
            if (!playlistModalState.playlistId) return false;
            const success = await playlistManager.updatePlaylist(playlistModalState.playlistId, name, description);
            if (success) {
                showToast("Playlist updated successfully", "success");
                return true;
            } else {
                showToast("Failed to update playlist", "error");
                return false;
            }
        }
    };

    const executeDeletePlaylist = async () => {
        if (deletePlaylistState.id) {
            const id = deletePlaylistState.id;
            const success = await playlistManager.deletePlaylist(id);
            if (success) {
                showToast("歌单已删除", "success");
                onDeleteSuccess(id);
            } else {
                showToast("删除歌单失败", "error");
            }
        }
        closeModals();
    };

    return {
        playlistModalState,
        setPlaylistModalState,
        deletePlaylistState,
        setDeletePlaylistState,
        openCreateModal,
        openEditModal,
        openDeleteModal,
        closeModals,
        handlePlaylistModalSubmit,
        executeDeletePlaylist
    };
};
