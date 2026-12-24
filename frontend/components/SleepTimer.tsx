import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, Moon } from 'lucide-react';
import type { SleepTimerState } from '../types';

export const SLEEP_TIMER_PRESETS = [15, 30, 45, 60] as const;

export function formatSleepTimerRemaining(remainingSeconds: number): string {
    const total = Number.isFinite(remainingSeconds) ? Math.max(0, Math.floor(remainingSeconds)) : 0;
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const mm = String(minutes).padStart(2, '0');
    const ss = String(seconds).padStart(2, '0');
    return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function validateCustomSleepMinutes(
    raw: string,
): { ok: true; minutes: number } | { ok: false; error: string } {
    const trimmed = raw.trim();
    if (!trimmed) {
        return { ok: false, error: '请输入分钟数（1–180）' };
    }
    if (!/^\d+$/.test(trimmed)) {
        return { ok: false, error: '请输入 1–180 的整数分钟' };
    }
    const minutes = Number(trimmed);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) {
        return { ok: false, error: '请输入 1–180 的整数分钟' };
    }
    return { ok: true, minutes };
}

export function isSleepTimerFading(sleepTimer: SleepTimerState): boolean {
    return sleepTimer.mode === 'countdown' && sleepTimer.remainingSeconds > 0 && sleepTimer.remainingSeconds <= 5;
}

export function getSleepTimerDisplay(sleepTimer: SleepTimerState) {
    if (sleepTimer.mode === 'off') {
        return {
            active: false,
            compactLabel: '',
            headerLabel: '',
            title: '睡眠定时',
            ariaLabel: '睡眠定时',
        };
    }
    if (sleepTimer.mode === 'track-end') {
        return {
            active: true,
            compactLabel: '播完本首',
            headerLabel: '播完当前曲目',
            title: '睡眠定时：播完当前曲目（点击重设或取消）',
            ariaLabel: '睡眠定时，播完当前曲目',
        };
    }
    const formatted = formatSleepTimerRemaining(sleepTimer.remainingSeconds);
    return {
        active: true,
        compactLabel: formatted,
        headerLabel: `剩余 ${formatted}`,
        title: `睡眠定时：剩余 ${formatted}（点击重设或取消）`,
        ariaLabel: `睡眠定时，剩余 ${formatted}`,
    };
}

export interface SleepTimerProps {
    sleepTimer: SleepTimerState;
    isOpen: boolean;
    onToggle: (e: React.MouseEvent) => void;
    onClose: () => void;
    onStartMinutes: (minutes: number) => boolean;
    onStopAfterCurrentTrack: () => void;
    onCancel: () => void;
    onToast?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
    isDark: boolean;
    isImmersive?: boolean;
    triggerClassName: string;
}

