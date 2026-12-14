import React from 'react';
import { Heart, Music, Clock, Download, Cloud, ShoppingBag } from 'lucide-react';
import type { CollectionKey, CollectionState } from '../../types';

export const collectionCaption = (state: CollectionState): string => {
    switch (state.status) {
        case 'ready': return String(state.count);
        case 'loading': return '加载中';
        case 'not_authenticated': return '未登录';
        case 'error': return '加载失败 · 重试';
        case 'unavailable': return '不可获取';
    }
};

const entries: { key: CollectionKey; label: string; icon: React.ReactNode }[] = [
    { key: 'favorites', label: '我喜欢的音乐', icon: <Heart size={24} className="text-red-500 fill-red-500 drop-shadow-sm" /> },
    { key: 'playlists', label: '我的歌单', icon: <div className="bg-slate-800 text-white p-1 rounded-md shadow-sm"><Music size={16} /></div> },
    { key: 'history', label: '最近播放', icon: <div className="bg-slate-800 text-white p-1 rounded-full shadow-sm"><Clock size={16} /></div> },
    { key: 'downloads', label: '本地下载', icon: <div className="bg-slate-800 text-white p-1 rounded-md shadow-sm"><Download size={16} /></div> },
    { key: 'cloud', label: '云盘', icon: <Cloud size={24} className="text-slate-600 fill-slate-100" /> },
];

export interface ProfileCollectionGridProps {
    collections: Record<CollectionKey, CollectionState>;
    onNavigate: (key: CollectionKey) => void;
    onRetry: () => void;
    onRetryIdentity: () => void;
    includePurchased?: boolean;
}

export const ProfileCollectionGrid: React.FC<ProfileCollectionGridProps> = ({ collections, onNavigate, onRetry, onRetryIdentity, includePurchased = true }) => (
    <>
        <div className="grid grid-cols-3 gap-y-6 gap-x-2 px-4 mb-4">
            {entries.map(({ key, label, icon }) => {
                const state = collections[key];
                const detail = state.error || (key === 'cloud' ? '共享云盘视图；个人数量不可获取' : key === 'downloads' ? '当前账号在本浏览器的已确认保存记录；不代表本机所有文件' : label);
                return <button type="button" key={key} title={detail} aria-label={`${label}，${collectionCaption(state)}`} disabled={state.status === 'loading'} onClick={() => {
                    if (state.status === 'not_authenticated') onRetryIdentity();
                    else if (state.status === 'error') onRetry();
                    else onNavigate(key);
                }} className="flex min-h-20 min-w-0 flex-col items-center justify-center gap-1.5 rounded-lg group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60">
                    <span className="mb-0.5 transform group-hover:-translate-y-1 transition-transform duration-200">{icon}</span>
                    <span className="text-xs text-slate-700 font-medium group-hover:text-blue-600">{label}</span>
                    <span aria-live="polite" className={`text-[10px] ${state.status === 'error' ? 'text-rose-500' : 'text-slate-400'}`}>{collectionCaption(state)}</span>
                </button>;
            })}
            {includePurchased && <div className="flex flex-col items-center justify-center gap-1.5 cursor-pointer group">
                <div className="mb-0.5 transform group-hover:-translate-y-1 transition-transform duration-200"><div className="bg-slate-800 text-white p-1 rounded-md shadow-sm"><ShoppingBag size={16} /></div></div>
                <div className="text-xs text-slate-700 font-medium group-hover:text-blue-600">已购</div>
                <div className="text-[10px] text-slate-400 group-hover:text-blue-400">0</div>
            </div>}
        </div>
        <div className="px-4 pb-4 space-y-1 text-[10px] leading-relaxed text-slate-400">
            <p>云盘为共享视图，个人数量不可获取。</p>
            <p>下载仅统计本浏览器已确认保存的记录；无法确认的浏览器交接不计入。</p>
        </div>
    </>
);
