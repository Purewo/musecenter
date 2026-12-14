export type PlaybackTransportMode = 'proxy' | 'redirect';
export const PLAYBACK_TRANSPORT_KEY = 'sonicmusic.playback_transport_mode';
const normalize = (value: unknown): PlaybackTransportMode => value === 'redirect' ? 'redirect' : 'proxy';
let memory: PlaybackTransportMode | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(fn => fn());
export function getPlaybackTransportMode(): PlaybackTransportMode {
    if (memory !== undefined) return memory;
    try { return normalize(localStorage.getItem(PLAYBACK_TRANSPORT_KEY)); } catch { return 'proxy'; }
}
export function setPlaybackTransportMode(mode: PlaybackTransportMode): { saved: boolean } {
    memory = normalize(mode);
    let saved = false;
    try { localStorage.setItem(PLAYBACK_TRANSPORT_KEY, memory); saved = true; } catch { /* session preference remains usable */ }
    notify();
    return { saved };
}
const onStorage = (event: StorageEvent) => {
    if (event.key !== PLAYBACK_TRANSPORT_KEY && event.key !== null) return;
    try { if (event.storageArea && event.storageArea !== localStorage) return; } catch { return; }
    memory = normalize(event.newValue); notify();
};
export function subscribePlaybackTransportMode(listener: () => void): () => void {
    if (!listeners.size && typeof window !== 'undefined') window.addEventListener('storage', onStorage);
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
        if (!listeners.size && typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
    };
}
