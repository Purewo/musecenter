import React from 'react';
import '../mobile/PublicShareMobile.css';
import { LoaderCircle, Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import type { SharePlaybackState } from '../../utils/sharePlayback';
import { ShareArtwork } from './ShareArtwork';
import { SleeveVinyl } from '../common/SleeveVinyl';
import { ShareLyricsPanel } from './ShareLyricsPanel';
import type { ShareLyricsState } from '../../utils/shareLyrics';
import type { ShareCoverState } from '../../utils/shareCover';

export const shareTime = (seconds: number) => {
    const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
};

export interface PublicShareViewProps {
    cover?: ShareCoverState;
    onRetryCover?: () => unknown;
    onCoverError?: () => void;
    lyrics?: ShareLyricsState;
    onRetryLyrics?: () => unknown;
    state: SharePlaybackState;
    audioRef: React.Ref<HTMLAudioElement>;
    onPlay: () => unknown;
    onPause: () => unknown;
    onSeek: (seconds: number) => unknown;
    onVolume: (volume: number) => unknown;
    onRetry: () => unknown;
}

export const SharePageStatus: React.FC<{ text: string }> = ({ text }) => (
    <main className="min-h-[100dvh] grid place-items-center bg-[#f6f7fb] p-6 text-slate-600"><p role="status">{text}</p></main>
);

export const PublicShareView: React.FC<PublicShareViewProps> = ({ state, audioRef, onPlay, onPause, onSeek, onVolume, onRetry, lyrics, onRetryLyrics, cover, onRetryCover, onCoverError }) => {
    const ready = state.status === 'ready' && !!state.data;
    const data = state.data;
    const resolvedCoverUrl = ready && data ? (cover ? cover.url : data.song.coverUrl) : null;
    const progressPct = state.duration > 0 ? Math.min(100, Math.max(0, (state.currentTime / state.duration) * 100)) : 0;
    const volumePct = Math.min(100, Math.max(0, state.volume * 100));
    return <main data-share-ready={ready} className="public-share-page min-h-[100dvh] w-full overflow-x-hidden bg-[#f6f7fb] text-slate-800 relative isolate flex flex-col items-center justify-center gap-7 px-5 py-10 sm:p-10">
        <div aria-hidden="true" className="public-share-desktop-bg absolute inset-0 -z-10 overflow-hidden pointer-events-none">
            <div className="absolute -top-32 -left-32 w-[32rem] h-[32rem] rounded-full bg-rose-100/60 blur-3xl" />
            <div className="absolute -bottom-32 -right-32 w-[32rem] h-[32rem] rounded-full bg-blue-100/70 blur-3xl" />
        </div>
        <div aria-hidden="true" className="public-share-portrait-bg">
            {resolvedCoverUrl && <img src={resolvedCoverUrl} alt="" referrerPolicy="no-referrer" className="public-share-portrait-bg-img" />}
            <div className="public-share-portrait-bg-scrim" />
        </div>
        {/* Always present: the shared hook binds and owns this one native element. */}
        <audio ref={audioRef} aria-hidden="true" />
        {ready && data ? <React.Fragment><article className="public-share-card shrink-0 w-full max-w-sm md:max-w-4xl rounded-[2rem] md:rounded-[2.5rem] bg-white/90 border border-white shadow-[0_24px_90px_-36px_rgba(68,77,118,0.35)] p-5 sm:p-7 md:p-9 md:grid md:grid-cols-2 md:gap-10 items-center">
            <div className="public-share-vinyl w-full min-w-0 max-w-sm mx-auto p-2 md:p-3">
                <SleeveVinyl key={data.shareId} trackKey={data.shareId} onCoverError={onCoverError} coverUrl={cover ? cover.url : data.song.coverUrl} alt={data.song.title} isPlaying={state.isPlaying} isBuffering={state.isBuffering} />
                {cover?.status === 'loading' && <p role="status" className="mt-2 text-center text-xs text-slate-400">封面加载中</p>}
                {cover?.status === 'error' && !cover.error?.terminal && <p role="status" className="mt-2 text-center text-xs text-slate-400">封面暂不可用{onRetryCover && <button type="button" onClick={() => { void onRetryCover(); }} className="ml-2 min-h-9 px-2 text-blue-500 rounded-lg focus-visible:outline-blue-400">重试封面</button>}</p>}
            </div>
            <div className="public-share-details min-w-0 pt-7 md:pt-0">
                <div className="public-share-sharer flex items-center gap-2.5 min-w-0 mb-5 text-xs text-slate-500">
                    <ShareArtwork src={data.sharer.avatarUrl} alt="分享人头像" avatar className="w-9 h-9 rounded-full shrink-0 border border-white shadow-sm" />
                    {data.sharer.nickname && <span className="break-words min-w-0">{data.sharer.nickname} 分享</span>}
                </div>
                <h1 className="public-share-title font-black tracking-tight text-2xl sm:text-3xl leading-tight break-words [overflow-wrap:anywhere]">{data.song.title}</h1>
                <p className="public-share-artist mt-2 text-sm text-slate-500 break-words [overflow-wrap:anywhere]">{data.song.artist}</p>
                <div className="public-share-progress mt-8">
                    <input type="range" aria-label="播放进度" min={0} max={Math.max(0, state.duration)} step={0.1} value={Math.min(state.currentTime, Math.max(0, state.duration))} disabled={state.duration <= 0} onChange={event => onSeek(Number(event.target.value))} style={{ '--share-progress': `${progressPct}%` } as React.CSSProperties} className="public-share-progress-slider w-full min-h-11 accent-blue-600 cursor-pointer disabled:cursor-default focus-visible:outline-blue-500" />
                    <div className="public-share-timestamps flex justify-between text-[11px] tabular-nums text-slate-400 -mt-1"><span>{shareTime(state.currentTime)}</span><span>{shareTime(state.duration)}</span></div>
                </div>
                <div className="public-share-controls mt-5 flex items-center justify-between gap-5">
                    <button type="button" aria-label={state.playIntent || state.isPlaying ? '暂停' : '播放'} onClick={() => { if (state.playIntent || state.isPlaying) onPause(); else void onPlay(); }} className="public-share-play-btn w-16 h-16 shrink-0 rounded-full bg-blue-600 hover:bg-blue-500 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 text-white shadow-lg shadow-blue-200 transition-[background-color,transform] grid place-items-center">
                        {state.isBuffering ? <LoaderCircle size={25} className="animate-spin" /> : state.isPlaying ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" className="ml-1" />}
                    </button>
                    <label className="public-share-volume flex items-center gap-2 text-slate-400 max-w-32 min-w-0"><Volume2 size={17} className="shrink-0" aria-hidden="true" /><input aria-label="音量" type="range" min={0} max={1} step={0.01} value={state.volume} onChange={event => onVolume(Number(event.target.value))} style={{ '--share-volume': `${volumePct}%` } as React.CSSProperties} className="public-share-volume-slider min-w-0 w-full min-h-11 accent-blue-500 focus-visible:outline-blue-500" /></label>
                </div>
                {(state.recovery === 'backoff' || state.recovery === 'reloading') && state.recoveryAttempt > 0 && <p role="status" className="public-share-recovery mt-3 text-xs text-slate-400">正在重试</p>}
            </div>
        </article>
        {lyrics && <ShareLyricsPanel state={lyrics} onRetry={onRetryLyrics} onSeek={onSeek} />}
        </React.Fragment> : <section className="public-share-status-card w-full max-w-sm min-h-64 bg-white/90 border border-white rounded-[2rem] shadow-xl shadow-slate-200/50 p-8 flex flex-col items-center justify-center gap-5">
            {state.status !== 'error' && <LoaderCircle aria-hidden="true" className="animate-spin text-blue-400" size={28} />}
            <p role={state.status === 'error' ? 'alert' : 'status'} className="text-sm text-slate-500">{state.status === 'error' ? state.error?.message || '分享暂不可用' : '加载中'}</p>
            {state.status === 'error' && !state.error?.terminal && <button type="button" onClick={() => { void onRetry(); }} className="min-h-11 px-5 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-600 text-sm font-medium flex items-center gap-2 focus-visible:outline-blue-500"><RotateCcw size={16} />重试</button>}
        </section>}
    </main>;
};
