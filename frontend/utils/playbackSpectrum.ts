type CaptureAudio = HTMLAudioElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream };

export function isSpectrumSource(url: string, origin: string) {
    try {
        const source = new URL(url);
        if (source.origin !== origin) return false;
        return source.protocol === 'blob:' ||
            source.pathname.endsWith('/api/player/stream') && source.searchParams.get('mode') === 'proxy';
    } catch { return false; }
}

export function supportsPlaybackSpectrum(media: HTMLAudioElement | null) {
    const capture = media as CaptureAudio | null;
    return !!(capture && (capture.captureStream || capture.mozCaptureStream) && window.AudioContext);
}

/** Capture a copy of the decoded stream. The media element retains its native audio output. */
export function openPlaybackSpectrum(audio: HTMLAudioElement, origin: string) {
    const media = audio as CaptureAudio;
    const capture = media.captureStream ?? media.mozCaptureStream;
    if (!capture || !isSpectrumSource(media.currentSrc, origin)) return null;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    const close = () => {
        source?.disconnect();
        stream?.getTracks().forEach(track => track.stop());
        if (context && context.state !== 'closed') void context.close().catch(() => {});
    };
    try {
        stream = capture.call(media);
        if (!stream.getAudioTracks().some(track => track.readyState === 'live')) { close(); return null; }
        context = new AudioContext();
        source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.54;
        source.connect(analyser);
        return { analyser, resume: () => context!.resume(), close };
    } catch {
        close();
        return null;
    }
}
