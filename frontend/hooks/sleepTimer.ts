import type { SleepTimerState } from '../types';

/** Session-only state machine. A late callback uses the deadline, never tick counts. */
export function createSleepTimer(options: {
    now: () => number;
    publish: (state: SleepTimerState) => void;
    gain: (factor: number) => void;
    pause: () => void;
}) {
    let state: SleepTimerState = { mode: 'off' };
    const update = (next: SleepTimerState) => {
        if (JSON.stringify(state) === JSON.stringify(next)) return;
        state = next;
        options.publish(state);
    };
    const cancel = () => { update({ mode: 'off' }); options.gain(1); };
    const expire = () => { options.pause(); cancel(); };
    return {
        getSnapshot: () => state,
        startMinutes(minutes: number) {
            if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) return false;
            options.gain(1);
            update({ mode: 'countdown', deadline: options.now() + minutes * 60000, remainingSeconds: minutes * 60 });
            return true;
        },
        stopAfterCurrentTrack() { options.gain(1); update({ mode: 'track-end' }); },
        cancel,
        trackChanged() { if (state.mode === 'track-end') options.gain(1); },
        tick(remainingTrackMs?: number) {
            if (state.mode === 'track-end') {
                options.gain(remainingTrackMs !== undefined && Number.isFinite(remainingTrackMs)
                    ? Math.max(0, Math.min(1, remainingTrackMs / 5000)) : 1);
                return false;
            }
            if (state.mode !== 'countdown') return false;
            const remaining = state.deadline - options.now();
            if (remaining <= 0) { expire(); return true; }
            options.gain(Math.min(1, remaining / 5000));
            update({ ...state, remainingSeconds: Math.ceil(remaining / 1000) });
            return false;
        },
        ended() {
            if (state.mode === 'track-end') { expire(); return true; }
            return this.tick();
        },
        blocksPreload: () => state.mode === 'track-end',
        dispose() { state = { mode: 'off' }; options.gain(1); },
    };
}
