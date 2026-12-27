
import React, { memo, useRef, useState, useEffect, useMemo } from 'react';
import { Song, View, Playlist, Album } from '../../types';
// LazyImage is no longer used for critical sections to ensure immediate loading
// import { LazyImage } from '../common/LazyImage'; 
import { 
    Play, 
    Pause,
    Sparkles, 
    Clock, 
    ChevronRight, 
    Music, 
    Search,
    ListMusic,
    Disc,
    Heart,
    Zap,
    Bell
} from 'lucide-react';
import { motion, useScroll, useTransform, MotionValue } from 'framer-motion';
import { generateCoverStyle } from '../../utils/generativeArt';

// Workaround for framer-motion type mismatch
const MotionDiv = motion.div as any;

// Constants for 3D Scroll Layout
const CARD_WIDTH = 256; // w-64
const GAP = 32; // Increased gap to prevent overlap masking

interface MobileHomeProps {
    historySongs: Song[];
    historyLoading: boolean; 
    freshSongs: Song[];
    freshLoading: boolean; 
    onPlay: (song: Song, context: Song[]) => void;
    greeting: string;
    onSearchClick: () => void;
    playlists: Playlist[];
    albums: Album[];
    onNavigate: (view: View) => void;
    onNavigateToAlbums?: () => void;
    currentSong: Song | null;
    isPlaying: boolean;
}

interface CylinderCardProps {
    song: Song;
    index: number;
    scrollX: MotionValue<number>;
    onPlay: (s: Song) => void;
    total: number;
    isActive: boolean;
    isPlaying: boolean;
    cardOffset: number;
    domRef: (el: HTMLDivElement | null) => void;
}

// 3D Card Component for "New Releases"
const CylinderCard: React.FC<CylinderCardProps> = ({ song, index, scrollX, onPlay, total, isActive, isPlaying, cardOffset, domRef }) => {
    
    const distance = CARD_WIDTH + GAP; 

    // Rotation: Subtle tilt
    const rotateY = useTransform(scrollX, 
        [cardOffset - distance, cardOffset, cardOffset + distance], 
        [15, 0, -15] 
    );
    
    // Scale: Larger side cards (0.9) for better clickability
    const scale = useTransform(scrollX, 
        [cardOffset - distance, cardOffset, cardOffset + distance], 
        [0.9, 1, 0.9]
    );
    
    // Opacity: Keep neighbors visible
    const opacity = useTransform(scrollX, 
        [cardOffset - distance, cardOffset, cardOffset + distance], 
        [0.6, 1, 0.6] 
    );
    
    // X Translation: REMOVED to prevent "sucking in" effect. 
    // This keeps the right card further out, solving "space is too small".
    const x = useTransform(scrollX,
        [cardOffset - distance, cardOffset, cardOffset + distance],
        [0, 0, 0] 
    );
    
    // Z-Index: Sharp peak to ensure center card is ALWAYS on top of DOM-ordered right neighbor
    const zIndex = useTransform(scrollX, 
        [cardOffset - distance * 0.5, cardOffset, cardOffset + distance * 0.5], 
        [0, 100, 0]
    );

    const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

    return (
        <MotionDiv 
            ref={domRef}
            key={song.id} 
            onClick={() => onPlay(song)}
            className="relative w-64 h-80 shrink-0 rounded-[32px] overflow-hidden shadow-2xl bg-white cursor-pointer snap-center"
            style={{ 
                rotateY, 
                scale, 
                opacity,
                x,
                zIndex,
                transformStyle: 'preserve-3d',
                perspective: 1000,
                backfaceVisibility: 'hidden',
                // Add margin via style to ensure it interacts correctly with scroll layout width
                marginRight: 0 
            }}
        >
            {song.coverUrl ? (
                // Performance: decoding="async" prevents main thread blocking during image decode
                <img 
                    key={song.id} 
                    src={song.coverUrl} 
                    alt={song.title}
                    loading="eager" 
                    decoding="async"
                    className="w-full h-full object-cover transition-transform duration-700 hover:scale-110 bg-slate-200" 
                />
            ) : (
                <div className="w-full h-full flex items-center justify-center relative transition-transform duration-700 hover:scale-110" style={genStyle}>
                    <div className="absolute inset-0 bg-black/10"></div>
                    <Music size={80} className="text-white/40 relative z-10" />
                </div>
            )}
            
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent pointer-events-none"></div>
            <div 
                className="absolute bottom-0 left-0 right-0 p-6 pointer-events-none text-left"
                style={{ transform: 'translateZ(20px)' }}
            >
                <div className="text-xs font-bold text-white/80 mb-1 truncate uppercase tracking-wider">{song.artist}</div>
                <div className="text-2xl font-black text-white leading-tight line-clamp-2 drop-shadow-md mb-3">{song.title}</div>
                <div className={`w-10 h-10 rounded-full flex items-center justify-center shadow-lg active:scale-90 transition-transform ${isActive && isPlaying ? 'bg-white text-blue-600' : 'bg-white text-slate-900'}`}>
                    {isActive && isPlaying ? (
                        <Pause size={18} fill="currentColor" />
                    ) : (
                        <Play size={18} fill="currentColor" className="ml-0.5" />
                    )}
                </div>
            </div>
        </MotionDiv>
    );
};

