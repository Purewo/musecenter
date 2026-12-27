import { watchVinylReadiness } from './common/vinylRevealState';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Song, BackgroundMode } from '../types';
import { Disc, Music, Sparkles, Stamp, Heart, Cloud, Wind, Star, Aperture, Paintbrush } from 'lucide-react';
import { usePlayerBackground, usePlayerReader } from '../hooks/usePlayerSubscriptions';
import { AudioVisualizer, VisualizerMode } from './visualizers/AudioVisualizer';
import { generateCoverStyle } from '../utils/generativeArt';
import { VinylDisc } from './common/VinylDisc';

interface ColorVinylPalette {
    base: string;
    vibrant: string;
    deep: string;
    highlight: string;
}

const FALLBACK_COLOR_VINYL_PALETTES: ColorVinylPalette[] = [
    { base: '#7dd3fc', vibrant: '#0ea5e9', deep: '#0369a1', highlight: '#e0f2fe' },
    { base: '#fda4af', vibrant: '#f43f5e', deep: '#9f1239', highlight: '#ffe4e6' },
    { base: '#fcd34d', vibrant: '#f97316', deep: '#9a3412', highlight: '#fef3c7' },
    { base: '#c4b5fd', vibrant: '#8b5cf6', deep: '#4c1d95', highlight: '#ede9fe' },
    { base: '#6ee7b7', vibrant: '#10b981', deep: '#065f46', highlight: '#d1fae5' },
];

