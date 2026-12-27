
import { useEffect, useRef } from 'react';

interface ShortcutActions {
    togglePlayPause: () => void;
    toggleFullScreen: () => void;
    toggleImmersive: () => void;
    toggleLike: () => void;
    closeOverlays: () => boolean; // Returns true if something was closed
    showToast: (msg: string, type?: any) => void;
}

export const useKeyboardShortcuts = (
    player: any,
    actions: ShortcutActions
) => {
    // Use Ref to access the latest player state without triggering re-effects on every timeupdate
    const playerRef = useRef(player);
    const prevVolumeRef = useRef(1);

    useEffect(() => {
        playerRef.current = player;
    });

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Ignore if typing in a form field or editable element
            const target = e.target as HTMLElement | null;
            if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) {
                return;
            }
            const hasActiveDialog = typeof document !== 'undefined' && !!document.querySelector('[role="dialog"], [aria-modal="true"]');
            if (e.code !== 'Escape' && hasActiveDialog) {
                return;
            }
            if (e.code === 'Space' && target?.closest('button, a, [role="button"], [role="tab"], [role="radio"]')) {
                return;
            }

            const p = playerRef.current;
            const { togglePlayPause, toggleFullScreen, toggleImmersive, toggleLike, closeOverlays, showToast } = actions;

            switch (e.code) {
                case 'Space':
                    e.preventDefault(); // Prevent scrolling
                    if (p.currentSong) {
                        togglePlayPause();
                        showToast(p.isPlaying ? '已暂停' : '已播放', 'info');
                    }
                    break;

                case 'ArrowRight':
                    if (p.currentSong) {
                        if (e.ctrlKey || e.metaKey) {
                            p.handleNext();
                            showToast('下一首', 'play_next');
                        } else {
                            const newTime = Math.min(p.duration, p.currentTime + 5);
                            p.handleSeek(newTime);
                            showToast('快进 5s', 'info');
                        }
                    }
                    break;

                case 'ArrowLeft':
                    if (p.currentSong) {
                        if (e.ctrlKey || e.metaKey) {
                            p.handlePrev();
                            showToast('上一首', 'play_next');
                        } else {
                            const newTime = Math.max(0, p.currentTime - 5);
                            p.handleSeek(newTime);
                            showToast('快退 5s', 'info');
                        }
                    }
                    break;

                case 'ArrowUp':
                    e.preventDefault();
                    const volUp = Math.min(1, p.volume + 0.1);
                    p.handleVolumeChange(parseFloat(volUp.toFixed(1)));
                    showToast(`音量: ${Math.round(volUp * 100)}%`, 'info');
                    break;

                case 'ArrowDown':
                    e.preventDefault();
                    const volDown = Math.max(0, p.volume - 0.1);
                    p.handleVolumeChange(parseFloat(volDown.toFixed(1)));
                    showToast(`音量: ${Math.round(volDown * 100)}%`, 'info');
                    break;

                case 'KeyM':
                    if (p.volume > 0) {
                        prevVolumeRef.current = p.volume;
                        p.handleVolumeChange(0);
                        showToast('已静音', 'info');
                    } else {
                        p.handleVolumeChange(prevVolumeRef.current || 0.5);
                        showToast('取消静音', 'info');
                    }
                    break;

                case 'KeyF':
                    // If Ctrl+F, let browser handle search, otherwise toggle fullscreen
                    if (!e.ctrlKey && !e.metaKey) {
                        e.preventDefault();
                        toggleFullScreen();
                    }
                    break;
                
                case 'KeyI':
                    toggleImmersive();
                    showToast('沉浸模式', 'info');
                    break;

                case 'KeyL':
                    if (p.currentSong) {
                        toggleLike();
                    }
                    break;

                case 'Escape':
                    const handled = closeOverlays();
                    if (handled) {
                        e.preventDefault();
                    }
                    break;
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [actions]); 
};
