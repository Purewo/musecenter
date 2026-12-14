import type { useProfileCollections } from '../../hooks/useProfileCollections';
import type { CollectionKey } from '../../types';
import { ProfileCollectionGrid } from '../profile/ProfileCollectionGrid';

import React, { useEffect, useState } from 'react';
import { Settings, Crown, ChevronRight, LogOut } from 'lucide-react';
import { apiClient } from '../../utils/apiClient';
import { useSettingsNavigation } from '../../contexts/SettingsNavigationContext';
import { usePlaybackTransportMode } from '../../hooks/usePlaybackTransportMode';

interface MobileProfileProps {
    profileData: ReturnType<typeof useProfileCollections>;
    onProfileCollection: (key: CollectionKey) => void;
    onNavigateDownloads: () => void;
    onNavigateHistory: () => void;
    onNavigateFavorites: () => void;
}

export const MobileProfile: React.FC<MobileProfileProps> = ({
    profileData, onProfileCollection,
    onNavigateDownloads,
    onNavigateHistory,
    onNavigateFavorites
}) => {
    const [profile, setProfile] = useState<{ id: string, username: string, nickname: string, vipLevel: number, role?: string } | null>(null);
    const { isSettingsOpen, onOpenSettings } = useSettingsNavigation();
    const { isProxyEnabled, setProxyEnabled } = usePlaybackTransportMode();

    useEffect(() => {
        void profileData.refresh();
        if (profileData.session.status !== 'ready') return;
        let active = true;
        apiClient.getMe()
            .then(data => active && setProfile({
                id: data.user?.id || 'user',
                username: data.user?.username || 'user',
                nickname: data.user?.nickname || data.user?.username || '音乐爱好者',
                vipLevel: data.user?.vipLevel || 0,
                role: data.user?.role
            }))
            .catch(() => { if (active) setProfile(null); });
        return () => { active = false; };
    }, [profileData.session.generation, profileData.session.status]);

    const user = profile || { nickname: profileData.session.status === 'not_authenticated' ? '未登录' : profileData.session.status === 'loading' ? '加载中…' : '个人资料读取失败', vipLevel: 0 };

    return (
        <div className="pb-[calc(8rem+env(safe-area-inset-bottom))] pt-[calc(3.5rem+env(safe-area-inset-top))] px-4 bg-[#f2f4f6] min-h-full">
            
            {/* Header Title */}
            <div className="flex items-center justify-between mb-6 px-2">
                <h1 className="text-3xl font-black text-slate-800">Me</h1>
                <button type="button" aria-label="打开设置" title="设置" aria-haspopup="dialog" aria-expanded={isSettingsOpen}
                    onClick={onOpenSettings}
                    className="min-w-11 min-h-11 flex items-center justify-center bg-white rounded-full text-slate-400 hover:text-slate-800 active:bg-slate-50 shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
                    <Settings size={20} aria-hidden="true" />
                </button>
            </div>

            {/* Profile Card */}
            <div className="bg-white rounded-[28px] p-6 shadow-xl shadow-slate-200/50 mb-6 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-bl from-blue-100 to-transparent rounded-bl-full opacity-50 pointer-events-none"></div>
                
                <div className="flex items-center gap-4 relative z-10">
                    <div className="w-16 h-16 rounded-full p-1 bg-gradient-to-tr from-blue-500 to-blue-500 shrink-0">
                        <img 
                            src={`https://ui-avatars.com/api/?name=${user.nickname}&background=random`} 
                            alt="avatar" 
                            className="w-full h-full rounded-full border-2 border-white object-cover"
                        />
                    </div>
                    <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                            <h2 className="text-xl font-bold text-slate-800 truncate">{user.nickname}</h2>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="flex items-center gap-1 text-[10px] font-black bg-slate-900 text-amber-400 px-2 py-0.5 rounded-full uppercase tracking-wider">
                                <Crown size={10} fill="currentColor" /> SVIP {user.vipLevel}
                            </span>
                            <span className="text-xs text-slate-400 font-medium">ID: {profileData.session.identity?.userId || '—'}</span>
                        </div>
                    </div>
                    <ChevronRight size={20} className="text-slate-300" />
                </div>

                {/* Quick Stats Grid */}
                <div className="grid grid-cols-3 gap-2 mt-6 pt-6 border-t border-slate-50">
                    <div className="flex flex-col items-center gap-1">
                        <span className="text-lg font-black text-slate-800">248</span>
                        <span className="text-xs text-slate-400 font-bold">关注</span>
                    </div>
                    <div className="flex flex-col items-center gap-1 border-x border-slate-100">
                        <span className="text-lg font-black text-slate-800">12k</span>
                        <span className="text-xs text-slate-400 font-bold">粉丝</span>
                    </div>
                    <div className="flex flex-col items-center gap-1">
                        <span className="text-lg font-black text-slate-800">Lv.8</span>
                        <span className="text-xs text-slate-400 font-bold">等级</span>
                    </div>
                </div>
            </div>

            <ProfileCollectionGrid collections={profileData.collections} onNavigate={onProfileCollection} onRetry={() => { void profileData.refresh(); }} onRetryIdentity={() => { void profileData.retryIdentity(); }} includePurchased={false} />

            <h3 className="text-xs font-bold text-slate-400 tracking-wider mb-3 px-2">播放与网络</h3>
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 mb-8 p-4">
                <button type="button" role="switch" aria-checked={isProxyEnabled}
                    aria-labelledby="mobile-playback-transport-label" aria-describedby="mobile-playback-transport-hint"
                    onClick={() => setProxyEnabled(!isProxyEnabled)}
                    className="w-full min-h-11 flex items-center justify-between gap-4 text-left rounded-lg active:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
                    <span className="min-w-0">
                        <span id="mobile-playback-transport-label" className="block text-sm font-semibold text-slate-800">中转播放模式</span>
                        <span id="mobile-playback-transport-hint" className="block text-xs text-slate-500 mt-0.5 leading-relaxed">播放不畅时可尝试开启</span>
                    </span>
                    <span aria-hidden="true" className={`w-11 h-6 rounded-full shrink-0 p-0.5 transition-colors ${isProxyEnabled ? 'bg-blue-600' : 'bg-slate-200'}`}>
                        <span className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none ${isProxyEnabled ? 'translate-x-5' : 'translate-x-0'}`} />
                    </span>
                </button>
            </div>

            <button 
                onClick={() => apiClient.logout()}
                className="w-full py-4 bg-white text-rose-500 font-bold rounded-2xl shadow-sm border border-slate-100 flex items-center justify-center gap-2 active:scale-[0.98] transition-transform">
                <LogOut size={18} /> 退出登录
            </button>

            <div className="text-center mt-8 mb-4">
                <p className="text-[10px] text-slate-300 font-bold uppercase tracking-widest">MuseCenter v3.7.0</p>
            </div>
            

        </div>
    );
};
