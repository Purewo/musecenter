import React, { useEffect, useRef } from 'react';
import { useProgressSpectrumPreference } from '../../hooks/usePlayerAppearance';
import { usePlayerReader, usePlayerState } from '../../hooks/usePlayerSubscriptions';
import { isSpectrumSource, openPlaybackSpectrum, supportsPlaybackSpectrum } from '../../utils/playbackSpectrum';

export function useSpectrumAvailability() {
    const { activePlayerId } = usePlayerState();
    const player = usePlayerReader();
    const media = activePlayerId === 'A' ? player.audioRefA.current : player.audioRefB.current;
    return supportsPlaybackSpectrum(media) && isSpectrumSource(media?.currentSrc ?? '', window.location.origin);
}

export function ProgressSpectrum({ className, visible = true }: { className?: string; visible?: boolean }) {
    const [enabled] = useProgressSpectrumPreference();
    const { activePlayerId, isPlaying, currentSong, isBuffering } = usePlayerState();
    const player = usePlayerReader();
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        if (!enabled || !visible || !isPlaying || isBuffering) return;
        const media = activePlayerId === 'A' ? player.audioRefA.current : player.audioRefB.current;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!media || !canvas || !ctx || !supportsPlaybackSpectrum(media)) return;
        const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
        let graph: ReturnType<typeof openPlaybackSpectrum> = null;
        let timer: number | undefined;
        const clear = () => ctx.clearRect(0, 0, canvas.width, canvas.height);
        const stop = () => {
            window.clearInterval(timer);
            timer = undefined;
            graph?.close();
            graph = null;
            clear();
        };
        const start = () => {
            if (graph || document.hidden || motion.matches || media.paused || media.readyState < 2) return;
            const captured = openPlaybackSpectrum(media, window.location.origin);
            if (!captured) return;
            graph = captured;
            void captured.resume().then(() => {
                if (graph !== captured) return;
                const bins = new Uint8Array(captured.analyser.frequencyBinCount);
                const bars = 48;
                const width = canvas.width / bars;
                const draw = () => {
                    captured.analyser.getByteFrequencyData(bins);
                    clear();
                    ctx.fillStyle = 'rgba(96,165,250,0.75)';
                    for (let i = 0; i < bars; i++) {
                        const bin = Math.floor((bins.length - 1) * (i / bars) ** 2);
                        const height = bins[bin] / 255 * canvas.height;
                        ctx.fillRect(i * width, canvas.height - height, width * 0.68, height);
                    }
                };
                draw();
                timer = window.setInterval(draw, 50);
            }).catch(() => { if (graph === captured) stop(); });
        };
        const update = () => { if (document.hidden || motion.matches) stop(); else start(); };
        document.addEventListener('visibilitychange', update);
        motion.addEventListener('change', update);
        media.addEventListener('playing', start);
        for (const event of ['pause', 'waiting', 'emptied', 'ended']) media.addEventListener(event, stop);
        start();
        return () => {
            stop();
            document.removeEventListener('visibilitychange', update);
            motion.removeEventListener('change', update);
            media.removeEventListener('playing', start);
            for (const event of ['pause', 'waiting', 'emptied', 'ended']) media.removeEventListener(event, stop);
        };
    }, [enabled, visible, isPlaying, isBuffering, player, activePlayerId, currentSong?.id]);

    if (!enabled || !visible) return null;
    return <canvas ref={canvasRef} width={288} height={20} aria-hidden="true" className={className} />;
}
