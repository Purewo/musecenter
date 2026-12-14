import { useEffect, useMemo, useRef, useState } from 'react';
import { createSongShareClient, getShareClientLocation } from '../utils/shareClient';
import { createSharePlayback, initialSharePlaybackState } from '../utils/sharePlayback';
import type { SharePlayback } from '../utils/sharePlayback';
import type { ShareLocationOptions } from '../utils/shareUrls';
import { createShareLyrics, connectShareLyrics, initialShareLyricsState } from '../utils/shareLyrics';
import { createShareCover, connectShareCover, initialShareCoverState } from '../utils/shareCover';

/** Mount on a public route with a native <audio ref={audioRef} /> (no src prop).
 * Do not mount the authenticated App/PlayerProvider on this route. */
export function useSongSharePlayback(token: string, options: ShareLocationOptions = {}) {
    const config = getShareClientLocation(options);
    const key = JSON.stringify(config);
    const client = useMemo(() => createSongShareClient(config), [key]);
    const audioRef = useRef<HTMLAudioElement>(null);
    const controller = useRef<{ player: SharePlayback; lyrics: ReturnType<typeof createShareLyrics>; cover: ReturnType<typeof createShareCover>; token: string; key: string } | null>(null);
    const [snapshot, setSnapshot] = useState(() => ({ key, state: initialSharePlaybackState(token), lyrics: initialShareLyricsState(token), cover: initialShareCoverState(token) }));
    useEffect(() => {
        if (!audioRef.current) return;
        const player = createSharePlayback(audioRef.current, token, client);
        const lyrics = createShareLyrics(client, error => player.rejectGrant(error));
        const cover = createShareCover(client, error => player.rejectGrant(error));
        controller.current = { player, lyrics, cover, token, key };
        const publish = () => setSnapshot({ key, state: player.getSnapshot(), lyrics: lyrics.getSnapshot(), cover: cover.getSnapshot() });
        // Register artwork first: detail-ready starts its request before lyric/media work.
        const unsubscribeCover = connectShareCover(player, cover, publish);
        const unsubscribe = connectShareLyrics(player, lyrics, publish);
        const onVisible = () => { if (document.visibilityState === 'visible') { player.checkExpiry(); void cover.refresh(); } };
        document.addEventListener('visibilitychange', onVisible);
        // One silent attempt per route/controller lifetime, independent of lyric updates.
        void player.load(true);
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            unsubscribeCover(); unsubscribe(); cover.dispose(); lyrics.dispose(); player.dispose();
            if (controller.current?.player === player) controller.current = null;
        };
    }, [token, client]);
    // A changed route must not render the previous song before effect cleanup.
    const state = snapshot.key === key && snapshot.state.token === token ? snapshot.state : initialSharePlaybackState(token);
    const lyrics = snapshot.key === key && snapshot.state.token === token ? snapshot.lyrics : initialShareLyricsState(token);
    const cover = snapshot.key === key && snapshot.state.token === token ? snapshot.cover : initialShareCoverState(token);
    const active = () => controller.current?.token === token && controller.current?.key === key ? controller.current.player : null;
    const activeCover = () => controller.current?.token === token && controller.current.key === key ? controller.current.cover : null;
    return { audioRef, state, lyrics, cover,
        play: () => active()?.play(), pause: () => active()?.pause(),
        seek: (seconds: number) => active()?.seek(seconds),
        setVolume: (volume: number) => active()?.setVolume(volume),
        retry: () => active()?.retry(),
        retryLyrics: () => controller.current?.token === token && controller.current.key === key ? controller.current.lyrics.retry() : undefined,
        retryCover: () => activeCover()?.retry(), refreshCover: () => activeCover()?.refresh(),
        coverDisplayFailed: () => activeCover()?.displayFailed(),
    };
}