function hashSeed(str: string): number {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function seededRand(seed: number) {
    let s = seed || 1;
    return () => {
        s = (Math.imul(1664525, s) + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

function rgbHex(r: number, g: number, b: number): string {
    const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
    return '#' + [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('');
}

const ColorSplatterVinylDisc: React.FC<{
    songId: string;
    title: string;
    coverUrl?: string;
    isPlaying: boolean;
    isBuffering?: boolean;
    fallbackStyle?: React.CSSProperties;
}> = ({ songId, title, coverUrl, isPlaying, isBuffering = false, fallbackStyle }) => {
    const fallbackPalette = useMemo(() => {
        const idx = hashSeed(`${songId}:${title}`) % FALLBACK_COLOR_VINYL_PALETTES.length;
        return FALLBACK_COLOR_VINYL_PALETTES[idx];
    }, [songId, title]);

    const [palette, setPalette] = useState<ColorVinylPalette>(fallbackPalette);

    useEffect(() => {
        setPalette(fallbackPalette);
        if (!coverUrl) return;
        let cancelled = false;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            if (cancelled) return;
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 10;
                canvas.height = 10;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                ctx.drawImage(img, 0, 0, 10, 10);
                const data = ctx.getImageData(0, 0, 10, 10).data;
                let bestSat = -1;
                let vibrant = fallbackPalette.vibrant;
                let bestLight = -1;
                let base = fallbackPalette.base;
                let bestDeep = -1;
                let deep = fallbackPalette.deep;
                let baseRgb: [number, number, number] = [147, 197, 253];
                for (let i = 0; i < data.length; i += 4) {
                    const r = data[i] / 255;
                    const g = data[i + 1] / 255;
                    const b = data[i + 2] / 255;
                    const maxC = Math.max(r, g, b);
                    const minC = Math.min(r, g, b);
                    const l = (maxC + minC) / 2;
                    const d = maxC - minC;
                    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
                    const satScore = s * (1 - Math.abs(l - 0.52) * 1.35);
                    if (satScore > bestSat) {
                        bestSat = satScore;
                        vibrant = rgbHex(data[i], data[i + 1], data[i + 2]);
                    }
                    const lightScore = l * 0.65 + s * 0.45;
                    if (l >= 0.42 && l <= 0.9 && lightScore > bestLight) {
                        bestLight = lightScore;
                        baseRgb = [data[i] * 0.78 + 56, data[i + 1] * 0.78 + 56, data[i + 2] * 0.78 + 56];
                        base = rgbHex(baseRgb[0], baseRgb[1], baseRgb[2]);
                    }
                    const deepScore = s * 0.7 + (1 - l) * 0.55;
                    if (l >= 0.12 && l <= 0.48 && deepScore > bestDeep) {
                        bestDeep = deepScore;
                        deep = rgbHex(data[i], data[i + 1], data[i + 2]);
                    }
                }
                if (bestSat >= 0.16) {
                    const highlight = rgbHex(baseRgb[0] * 0.55 + 115, baseRgb[1] * 0.55 + 115, baseRgb[2] * 0.55 + 115);
                    setPalette({ base, vibrant, deep, highlight });
                }
            } catch {
                // Keep deterministic fallback palette
            }
        };
        img.src = coverUrl;
        return () => { cancelled = true; };
    }, [coverUrl, fallbackPalette]);

    const { rays, blotches } = useMemo(() => {
        const rng = seededRand(hashSeed(`${songId}:splatter`));
        const rayList = Array.from({ length: 30 }, (_, idx) => {
            const angle = (idx / 30) * Math.PI * 2 + (rng() - 0.5) * 0.15;
            const rIn = 40 + rng() * 34;
            const rOut = 112 + rng() * 36;
            const spread = 0.045 + rng() * 0.11;
            const pick = rng();
            const opacity = 0.44 + rng() * 0.44;
            const cx = 150;
            const cy = 150;
            const a1 = angle - spread * 0.25;
            const a2 = angle + spread * 0.25;
            const aOut1 = angle - spread * 0.65;
            const aOut2 = angle + spread * 0.65;
            const rMid = rIn + (rOut - rIn) * 0.58;
            const d = `M ${cx + Math.cos(a1) * rIn} ${cy + Math.sin(a1) * rIn} ` +
                `Q ${cx + Math.cos(aOut1) * rMid} ${cy + Math.sin(aOut1) * rMid} ${cx + Math.cos(angle) * rOut} ${cy + Math.sin(angle) * rOut} ` +
                `Q ${cx + Math.cos(aOut2) * rMid} ${cy + Math.sin(aOut2) * rMid} ${cx + Math.cos(a2) * rIn} ${cy + Math.sin(a2) * rIn} Z`;
            return { d, pick, opacity };
        });
        const blotchList = Array.from({ length: 12 }, () => {
            const a = rng() * Math.PI * 2;
            const dist = 78 + rng() * 52;
            const r = 16 + rng() * 24;
            return { cx: 150 + Math.cos(a) * dist, cy: 150 + Math.sin(a) * dist, r, pick: rng() };
        });
        return { rays: rayList, blotches: blotchList };
    }, [songId]);

    const gradId = useMemo(() => `cv_base_${hashSeed(songId)}`, [songId]);

    return (
        <div className="relative w-full h-full rounded-full overflow-hidden shadow-[0_24px_55px_-12px_rgba(0,0,0,0.68)]">
            <div
                className="w-full h-full rounded-full flex items-center justify-center animate-[spin_9s_linear_infinite]"
                style={{
                    animation: 'spin 9s linear infinite',
                    animationPlayState: isPlaying && !isBuffering ? 'running' : 'paused',
                }}
            >
                <svg viewBox="0 0 300 300" className="absolute inset-0 w-full h-full">
                    <defs>
                        <radialGradient id={gradId} cx="50%" cy="50%" r="50%">
                            <stop offset="0%" stopColor={palette.highlight} stopOpacity="0.96" />
                            <stop offset="48%" stopColor={palette.base} stopOpacity="0.92" />
                            <stop offset="86%" stopColor={palette.base} stopOpacity="0.86" />
                            <stop offset="100%" stopColor={palette.vibrant} stopOpacity="0.94" />
                        </radialGradient>
                    </defs>
                    <circle cx="150" cy="150" r="149" fill={`url(#${gradId})`} />
                    {blotches.map((b, i) => (
                        <circle
                            key={`b_${i}`}
                            cx={b.cx}
                            cy={b.cy}
                            r={b.r}
                            fill={b.pick < 0.45 ? palette.vibrant : b.pick < 0.78 ? palette.deep : palette.highlight}
                            fillOpacity="0.30"
                        />
                    ))}
                    {rays.map((ray, i) => (
                        <path
                            key={`r_${i}`}
                            d={ray.d}
                            fill={ray.pick < 0.42 ? palette.deep : ray.pick < 0.82 ? palette.vibrant : palette.highlight}
                            fillOpacity={ray.opacity}
                        />
                    ))}
                    {Array.from({ length: 18 }, (_, i) => {
                        const r = 64 + (i * 80) / 18;
                        return (
                            <circle
                                key={`g_${i}`}
                                cx="150"
                                cy="150"
                                r={r}
                                fill="none"
                                stroke={i % 2 === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.14)'}
                                strokeWidth="0.9"
                            />
                        );
                    })}
                </svg>

                <div className="relative z-10 w-[38%] h-[38%] rounded-full overflow-hidden border-2 border-white/55 shadow-lg flex items-center justify-center">
                    {coverUrl ? (
                        <img src={coverUrl} alt={title} className="w-full h-full object-cover" />
                    ) : (
                        <div className="w-full h-full" style={fallbackStyle} />
                    )}
                    <div className="absolute w-4 h-4 rounded-full bg-slate-950/90 border-[1.5px] border-white/65 shadow-inner" />
                </div>
            </div>

            <div
                className="absolute inset-0 rounded-full pointer-events-none border-[1.5px] border-white/45"
                style={{
                    background:
                        'conic-gradient(from 45deg, transparent 0deg, rgba(255,255,255,0.34) 45deg, transparent 95deg, transparent 180deg, rgba(255,255,255,0.28) 225deg, transparent 275deg, transparent 360deg)',
                }}
            />
        </div>
    );
};

interface BackgroundRendererProps {
  song: Song;
  isPlaying: boolean;
  isBuffering: boolean;
  bgMode: BackgroundMode;
  children: React.ReactNode; 
  noBackground?: boolean; 
  isImmersive?: boolean; // New prop
}

// --- Theme Definitions ---
type EnvelopeTheme = {
    id: 'blue' | 'pink' | 'purple';
    bodyFrom: string;
    bodyTo: string;
    flap: string;
    sticker: string;
    stickerIcon: React.ReactNode;
    textMain: string;
    textSub: string;
    lineColor: string;
};

const ENVELOPE_THEMES: EnvelopeTheme[] = [
    {
        id: 'blue',
        bodyFrom: 'from-sky-200',
        bodyTo: 'to-blue-200',
        flap: 'bg-[#7dd3fc]', // Sky-300
        sticker: 'bg-rose-400', // Pink Heart
        stickerIcon: <Heart size={18} className="text-white fill-white animate-pulse" />,
        textMain: 'text-blue-400',
        textSub: 'text-blue-300',
        lineColor: 'bg-blue-100',
    },
    {
        id: 'pink',
        bodyFrom: 'from-pink-200',
        bodyTo: 'to-rose-200',
        flap: 'bg-[#f9a8d4]', // Pink-300
        sticker: 'bg-sky-400', // Youthful Blue Button
        stickerIcon: <Star size={18} className="text-white fill-white animate-[spin_3s_linear_infinite]" />,
        textMain: 'text-rose-400',
        textSub: 'text-rose-300',
        lineColor: 'bg-rose-100',
    },
    {
        id: 'purple', // Creative Freedom: "Wisteria Night"
        bodyFrom: 'from-blue-200',
        bodyTo: 'to-blue-200',
        flap: 'bg-[#93c5fd]', // Violet-300
        sticker: 'bg-emerald-400', // Mint Green Button
        stickerIcon: <Sparkles size={18} className="text-white fill-white animate-pulse" />,
        textMain: 'text-blue-500',
        textSub: 'text-blue-400',
        lineColor: 'bg-blue-100',
    }
];

// Helper: RGB to HSL
// h: 0-360, s: 0-1, l: 0-1
const rgbToHsl = (r: number, g: number, b: number) => {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;

    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }
    return [h * 360, s, l];
};

// --- NEW: DynamicBackground Component (The Wall) ---
export const DynamicBackground: React.FC<{ song: Song, bgMode: BackgroundMode, isPlaying: boolean }> = ({ song, bgMode, isPlaying }) => {
    const stars = useMemo(() => {
        return Array.from({ length: 50 }).map((_, i) => ({
          left: Math.random() * 100 + '%',
          top: Math.random() * 100 + '%',
          size: Math.random() * 2 + 1,
          delay: Math.random() * 5,
          duration: 2 + Math.random() * 3,
          opacity: 0.3 + Math.random() * 0.7
        }));
    }, []);

    const windParticles = useMemo(() => {
        return Array.from({ length: 20 }).map((_, i) => ({
            left: Math.random() * 100 + '%',
            top: Math.random() * 100 + '%',
            delay: Math.random() * -8,
            duration: 4 + Math.random() * 6,
            size: 2 + Math.random() * 3
        }));
    }, []);

    const opacityClass = bgMode === BackgroundMode.STARRY ? 'opacity-20 blur-[120px] scale-125' : 'opacity-50 blur-[100px] scale-150';
    
    // Generative Style for missing cover
    const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

    return (
        <div className="absolute inset-0 z-0 select-none pointer-events-none overflow-hidden bg-black">
            {/* Base Image or Gradient */}
            {song.coverUrl ? (
                <img 
                  src={song.coverUrl} 
                  alt="background" 
                  className={`absolute inset-0 w-full h-full object-cover transform transition-all duration-1000 ${opacityClass}`}
                />
            ) : (
                <div 
                    className={`absolute inset-0 w-full h-full transform transition-all duration-1000 ${opacityClass}`} 
                    style={genStyle}
                ></div>
            )}
            
            {/* Overlay Tint */}
            <div className={`absolute inset-0 transition-colors duration-1000 ${bgMode === BackgroundMode.STARRY ? 'bg-[#050510]/80' : 'bg-black/40'}`}></div>
            
            {/* Rhythm Overlay */}
            {bgMode === BackgroundMode.RHYTHM && (
                 <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40 mix-blend-multiply"></div>
            )}

            {/* Starry Effects */}
            {bgMode === BackgroundMode.STARRY && (
                <>
                    {stars.map((star, i) => (
                        <div 
                            key={i}
                            className="absolute bg-white rounded-full"
                            style={{
                                left: star.left,
                                top: star.top,
                                width: star.size + 'px',
                                height: star.size + 'px',
                                opacity: star.opacity,
                                boxShadow: `0 0 ${star.size * 2}px rgba(255,255,255,0.8)`,
                                animation: `twinkle ${star.duration}s ease-in-out infinite`,
                                animationDelay: `${star.delay}s`
                            }}
                        ></div>
                    ))}
                    {isPlaying && (
                        <div className="absolute inset-0 flex items-center justify-center z-0 pointer-events-none">
                            <div className="w-[200vw] h-1 flex items-center" style={{ transform: 'rotate(155deg)' }}>
                                <div className="flex items-center animate-[meteor-cross_12s_linear_infinite]">
                                    <div className="w-[300px] h-[2px] bg-gradient-to-r from-transparent via-white/40 to-white/90"></div>
                                    <div className="w-1.5 h-1.5 bg-white rounded-full shadow-[0_0_15px_3px_rgba(255,255,255,0.9)] blur-[0.5px]"></div>
                                </div>
                            </div>
                        </div>
                    )}
                    <div className="absolute top-1/4 left-1/4 w-[500px] h-[500px] bg-blue-600/20 rounded-full blur-[120px] mix-blend-screen animate-[pulse_8s_ease-in-out_infinite]"></div>
                    <div className="absolute bottom-1/4 right-1/4 w-[400px] h-[400px] bg-blue-600/20 rounded-full blur-[100px] mix-blend-screen animate-[pulse_10s_ease-in-out_infinite]" style={{ animationDelay: '2s'}}></div>
                </>
            )}

            {/* Wind/Lyrics Effects (Particles) */}
            {bgMode === BackgroundMode.LYRICS && (
                 <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
                    {windParticles.map((p, i) => (
                        <div key={i} className="absolute bg-white/40 rounded-full blur-[1px]" style={{ left: p.left, top: p.top, width: `${p.size}px`, height: `${p.size}px`, animation: isPlaying ? `wind-drift ${p.duration}s linear infinite` : 'none', animationDelay: `${p.delay}s`, opacity: 0 }}></div>
                    ))}
                </div>
            )}
        </div>
    );
}

// --- Content Renderer ---
export const BackgroundRenderer: React.FC<BackgroundRendererProps> = ({ 
    song, 
    isPlaying,
    isBuffering, 
    bgMode, 
    children,
    noBackground = false,
    isImmersive = false
}) => {
  // Access Analyser from Context
  const { analyser, currentSong, bufferState } = usePlayerBackground();
  const reader = usePlayerReader();

  // --- 1. Animation State Management ---
  const vinylKey = String(song.song_id || song.id) + ':' + bgMode;
  const [vinylReady, setVinylReady] = useState({ key: '', ready: false });

  const canRevealVinyl = (bgMode === BackgroundMode.VINYL || bgMode === BackgroundMode.COLOR_VINYL) && isPlaying && !isBuffering
    && String(currentSong?.song_id || currentSong?.id) === String(song.song_id || song.id)
    && !['idle', 'loading', 'retrying', 'failed'].includes(bufferState.phase)
    && !bufferState.autoplayBlocked;
  const vinylMounted = canRevealVinyl && vinylReady.key === vinylKey && vinylReady.ready;
  const [activeTheme, setActiveTheme] = useState<EnvelopeTheme>(ENVELOPE_THEMES[0]);
  
  // State Machine for Letter: 
  // 'intro' (fall in) -> 'sealed' (waiting) -> 'opening' (opening) -> 'extracted' (playing) -> 'closing' (pausing)
  const [letterStage, setLetterStage] = useState<'intro' | 'sealed' | 'opening' | 'extracted' | 'closing'>('intro');

  // View-only observation, scoped to this song/mode and cleaned on exit.
  useEffect(() => {
    const media = [reader.audioRefA.current, reader.audioRefB.current].filter((audio): audio is HTMLAudioElement => !!audio);
    return watchVinylReadiness(media, canRevealVinyl, ready => setVinylReady({ key: vinylKey, ready }));
  }, [vinylKey, canRevealVinyl, reader]);
  // Reset to Intro on song change
  useEffect(() => {
      if (bgMode !== BackgroundMode.LYRICS) return;
      setLetterStage('intro');
  }, [bgMode, song.id]);

  // --- Dynamic Color Extraction (HSL Based) ---
  useEffect(() => {
      if (bgMode !== BackgroundMode.LYRICS) return;

      const img = new Image();
      img.crossOrigin = "Anonymous"; // Try to enable CORS
      img.src = song.coverUrl || '';

      img.onload = () => {
          try {
              const canvas = document.createElement('canvas');
              const ctx = canvas.getContext('2d');
              if (!ctx) return;

              canvas.width = 1;
              canvas.height = 1;
              // Draw image to 1x1 pixel to get average
              ctx.drawImage(img, 0, 0, 1, 1);
              const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;

              // Convert to HSL for smarter matching
              const [h, s, l] = rgbToHsl(r, g, b);

              // Logic:
              
              // 1. Global Darkness Check
              if (l < 0.45) {
                  setActiveTheme(ENVELOPE_THEMES.find(t => t.id === 'purple') || ENVELOPE_THEMES[0]);
                  return;
              }

              // 2. Low Saturation (Greys, Silver, White) -> Default Blue ("Sky")
              if (s < 0.25) {
                  setActiveTheme(ENVELOPE_THEMES.find(t => t.id === 'blue') || ENVELOPE_THEMES[0]);
                  return;
              }

              // 3. Hue Matching
              if (h >= 240 && h <= 300) {
                  setActiveTheme(ENVELOPE_THEMES.find(t => t.id === 'purple') || ENVELOPE_THEMES[0]);
              } 
              else if (h > 300 || h <= 40) {
                  if (l < 0.65) {
                      setActiveTheme(ENVELOPE_THEMES.find(t => t.id === 'purple') || ENVELOPE_THEMES[0]);
                  } else {
                      setActiveTheme(ENVELOPE_THEMES.find(t => t.id === 'pink') || ENVELOPE_THEMES[0]);
                  }
              } 
              else {
                  setActiveTheme(ENVELOPE_THEMES.find(t => t.id === 'blue') || ENVELOPE_THEMES[0]);
              }
              
          } catch (e) {
              setActiveTheme(ENVELOPE_THEMES[0]);
          }
      };

      img.onerror = () => {
          setActiveTheme(ENVELOPE_THEMES[0]);
      };

  }, [song.coverUrl, bgMode]);


  // --- Logic for Stage Transitions ---
  useEffect(() => {
      if (bgMode !== BackgroundMode.LYRICS) return;

      let timer: ReturnType<typeof setTimeout>;

      // 1. Handling Play/Pause Triggers
      if (isPlaying && !isBuffering) {
          if (letterStage === 'sealed') {
              timer = setTimeout(() => setLetterStage('opening'), 600);
          }
      } else {
          // Paused
          if (letterStage === 'extracted') {
              setLetterStage('closing');
          }
      }

      return () => clearTimeout(timer);
  }, [isPlaying, isBuffering, letterStage, bgMode]);

  // 2. Handling Animation Completion Auto-Transitions
  useEffect(() => {
      let t: ReturnType<typeof setTimeout>;

      if (letterStage === 'intro') {
          t = setTimeout(() => setLetterStage('sealed'), 2500);
      } else if (letterStage === 'opening') {
          t = setTimeout(() => setLetterStage('extracted'), 1600);
      } else if (letterStage === 'closing') {
          t = setTimeout(() => setLetterStage('sealed'), 1600);
      }

      return () => clearTimeout(t);
  }, [letterStage]);


  // --- 2. Random Data ---
  const rhythmBars = useMemo(() => {
    return Array.from({ length: 64 }).map((_, i) => ({
      rotation: i * (360 / 64),
      delay: Math.random() * -2,
      duration: 0.8 + Math.random() * 0.8,
      heightScale: 0.5 + Math.random() * 0.5
    }));
  }, []);

  // --- 4. Renderers (Content Only) ---

  // Helper for grid container
  // Adjusted gap for xl screens to prevent overlap on TV
  const gridContainerClass = isImmersive
    ? "w-full max-w-[95vw] 2xl:max-w-[1800px] grid grid-cols-1 lg:grid-cols-2 gap-16 xl:gap-32 items-center h-full animate-in fade-in duration-500"
    : "w-full max-w-7xl grid grid-cols-1 lg:grid-cols-2 gap-12 items-center h-full animate-in fade-in duration-500";

  // 4.1 Square
  const renderSquareMode = () => {
      const sizeClass = isImmersive 
        ? "w-[450px] h-[450px] lg:w-[550px] lg:h-[550px]"
        : "w-[350px] h-[350px] lg:w-[450px] lg:h-[450px]";
      
      // Generative style for missing cover
      const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

      return (
      <div className={gridContainerClass}>
        <div className="flex flex-col items-center justify-center relative gap-8">
             <div className={`relative rounded-2xl shadow-2xl overflow-hidden group select-none transition-all duration-500 hover:scale-[1.02] ${sizeClass}`}>
                {song.coverUrl ? (
                    <img src={song.coverUrl} alt="cover" className="w-full h-full object-cover" />
                ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center" style={genStyle}>
                        <Music size={100} className="text-white/60 mb-6 drop-shadow-md" />
                        <h3 className="text-4xl font-black text-white drop-shadow-lg line-clamp-2">{song.title}</h3>
                        <p className="text-xl font-bold text-white/80 mt-2">{song.artist}</p>
                    </div>
                )}
                <div className="absolute inset-0 border border-white/10 rounded-2xl pointer-events-none"></div>
                <div className="absolute inset-0 bg-gradient-to-tr from-white/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"></div>
             </div>
             {/* Simple Spectrum Visualizer below square cover */}
             <AudioVisualizer 
                analyser={analyser} 
                isPlaying={isPlaying} 
                mode="spectrum" 
                width={isImmersive ? 500 : 350} 
                height={60} 
                className="opacity-60"
             />
        </div>
        {children}
      </div>
  )};

  // 4.2 Starry
  const renderStarryMode = () => {
      const scale = isImmersive ? 1.25 : 1; // Reduced from 1.4
      const baseSize = 500 * scale; // Main orbit
      const planetSize = 320 * scale;
      const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

      return (
      <div className={`${gridContainerClass} relative`}>
          <div className="flex items-center justify-center relative z-10 perspective-1000">
               <div className="relative flex items-center justify-center [transform-style:preserve-3d]" style={{ width: baseSize, height: baseSize }}>
                    <div className="absolute border border-white/5 rounded-full" style={{ width: baseSize * 0.92, height: baseSize * 0.92, transform: 'rotateX(70deg) rotateY(10deg)' }}></div>
                    <div className="absolute border border-white/10 rounded-full" style={{ width: baseSize * 1.16, height: baseSize * 1.16, transform: 'rotateX(75deg) rotateY(-10deg)' }}></div>
                    
                    {/* Visualizer Ring Integration */}
                    <div className="absolute inset-0 flex items-center justify-center" style={{ transform: 'rotateX(70deg) rotateY(10deg) scale(1.4)' }}>
                        <AudioVisualizer analyser={analyser} isPlaying={isPlaying} mode="circle" width={baseSize} height={baseSize} className="opacity-40" />
                    </div>

                    <div className="absolute flex items-center justify-center pointer-events-none" style={{ width: baseSize * 1.16, height: baseSize * 1.16, transform: 'rotateX(75deg) rotateY(-10deg)' }}>
                         <div className={`w-full h-full rounded-full ${isPlaying ? 'animate-[spin_25s_linear_infinite]' : ''}`}>
                             <div className="absolute top-0 left-1/2 w-5 h-5 rounded-full shadow-[0_0_12px_rgba(255,255,255,0.6)] flex items-center justify-center" style={{ transform: 'translate(-50%, -50%)', background: 'radial-gradient(circle at 30% 30%, #ffffff, #cbd5e1 40%, #64748b 90%)' }}></div>
                         </div>
                    </div>
                    <div className="relative rounded-full [transform-style:flat]" style={{ width: planetSize, height: planetSize, animation: isPlaying ? 'float-space 6s ease-in-out infinite' : 'none', transform: 'translateZ(0)' }}>
                         <div className={`relative w-full h-full rounded-full overflow-hidden ${isPlaying ? 'animate-[spin_60s_linear_infinite]' : ''}`}>
                            {song.coverUrl ? (
                                <img src={song.coverUrl} alt="planet" className="w-full h-full object-cover scale-110" />
                            ) : (
                                <div className="w-full h-full scale-110" style={genStyle}></div>
                            )}
                         </div>
                         <div className="absolute inset-0 rounded-full pointer-events-none z-20" style={{ background: 'radial-gradient(circle at 30% 30%, rgba(255,255,255,0.2) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,0.5) 70%, rgba(0,0,0,0.85) 100%)', boxShadow: 'inset -10px -10px 40px rgba(0,0,0,0.8), inset 2px 2px 10px rgba(255,255,255,0.2)' }}></div>
                         <div className="absolute inset-[-20px] rounded-full bg-blue-500/20 blur-3xl pointer-events-none z-0"></div>
                         <div className="absolute inset-0 rounded-full border-[1px] border-white/10 z-30 opacity-40"></div>
                    </div>
               </div>
          </div>
          <style>{`
            @keyframes twinkle { 0%, 100% { opacity: 0.2; transform: scale(0.8); } 50% { opacity: 1; transform: scale(1.2); } }
            @keyframes meteor-cross { 0% { transform: translateX(-100vw); opacity: 0; } 10% { opacity: 1; } 80% { opacity: 1; } 100% { transform: translateX(100vw); opacity: 0; } }
            @keyframes float-space { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-15px); } }
          `}</style>
          {children}
      </div>
  )};

  // 4.3 Light Disc
  const renderLightDiscMode = () => {
      const scale = isImmersive ? 1.25 : 1; // Reduced from 1.4
      const size = 420 * scale;
      const innerSize = 330 * scale;
      const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

      return (
      <div className={gridContainerClass}>
         <div className="flex items-center justify-center relative">
            <div className="relative flex items-center justify-center">
                 <div className="absolute inset-[-40px] rounded-full bg-emerald-100/10 blur-[60px] animate-pulse"></div>
                 
                 {/* Visualizer Ring Background */}
                 <div className="absolute inset-[-60px] flex items-center justify-center opacity-30 pointer-events-none">
                     <AudioVisualizer analyser={analyser} isPlaying={isPlaying} mode="circle" width={size + 120} height={size + 120} />
                 </div>

                 <div className={`relative rounded-full flex items-center justify-center bg-gradient-to-br from-[#f8fafc] via-[#e0f2f1] to-[#cbd5e1] shadow-[0_20px_60px_rgba(0,0,0,0.3),inset_0_0_30px_rgba(255,255,255,0.8)] border border-white/60 ${isPlaying ? 'animate-[spin_24s_linear_infinite]' : ''}`} style={{ width: size, height: size, animationPlayState: isPlaying ? 'running' : 'paused' }}>
                     <div className="absolute inset-4 rounded-full border border-white/40"></div>
                     <div className="absolute inset-0 rounded-full bg-[conic-gradient(from_90deg,transparent_0%,rgba(255,255,255,0.9)_45%,transparent_100%)] opacity-40 mix-blend-soft-light"></div>
                     <div className="relative p-2 bg-white/40 backdrop-blur-sm rounded-full shadow-inner flex items-center justify-center" style={{ width: innerSize, height: innerSize }}>
                         <div className="w-full h-full rounded-full overflow-hidden shadow-2xl relative border-4 border-white/20">
                             {song.coverUrl ? (
                                 <img src={song.coverUrl} alt="cover" className="w-full h-full object-cover" />
                             ) : (
                                 <div className="w-full h-full" style={genStyle}></div>
                             )}
                             <div className="absolute inset-0 bg-gradient-to-tr from-white/30 to-transparent pointer-events-none rounded-full"></div>
                         </div>
                     </div>
                 </div>
            </div>
         </div>
         {children}
      </div>
  )};

  // 4.4 Rhythm
  const renderRhythmMode = () => {
    const scale = isImmersive ? 1.25 : 1; // Reduced from 1.4
    const size = 500 * scale;
    const coverSize = 280 * scale;
    const barHeight = 240 * scale;
    const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

    return (
    <div className={gridContainerClass}>
      <div className="flex items-center justify-center relative">
         <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
              {isPlaying && (
                  <>
                    <div className="absolute inset-0 bg-pink-500/20 rounded-full blur-[100px] animate-pulse"></div>
                    <div className="absolute inset-10 bg-blue-600/20 rounded-full blur-[60px] animate-[pulse_1.5s_ease-in-out_infinite]"></div>
                  </>
              )}
              {/* NOTE: Replaced static CSS animation bars with Real-time Circle Visualizer for Rhythm Mode */}
              <div className="absolute inset-[-100px] flex items-center justify-center opacity-60">
                   <AudioVisualizer analyser={analyser} isPlaying={isPlaying} mode="circle" width={size + 200} height={size + 200} />
              </div>

              <div className={`absolute inset-[15%] flex items-center justify-center ${isPlaying ? 'animate-[spin_20s_linear_infinite_reverse]' : ''}`} style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}>
                  {rhythmBars.filter((_, i) => i % 2 === 0).map((bar, i) => (
                      <div key={`inner-${i}`} className="absolute top-0 w-[4px] bg-blue-400/50 h-4 rounded-full" style={{ transform: `rotate(${bar.rotation}deg) translateY(-${160 * scale}px)`, animation: isPlaying ? `pulse-opacity ${bar.duration * 0.5}s ease-in-out infinite` : 'none', }}></div>
                  ))}
              </div>
              <div className="relative z-20 rounded-full shadow-[0_0_50px_rgba(0,0,0,0.5)] bg-black flex items-center justify-center border-[8px] border-[#1a1a1a]" style={{ width: coverSize, height: coverSize }}>
                   <div className="absolute inset-[-4px] rounded-full border border-white/20 shadow-[0_0_15px_rgba(236,72,153,0.5)] animate-pulse"></div>
                   <div className={`w-full h-full rounded-full overflow-hidden relative ${isPlaying ? 'animate-[spin_20s_linear_infinite]' : ''}`} style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}>
                        {song.coverUrl ? (
                            <img src={song.coverUrl} alt="cover" className="w-full h-full object-cover" />
                        ) : (
                            <div className="w-full h-full" style={genStyle}></div>
                        )}
                        <div className={`absolute inset-0 bg-gradient-to-tr from-pink-500/30 to-blue-500/0 mix-blend-overlay ${isPlaying ? 'animate-pulse' : ''}`}></div>
                   </div>
                   <div className="absolute w-4 h-4 bg-[#111] rounded-full border border-white/10 shadow-inner z-30"></div>
              </div>
         </div>
      </div>
      <style>{`
        @keyframes rhythm-bar { 0% { transform: scaleY(0.2); opacity: 0.3; } 50% { transform: scaleY(0.6); opacity: 0.7; } 100% { transform: scaleY(1.2); opacity: 1; filter: drop-shadow(0 0 5px #fff); } }
        @keyframes pulse-opacity { 0%, 100% { opacity: 0.2; height: 10px; } 50% { opacity: 1; height: 30px; } }
      `}</style>
      {children}
    </div>
  )};

  // 4.5 Wind Letter Mode
  const renderWindLetterMode = () => {
    const isIntro = letterStage === 'intro';
    const isSealed = letterStage === 'sealed';
    const isOpening = letterStage === 'opening';
    const isExtracted = letterStage === 'extracted';
    const isClosing = letterStage === 'closing';
    
    // Scale Logic
    const scale = isImmersive ? 1.2 : 1; // Reduced from 1.3
    const envW = 360 * scale;
    const envH = 240 * scale; // Half height visible
    const letterW = 320 * scale;
    const letterH = 440 * scale;
    
    // Adjust translations based on scale
    const transYSealed = 220 * scale;
    const transYFall = 800 * scale;

    // Animation Classes
    let envelopeAnim = 'opacity-100 translate-y-0';
    if (isOpening || isExtracted) {
        envelopeAnim = 'animate-[envelope-fall-away_1.5s_ease-in_forwards]';
    } else if (isClosing) {
        envelopeAnim = 'animate-[envelope-return_1.5s_ease-out_forwards]';
    } else if (isIntro) {
        envelopeAnim = 'animate-[envelope-entry_1.2s_ease-out_forwards]';
    }

    // Letter Animation
    let letterStyle: React.CSSProperties = { width: letterW, height: letterH, left: (envW - letterW) / 2 };
    if (isIntro) letterStyle = { ...letterStyle, animation: 'letter-fall-in 1.5s ease-out forwards' };
    else if (isSealed) letterStyle = { ...letterStyle, transform: `translateY(${transYSealed}px)` }; 
    else if (isOpening) letterStyle = { ...letterStyle, animation: 'letter-extract 1.5s ease-in-out forwards' };
    else if (isExtracted) letterStyle = { ...letterStyle, animation: 'letter-float 6s ease-in-out infinite' };
    else if (isClosing) {
        letterStyle = { ...letterStyle, animation: 'letter-align 0.8s ease-out forwards, letter-insert 0.7s ease-in-out 0.8s forwards' };
    }

    // Flap Animation
    let flapWrapperStyle: React.CSSProperties = { bottom: 0, width: '100%', height: envH };
    let flapInnerStyle: React.CSSProperties = { top: 0, left: 0, width: '100%', height: envH * 0.6 }; // Flap is ~60% of body height
    
    if (isIntro) {
        flapWrapperStyle = { 
            ...flapWrapperStyle,
            animation: 'envelope-entry 1.2s ease-out forwards, flap-z-close 0.8s ease-in-out both 1.6s' 
        };
        flapInnerStyle = { ...flapInnerStyle, animation: 'flap-rotate-close 0.8s ease-in-out both 1.6s' };
    } else if (isSealed) {
        flapWrapperStyle = { ...flapWrapperStyle, zIndex: 60 };
        flapInnerStyle = { ...flapInnerStyle, transform: 'rotateX(0deg)' };
    } else if (isOpening || isExtracted) {
        flapWrapperStyle = { 
            ...flapWrapperStyle,
            animation: 'envelope-fall-away 1.5s ease-in forwards, flap-z-open 0.6s ease-out forwards' 
        };
        flapInnerStyle = { ...flapInnerStyle, animation: 'flap-rotate-open 0.6s ease-out forwards' };
    } else if (isClosing) {
        flapWrapperStyle = { 
            ...flapWrapperStyle,
            animation: 'envelope-return 1.5s ease-out forwards, flap-z-close 0.6s ease-in-out both 1.2s'
        };
        flapInnerStyle = { ...flapInnerStyle, animation: 'flap-rotate-close 0.6s ease-in-out both 1.2s' };
    } else {
        flapWrapperStyle = { ...flapWrapperStyle, animation: 'envelope-entry 1.2s ease-out forwards' };
    }

    let buttonClass = 'opacity-0';
    if (isSealed) buttonClass = 'opacity-100';
    else if (isIntro) buttonClass = 'animate-[fade-in_0.5s_ease_forwards_2.0s] opacity-0';
    else if (isClosing) buttonClass = 'animate-[fade-in_0.5s_ease_forwards_1.5s] opacity-0';

    const useClipPath = !isExtracted;

    const envelopeBodyColor = `bg-gradient-to-br ${activeTheme.bodyFrom} ${activeTheme.bodyTo}`;
    const envelopeFlapColor = activeTheme.flap;
    const stickerColor = activeTheme.sticker;
    const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

    return (
    <div className={gridContainerClass}>
        <div className="flex items-center justify-center lg:justify-end relative z-30 h-[600px] perspective-1000 pr-0 lg:pr-10">
             <div className="relative flex justify-center items-center isolate" style={{ width: envW, height: 500, transformOrigin: 'top center' }}>
                  <div className={`absolute bottom-0 w-full ${envelopeAnim}`} style={{ height: envH, zIndex: 5 }}>
                      <div className={`absolute inset-0 ${envelopeBodyColor} rounded-b-3xl shadow-2xl transition-colors duration-1000`}></div>
                      <div className="absolute inset-0 bg-white/10 rounded-b-3xl pointer-events-none"></div>
                  </div>
                  <div className="absolute pointer-events-none" style={flapWrapperStyle}>
                      <div className="absolute origin-top" style={flapInnerStyle}>
                          <div className={`w-full h-full ${envelopeFlapColor} rounded-lg shadow-md relative overflow-hidden transition-colors duration-1000`} style={{ clipPath: 'polygon(0 0, 100% 0, 50% 100%)' }}>
                              <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.4) 1px, transparent 1px)', backgroundSize: '12px 12px' }}></div>
                          </div>
                          <div className={`absolute bottom-[10px] left-1/2 -translate-x-1/2 w-10 h-10 rounded-full shadow-lg flex items-center justify-center transition-colors duration-1000 ${buttonClass} ${stickerColor}`} style={{ border: '2px solid white', boxShadow: '0 4px 10px rgba(0,0,0, 0.1)' }}>
                              {activeTheme.stickerIcon}
                          </div>
                      </div>
                  </div>
                  <div className="absolute bottom-0 w-full pointer-events-none" style={{ height: envH, zIndex: 20, clipPath: useClipPath ? `inset(-800px -${envW}px 0 -${envW}px)` : 'none' }}>
                      <div className="absolute bg-[#fffbf0] rounded-lg shadow-md overflow-hidden border border-[#fefce8] origin-bottom" style={{ bottom: '0', ...letterStyle }}>
                          <div className="absolute inset-0 opacity-20 mix-blend-multiply bg-[url('https://www.transparenttextures.com/patterns/cream-paper.png')] pointer-events-none"></div>
                          <div className={`absolute top-8 left-8 right-8 h-[1px] ${activeTheme.lineColor} transition-colors duration-1000`}></div>
                          <div className={`absolute top-12 left-8 right-8 h-[1px] ${activeTheme.lineColor} transition-colors duration-1000`}></div>
                          <div className={`absolute top-5 right-8 text-xs font-bold ${activeTheme.textMain} tracking-widest flex items-center gap-1 transition-colors duration-1000`}>To: You <Heart size={10} className="fill-current" /></div>
                          <div className="absolute top-24 left-1/2 -translate-x-1/2 p-2 bg-white shadow-sm transform rotate-1 transition-transform group-hover:rotate-0 duration-500 rounded-sm" style={{ width: letterW * 0.8, height: letterW * 0.8 }}>
                              <div className="w-full h-full bg-slate-100 overflow-hidden relative rounded-sm">
                                  {song.coverUrl ? (
                                      <img src={song.coverUrl} alt="stamp" className="w-full h-full object-cover" />
                                  ) : (
                                      <div className="w-full h-full" style={genStyle}></div>
                                  )}
                                  <div className="absolute inset-0 shadow-inner pointer-events-none border border-black/5"></div>
                              </div>
                              <div className="absolute -bottom-6 -right-6 w-20 h-20 border-2 border-blue-50/50 rounded-full flex items-center justify-center transform -rotate-12 pointer-events-none opacity-80 bg-white/80 backdrop-blur-sm shadow-sm">
                                    <div className={`absolute inset-1 border border-dotted ${activeTheme.textMain} rounded-full opacity-50`}></div>
                                    <div className={`text-[9px] font-bold ${activeTheme.textMain} text-center leading-tight`}>WIND<br/>MAIL<br/>♥</div>
                              </div>
                          </div>
                          <div className="absolute bottom-12 left-8 right-8 space-y-3">
                              <div className={`h-[1px] w-full ${activeTheme.lineColor} transition-colors duration-1000`}></div>
                              <div className={`h-[1px] w-2/3 ${activeTheme.lineColor} transition-colors duration-1000`}></div>
                              <div className={`pt-2 flex items-center justify-end gap-2 ${activeTheme.textSub} transition-colors duration-1000`}>
                                  <span className="text-[10px] font-bold italic">Sending warm hugs...</span>
                                  <Cloud size={14} className="fill-current opacity-50" />
                              </div>
                          </div>
                      </div>
                  </div>
                  <div className={`absolute bottom-0 w-full pointer-events-none ${envelopeAnim}`} style={{ height: envH, zIndex: 50 }}>
                      <div className={`absolute inset-0 ${envelopeBodyColor} shadow-[-2px_-2px_15px_rgba(0,0,0,0.1)] rounded-b-3xl transition-colors duration-1000`} style={{ clipPath: 'polygon(0 0, 50% 30%, 100% 0, 100% 100%, 0 100%)' }}>
                          <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.3) 2px, transparent 2px)', backgroundSize: '24px 24px' }}></div>
                      </div>
                      <div className="absolute bottom-8 w-full text-center z-40 flex flex-col items-center gap-1">
                          <div className={`flex items-center gap-2 ${activeTheme.textMain} animate-pulse transition-colors duration-1000`}><Wind size={16} /><Music size={14} /></div>
                          <span className={`font-handwriting text-xl font-bold ${activeTheme.textMain} tracking-widest drop-shadow-md transition-colors duration-1000`} style={{ fontFamily: '"Comic Sans MS", "Chalkboard SE", sans-serif' }}>听风的声音</span>
                      </div>
                      <div className="absolute top-0 left-0 w-full h-[2px] bg-white/30 z-30 opacity-60"></div>
                  </div>
             </div>
        </div>
        <style>{`
           @keyframes letter-fall-in { 0% { transform: translate(20%, -150%) rotate(8deg); opacity: 1; } 100% { transform: translate(0, ${transYSealed}px) rotate(0deg); opacity: 1; } }
           @keyframes letter-extract { 0% { transform: translateY(${transYSealed}px) rotate(0deg); } 100% { transform: translateY(-20px) rotate(-2deg); } }
           @keyframes letter-float { 0% { transform: translateY(-20px) rotate(-2deg); } 50% { transform: translateY(-35px) rotate(1deg); } 100% { transform: translateY(-20px) rotate(-2deg); } }
           @keyframes flap-z-close { 0% { z-index: 10; } 49% { z-index: 10; } 50% { z-index: 60; } 100% { z-index: 60; } }
           @keyframes flap-z-open { 0% { z-index: 60; } 49% { z-index: 60; } 50% { z-index: 10; } 100% { z-index: 10; } }
           @keyframes flap-rotate-close { 0% { transform: rotateX(180deg); } 100% { transform: rotateX(0deg); } }
           @keyframes flap-rotate-open { 0% { transform: rotateX(0deg); } 100% { transform: rotateX(180deg); } }
           @keyframes envelope-fall-away { 0% { transform: translateY(0) rotate(0deg); opacity: 1; } 100% { transform: translateY(${transYFall}px) translateX(-50px) rotate(-10deg); opacity: 0; } }
           @keyframes envelope-return { 0% { transform: translateY(${transYFall}px) translateX(-50px) rotate(-10deg); opacity: 0; } 100% { transform: translateY(0) rotate(0deg); opacity: 1; } }
           @keyframes letter-insert { 0% { transform: translateY(-20px) rotate(-2deg); } 100% { transform: translateY(${transYSealed}px) rotate(0deg); } }
           @keyframes envelope-entry { 0% { opacity: 0; transform: translateY(60px); } 100% { opacity: 1; transform: translateY(0); } }
           @keyframes letter-align { 0% { transform: translateY(-30px) rotate(0deg); } 100% { transform: translateY(-20px) rotate(-2deg); } }
           @keyframes wind-drift { 0% { transform: translateX(100px) translateY(0) rotate(0deg); opacity: 0; } 20% { opacity: 0.8; } 80% { opacity: 0.6; } 100% { transform: translateX(-400px) translateY(40px) rotate(180deg); opacity: 0; } }
           @keyframes fade-in { 0% { opacity: 0; } 100% { opacity: 1; } }
        `}</style>
        {children}
    </div>
    );
  };

  // 4.6 Vinyl Mode
  const renderVinylMode = () => {
      // Scale Params - Reduced for TV safety
      const scale = isImmersive ? 1.3 : 1; 
      const baseDiskSize = 300 * scale;
      const jacketSize = 320 * scale;
      
      const transXBase = isImmersive ? 50 * scale : 40;
      const transXActive = isImmersive ? 120 * scale : 80; // Mobile
      const transXActiveDesktop = isImmersive ? 130 * scale : 140;
      const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

      return (
      <div className={gridContainerClass}>
        <div className="flex items-center justify-center relative">
            <div className="relative flex items-center justify-center group select-none">
                 
                 {/* Circle visualizer removed for clean vinyl presentation */}

                  <div className="absolute rounded-full flex items-center justify-center transition-transform duration-1000 shadow-[0_0_10px_rgba(0,0,0,0.5)]" style={{ width: baseDiskSize, height: baseDiskSize, transitionTimingFunction: 'cubic-bezier(0.18, 0.89, 0.32, 1.28)', transform: `translateX(${(isPlaying && vinylMounted) ? transXActiveDesktop : transXBase}px)` }}>
                     <VinylDisc coverUrl={song.coverUrl} alt="vinyl-label" isPlaying={isPlaying && vinylMounted} isBuffering={isBuffering} fallbackStyle={genStyle} />
                 </div>
                 <div className="relative z-20 drop-shadow-[-10px_0_20px_rgba(0,0,0,0.5)]" style={{ width: jacketSize, height: jacketSize }}>
                     <div className="w-full h-full bg-slate-900 relative rounded-md overflow-hidden" style={{ WebkitMaskImage: 'radial-gradient(circle at 100% 50%, transparent 16px, black 16.5px)', maskImage: 'radial-gradient(circle at 100% 50%, transparent 16px, black 16.5px)' }}>
                        {song.coverUrl ? (
                            <img src={song.coverUrl} alt="cover" className="w-full h-full object-cover" />
                        ) : (
                            <div className="w-full h-full" style={genStyle}></div>
                        )}
                        <div className="absolute inset-0 border border-white/10 pointer-events-none rounded-md"></div>
                        <div className="absolute inset-0 bg-gradient-to-br from-white/10 via-transparent to-black/20 pointer-events-none"></div>
                     </div>
                     <div className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-[2px] w-3 h-6 bg-slate-300/20 rounded-l-full backdrop-blur-sm border-l border-white/10 shadow-sm pointer-events-none"></div>
                     <div className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-[50%] w-2 h-2 bg-black/60 rounded-full border border-white/20 shadow pointer-events-none"></div>
                 </div>
            </div>
        </div>
        {children}
      </div>
  )};

  // 4.6b Color Splatter Vinyl Mode (流彩彩胶)
  const renderColorVinylMode = () => {
      const scale = isImmersive ? 1.3 : 1;
      const baseDiskSize = 316 * scale;
      const jacketSize = 304 * scale;
      const transXBase = isImmersive ? 44 * scale : 36;
      const transXActive = isImmersive ? 128 * scale : 132;
      const sleeveShift = isImmersive ? -48 * scale : -44;
      const revealed = isPlaying && vinylMounted;
      const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

      return (
      <div className={gridContainerClass}>
        <div className="flex items-center justify-center relative">
            <div className="relative flex items-center justify-center group select-none">
                 <div
                     className="relative z-10 rounded-xl overflow-hidden shadow-[0_24px_55px_-12px_rgba(0,0,0,0.65)] border border-white/20 transition-transform duration-1000"
                     style={{
                         width: jacketSize,
                         height: jacketSize,
                         transitionTimingFunction: 'cubic-bezier(0.18, 0.89, 0.32, 1.28)',
                         transform: revealed ? `translateX(${sleeveShift}px) rotate(-2.2deg)` : 'translateX(0px) rotate(0deg)',
                     }}
                 >
                    {song.coverUrl ? (
                        <img src={song.coverUrl} alt="cover" className="w-full h-full object-cover" />
                    ) : (
                        <div className="w-full h-full" style={genStyle} />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-br from-white/15 via-transparent to-black/25 pointer-events-none" />
                 </div>

                 <div
                     className="absolute z-20 rounded-full flex items-center justify-center transition-transform duration-1000"
                     style={{
                         width: baseDiskSize,
                         height: baseDiskSize,
                         transitionTimingFunction: 'cubic-bezier(0.18, 0.89, 0.32, 1.28)',
                         transform: `translateX(${revealed ? transXActive : transXBase}px)`,
                     }}
                 >
                     <ColorSplatterVinylDisc
                         songId={song.id}
                         title={song.title}
                         coverUrl={song.coverUrl}
                         isPlaying={revealed}
                         isBuffering={isBuffering}
                         fallbackStyle={genStyle}
                     />
                 </div>
            </div>
        </div>
        {children}
      </div>
  )};

  // 4.7 Portrait Mode / AI Art (Unified)
  const renderPortraitMode = () => {
      const sizeClass = isImmersive 
        ? "w-[400px] h-[600px] lg:w-[450px] lg:h-[675px]" 
        : "w-[360px] h-[540px]";
      const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

      return (
      <div className={gridContainerClass}>
        <div className="flex items-center justify-center relative">
             <div className={`relative rounded-2xl overflow-hidden shadow-[0_20px_60px_-10px_rgba(0,0,0,0.5)] group select-none transition-all duration-500 hover:scale-[1.01] border border-white/10 ${sizeClass}`}>
                {song.coverUrl ? (
                    <img src={song.coverUrl} alt="portrait" className="w-full h-full object-cover" />
                ) : (
                    <div className="w-full h-full" style={genStyle}></div>
                )}
                <div className="absolute inset-0 bg-gradient-to-b from-transparent via-black/10 to-black/80 opacity-90"></div>
                
                {/* Wave visualizer at bottom */}
                <div className="absolute bottom-0 left-0 right-0 h-40 opacity-40">
                    <AudioVisualizer analyser={analyser} isPlaying={isPlaying} mode="wave" width={600} height={160} />
                </div>

                <div className="absolute bottom-8 left-8 right-8 text-white">
                    <div className="text-sm font-bold opacity-70 mb-1 uppercase tracking-widest">{song.artist}</div>
                    <div className="text-3xl font-bold leading-tight drop-shadow-lg">{song.title}</div>
                    <div className="mt-4 flex gap-2">
                        <div className="h-1 w-12 bg-blue-500 rounded-full"></div>
                        <div className="h-1 w-2 bg-white/30 rounded-full"></div>
                    </div>
                </div>
             </div>
        </div>
        {children}
      </div>
  )};

  const renderContent = () => {
    if (bgMode === BackgroundMode.STARRY) return renderStarryMode();
    if (bgMode === BackgroundMode.LIGHT_DISC) return renderLightDiscMode();
    if (bgMode === BackgroundMode.RHYTHM) return renderRhythmMode();
    if (bgMode === BackgroundMode.LYRICS) return renderWindLetterMode();
    if (bgMode === BackgroundMode.COLOR_VINYL) return renderColorVinylMode();
    // Use Portrait renderer for Portrait and AI Art modes
    if (bgMode === BackgroundMode.PORTRAIT || bgMode === BackgroundMode.AI_ART) return renderPortraitMode();
    
    const isVinylStyle = [BackgroundMode.VINYL].includes(bgMode);
    return isVinylStyle ? renderVinylMode() : renderSquareMode();
  };

  return (
      <>
          {/* Conditional Background Render */}
          {!noBackground && <DynamicBackground song={song} bgMode={bgMode} isPlaying={isPlaying} />}
          {renderContent()}
      </>
  );
};