export const SleepTimer: React.FC<SleepTimerProps> = ({
    sleepTimer,
    isOpen,
    onToggle,
    onClose,
    onStartMinutes,
    onStopAfterCurrentTrack,
    onCancel,
    onToast,
    isDark,
    isImmersive = false,
    triggerClassName,
}) => {
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const dialogRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    const dialogTitleId = useId();
    const errorId = useId();

    const [customInput, setCustomInput] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [selectedPresetMinutes, setSelectedPresetMinutes] = useState<number | null>(null);

    const display = getSleepTimerDisplay(sleepTimer);
    const isFading = isSleepTimerFading(sleepTimer);

    useEffect(() => {
        if (sleepTimer.mode !== 'countdown') {
            setSelectedPresetMinutes(null);
        }
    }, [sleepTimer.mode]);

    useEffect(() => {
        if (!isOpen) {
            setError(null);
            return;
        }

        const focusFirst = () => {
            const firstButton = dialogRef.current?.querySelector<HTMLElement>('button:not(:disabled)');
            (firstButton || dialogRef.current)?.focus();
        };
        focusFirst();

        const handleClickOutside = (event: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
                onCloseRef.current();
            }
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onCloseRef.current();
                triggerRef.current?.focus();
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown, true);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown, true);
        };
    }, [isOpen]);

    const closeAndRestoreFocus = () => {
        onClose();
        triggerRef.current?.focus();
    };

    const handleSelectPreset = (minutes: number) => {
        const wasActive = sleepTimer.mode !== 'off';
        if (!onStartMinutes(minutes)) return;
        setSelectedPresetMinutes(minutes);
        setError(null);
        onToast?.(wasActive ? `已重设：${minutes} 分钟后暂停` : `已开启：${minutes} 分钟后暂停`, 'info');
        closeAndRestoreFocus();
    };

    const handleSelectEndOfTrack = () => {
        const wasActive = sleepTimer.mode !== 'off';
        onStopAfterCurrentTrack();
        setSelectedPresetMinutes(null);
        setError(null);
        onToast?.(wasActive ? '已重设为播完当前曲目后暂停' : '已设为播完当前曲目后暂停', 'info');
        closeAndRestoreFocus();
    };

    const handleCustomSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const result = validateCustomSleepMinutes(customInput);
        if (result.ok === false) {
            setError(result.error);
            inputRef.current?.focus();
            return;
        }
        const wasActive = sleepTimer.mode !== 'off';
        if (!onStartMinutes(result.minutes)) {
            setError('请输入 1–180 的整数分钟');
            inputRef.current?.focus();
            return;
        }
        setSelectedPresetMinutes(null);
        setCustomInput('');
        setError(null);
        onToast?.(
            wasActive ? `已重设：${result.minutes} 分钟后暂停` : `已开启：${result.minutes} 分钟后暂停`,
            'info',
        );
        closeAndRestoreFocus();
    };

    const handleCancel = () => {
        onCancel();
        setSelectedPresetMinutes(null);
        setError(null);
        onToast?.('已取消睡眠定时', 'info');
        closeAndRestoreFocus();
    };

    const activeTriggerStyle = isDark
        ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/30 hover:bg-blue-500/30 transition-all shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400'
        : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-blue-50 text-blue-600 border border-blue-200/80 hover:bg-blue-100 transition-all shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

    const popoverZIndex = isDark || isImmersive ? 'z-[225]' : 'z-[95]';
    const surfaceClass = isDark
        ? 'bg-[#1e2124]/95 backdrop-blur-2xl border border-white/10 text-white shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] rounded-2xl p-4'
        : 'bg-white/95 backdrop-blur-xl border border-slate-200 text-slate-800 shadow-2xl rounded-2xl p-4';

    const presetStyle = (active: boolean) => {
        if (active) {
            return isDark
                ? 'bg-blue-500/20 text-blue-300 border border-blue-400/40'
                : 'bg-blue-50 text-blue-600 border border-blue-200';
        }
        return isDark
            ? 'bg-white/5 hover:bg-white/10 text-white/80 border border-transparent'
            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-transparent';
    };

    const inputBorderClass = error
        ? isDark
            ? 'border-rose-400 focus:ring-rose-400'
            : 'border-red-400 focus:ring-red-400'
        : isDark
            ? 'border-white/15 focus:border-blue-400 focus:ring-blue-400/40'
            : 'border-slate-200 focus:border-blue-500 focus:ring-blue-500/30';

    const inputBgClass = isDark
        ? 'bg-white/10 text-white placeholder:text-white/40'
        : 'bg-slate-50 text-slate-800 placeholder:text-slate-400 focus:bg-white';

    return (
        <div ref={rootRef} className="relative flex items-center shrink-0">
            <button
                ref={triggerRef}
                type="button"
                onClick={onToggle}
                className={
                    display.active
                        ? activeTriggerStyle
                        : `${triggerClassName} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`
                }
                title={display.title}
                aria-label={display.ariaLabel}
                aria-expanded={isOpen}
                aria-haspopup="dialog"
            >
                <Moon
                    size={display.active ? 16 : 20}
                    className={isFading ? 'motion-safe:animate-pulse' : undefined}
                />
                {display.active && (
                    <span
                        className={
                            sleepTimer.mode === 'countdown'
                                ? 'font-mono tabular-nums text-xs font-bold'
                                : 'text-xs font-bold'
                        }
                    >
                        {display.compactLabel}
                    </span>
                )}
            </button>

            {isOpen && (
                <div
                    ref={dialogRef}
                    role="dialog"
                    aria-labelledby={dialogTitleId}
                    tabIndex={-1}
                    className={`absolute bottom-full right-0 mb-3 w-[300px] ${popoverZIndex} ${surfaceClass} focus:outline-none`}
                    onClick={e => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between mb-3">
                        <h3 id={dialogTitleId} className="text-sm font-bold">
                            睡眠定时
                        </h3>
                        {display.active && (
                            <span
                                className={`text-xs font-mono tabular-nums font-semibold ${
                                    isDark ? 'text-blue-400' : 'text-blue-600'
                                }`}
                            >
                                {display.headerLabel}
                            </span>
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 mb-2">
                        {SLEEP_TIMER_PRESETS.map(minutes => {
                            const isSelected =
                                sleepTimer.mode === 'countdown' && selectedPresetMinutes === minutes;
                            return (
                                <button
                                    key={minutes}
                                    type="button"
                                    aria-pressed={isSelected}
                                    onClick={() => handleSelectPreset(minutes)}
                                    className={`h-9 rounded-xl text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${presetStyle(isSelected)}`}
                                >
                                    {minutes} 分钟
                                </button>
                            );
                        })}
                    </div>

                    <button
                        type="button"
                        aria-pressed={sleepTimer.mode === 'track-end'}
                        onClick={handleSelectEndOfTrack}
                        className={`w-full h-9 px-3 rounded-xl flex items-center justify-between text-xs font-semibold mb-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${presetStyle(
                            sleepTimer.mode === 'track-end',
                        )}`}
                    >
                        <span>播完当前曲目</span>
                        {sleepTimer.mode === 'track-end' && <Check size={14} />}
                    </button>

                    <form onSubmit={handleCustomSubmit} noValidate>
                        <div className="flex items-center gap-2">
                            <div className="relative flex-1 min-w-0">
                                <input
                                    ref={inputRef}
                                    type="text"
                                    inputMode="numeric"
                                    aria-label="自定义定时分钟数"
                                    aria-invalid={!!error}
                                    aria-describedby={error ? errorId : undefined}
                                    placeholder="自定义 (1–180)"
                                    value={customInput}
                                    onChange={e => {
                                        setCustomInput(e.target.value);
                                        if (error) setError(null);
                                    }}
                                    className={`w-full h-9 rounded-xl border pl-3 pr-11 text-xs font-mono outline-none transition-colors focus:ring-2 ${inputBgClass} ${inputBorderClass}`}
                                />
                                <span
                                    aria-hidden="true"
                                    className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs ${
                                        isDark ? 'text-white/45' : 'text-slate-400'
                                    }`}
                                >
                                    分钟
                                </span>
                            </div>
                            <button
                                type="submit"
                                className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            >
                                {display.active ? '重设' : '开启'}
                            </button>
                        </div>
                        {error && (
                            <p
                                id={errorId}
                                role="alert"
                                className={`mt-1.5 text-xs ${isDark ? 'text-rose-400' : 'text-red-500'}`}
                            >
                                {error}
                            </p>
                        )}
                    </form>

                    {display.active && (
                        <div className={`mt-3 pt-3 border-t ${isDark ? 'border-white/10' : 'border-slate-100'}`}>
                            <button
                                type="button"
                                onClick={handleCancel}
                                className={`w-full h-9 rounded-xl text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                    isDark
                                        ? 'text-white/70 hover:bg-rose-500/15 hover:text-rose-300'
                                        : 'text-slate-600 hover:bg-red-50 hover:text-red-600'
                                }`}
                            >
                                取消定时
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