// "Jelly" Card for asymmetric grid
const JellyCard = ({ 
    title, 
    sub, 
    icon: Icon, 
    bgGradient, 
    shadowColor, 
    onClick, 
    bgIcon: BgIcon, 
    className = "",
    size = "normal" 
}: any) => {
    const isSmall = size === 'small';

    return (
        <div 
            onClick={onClick}
            className={`
                relative overflow-hidden rounded-[36px] cursor-pointer 
                transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] 
                active:scale-95 hover:scale-[1.02]
                ${bgGradient}
                ${className}
                border border-white/20
            `}
            style={{
                boxShadow: `0 14px 30px -8px ${shadowColor}66, inset 0 2px 4px rgba(255,255,255,0.3)` 
            }}
        >
            <div className="absolute top-0 left-0 right-0 h-2/3 bg-gradient-to-b from-white/30 to-transparent pointer-events-none"></div>
            <div className={`absolute pointer-events-none opacity-30 text-white mix-blend-overlay transform rotate-12 ${isSmall ? '-right-4 -bottom-4 scale-90' : '-right-8 -bottom-8 scale-125'}`}>
                <BgIcon size={isSmall ? 100 : 160} />
            </div>
            {/* Optimized Padding for Narrow Screens */}
            <div className={`relative z-10 flex flex-col h-full justify-between ${isSmall ? 'p-3.5' : 'p-5'}`}>
                <div className={`${isSmall ? 'w-9 h-9' : 'w-11 h-11'} rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white border border-white/40 shadow-[inset_0_2px_4px_rgba(255,255,255,0.3)]`}>
                    <Icon size={isSmall ? 16 : 20} fill="currentColor" className="opacity-95 drop-shadow-sm" />
                </div>
                <div className="min-w-0">
                    <h3 className={`font-black text-white leading-none tracking-tight drop-shadow-md truncate ${isSmall ? 'text-base' : 'text-2xl md:text-3xl'}`}>
                        {title}
                    </h3>
                    {sub && (
                        <p className={`font-bold text-white/90 mt-1.5 truncate opacity-90 mix-blend-screen flex items-center gap-1 ${isSmall ? 'text-[10px]' : 'text-xs'}`}>
                            {sub}
                        </p>
                    )}
                </div>
            </div>
        </div>
    );
};

