import { getPlaybackTransportMode, subscribePlaybackTransportMode } from '../utils/playbackTransportPreference';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createSleepTimer } from './sleepTimer';
import type { SleepTimerState } from '../types';
import { Song, PlayMode } from '../types';
import { resolveAudioUrl, cleanupAudio } from '../utils/audioPlayer';
import { apiClient, fetchKugouMedia, resolveKugouAudioUrl } from '../utils/apiClient';
import { accountSession } from '../utils/accountSession';
import { readAudioProgress, seekAudio } from '../utils/audioPlayback';
import { useSongMetadataUpdates } from './useSongMetadataUpdates';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';
import { createEffectivePlay } from '../utils/effectivePlay';
import { notifyCollectionsChanged } from '../utils/profileEvents';
import { libraryPlaybackBuffer, playbackScope } from '../utils/libraryPlaybackBuffer';
import type { BufferState } from '../utils/playbackBuffer';

import { createNextSongSelection } from '../utils/nextSongSelection';
import { accompanimentTrack, kugouLookup, providerMediaUrls } from '../utils/kugouPlayback';
import type { KugouPreview, KugouAccompaniment } from '../webUpgradeTypes';
import { ApiError } from '../utils/apiErrors';

type PreviewDetails = Pick<KugouPreview, 'isTrial' | 'quality' | 'qualityLabel' | 'downloadAllowed' | 'duration'>;
type AccompanimentState = {
    mode: 'original' | 'accompaniment';
    pending: boolean;
    error: string | null;
};
const original: AccompanimentState = { mode: 'original', pending: false, error: null };

type ActivePlayer = 'A' | 'B';

