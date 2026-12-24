import { getPlaybackTransportMode, subscribePlaybackTransportMode } from '../utils/playbackTransportPreference';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createSleepTimer } from './sleepTimer';
import type { SleepTimerState } from '../types';
import { Song, PlayMode } from '../types';
import { resolveAudioUrl, cleanupAudio } from '../utils/audioPlayer';
import { apiClient } from '../utils/apiClient';
import { accountSession } from '../utils/accountSession';
import { readAudioProgress, seekAudio } from '../utils/audioPlayback';
import { useSongMetadataUpdates } from './useSongMetadataUpdates';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';
import { createEffectivePlay } from '../utils/effectivePlay';
import { notifyCollectionsChanged } from '../utils/profileEvents';
import { libraryPlaybackBuffer, playbackScope } from '../utils/libraryPlaybackBuffer';
import type { BufferState } from '../utils/playbackBuffer';

import { createNextSongSelection } from '../utils/nextSongSelection';

type ActivePlayer = 'A' | 'B';

export const usePlayer = () => {
  const buffer = useRef<ReturnType<typeof libraryPlaybackBuffer>|null>(null);
  const bufferUnsubscribe = useRef<(()=>void)|undefined>(undefined);
  const playIntent = useRef(false);
  const sleepStopped = useRef(false);
  const [bufferState,setBufferState] = useState<BufferState>({phase:'idle',cache:'none',bytes:0,attempt:0,message:'',autoplayBlocked:false});
  const audible = useRef(false);
  const effective = useMemo(()=>createEffectivePlay(apiClient.recordPlayEvent, ()=>{
      const auth=accountSession.getSnapshot();
      return auth.status==='ready' ? JSON.stringify([auth.identity?.key,auth.generation]) : null;
  }, ()=>{ notifyCollectionsChanged(['history']); window.dispatchEvent(new Event('search:ranking-changed')); }), []);
  const beginEffective = (song: Song)=>{ audible.current=false; effective.begin(song.source==='backend' ? String(song.song_id || song.id) : '', song.durationSec || 0); };
  const [currentSong, setRawCurrentSong] = useState<Song | null>(null);
  const setCurrentSong = useCallback((update: React.SetStateAction<Song | null>) => setRawCurrentSong(previous => {
      const next = typeof update === 'function' ? update(previous) : update;
      return next ? songMetadataUpdates.reconcile(next) : null;
  }), []);
  const [isPlaying, setRawIsPlaying] = useState<boolean>(false);
  const setIsPlaying = useCallback((update:React.SetStateAction<boolean>)=>{
      const next=typeof update==='function'?update(playIntent.current):update;
      if (next) sleepStopped.current = false;
      playIntent.current=next;setRawIsPlaying(next);buffer.current?.intent(next);
  },[]);
  const [playQueue, setRawPlayQueue] = useState<Song[]>([]);
  const setPlayQueue = useCallback((update: React.SetStateAction<Song[]>) => setRawPlayQueue(previous =>
      (typeof update === 'function' ? update(previous) : update).map(songMetadataUpdates.reconcile)), []);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const sleepGain = useRef(1);
  const [sleepTimer, setSleepTimer] = useState<SleepTimerState>({ mode: 'off' });
  const timer = useMemo(() => createSleepTimer({
      now: () => Date.now(), publish: setSleepTimer,
      gain: factor => {
          sleepGain.current = factor;
          for (const media of [audioRefA.current, audioRefB.current])
              if (media) media.volume = volumeRef.current * factor;
      },
      pause: () => {
          sleepStopped.current = true;
          setIsPlaying(false);
          for (const media of [audioRefA.current, audioRefB.current]) media?.pause();
          audible.current = false; effective.stop();
      },
  }), []);
  const startSleepTimer = useCallback((minutes: number) => timer.startMinutes(minutes), [timer]);
  const stopAfterCurrentTrack = useCallback(() => { nextSongUrlRef.current = null; nextSelection.clear(); timer.stopAfterCurrentTrack(); }, [timer]);
  const cancelSleepTimer = useCallback(() => timer.cancel(), [timer]);
  useEffect(() => {
      const tick = () => {
          const media = activePlayerIdRef.current === 'A' ? audioRefA.current : audioRefB.current;
          timer.tick(media ? (media.duration - media.currentTime) * 1000 : undefined);
      };
      const interval = setInterval(tick, 100);
      window.addEventListener('focus', tick);
      document.addEventListener('visibilitychange', tick);
      return () => {
          clearInterval(interval); window.removeEventListener('focus', tick);
          document.removeEventListener('visibilitychange', tick); timer.dispose();
      };
  }, [timer]);
  const [playMode, setPlayMode] = useState<PlayMode>(PlayMode.SEQUENCE);
  const [isBuffering, setIsBuffering] = useState(false);
  useEffect(()=>{
      let scope=playbackScope();
      const reset=()=>{const next=playbackScope();if(next!==scope){scope=next;timer.cancel();buffer.current?.clear();for(const media of [audioRefA.current,audioRefB.current])if(media)cleanupAudio(media);audible.current=false;effective.stop();setCurrentSong(null);setCurrentTime(0);setDuration(0);setIsPlaying(false);}};
      const scopeInterval=setInterval(()=>{reset();buffer.current?.tick();},1000);
      window.addEventListener('profile:session-context-changed',reset);window.addEventListener('auth:expired',reset);window.addEventListener('storage',reset);
      return ()=>{clearInterval(scopeInterval);window.removeEventListener('profile:session-context-changed',reset);window.removeEventListener('auth:expired',reset);window.removeEventListener('storage',reset);bufferUnsubscribe.current?.();buffer.current?.dispose();buffer.current=null;};
  },[]);

  const audioRefA = useRef<HTMLAudioElement>(null);
  const audioRefB = useRef<HTMLAudioElement>(null);
  const [activePlayerId, setActivePlayerId] = useState<ActivePlayer>('A');
  const activePlayerIdRef = useRef<ActivePlayer>('A');
  activePlayerIdRef.current = activePlayerId;
  
  const playQueueRef = useRef<Song[]>([]);
  const currentSongRef = useRef<Song | null>(null);
  const playModeRef = useRef<PlayMode>(PlayMode.SEQUENCE);
  const nextSongUrlRef = useRef<string | null>(null);
  useEffect(() => subscribePlaybackTransportMode(() => {
      nextSongUrlRef.current = null;
      buffer.current?.refreshPendingResolution();
  }), []);
  const metadataUpdates = useSongMetadataUpdates(event => {
      if (event.kind !== 'saved') return;
      setCurrentSong(previous => previous ? metadataUpdates.reconcile(previous) : null);
      setPlayQueue(previous => previous.map(metadataUpdates.reconcile));
      if (currentSongRef.current) currentSongRef.current = metadataUpdates.reconcile(currentSongRef.current);
      playQueueRef.current = playQueueRef.current.map(metadataUpdates.reconcile);
  });
  
  // Retain explicit Play Next intent across track transitions in FIFO order.
  const playNextIdsRef = useRef<string[]>([]);
  const nextSelection = useMemo(() => createNextSongSelection(), []);
  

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
  useEffect(()=>{if(!currentSong){buffer.current?.clear();setIsPlaying(false);}},[currentSong]);
  useEffect(() => { playModeRef.current = playMode; }, [playMode]);

  const getActiveAudio = () => activePlayerId === 'A' ? audioRefA.current : audioRefB.current;

  // --- Core Playback ---

  const handlePlaySong = useCallback(async (
      song: Song, 
      contextSongs?: Song[], 
      onMetadataUpdate?: (updatedSong: Song) => void,
      fromNext = false
  ) => {
    if (timer.tick()) return;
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

    if (!fromNext) playNextIdsRef.current = [];
    nextSelection.clear();
    timer.trackChanged();
    beginEffective(activeSong);
    bufferUnsubscribe.current?.();buffer.current?.dispose();buffer.current=null;

    const activeAudio = activePlayerId === 'A' ? audioRefA.current : audioRefB.current;
    const inactiveAudio = activePlayerId === 'A' ? audioRefB.current : audioRefA.current;
    
    setCurrentSong(activeSong);
    currentSongRef.current=activeSong;
    setIsPlaying(true);
    setIsBuffering(true);
    setCurrentTime(0);
    setDuration(0);
    nextSongUrlRef.current = null;

    if (inactiveAudio) cleanupAudio(inactiveAudio);

    if (activeAudio) {
        const backend = activeSong.source==='backend' && /^[1-9][0-9]*$/.test(String(activeSong.song_id||activeSong.id));
        activeAudio.volume=volumeRef.current * sleepGain.current;activeAudio.muted=false;
        const controller=libraryPlaybackBuffer(activeAudio, backend ? undefined : resolveAudioUrl(activeSong.url || activeSong.proxyUrl, activeSong.song_id));
        buffer.current=controller;
        bufferUnsubscribe.current=controller.subscribe(()=>{
            const state=controller.getSnapshot();setBufferState(state);setIsBuffering(state.phase==='loading'||state.phase==='retrying');
            if(state.phase==='loading'||state.phase==='retrying'){audible.current=false;effective.stop();}
            if(state.phase==='failed'||state.phase==='paused'||state.autoplayBlocked){playIntent.current=false;setRawIsPlaying(false);audible.current=false;effective.stop();}
        });
        controller.select(String(activeSong.song_id||activeSong.id));
    }
  }, [activePlayerId, volume, initAudioContext]);

  // Play/Pause Effect
  useEffect(() => {
    const audio = getActiveAudio();
    if (!audio) return;
    if(buffer.current?.owns())return;
    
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
      if (audioRefA.current) audioRefA.current.volume = volume * sleepGain.current;
      if (audioRefB.current) audioRefB.current.volume = volume * sleepGain.current;
  }, [volume]);

  // --- Queue Logic ---

  const getNextSong = useCallback((currentId: string, isAutoEnded: boolean = false): Song | null => {
      return nextSelection.select(playQueueRef.current, currentSongRef.current, currentId,
          playModeRef.current, isAutoEnded, playNextIdsRef.current);
  }, [nextSelection]);

  const advanceTo = useCallback((song: Song) => {
      const pending = playNextIdsRef.current.filter(id => playQueueRef.current.some(s => s.id === id));
      if (pending[0] === song.id) pending.shift();
      playNextIdsRef.current = pending;
      handlePlaySong(song, undefined, undefined, true);
  }, [handlePlaySong]);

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
      if (next) advanceTo(next);
  }, [getNextSong, advanceTo]);

  const handlePrev = useCallback(() => {
      if (!currentSongRef.current) return;
      const prev = getPrevSong();
      if (prev) handlePlaySong(prev);
  }, [getPrevSong, handlePlaySong]);

  // Explicit Play Next entries outrank shuffle and survive until consumed (FIFO).
  const insertPlayNext = useCallback((songs: Song[], deduplicate: boolean) => {
      const queue = playQueueRef.current;
      const currentId = currentSongRef.current?.id;
      const currentIndex = queue.findIndex(s => s.id === currentId);
      if (!currentId || currentIndex < 0) {
          const nextQueue = [...queue, ...songs];
          playQueueRef.current = nextQueue;
          setPlayQueue(nextQueue);
          return;
      }
      const additions = songs.filter(s => s.id !== currentId);
      if (!additions.length) return;
      let pending = playNextIdsRef.current.filter(id => queue.some(s => s.id === id));
      let nextQueue = [...queue];
      if (deduplicate) {
          const ids = new Set(additions.map(s => s.id));
          nextQueue = nextQueue.filter(s => !ids.has(s.id));
          pending = pending.filter(id => !ids.has(id));
      }
      const insertPos = nextQueue.findIndex(s => s.id === currentId) + 1 + pending.length;
      nextQueue.splice(insertPos, 0, ...additions);
      playNextIdsRef.current = [...pending, ...additions.map(s => s.id)];
      playQueueRef.current = nextQueue;
      setPlayQueue(nextQueue);
      nextSelection.clear();
  }, [nextSelection]);

  const handlePlayNext = useCallback((song: Song) => insertPlayNext([song], true), [insertPlayNext]);
  const handlePlayNextBatch = useCallback((songs: Song[]) => insertPlayNext(songs, false), [insertPlayNext]);

  const handleAddToQueue = useCallback((songs: Song[]) => {
      if (songs.length === 0) return;
      setPlayQueue(prev => [...prev, ...songs]);
  }, []);

  // --- Preloading & History ---

  const checkPreload = useCallback((time: number, totalDuration: number) => {
      if (timer.blocksPreload()) return;
      if (totalDuration > 0 && totalDuration - time <= 10) {
          if (!currentSongRef.current) return;
          const nextSong = getNextSong(currentSongRef.current.id, true);
          if (!nextSong) return;

          const nextUrl = JSON.stringify([nextSong.id, getPlaybackTransportMode(), resolveAudioUrl(nextSong.url || nextSong.proxyUrl, nextSong.song_id)]);
          if (nextSongUrlRef.current === nextUrl) return;

          // Optimization: Prefetch Lyrics for the next song when we decide to preload it
          if (nextSong.song_id || nextSong.id) {
              const trackId = nextSong.song_id || nextSong.id;
              apiClient.prefetchLyrics(trackId);
          }
          // Keep lyric prefetch; each next song enters the same native lifecycle.
          nextSongUrlRef.current = nextUrl;
      }
  }, [activePlayerId, getNextSong]);

  const handleAudioEnded = useCallback(() => {
      if (sleepStopped.current || timer.ended()) return;
      if (!currentSongRef.current) return;
      const nextSong = getNextSong(currentSongRef.current.id, true);
      
      if (!nextSong) {
           setIsPlaying(false);
           return;
      }

      if(nextSong.id===currentSongRef.current?.id)currentSongRef.current=null;
      advanceTo(nextSong);
  }, [getNextSong, advanceTo]);

  // --- Events ---
  const createEventHandler = useCallback((playerId: ActivePlayer) => {
      const isSelfActive = () => playerId === activePlayerIdRef.current && (!buffer.current?.owns() || buffer.current.acceptsEvents());
      return {
        onTimeUpdate: (e: React.SyntheticEvent<HTMLAudioElement>) => {
            if (!isSelfActive() || timer.tick((e.currentTarget.duration - e.currentTarget.currentTime) * 1000)) return;
            const { currentTime: t, duration: d } = readAudioProgress(e.currentTarget, duration);
            setCurrentTime(t);
            if (isFinite(d) && d !== duration) setDuration(d);
            checkPreload(t, d);
            effective.sample(e.currentTarget, audible.current);
        },
        onDurationChange: (e: React.SyntheticEvent<HTMLAudioElement>) => {
            if (!isSelfActive()) return;
            const d = e.currentTarget.duration;
            if (isFinite(d)) setDuration(d);
        },
        onCanPlay: (e: React.SyntheticEvent<HTMLAudioElement>) => { if (isSelfActive() && e.currentTarget.readyState>=3) setIsBuffering(false); },
        onWaiting: (e: React.SyntheticEvent<HTMLAudioElement>) => { if (isSelfActive() && playIntent.current && e.currentTarget.readyState<3) { audible.current=false;effective.stop();setIsBuffering(true); } },
        onPlaying: (e: React.SyntheticEvent<HTMLAudioElement>) => { if (timer.tick()) return; if (isSelfActive() && playIntent.current && !e.currentTarget.paused && e.currentTarget.readyState>=2) { audible.current=true;effective.sample(e.currentTarget,true);setIsBuffering(false); } },
        onPause: () => { if (isSelfActive()) { audible.current=false;effective.stop();if(!playIntent.current)setIsBuffering(false); } },
        onSeeking: () => { if(isSelfActive()) effective.stop(); },
        onSeeked: () => { if(isSelfActive()) effective.stop(); },
        onVolumeChange: () => { if(isSelfActive()) effective.stop(); },
        onRateChange: () => { if(isSelfActive()) effective.stop(); },
        onEnded: (e: React.SyntheticEvent<HTMLAudioElement>) => { if (isSelfActive() && e.currentTarget.ended) { audible.current=false;effective.stop();handleAudioEnded(); } },
        onError: (e: React.SyntheticEvent<HTMLAudioElement>) => {
            if (isSelfActive() && e.currentTarget.src !== window.location.href) {
                if(buffer.current?.owns()){audible.current=false;effective.stop();buffer.current.error();return;}
                console.error(`[Player] Error on ${playerId}`);
                setIsBuffering(false);
                setIsPlaying(false);
                audible.current=false;effective.stop();
            }
        }
      };
  }, [activePlayerId, duration, checkPreload, handleAudioEnded]);

  const audioEventsA = useMemo(() => createEventHandler('A'), [createEventHandler]);
  const audioEventsB = useMemo(() => createEventHandler('B'), [createEventHandler]);

  const togglePlayMode = useCallback(() => {
      let nextMode = PlayMode.SEQUENCE;
      // Calculate next mode
      if (playModeRef.current === PlayMode.SEQUENCE) nextMode = PlayMode.SHUFFLE;
      else if (playModeRef.current === PlayMode.SHUFFLE) nextMode = PlayMode.SINGLE_LOOP;
      else nextMode = PlayMode.SEQUENCE;
      
      playModeRef.current = nextMode;
      nextSelection.clear();
      nextSongUrlRef.current = null;
      setPlayMode(nextMode);
      return nextMode;
  }, []);
  
  const handleSeek = useCallback((t: number) => { 
      if(buffer.current?.owns()){effective.stop();buffer.current.seek(t);setCurrentTime(t);return;}
      const audio = getActiveAudio();
      if(audio && isFinite(audio.duration)) { 
          setCurrentTime(seekAudio(audio, t));
      } 
  }, [activePlayerId]);

  const handleVolumeChange = useCallback((v: number) => setVolume(v), []);
  const handleRemoveFromQueue = useCallback((e: any, id: string) => { 
      e.stopPropagation(); 
      setPlayQueue(q => q.filter(s => s.id !== id)); 
  }, []);
  
  // Revised clear queue logic: Keep current song if playing
  const handleClearQueue = useCallback(() => {
      playNextIdsRef.current = [];
      nextSelection.clear();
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
      sleepTimer, startSleepTimer, stopAfterCurrentTrack, cancelSleepTimer,
      bufferState,
      currentSong, setCurrentSong, isPlaying, setIsPlaying, playQueue, setPlayQueue, currentTime, duration, volume, playMode, isBuffering,
      audioRefA, audioRefB, audioEventsA, audioEventsB,
      analyser: analyserRef.current, // Expose AnalyserNode
      handlePlaySong, handlePlayNext, handlePlayNextBatch, handleAddToQueue, handleNext, handlePrev, togglePlayMode, handleSeek, handleVolumeChange, handleRemoveFromQueue, handleClearQueue
  };
};