// Optimized History Card with Memoization and Stacking Context fix
const HistoryCard = React.memo(({ song, onClick, isActive, isPlaying, priority }: { song: Song, onClick: () => void, isActive: boolean, isPlaying: boolean, priority: boolean }) => {
    const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : undefined, [song.id, song.title]);

    return (
        <div 
            onClick={onClick} 
            className={`flex items-center gap-3 bg-white p-2 pr-4 rounded-2xl shadow-sm border shrink-0 snap-start active:scale-95 transition-transform min-w-[200px] ${isActive ? 'border-blue-200 bg-blue-50/30' : 'border-slate-100'}`}
            style={{ transform: 'translateZ(0)' }} // Fix: Force GPU layer to prevent z-fighting/clipping with 3D elements below
        >
            <div className="w-12 h-12 rounded-xl overflow-hidden relative bg-slate-200 shrink-0 border border-slate-100">
                {song.coverUrl ? (
                    // Hybrid Loading: Eager for first few items, Lazy for the rest
                    <img 
                        src={song.coverUrl} 
                        alt={song.title}
                        loading={priority ? "eager" : "lazy"}
                        decoding="async"
                        className="w-full h-full object-cover bg-slate-200" 
                    />
                ) : (
                    <div className="w-full h-full flex items-center justify-center" style={genStyle}>
                        <Music size={16} className="text-white/60" />
                    </div>
                )}
                <div className={`absolute inset-0 bg-black/10 flex items-center justify-center transition-opacity duration-200 ${isActive ? 'opacity-100' : 'opacity-0'}`}>
                    <div className="w-6 h-6 bg-white/90 rounded-full flex items-center justify-center shadow-sm">
                        {isActive && isPlaying ? (
                            <Pause size={10} fill="currentColor" className="text-blue-600" />
                        ) : (
                            <Play size={10} fill="currentColor" className="text-slate-900 ml-0.5" />
                        )}
                    </div>
                </div>
            </div>
            <div className="min-w-0 text-left">
                <div className={`text-xs font-bold truncate max-w-[120px] ${isActive ? 'text-blue-600' : 'text-slate-800'}`}>{song.title}</div>
                <div className="text-[10px] font-medium text-slate-400 truncate max-w-[120px]">{song.artist}</div>
            </div>
        </div>
    );
}, (prev, next) => {
    // Only re-render if active state or playing state changes, or if it's a completely different song
    return prev.isActive === next.isActive && prev.isPlaying === next.isPlaying && prev.song.id === next.song.id && prev.priority === next.priority;
});

