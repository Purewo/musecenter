// Safe to import from the anonymous page: no account, storage or URL resolution.
export const cleanupAudio = (audio: HTMLAudioElement) => {
    try {
        if (!audio.paused) audio.pause();
        audio.removeAttribute('src');
        try { audio.load(); } catch { /* detached media element */ }
    } catch { /* teardown must not prevent route cleanup */ }
};

export function readAudioProgress(audio: Pick<HTMLAudioElement, 'currentTime' | 'duration'>, fallbackDuration = 0) {
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Number.isFinite(fallbackDuration) ? Math.max(0, fallbackDuration) : 0;
    const time = Number.isFinite(audio.currentTime) ? Math.max(0, audio.currentTime) : 0;
    const currentTime = duration > 0 ? Math.min(time, duration) : time;
    return { currentTime, duration, progress: duration > 0 ? Math.min(100, currentTime / duration * 100) : 0 };
}

export function seekAudio(audio: HTMLAudioElement, time: number): number {
    if (Number.isFinite(time) && Number.isFinite(audio.duration)) audio.currentTime = Math.max(0, Math.min(time, audio.duration));
    return Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
}

export function setAudioVolume(audio: HTMLAudioElement, value: number): number {
    const volume = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : audio.volume;
    audio.volume = volume;
    return volume;
}

export async function playAudio(audio: HTMLAudioElement): Promise<void> {
    await audio.play(); // Normal browser policy. No muted/context/gesture workaround.
}
