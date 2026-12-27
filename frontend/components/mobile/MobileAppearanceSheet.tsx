import React, { useEffect, useState } from 'react';
import { Aperture, Check, Disc, Image as ImageIcon, Music, Paintbrush, Palette, Send, Sparkles, Waves, X } from 'lucide-react';
import { BackgroundMode } from '../../types';
import { PLAYER_BACKGROUND_MODES } from '../../utils/playerAppearance';
import { usePlayerBackground, useProgressSpectrumPreference } from '../../hooks/usePlayerAppearance';
import { useSpectrumAvailability } from '../common/ProgressSpectrum';

interface MobileAppearanceSheetProps {
    isOpen: boolean;
    onClose: () => void;
}

type AppearanceTab = 'background' | 'spectrum';

const BG_META: Record<(typeof PLAYER_BACKGROUND_MODES)[number], {
    label: string;
    gradient: string;
    icon: React.ReactNode;
}> = {
    [BackgroundMode.SQUARE]: {
        label: '方形封面',
        gradient: 'from-blue-400 to-blue-600',
        icon: <ImageIcon size={20} />,
    },
    [BackgroundMode.PORTRAIT]: {
        label: '歌手写真',
        gradient: 'from-sky-400 to-indigo-600',
        icon: <Aperture size={20} />,
    },
    [BackgroundMode.RHYTHM]: {
        label: '炫音律动',
        gradient: 'from-pink-400 to-rose-600',
        icon: <Music size={20} />,
    },
    [BackgroundMode.STARRY]: {
        label: '弥散星空',
        gradient: 'from-blue-500 to-indigo-900',
        icon: <Sparkles size={20} />,
    },
    [BackgroundMode.AI_ART]: {
        label: 'AI画报',
        gradient: 'from-emerald-400 to-teal-600',
        icon: <Paintbrush size={20} />,
    },
    [BackgroundMode.LYRICS]: {
        label: '风中信笺',
        gradient: 'from-amber-400 to-orange-500',
        icon: <Send size={20} />,
    },
    [BackgroundMode.LIGHT_DISC]: {
        label: '光晕封面',
        gradient: 'from-cyan-400 to-blue-500',
        icon: <Disc size={20} className="opacity-70" />,
    },
    [BackgroundMode.VINYL]: {
        label: '炫胶唱片',
        gradient: 'from-slate-500 to-slate-800',
        icon: <Disc size={20} />,
    },
    [BackgroundMode.COLOR_VINYL]: {
        label: '流彩彩胶',
        gradient: 'from-cyan-400 via-sky-500 to-fuchsia-500',
        icon: <Palette size={20} />,
    },
};

