import type { usePlayer } from '../hooks/usePlayer';

export type PlayerSnapshot = ReturnType<typeof usePlayer>;
const actionKeys = ['startSleepTimer', 'stopAfterCurrentTrack', 'cancelSleepTimer', 'setAccompanimentEnabled', 'cancelAccompaniment', 'setCurrentSong', 'setIsPlaying', 'setPlayQueue', 'handlePlaySong', 'handlePlayNext', 'handlePlayNextBatch', 'handleAddToQueue', 'handleNext', 'handlePrev', 'togglePlayMode', 'handleSeek', 'handleVolumeChange', 'handleRemoveFromQueue', 'handleClearQueue'] as const;
export type PlayerActions = Pick<PlayerSnapshot, typeof actionKeys[number]>;
const progressKeys = ['currentTime', 'duration'] as const;
const stateKeys = ['sleepTimer', 'currentSong', 'isPlaying', 'volume', 'playMode', 'isBuffering', 'bufferState', 'previewDetails', 'accompaniment', 'analyser', 'activePlayerId'] as const;
type Channel = 'progress' | 'state' | 'queue';
const pick = <K extends keyof PlayerSnapshot>(value: PlayerSnapshot, keys: readonly K[]): Pick<PlayerSnapshot, K> => Object.fromEntries(keys.map(key => [key, value[key]])) as Pick<PlayerSnapshot, K>;
const same = (a: object, b: object) => Object.keys(a).every(key => Object.is((a as any)[key], (b as any)[key]));

/** A commit bridge, not a second player. No timers, media or persistence. */
export function createPlayerSubscriptions(initial: PlayerSnapshot) {
    let latest = initial;
    let progress = pick(initial, progressKeys), state = pick(initial, stateKeys), queue = { playQueue: initial.playQueue };
    const listeners = { progress: new Set<() => void>(), state: new Set<() => void>(), queue: new Set<() => void>() };
    const actions = Object.fromEntries(actionKeys.map(key => [key, (...args: any[]) => (latest[key] as Function)(...args)])) as PlayerActions;
    // Imperative read for keyboard handlers; never use this as a render snapshot.
    const reader = new Proxy({} as PlayerSnapshot, { get: (_, key) => key in actions ? (actions as any)[key] : (latest as any)[key] });
    const subscribe = (channel: Channel, listener: () => void) => { listeners[channel].add(listener); return () => { listeners[channel].delete(listener); }; };
    return {
        actions, reader,
        subscribeProgress: (fn: () => void) => subscribe('progress', fn),
        subscribeState: (fn: () => void) => subscribe('state', fn),
        subscribeQueue: (fn: () => void) => subscribe('queue', fn),
        getProgress: () => progress, getState: () => state, getQueue: () => queue,
        publish(next: PlayerSnapshot) {
            latest = next;
            const p = pick(next, progressKeys), s = pick(next, stateKeys), q = { playQueue: next.playQueue };
            const changed: Channel[] = [];
            if (!same(progress, p)) { progress = p; changed.push('progress'); }
            if (!same(state, s)) { state = s; changed.push('state'); }
            if (!same(queue, q)) { queue = q; changed.push('queue'); }
            // Update every snapshot before notifying, so mixed readers see one commit.
            for (const channel of changed) for (const fn of [...listeners[channel]]) fn();
        },
    };
}
export type PlayerSubscriptions = ReturnType<typeof createPlayerSubscriptions>;