export const usePlayer = () => {
  const buffer = useRef<ReturnType<typeof libraryPlaybackBuffer>|null>(null);
  const bufferUnsubscribe = useRef<(()=>void)|undefined>(undefined);
  const playIntent = useRef(false);
  const sleepStopped = useRef(false);
  const [bufferState,setBufferState] = useState<BufferState>({phase:'idle',cache:'none',bytes:0,attempt:0,message:'',autoplayBlocked:false});
  const audible = useRef(false);
  const previewTrial = useRef<boolean | null>(null);
  const [previewDetails, setPreviewDetails] = useState<PreviewDetails | null>(null);
  const [accompaniment, setAccompaniment] = useState(original);
  const accompanimentRequest = useRef<AbortController | null>(null);
  const accompanimentMode = useRef<AccompanimentState['mode']>('original');
  const cancelAccompaniment = useCallback(() => {
      accompanimentRequest.current?.abort();
      accompanimentRequest.current = null;
      setAccompaniment(state => ({ ...state, pending: false }));
  }, []);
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
  const playQueueRef = useRef<Song[]>([]);
  const setPlayQueue = useCallback((update: React.SetStateAction<Song[]>) => {
      const previous = playQueueRef.current;
      const next = (typeof update === 'function' ? update(previous) : update).map(songMetadataUpdates.reconcile);
      playQueueRef.current = next;
      setRawPlayQueue(next);
  }, []);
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
      const reset = () => {
          const next = playbackScope();
          if (next === scope) return;
          scope = next;
          cancelAccompaniment();
          accompanimentMode.current = 'original';
          setAccompaniment(original);
          setPreviewDetails(null);
          previewTrial.current = null;
          currentSongRef.current = null;
          playNextIdsRef.current = [];
          nextSelection.clear();
          nextSongUrlRef.current = null;
          timer.cancel();
          buffer.current?.clear();
          for (const media of [audioRefA.current, audioRefB.current]) if (media) cleanupAudio(media);
          audible.current = false;
          effective.stop();
          setCurrentSong(null);
          setPlayQueue([]);
          setCurrentTime(0);
          setDuration(0);
          activePlayerIdRef.current = 'A';
          setActivePlayerId('A');
          setIsPlaying(false);
      };
      const scopeInterval=setInterval(()=>{reset();buffer.current?.tick();},1000);
      window.addEventListener('profile:session-context-changed',reset);window.addEventListener('auth:expired',reset);window.addEventListener('storage',reset);
      const wake = () => {
          reset();
          buffer.current?.tick();
          const media = activePlayerIdRef.current === 'A' ? audioRefA.current : audioRefB.current;
          if (media && buffer.current?.acceptsEvents() && media.readyState >= 1) {
              setCurrentTime(media.currentTime);
              if (Number.isFinite(media.duration)) setDuration(media.duration);
          }
      };
      window.addEventListener('focus', wake);
      document.addEventListener('visibilitychange', wake);
      return () => {
          clearInterval(scopeInterval);
          window.removeEventListener('profile:session-context-changed', reset);
          window.removeEventListener('auth:expired', reset);
          window.removeEventListener('storage', reset);
          window.removeEventListener('focus', wake);
          document.removeEventListener('visibilitychange', wake);
          accompanimentRequest.current?.abort();
          bufferUnsubscribe.current?.();
          buffer.current?.dispose();
          buffer.current = null;
      };
  },[]);

  const audioRefA = useRef<HTMLAudioElement>(null);
  const audioRefB = useRef<HTMLAudioElement>(null);
  const [activePlayerId, setActivePlayerId] = useState<ActivePlayer>('A');
  const activePlayerIdRef = useRef<ActivePlayer>('A');
  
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
  });
  
  // Retain explicit Play Next intent across track transitions in FIFO order.
  const playNextIdsRef = useRef<string[]>([]);
  const nextSelection = useMemo(() => createNextSongSelection(), []);
  

  useEffect(() => { currentSongRef.current = currentSong; }, [currentSong]);
  useEffect(() => {
      if (!currentSong) {
          cancelAccompaniment();
          accompanimentMode.current = 'original';
          setAccompaniment(original);
          setPreviewDetails(null);
          buffer.current?.clear();
          setIsPlaying(false);
      }
  }, [currentSong, cancelAccompaniment, setIsPlaying]);
  useEffect(() => { playModeRef.current = playMode; }, [playMode]);

  const getActiveAudio = () => activePlayerIdRef.current === 'A' ? audioRefA.current : audioRefB.current;

  // The inactive element receives the next resource while the controller owns
  // exactly one active element. Logical song and queue stay intact on mode changes.
  const installMedia = useCallback(function install(
      song: Song,
      playerId: ActivePlayer,
      start: { position: number; playing: boolean },
      alternate?: Exclude<KugouAccompaniment, { mode: 'dsp_only' }>,
  ) {
      const audio = playerId === 'A' ? audioRefA.current : audioRefB.current;
      if (!audio) return;
      bufferUnsubscribe.current?.();
      buffer.current?.dispose();
      activePlayerIdRef.current = playerId;
      setActivePlayerId(playerId);
      audio.volume = volumeRef.current * sleepGain.current;
      audio.muted = false;

      const backend = song.source === 'backend' && /^[1-9][0-9]*$/.test(String(song.song_id || song.id));
      let urls: string[] = [];
      let address = 0;
      const controller = libraryPlaybackBuffer(audio, alternate || song.kugouTrack ? async (_, signal) => {
          const loadMedia = async (path: string, audioTrack?: number) => {
              try {
                  const directUrl = await resolveKugouAudioUrl(path, signal);
                  signal.throwIfAborted();
                  return { playbackUrl: directUrl, audioTrack };
              } catch (err: any) {
                  if (signal.aborted || err?.name === 'AbortError' || err?.reason === 'stale' ||
                      (err instanceof ApiError && (err.status === 401 || err.status === 403))) {
                      throw err;
                  }
              }
              const blob = await fetchKugouMedia(path, 'audio', signal);
              signal.throwIfAborted();
              const playbackUrl = URL.createObjectURL(blob);
              return { playbackUrl, audioTrack, release: () => URL.revokeObjectURL(playbackUrl) };
          };
          if (alternate) {
              if (!urls.length) urls = providerMediaUrls(alternate.url, alternate.backupUrls);
              return loadMedia(urls[address++ % urls.length], accompanimentTrack(alternate));
          }
          if (address >= urls.length) {
              const preview = await apiClient.resolveKugouPreview(song.kugouTrack!, signal);
              signal.throwIfAborted();
              urls = providerMediaUrls(preview.url, preview.backupUrls);
              address = 0;
              const { isTrial, duration, quality, qualityLabel, downloadAllowed } = preview;
              previewTrial.current = isTrial;
              setPreviewDetails({ isTrial, duration, quality, qualityLabel, downloadAllowed });
          }
          return loadMedia(urls[address++]);
      } : backend ? undefined : resolveAudioUrl(song.url || song.proxyUrl, song.song_id));
      buffer.current = controller;
      bufferUnsubscribe.current = controller.subscribe(() => {
          const state = controller.getSnapshot();
          setBufferState(state);
          setIsBuffering(state.phase === 'loading' || state.phase === 'retrying');
          if (state.phase === 'loading' || state.phase === 'retrying' ||
              state.phase === 'failed' || state.phase === 'paused' || state.autoplayBlocked) {
              audible.current = false;
              effective.stop();
          }
          if (state.phase === 'failed' && alternate) {
              const position = controller.getPosition();
              const playing = playIntent.current;
              const scope = playbackScope();
              // Native playback may still be draining its current event.
              queueMicrotask(() => {
                  if (buffer.current !== controller || playbackScope() !== scope) return;
                  accompanimentMode.current = 'original';
                  setAccompaniment({ ...original, error: '伴奏播放失败，已恢复原声' });
                  install(song, playerId === 'A' ? 'B' : 'A', { position, playing: playing && playIntent.current });
              });
              return;
          }
          if (state.phase === 'failed' || state.phase === 'paused' || state.autoplayBlocked) {
              playIntent.current = false;
              setRawIsPlaying(false);
          }
      });
      controller.select(String(song.song_id || song.id), start);
  }, [effective]);

  const setAccompanimentEnabled = useCallback(async (enabled: boolean) => {
      cancelAccompaniment();
      const song = currentSongRef.current;
      if (!song || (song.source !== 'backend' && song.source !== 'kugou-preview')) return;
      if (enabled === (accompanimentMode.current === 'accompaniment')) return;
      if (enabled && song.source === 'kugou-preview' && previewTrial.current !== false) {
          setAccompaniment({ ...original, error: '????????????' });
          return;
      }
      const session = accountSession.getSnapshot();
      if (session.status !== 'ready') return;
      const controller = new AbortController();
      accompanimentRequest.current = controller;
      setAccompaniment(state => ({ ...state, pending: true, error: null }));
      const current = () => accompanimentRequest.current === controller &&
          currentSongRef.current?.id === song.id && accountSession.isCurrent(session);
      const deadline = window.setTimeout(() => controller.abort(), 45000);
      try {
          let alternate: Exclude<KugouAccompaniment, { mode: 'dsp_only' }> | undefined;
          if (enabled) {
              const resource = await apiClient.resolveKugouAccompaniment(kugouLookup(song), controller.signal);
              if (!current()) return;
              if (resource.mode === 'dsp_only') throw new Error('当前伴奏格式暂不支持网页播放');
              providerMediaUrls(resource.url, resource.backupUrls);
              accompanimentTrack(resource);
              alternate = resource;
          }
          if (!current()) return;
          const position = buffer.current?.getPosition() ?? 0;
          const playing = playIntent.current;
          const playerId = activePlayerIdRef.current === 'A' ? 'B' : 'A';
          audible.current = false;
          effective.stop();
          accompanimentMode.current = enabled ? 'accompaniment' : 'original';
          installMedia(song, playerId, { position, playing }, alternate);
          setAccompaniment({ mode: accompanimentMode.current, pending: false, error: null });
      } catch (error) {
          if (current()) setAccompaniment(state => ({ ...state, pending: false,
              error: controller.signal.aborted ? '伴奏加载超时' : error instanceof Error ? error.message : '伴奏加载失败' }));
      } finally {
          window.clearTimeout(deadline);
          if (accompanimentRequest.current === controller) accompanimentRequest.current = null;
      }
  }, [cancelAccompaniment, effective, installMedia]);

  // --- Core Playback ---

  const handlePlaySong = useCallback(async (
      song: Song, 
      contextSongs?: Song[], 
      onMetadataUpdate?: (updatedSong: Song) => void,
      fromNext = false
  ) => {
    if (timer.tick()) return;
    if (song.source === 'kugou-preview' && (!song.kugouTrack || accountSession.getSnapshot().status !== 'ready')) {
        return;
    }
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
    cancelAccompaniment();
    accompanimentMode.current = 'original';
    setAccompaniment(original);
    setPreviewDetails(null);
    previewTrial.current = null;

    setCurrentSong(activeSong);
    currentSongRef.current=activeSong;
    sleepStopped.current = false;
    playIntent.current = true;
    setRawIsPlaying(true);
    setIsBuffering(true);
    setCurrentTime(0);
    setDuration(0);
    nextSongUrlRef.current = null;

    installMedia(activeSong, activePlayerIdRef.current, { position: 0, playing: true });
  }, [cancelAccompaniment, installMedia]);

  // Play/Pause Effect
  useEffect(() => {
    const audio = getActiveAudio();
    if (!audio) return;
    if(buffer.current?.owns())return;
    
    if (isPlaying && audio.src && audio.src !== window.location.href) {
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
          const nextQueue = [...queue, ...songs.filter(song => !deduplicate || !queue.some(item => item.id === song.id))];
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
      setPlayQueue(nextQueue);
      nextSelection.clear();
  }, [nextSelection]);

  const handlePlayNext = useCallback((song: Song) => insertPlayNext([song], true), [insertPlayNext]);
  const handlePlayNextBatch = useCallback((songs: Song[]) => insertPlayNext(songs, false), [insertPlayNext]);

  const handleAddToQueue = useCallback((songs: Song[]) => {
      if (songs.length === 0) return;
      setPlayQueue(prev => [...prev, ...songs.filter(song => song.source !== 'kugou-preview' || !prev.some(item => item.id === song.id))]);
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
          if (nextSong.source !== 'kugou-preview' && (nextSong.song_id || nextSong.id)) {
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
      if (!Number.isFinite(t)) return;
      if (buffer.current?.owns()) {
          effective.stop();
          buffer.current.seek(t);
          setCurrentTime(buffer.current.getPosition());
          return;
      }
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
      bufferState, previewDetails, accompaniment, setAccompanimentEnabled, cancelAccompaniment,
      currentSong, setCurrentSong, isPlaying, setIsPlaying, playQueue, setPlayQueue, currentTime, duration, volume, playMode, isBuffering,
      audioRefA, audioRefB, audioEventsA, audioEventsB,
      activePlayerId, analyser: null as AnalyserNode | null,
      handlePlaySong, handlePlayNext, handlePlayNextBatch, handleAddToQueue, handleNext, handlePrev, togglePlayMode, handleSeek, handleVolumeChange, handleRemoveFromQueue, handleClearQueue
  };
};