export const MobileAppearanceSheet: React.FC<MobileAppearanceSheetProps> = ({ isOpen, onClose }) => {
    const [activeTab, setActiveTab] = useState<AppearanceTab>('background');
    const [bgMode, setBgMode] = usePlayerBackground();
    const [spectrum, setSpectrum] = useProgressSpectrumPreference();
    const spectrumAvailable = useSpectrumAvailability();
    const [reducedMotion, setReducedMotion] = useState(false);

    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
        const media = window.matchMedia('(prefers-reduced-motion: reduce)');
        setReducedMotion(media.matches);
        const onChange = () => setReducedMotion(media.matches);
        media.addEventListener?.('change', onChange);
        return () => media.removeEventListener?.('change', onChange);
    }, []);

    if (!isOpen) return null;

    return (
        <div
            data-testid="mobile-appearance-backdrop"
            className="fixed inset-0 z-[210] bg-black/60 backdrop-blur-sm flex items-end justify-center"
            onPointerDown={e => e.stopPropagation()}
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="播放页外观设置"
                data-testid="mobile-appearance-sheet"
                className="w-full max-w-lg z-[220] bg-slate-900 text-white rounded-t-[28px] max-h-[80dvh] flex flex-col overflow-hidden border-t border-white/10 shadow-2xl pb-[env(safe-area-inset-bottom)]"
                onPointerDown={e => e.stopPropagation()}
                onClick={e => e.stopPropagation()}
            >
                <div className="w-full flex justify-center pt-3 pb-1 shrink-0" onClick={onClose}>
                    <div className="w-10 h-1 bg-white/20 rounded-full" />
                </div>

                {/* Header with semantic tabs */}
                <div className="px-4 py-2 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                    <div role="tablist" aria-label="外观分类" className="flex items-center gap-1">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'background'}
                            data-testid="mobile-appearance-tab-bg"
                            onClick={() => setActiveTab('background')}
                            className={`min-h-11 px-3.5 rounded-xl text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                activeTab === 'background'
                                    ? 'bg-sky-500/20 text-sky-300'
                                    : 'text-white/60 active:bg-white/10'
                            }`}
                        >
                            背景模式
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'spectrum'}
                            data-testid="mobile-appearance-tab-spectrum"
                            onClick={() => setActiveTab('spectrum')}
                            className={`min-h-11 px-3.5 rounded-xl text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                activeTab === 'spectrum'
                                    ? 'bg-sky-500/20 text-sky-300'
                                    : 'text-white/60 active:bg-white/10'
                            }`}
                        >
                            进度条频谱
                        </button>
                    </div>
                    <button
                        type="button"
                        aria-label="关闭外观设置"
                        onClick={onClose}
                        className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-white/60 active:bg-white/10"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto px-4 py-4">
                    {activeTab === 'background' ? (
                        <div
                            role="radiogroup"
                            aria-label="选择背景模式"
                            className="grid grid-cols-3 gap-2.5"
                        >
                            {PLAYER_BACKGROUND_MODES.map(mode => {
                                const meta = BG_META[mode];
                                const selected = bgMode === mode;
                                return (
                                    <button
                                        key={mode}
                                        type="button"
                                        role="radio"
                                        aria-checked={selected}
                                        data-testid={`mobile-bg-mode-${mode}`}
                                        onClick={() => setBgMode(mode)}
                                        className={`group rounded-2xl p-2 text-left transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                            selected
                                                ? 'bg-sky-500/15 border-sky-400/70'
                                                : 'bg-white/5 border-white/5 active:bg-white/10'
                                        }`}
                                    >
                                        <div className={`relative h-14 rounded-xl bg-gradient-to-br ${meta.gradient} flex items-center justify-center overflow-hidden mb-2`}>
                                            {selected ? (
                                                <div className="w-8 h-8 rounded-full bg-sky-500 text-white flex items-center justify-center shadow-lg">
                                                    <Check size={16} />
                                                </div>
                                            ) : (
                                                <div className="text-white/85">{meta.icon}</div>
                                            )}
                                        </div>
                                        <div className={`text-center text-xs font-bold ${selected ? 'text-sky-300' : 'text-white/80'}`}>
                                            {meta.label}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div
                                role="radiogroup"
                                aria-label="进度条频谱开关"
                                className="grid grid-cols-3 gap-2.5"
                            >
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={!spectrum}
                                    data-testid="mobile-spectrum-off"
                                    onClick={() => setSpectrum(false)}
                                    className={`min-h-14 px-4 rounded-2xl border text-sm font-bold flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                        !spectrum
                                            ? 'bg-sky-500/20 border-sky-400/60 text-sky-300'
                                            : 'bg-white/5 border-white/10 text-white/75 active:bg-white/10'
                                    }`}
                                >
                                    关闭
                                </button>
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={spectrum}
                                    data-testid="mobile-spectrum-on"
                                    disabled={!spectrumAvailable && !spectrum}
                                    onClick={() => setSpectrum(true)}
                                    className={`min-h-14 px-4 rounded-2xl border text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                        spectrum
                                            ? 'bg-sky-500/20 border-sky-400/60 text-sky-300'
                                            : 'bg-white/5 border-white/10 text-white/75 active:bg-white/10'
                                    }`}
                                >
                                    <Waves size={16} /> 开启
                                </button>
                            </div>

                            {!spectrumAvailable && (
                                <p data-testid="mobile-spectrum-unavailable" className="text-xs text-white/55 text-center">
                                    当前音源不支持实时频谱
                                </p>
                            )}
                            {reducedMotion && (
                                <p className="text-xs text-white/45 text-center">
                                    已遵循系统减少动态效果设置
                                </p>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
