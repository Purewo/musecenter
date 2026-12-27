import { BackgroundMode } from '../types';

export const PLAYER_BACKGROUND_MODES = [
    BackgroundMode.SQUARE, BackgroundMode.PORTRAIT, BackgroundMode.RHYTHM, BackgroundMode.STARRY,
    BackgroundMode.LYRICS, BackgroundMode.LIGHT_DISC, BackgroundMode.VINYL,
] as const;
type PlayerBackground = typeof PLAYER_BACKGROUND_MODES[number];

export function normalizePlayerBackground(value: string | null): PlayerBackground {
    if (value === BackgroundMode.AI_ART) return BackgroundMode.PORTRAIT;
    return PLAYER_BACKGROUND_MODES.find(mode => mode === value) ?? BackgroundMode.SQUARE;
}

function preference<T>(key: string, parse: (value: string | null) => T, fallback: T) {
    const listeners = new Set<() => void>();
    const notify = () => listeners.forEach(fn => fn());
    let local: T | undefined;
    return {
        get() {
            if (local !== undefined) return local;
            try { return parse(localStorage.getItem(key)); } catch { return fallback; }
        },
        getServer: () => fallback,
        set(value: T) {
            try { localStorage.setItem(key, String(value)); local = undefined; }
            catch { local = value; }
            notify();
        },
        subscribe(listener: () => void) {
            listeners.add(listener);
            const storage = (event: StorageEvent) => {
                if (event.key === null || event.key === key) { local = undefined; listener(); }
            };
            window.addEventListener('storage', storage);
            return () => { listeners.delete(listener); window.removeEventListener('storage', storage); };
        },
    };
}

export const playerBackground = preference('muse_now_playing_bg_mode', normalizePlayerBackground, BackgroundMode.SQUARE);
export const progressSpectrum = preference('muse_progress_spectrum', value => value === 'true', false);
