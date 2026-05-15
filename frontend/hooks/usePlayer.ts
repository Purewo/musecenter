
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Song, PlayMode } from '../types';
import { resolveAudioUrl, cleanupAudio } from '../utils/audioPlayer';
import { apiClient } from '../utils/apiClient';

type ActivePlayer = 'A' | 'B';

export const usePlayer = () => {
  const [currentSong, setCurrentSong] = useState<Song | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playQueue, setPlayQueue] = useState<Song[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [playMode, setPlayMode] = useState<PlayMode>(PlayMode.SEQUENCE);
  const [isBuffering, setIsBuffering] = useState(false);

  const audioRefA = useRef<HTMLAudioElement>(null);
  const audioRefB = useRef<HTMLAudioElement>(null);
  const [activePlayerId, setActivePlayerId] = useState<ActivePlayer>('A');
  
  const playQueueRef = useRef<Song[]>([]);
  const currentSongRef = useRef<Song | null>(null);
  const playModeRef = useRef<PlayMode>(PlayMode.SEQUENCE);
  const nextSongUrlRef = useRef<string | null>(null);
  
  // Track how many songs have been inserted via "Play Next" for the current song context
  // This ensures FIFO behavior (appending to the "Play Next" queue) rather than LIFO.
  const playNextCountRef = useRef(0);
  
  const scrobbleStateRef = useRef<{ id: string | null; recorded: boolean }>({ id: null, recorded: false });

  // --- Audio Context & Analyser for Visualization ---
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  
  // Initialize AudioContext (Must be done after interaction usually, but we try lazy init)
  const initAudioContext = useCallback(() => {
      if (!audioContextRef.current) {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioCtx) {
              audioContextRef.current = new AudioCtx();
              const analyser = audioContextRef.current.createAnalyser();
              analyser.fftSize = 2048; // High resolution
              analyser.smoothingTimeConstant = 0.8;
              analyserRef.current = analyser;
              analyser.connect(audioContextRef.current.destination);
          }
      }
      
      // CRITICAL FIX: We DO NOT connect the <audio> element to the AudioContext.
      // Why? Because we removed crossOrigin="anonymous" to allow playback from non-CORS servers.
      // Browsers enforce a security policy: if an opaque (non-CORS) media element is connected 
      // to the Web Audio API, the output is MUTED to prevent data leakage.
      // By skipping createMediaElementSource, audio plays natively through the browser's audio engine (Sound works).
      // The trade-off is that the Visualizer will receive no data (Flat line), but at least users can hear music.
      
      // Resume context if suspended (keeps context alive even if empty)
      if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
          audioContextRef.current.resume();
      }
  }, []);

  useEffect(() => { playQueueRef.current = playQueue; }, [playQueue]);
  useEffect(() => { currentSongRef.current = currentSong; }, [currentSong]);
  useEffect(() => { playModeRef.current = playMode; }, [playMode]);

  // Reset Play Next count when song changes
  useEffect(() => {
      playNextCountRef.current = 0;
  }, [currentSong?.id]);

  const getActiveAudio = () => activePlayerId === 'A' ? audioRefA.current : audioRefB.current;

  // --- Core Playback ---

  const handlePlaySong = useCallback(async (
      song: Song, 
      contextSongs?: Song[], 
      onMetadataUpdate?: (updatedSong: Song) => void
  ) => {
    // Ensure AudioContext is ready on user interaction (Play)
    initAudioContext();

    const activeSong = { ...song };

    if (contextSongs && contextSongs.length > 0) {
        setPlayQueue(contextSongs);
    } else {
        setPlayQueue(prev => prev.map(s => s.id === activeSong.id ? activeSong : s));
    }

    if (currentSongRef.current && currentSongRef.current.id === activeSong.id) {
        setIsPlaying(prev => !prev);
        return;
    }

    scrobbleStateRef.current = { id: activeSong.id, recorded: false };

    const activeAudio = activePlayerId === 'A' ? audioRefA.current : audioRefB.current;
    const inactiveAudio = activePlayerId === 'A' ? audioRefB.current : audioRefA.current;
    
    setCurrentSong(activeSong);
    setIsPlaying(true);
    setIsBuffering(true);
    setCurrentTime(0);
    setDuration(0);
    nextSongUrlRef.current = null;

    if (inactiveAudio) cleanupAudio(inactiveAudio);

    if (activeAudio) {
        // v2.0: Resolve URL using ID if possible
        const url = resolveAudioUrl(activeSong.url || activeSong.proxyUrl, activeSong.song_id);
        
        console.log(`[Player] Playing: ${activeSong.title} (ID: ${activeSong.song_id}) -> ${url}`);
        
        if (activeAudio.src !== url) {
            activeAudio.src = url;
        }
        activeAudio.volume = volume;
        activeAudio.muted = false;
        
        try {
            const playPromise = activeAudio.play();
            if (playPromise !== undefined) {
                playPromise.catch(e => {
                    if (e.name !== 'AbortError') console.error("[Player] Play failed", e);
                });
            }
        } catch (e) {
             console.error("[Player] Sync play error", e);
        }
    }
  }, [activePlayerId, volume, initAudioContext]);

  // Play/Pause Effect
  useEffect(() => {
    const audio = getActiveAudio();
    if (!audio) return;
    
    if (isPlaying && audio.src && audio.src !== window.location.href) {
        // Ensure context is running
        if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
            audioContextRef.current.resume();
        }
        if (audio.paused) {
             audio.play().catch(() => {});
        }
    } else {
        if (!audio.paused) audio.pause();
    }
  }, [isPlaying, activePlayerId]); 

  // Volume Effect
  useEffect(() => {
      if (audioRefA.current) audioRefA.current.volume = volume;
      if (audioRefB.current) audioRefB.current.volume = volume;
  }, [volume]);

  // --- Queue Logic ---

  const getNextSong = useCallback((currentId: string, isAutoEnded: boolean = false): Song | null => {
      const queue = playQueueRef.current;
      if (queue.length === 0) return currentSongRef.current || null;
      const currentIndex = queue.findIndex(s => s.id === currentId);
      if (currentIndex === -1 && queue.length > 0) return queue[0];

      const mode = playModeRef.current;
      if (!isAutoEnded) {
          return queue[(currentIndex + 1) % queue.length];
      }
      if (mode === PlayMode.SINGLE_LOOP) return queue[currentIndex];
      if (mode === PlayMode.SHUFFLE) {
          if (queue.length === 1) return queue[0];
          let nextIndex = Math.floor(Math.random() * queue.length);
          return queue[nextIndex === currentIndex ? (nextIndex + 1) % queue.length : nextIndex];
      }
      return queue[(currentIndex + 1) % queue.length];
  }, []);

  const getPrevSong = useCallback((): Song | null => {
      const queue = playQueueRef.current;
      if (queue.length === 0) return null;
      const currentIndex = queue.findIndex(s => s.id === currentSongRef.current?.id);
      if (currentIndex === -1) return queue[0];
      const prevIndex = (currentIndex - 1 + queue.length) % queue.length;
      return queue[prevIndex];
  }, []);

  const handleNext = useCallback(() => {
      if (!currentSongRef.current) return;
      const next = getNextSong(currentSongRef.current.id, false); 
      if (next) handlePlaySong(next);
  }, [getNextSong, handlePlaySong]);

  const handlePrev = useCallback(() => {
      if (!currentSongRef.current) return;
      const prev = getPrevSong();
      if (prev) handlePlaySong(prev);
  }, [getPrevSong, handlePlaySong]);

  const handlePlayNext = useCallback((song: Song) => {
    const queue = playQueueRef.current;
    const currentId = currentSongRef.current?.id;
    
    if (!currentId) {
        setPlayQueue(prev => [...prev, song]);
        return;
    }

    const newQueue = [...queue];
    let currentIdx = newQueue.findIndex(s => s.id === currentId);
    
    if (currentIdx === -1) {
        newQueue.push(song);
        setPlayQueue(newQueue);
        return;
    }

    const existingIdx = newQueue.findIndex(s => s.id === song.id);
    let adjustment = 0;

    // Remove if already exists
    if (existingIdx > -1) {
        newQueue.splice(existingIdx, 1);
        if (existingIdx < currentIdx) {
            currentIdx--;
        }
        if (existingIdx > currentIdx && existingIdx <= currentIdx + playNextCountRef.current) {
            adjustment = -1;
        }
    }

    const insertPos = currentIdx + 1 + playNextCountRef.current + adjustment;
    newQueue.splice(insertPos, 0, song);
    
    playNextCountRef.current = playNextCountRef.current + 1 + adjustment;
    
    setPlayQueue(newQueue);
  }, []);

  // NEW: Handle batch insertion for Play Next (e.g. whole playlist)
  const handlePlayNextBatch = useCallback((songs: Song[]) => {
    const queue = playQueueRef.current;
    const currentId = currentSongRef.current?.id;
    
    if (!currentId || queue.length === 0) {
        setPlayQueue(prev => [...prev, ...songs]);
        return;
    }

    const newQueue = [...queue];
    const currentIdx = newQueue.findIndex(s => s.id === currentId);
    
    if (currentIdx === -1) {
        newQueue.push(...songs);
        setPlayQueue(newQueue);
        return;
    }

    // Insert after current song + any previously added "Play Next" songs
    const insertPos = currentIdx + 1 + playNextCountRef.current;
    newQueue.splice(insertPos, 0, ...songs);
    
    // Update the counter so subsequent "Play Next" actions append after this batch
    playNextCountRef.current += songs.length;
    
    setPlayQueue(newQueue);
  }, []);

  const handleAddToQueue = useCallback((songs: Song[]) => {
      if (songs.length === 0) return;
      setPlayQueue(prev => [...prev, ...songs]);
  }, []);

  // --- Preloading & History ---

  const checkPreload = useCallback((time: number, totalDuration: number) => {
      if (totalDuration > 0 && totalDuration - time <= 10) {
          if (!currentSongRef.current) return;
          const nextSong = getNextSong(currentSongRef.current.id, true);
          if (!nextSong) return;

          const nextUrl = resolveAudioUrl(nextSong.url || nextSong.proxyUrl, nextSong.song_id);
          if (nextSongUrlRef.current === nextUrl) return;

          // Optimization: Prefetch Lyrics for the next song when we decide to preload it
          if (nextSong.song_id || nextSong.id) {
              const trackId = nextSong.song_id || nextSong.id;
              apiClient.prefetchLyrics(trackId);
          }

          const inactiveAudio = activePlayerId === 'A' ? audioRefB.current : audioRefA.current;
          if (inactiveAudio) {
              nextSongUrlRef.current = nextUrl;
              inactiveAudio.src = nextUrl;
              inactiveAudio.muted = true;
              inactiveAudio.load(); 
          }
      }
  }, [activePlayerId, getNextSong]);

  const recordHistory = useCallback(async (song: Song, durationPlayed: number) => {
      if (!song.song_id) {
          console.debug("[Player] Skipping scrobble: No song_id (Legacy mode?)");
          return;
      }
      try {
          // v2.0: Send ID only
          await apiClient.recordPlayback(song.song_id, Math.floor(durationPlayed));
      } catch (e) {
          console.warn("[Player] Scrobble failed", e);
      }
  }, []);

  const checkScrobble = useCallback((time: number, song: Song) => {
      if (scrobbleStateRef.current.id === song.id && !scrobbleStateRef.current.recorded) {
          if (time > 10) {
              scrobbleStateRef.current.recorded = true;
              recordHistory(song, time);
          }
      }
  }, [recordHistory]);

  const handleAudioEnded = useCallback(() => {
      if (!currentSongRef.current) return;
      const nextSong = getNextSong(currentSongRef.current.id, true);
      
      if (!nextSong) {
           setIsPlaying(false);
           return;
      }

      const nextUrl = resolveAudioUrl(nextSong.url || nextSong.proxyUrl, nextSong.song_id);
      
      if (nextSongUrlRef.current === nextUrl) {
           // Seamless switch
           const newActiveId = activePlayerId === 'A' ? 'B' : 'A';
           const newActiveAudio = newActiveId === 'A' ? audioRefA.current : audioRefB.current;
           const oldActiveAudio = newActiveId === 'A' ? audioRefB.current : audioRefA.current;

           setActivePlayerId(newActiveId);
           setCurrentSong(nextSong);
           scrobbleStateRef.current = { id: nextSong.id, recorded: false };
           setIsPlaying(true);
           nextSongUrlRef.current = null; 

           if (newActiveAudio) {
               newActiveAudio.muted = false;
               newActiveAudio.volume = volume;
               newActiveAudio.play().catch(console.error);
           }
           if (oldActiveAudio) cleanupAudio(oldActiveAudio);
      } else {
          handlePlaySong(nextSong);
      }
  }, [activePlayerId, volume, getNextSong, handlePlaySong]);

  // --- Events ---
  const createEventHandler = useCallback((playerId: ActivePlayer) => {
      const isSelfActive = () => playerId === activePlayerId;
      return {
        onTimeUpdate: (e: React.SyntheticEvent<HTMLAudioElement>) => {
            if (!isSelfActive()) return;
            const t = e.currentTarget.currentTime;
            const d = e.currentTarget.duration;
            setCurrentTime(t);
            if (isFinite(d) && d !== duration) setDuration(d);
            checkPreload(t, d);
            if (currentSongRef.current) checkScrobble(t, currentSongRef.current);
        },
        onDurationChange: (e: React.SyntheticEvent<HTMLAudioElement>) => {
            if (!isSelfActive()) return;
            const d = e.currentTarget.duration;
            if (isFinite(d)) setDuration(d);
        },
        onCanPlay: () => { if (isSelfActive()) setIsBuffering(false); },
        onWaiting: () => { if (isSelfActive()) setIsBuffering(true); },
        onPlaying: () => { if (isSelfActive()) setIsBuffering(false); },
        onPause: () => { if (isSelfActive()) setIsBuffering(false); }, // Clears buffering state on pause
        onEnded: () => { if (isSelfActive()) handleAudioEnded(); },
        onError: (e: React.SyntheticEvent<HTMLAudioElement>) => {
            if (isSelfActive() && e.currentTarget.src !== window.location.href) {
                console.error(`[Player] Error on ${playerId}`);
                setIsBuffering(false);
                setIsPlaying(false);
            }
        }
      };
  }, [activePlayerId, duration, checkPreload, handleAudioEnded, checkScrobble]);

  const audioEventsA = useMemo(() => createEventHandler('A'), [createEventHandler]);
  const audioEventsB = useMemo(() => createEventHandler('B'), [createEventHandler]);

  const togglePlayMode = useCallback(() => {
      let nextMode = PlayMode.SEQUENCE;
      // Calculate next mode
      if (playModeRef.current === PlayMode.SEQUENCE) nextMode = PlayMode.SHUFFLE;
      else if (playModeRef.current === PlayMode.SHUFFLE) nextMode = PlayMode.SINGLE_LOOP;
      else nextMode = PlayMode.SEQUENCE;
      
      setPlayMode(nextMode);
      return nextMode;
  }, []);
  
  const handleSeek = useCallback((t: number) => { 
      const audio = getActiveAudio();
      if(audio && isFinite(audio.duration)) { 
          audio.currentTime = Math.max(0, Math.min(t, audio.duration));
          setCurrentTime(audio.currentTime); 
      } 
  }, [activePlayerId]);

  const handleVolumeChange = useCallback((v: number) => setVolume(v), []);
  const handleRemoveFromQueue = useCallback((e: any, id: string) => { 
      e.stopPropagation(); 
      setPlayQueue(q => q.filter(s => s.id !== id)); 
  }, []);
  
  // Revised clear queue logic: Keep current song if playing
  const handleClearQueue = useCallback(() => { 
      if (currentSongRef.current) {
          setPlayQueue([currentSongRef.current]);
      } else {
          setPlayQueue([]); 
          setIsPlaying(false); 
          const audio = getActiveAudio();
          if(audio) cleanupAudio(audio);
          setCurrentSong(null); 
      }
  }, [activePlayerId]);

  return {
      currentSong, setCurrentSong, isPlaying, setIsPlaying, playQueue, setPlayQueue, currentTime, duration, volume, playMode, isBuffering,
      audioRefA, audioRefB, audioEventsA, audioEventsB,
      analyser: analyserRef.current, // Expose AnalyserNode
      handlePlaySong, handlePlayNext, handlePlayNextBatch, handleAddToQueue, handleNext, handlePrev, togglePlayMode, handleSeek, handleVolumeChange, handleRemoveFromQueue, handleClearQueue
  };
};
