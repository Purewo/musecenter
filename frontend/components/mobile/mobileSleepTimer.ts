import type { SleepTimerState } from '../../types';

export const SLEEP_TIMER_PRESETS = [15, 30, 45, 60] as const;
export const SLEEP_TIMER_MIN_MINUTES = 1;
export const SLEEP_TIMER_MAX_MINUTES = 180;
export const SLEEP_TIMER_FADE_SECONDS = 5;

export type SleepTimerPresetMinutes = typeof SLEEP_TIMER_PRESETS[number];

export type CustomSleepMinutesValidation =
    | { valid: true; minutes: number }
    | { valid: false; error: string };

export type SleepTimerToastEvent =
    | 'set_minutes'
    | 'reset_minutes'
    | 'set_end_of_track'
    | 'reset_end_of_track'
    | 'cancelled'
    | 'expired_paused_playback'
    | 'expired_already_paused';

export const OFF_SLEEP_TIMER_STATE: SleepTimerState = { mode: 'off' };

export function isSleepTimerActive(state: SleepTimerState | null | undefined): boolean {
    return Boolean(state && state.mode !== 'off');
}

export function isSleepTimerPreset(minutes: number): minutes is SleepTimerPresetMinutes {
    return (SLEEP_TIMER_PRESETS as readonly number[]).includes(minutes);
}

export function formatSleepTimerCountdown(remainingSeconds: number): string {
    const safeSeconds = Number.isFinite(remainingSeconds)
        ? Math.max(0, Math.floor(remainingSeconds))
        : 0;
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const seconds = safeSeconds % 60;
    const mm = String(minutes).padStart(2, '0');
    const ss = String(seconds).padStart(2, '0');
    return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatSleepTimerCompactLabel(state: SleepTimerState | null | undefined): string | null {
    if (!state || state.mode === 'off') return null;
    if (state.mode === 'track-end') return '播完本首';
    return formatSleepTimerCountdown(state.remainingSeconds);
}

export function formatSleepTimerHeaderStatus(state: SleepTimerState | null | undefined): string | null {
    if (!state || state.mode === 'off') return null;
    if (state.mode === 'track-end') return '播完当前曲目';
    return `剩余 ${formatSleepTimerCountdown(state.remainingSeconds)}`;
}

export function formatSleepTimerAriaLabel(state: SleepTimerState | null | undefined): string {
    if (!state || state.mode === 'off') return '睡眠定时';
    if (state.mode === 'track-end') return '睡眠定时，播完当前曲目后暂停';
    const safeSeconds = Number.isFinite(state.remainingSeconds)
        ? Math.max(0, Math.floor(state.remainingSeconds))
        : 0;
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const seconds = safeSeconds % 60;
    if (hours > 0) {
        return `睡眠定时，剩余 ${hours} 小时 ${minutes} 分 ${seconds} 秒`;
    }
    return `睡眠定时，剩余 ${minutes} 分 ${seconds} 秒`;
}

export function isSleepTimerFading(
    state: SleepTimerState | null | undefined,
    remainingTrackSeconds?: number
): boolean {
    if (!state || state.mode === 'off') return false;
    if (state.mode === 'countdown') {
        return state.remainingSeconds > 0 && state.remainingSeconds <= SLEEP_TIMER_FADE_SECONDS;
    }
    return (
        typeof remainingTrackSeconds === 'number' &&
        Number.isFinite(remainingTrackSeconds) &&
        remainingTrackSeconds > 0 &&
        remainingTrackSeconds <= SLEEP_TIMER_FADE_SECONDS
    );
}

export function validateCustomSleepMinutes(raw: string): CustomSleepMinutesValidation {
    const trimmed = raw.trim();
    if (!trimmed) {
        return { valid: false, error: '请输入分钟数（1–180）' };
    }
    if (!/^\d+$/.test(trimmed)) {
        return { valid: false, error: '请输入 1–180 的整数分钟' };
    }
    const minutes = Number(trimmed);
    if (!Number.isInteger(minutes) || minutes < SLEEP_TIMER_MIN_MINUTES || minutes > SLEEP_TIMER_MAX_MINUTES) {
        return { valid: false, error: '请输入 1–180 的整数分钟' };
    }
    return { valid: true, minutes };
}

export function getSleepTimerToastMessage(event: SleepTimerToastEvent, minutes?: number): string {
    switch (event) {
        case 'set_minutes':
            return `已开启：${minutes} 分钟后暂停`;
        case 'reset_minutes':
            return `已重设：${minutes} 分钟后暂停`;
        case 'set_end_of_track':
            return '已设为播完当前曲目后暂停';
        case 'reset_end_of_track':
            return '已重设为播完当前曲目后暂停';
        case 'cancelled':
            return '已取消睡眠定时';
        case 'expired_paused_playback':
            return '睡眠定时已到期，播放已暂停';
        case 'expired_already_paused':
            return '睡眠定时已到期';
    }
}

export function detectSleepTimerExpiration(
    prev: SleepTimerState | null | undefined,
    next: SleepTimerState | null | undefined,
    context: {
        wasPlaying: boolean;
        manualCancel: boolean;
        hasCurrentSong: boolean;
        now?: number;
    }
): 'expired_paused_playback' | 'expired_already_paused' | null {
    if (!prev || prev.mode === 'off' || !next || next.mode !== 'off') return null;
    if (context.manualCancel) return null;

    if (prev.mode === 'countdown') {
        const now = context.now ?? Date.now();
        const reachedDeadline = now >= prev.deadline - 1000 || prev.remainingSeconds <= 2;
        if (!reachedDeadline) return null;
    } else if (prev.mode === 'track-end') {
        if (!context.hasCurrentSong) return null;
    }

    return context.wasPlaying ? 'expired_paused_playback' : 'expired_already_paused';
}
