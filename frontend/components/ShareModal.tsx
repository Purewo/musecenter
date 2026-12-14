import React, { useEffect, useRef, useState } from 'react';
import { X, Copy, Check, Link, LoaderCircle } from 'lucide-react';
import type { Song } from '../types';
import { TOKEN_KEY, getBackendBaseUrl } from '../utils/apiClient';
import { getShareClientLocation } from '../utils/shareClient';
import { useCreateSongShare } from '../hooks/useCreateSongShare';
import { ShareArtwork } from './share/ShareArtwork';
import { copyReadyShare } from './share/shareDialogActions';

interface ShareModalProps { song: Song; onClose: () => void; }

const ShareDialogFrame: React.FC<React.PropsWithChildren<{ onClose: () => void }>> = ({ children, onClose }) => {
    const dialog = useRef<HTMLDivElement>(null);
    const close = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        close.current?.focus();
        return () => { if (previous?.isConnected) previous.focus(); };
    }, []);
    return <div className="fixed inset-0 z-[100] overflow-y-auto flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
        <div ref={dialog} role="dialog" aria-modal="true" aria-label="分享歌曲" onKeyDown={event => {
            if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
            if (event.key === 'Tab') {
                const nodes = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)');
                if (!nodes?.length) return;
                const first = nodes[0], last = nodes[nodes.length - 1];
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
            }
        }} className="relative bg-white rounded-[32px] shadow-2xl w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain border border-white/50 flex flex-col">
            <button ref={close} type="button" aria-label="关闭分享" onClick={onClose} className="absolute top-4 right-4 z-20 min-w-11 min-h-11 grid place-items-center bg-black/20 hover:bg-black/40 text-white rounded-full backdrop-blur-md transition-colors focus-visible:outline-white"><X size={20} /></button>
            {children}
        </div>
    </div>;
};

const ShareDialog: React.FC<ShareModalProps> = ({ song, onClose }) => {
    const share = useCreateSongShare(String(song.song_id || song.id));
    const [copyStatus, setCopyStatus] = useState<'copied' | 'copy_failed' | 'unchanged'>('unchanged');
    const mounted = useRef(true);
    const context = useRef({ token: localStorage.getItem(TOKEN_KEY), backend: getBackendBaseUrl() });
    const current = () => mounted.current && context.current.token === localStorage.getItem(TOKEN_KEY) && context.current.backend === getBackendBaseUrl();
    useEffect(() => {
        mounted.current = true;
        const invalidate = () => { mounted.current = false; onClose(); };
        const storage = (event: StorageEvent) => { if (!event.key || event.key === TOKEN_KEY) invalidate(); };
        const focus = () => { if (!current()) invalidate(); };
        window.addEventListener('auth:expired', invalidate);
        window.addEventListener('profile:session-context-changed', invalidate);
        window.addEventListener('storage', storage);
        window.addEventListener('focus', focus);
        return () => {
            mounted.current = false;
            window.removeEventListener('auth:expired', invalidate);
            window.removeEventListener('profile:session-context-changed', invalidate);
            window.removeEventListener('storage', storage);
            window.removeEventListener('focus', focus);
        };
    }, [onClose]);
    const copy = async () => {
        if (!current()) { onClose(); return; }
        setCopyStatus('unchanged');
        const result = await copyReadyShare(share.copy, url => navigator.clipboard.writeText(url), current);
        if (current()) setCopyStatus(result);
    };
    return <ShareDialogFrame onClose={onClose}>
        <div className="relative h-60 shrink-0 w-full bg-gradient-to-b from-rose-200 via-blue-50 to-white flex items-center justify-center">
            <ShareArtwork src={song.coverUrl} alt={song.title} className="w-40 h-40 rounded-2xl shadow-[0_20px_50px_-12px_rgba(0,0,0,0.35)] border-4 border-white/80" />
        </div>
        <div className="px-6 pt-2 pb-7 text-center -mt-3 relative z-10">
            <h2 className="text-2xl font-black text-slate-800 leading-tight break-words [overflow-wrap:anywhere] mb-1">{song.title}</h2>
            <p className="text-sm font-medium text-slate-500 mb-5 break-words">{song.artist}</p>
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-1.5 flex items-center shadow-inner mb-3">
                <Link size={18} aria-hidden="true" className="m-2 shrink-0 text-slate-400" />
                <input aria-label="分享链接" type="text" value={share.result?.url || ''} readOnly onFocus={event => event.currentTarget.select()} className="bg-transparent border-none outline-none focus:ring-2 focus:ring-blue-300 rounded-lg min-h-9 text-xs text-slate-600 font-mono flex-1 min-w-0" />
            </div>
            <div aria-live="polite" className="min-h-6 mb-2 text-xs text-rose-500">{share.status === 'creating' ? '生成中' : share.error?.message || (copyStatus === 'copy_failed' ? '复制失败' : '')}</div>
            {share.status === 'error' && !share.error?.terminal && <button type="button" onClick={() => { setCopyStatus('unchanged'); void share.retry(); }} className="min-h-11 px-5 mb-2 rounded-full bg-blue-50 text-blue-600 text-sm font-medium focus-visible:outline-blue-500">重试</button>}
            <button type="button" onClick={() => { void copy(); }} disabled={share.status !== 'ready' || !share.result} className="w-full min-h-12 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-200 active:scale-[0.98] transition-[background-color,transform] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">
                {share.status === 'creating' ? <><LoaderCircle size={18} className="animate-spin" />生成中</> : copyStatus === 'copied' ? <><Check size={18} />已复制</> : <><Copy size={18} />复制分享链接</>}
            </button>
        </div>
    </ShareDialogFrame>;
};

export const ShareModal: React.FC<ShareModalProps> = props => {
    try { getShareClientLocation(); }
    catch { return <ShareDialogFrame onClose={props.onClose}><p role="alert" className="px-8 py-24 text-center text-sm text-slate-500">分享暂不可用</p></ShareDialogFrame>; }
    return <ShareDialog key={String(props.song.song_id || props.song.id)} {...props} />;
};