export const MobileHome: React.FC<MobileHomeProps> = memo(({
    historySongs,
    historyLoading,
    freshSongs,
    freshLoading,
    onPlay,
    greeting,
    onSearchClick,
    playlists,
    albums,
    onNavigate,
    onNavigateToAlbums,
    currentSong,
    isPlaying
}) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const historyRef = useRef<HTMLDivElement>(null);
    const itemsRef = useRef<Map<number, HTMLDivElement>>(new Map());
    const { scrollX } = useScroll({ container: scrollRef });
    const [sidePadding, setSidePadding] = useState(32);

    // Performance: Limit the number of 3D cards rendered on mobile to prevent GPU bottleneck
    // Even if API returns 50, we only show top 15 in the 3D view for smoothness.
    const displayFreshSongs = useMemo(() => {
        return freshSongs.slice(0, 15);
    }, [freshSongs]);

    // Smart Sort: Move current song to front of history for display
    const displayHistory = useMemo(() => {
        if (!currentSong || historySongs.length === 0) return historySongs;
        
        // Check if current song is in history
        const idx = historySongs.findIndex(s => s.id === currentSong.id);
        
        // If not found or already at start, return original
        if (idx <= 0) return historySongs;

        // Otherwise, move to front
        const list = [...historySongs];
        const [item] = list.splice(idx, 1);
        list.unshift(item);
        return list;
    }, [historySongs, currentSong]);

    // Auto Scroll to start when current song changes (and is at front)
    useEffect(() => {
        if (currentSong && displayHistory.length > 0 && displayHistory[0].id === currentSong.id) {
            historyRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
        }
    }, [currentSong?.id, displayHistory]);

    // Dynamic Padding to center first/last items
    useEffect(() => {
        const updatePadding = () => {
            const screenW = window.innerWidth;
            const padding = (screenW - CARD_WIDTH) / 2;
            setSidePadding(Math.max(20, padding)); 
        };
        
        updatePadding();
        window.addEventListener('resize', updatePadding);
        return () => window.removeEventListener('resize', updatePadding);
    }, []);

    const scrollToCard = (index: number) => {
        const node = itemsRef.current.get(index);
        if (node) {
            node.scrollIntoView({
                behavior: 'smooth',
                inline: 'center', 
                block: 'nearest'
            });
        }
    };

    return (
        <div className="pb-36 pt-6 px-5 space-y-10 animate-in fade-in duration-500 bg-[#f8fafc] w-full overflow-x-hidden">
            
            {/* 1. Header */}
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-blue-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-blue-200 rotate-3">
                        <Music size={20} className="fill-white/20" />
                    </div>
                    <div>
                        <span className="text-xl font-black text-slate-800 tracking-tight block leading-none">MuseCenter</span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mt-0.5">{greeting}</span>
                    </div>
                </div>
                
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        aria-label="搜索"
                        onClick={onSearchClick} 
                        className="w-11 h-11 bg-white rounded-full flex items-center justify-center text-slate-400 shadow-sm border border-slate-100 active:scale-90 transition-transform active:bg-slate-50"
                    >
                        <Search size={20} />
                    </button>
                    <div className="w-11 h-11 rounded-full bg-slate-200 overflow-hidden border-2 border-white shadow-sm shrink-0">
                        <img src="https://picsum.photos/id/64/100/100" className="w-full h-full object-cover" loading="lazy" />
                    </div>
                </div>
            </div>

            {/* 2. Asymmetric "Jelly" Grid - Optimized for Narrow Screens */}
            {/* Reduced gap from gap-4 to gap-3, and gap-2 for bottom row */}
            <div className="flex gap-3 h-[220px]">
                <div className="w-1/2 h-full min-w-0">
                    <JellyCard 
                        title="收藏" 
                        sub="我喜欢的音乐" 
                        icon={Heart} 
                        bgIcon={Heart}
                        bgGradient="bg-gradient-to-br from-[#FF9A9E] to-[#FECFEF]" 
                        shadowColor="#FF9A9E" 
                        className="h-full"
                        onClick={() => onNavigate(View.FAVORITES)}
                    />
                </div>

                <div className="w-1/2 h-full flex flex-col gap-3 min-w-0">
                    <div className="flex-1 min-w-0">
                        <JellyCard 
                            title="歌单" 
                            sub={`${playlists.length} 个`} 
                            icon={ListMusic} 
                            bgIcon={ListMusic}
                            bgGradient="bg-gradient-to-br from-[#a18cd1] to-[#fbc2eb]" 
                            shadowColor="#a18cd1" 
                            className="h-full"
                            onClick={() => onNavigate(View.PLAYLISTS)}
                        />
                    </div>
                    
                    <div className="flex-1 flex gap-2 min-w-0">
                        <div className="flex-1 min-w-0">
                            <JellyCard 
                                title="专辑" 
                                icon={Disc} 
                                bgIcon={Disc}
                                bgGradient="bg-gradient-to-br from-[#8fd3f4] to-[#84fab0]" 
                                shadowColor="#8fd3f4" 
                                className="h-full"
                                size="small"
                                onClick={() => onNavigateToAlbums ? onNavigateToAlbums() : onNavigate(View.PLAYLISTS)}
                            />
                        </div>
                        <div className="flex-1 min-w-0">
                            <JellyCard 
                                title="最新长片段" 
                                icon={Zap} 
                                bgIcon={Zap}
                                bgGradient="bg-gradient-to-br from-[#f6d365] to-[#fda085]" 
                                shadowColor="#fda085" 
                                className="h-full"
                                size="small"
                                onClick={() => onNavigate(View.FRESH_ARRIVALS)}
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* 3. Continue Listening */}
            <div>
                <div className="flex items-center justify-between mb-4 px-1">
                    <h2 className="text-base font-black text-slate-800 flex items-center gap-2">
                        <Clock size={18} className="text-blue-500" /> 继续听
                    </h2>
                </div>
                
                <div ref={historyRef} className="flex gap-3 overflow-x-auto pb-4 snap-x hide-scrollbar -mx-5 px-8 scroll-pl-8">
                    {historyLoading && historySongs.length === 0 ? (
                        [1, 2, 3].map(i => (
                            <div key={i} className="w-60 h-16 rounded-2xl bg-slate-100 animate-pulse shrink-0"></div>
                        ))
                    ) : displayHistory.length > 0 ? (
                        displayHistory.slice(0, 10).map((song, idx) => (
                            <HistoryCard 
                                key={song.id} 
                                song={song} 
                                isActive={currentSong?.id === song.id}
                                isPlaying={isPlaying}
                                priority={idx < 4} // Eager load only first 4
                                onClick={() => onPlay(song, displayHistory)} 
                            />
                        ))
                    ) : (
                        <div className="w-full py-4 text-center text-slate-400 text-xs font-medium bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                            暂无播放历史记录。
                        </div>
                    )}
                </div>
            </div>

            {/* 4. Fresh Arrivals (3D Scroll) */}
            <div className="-mx-5"> 
                <div className="flex items-center justify-between mb-5 px-6">
                    <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
                        <Sparkles size={20} className="text-amber-400 fill-amber-400" /> 最新长片段
                    </h2>
                    <button onClick={() => onNavigate(View.FRESH_ARRIVALS)} className="text-xs font-bold text-slate-400 bg-white px-3 py-1.5 rounded-full shadow-sm border border-slate-100 flex items-center gap-1 active:text-blue-500">
                        全部 <ChevronRight size={12} />
                    </button>
                </div>
                
                {/* 3D Scroll Container */}
                <div 
                    ref={scrollRef}
                    className="flex gap-8 overflow-x-auto pb-8 pt-2 snap-x snap-mandatory hide-scrollbar min-h-[340px]"
                    style={{ 
                        paddingLeft: sidePadding,
                        paddingRight: sidePadding,
                        perspective: '1000px',
                        isolation: 'isolate' // Fix: Isolate 3D context to separate from history cards above
                    }}
                >
                    {freshLoading && freshSongs.length === 0 ? (
                        [1, 2, 3].map(i => (
                            <div key={i} className="relative w-64 h-80 shrink-0 snap-center rounded-[32px] bg-slate-200 animate-pulse shadow-sm" />
                        ))
                    ) : displayFreshSongs.length > 0 ? (
                        displayFreshSongs.map((song, i) => (
                            <CylinderCard 
                                key={song.id}
                                domRef={(el) => {
                                    if (el) itemsRef.current.set(i, el);
                                    else itemsRef.current.delete(i);
                                }}
                                song={song} 
                                index={i} 
                                scrollX={scrollX} 
                                cardOffset={i * (CARD_WIDTH + GAP)} 
                                onPlay={(s) => {
                                    onPlay(s, freshSongs);
                                    scrollToCard(i);
                                }}
                                total={displayFreshSongs.length}
                                isActive={currentSong?.id === song.id}
                                isPlaying={isPlaying}
                            />
                        ))
                    ) : (
                        <div className="w-full h-64 flex items-center justify-center text-slate-400">
                            未找到内容。
                        </div>
                    )}
                </div>
            </div>

        </div>
    );
});
