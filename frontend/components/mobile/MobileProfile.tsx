import type { useProfileCollections } from '../../hooks/useProfileCollections';
import type { CollectionKey } from '../../types';
import { ProfileCollectionGrid } from '../profile/ProfileCollectionGrid';

import React, { useEffect, useState } from 'react';
import { Settings, Crown, ChevronRight, LogOut } from 'lucide-react';
import { apiClient, resolveFileUrl } from '../../utils/apiClient';
import { useSettingsNavigation } from '../../contexts/SettingsNavigationContext';
import { usePlaybackTransportMode } from '../../hooks/usePlaybackTransportMode';

interface MobileProfileUser {
    id: string;
    username?: string;
    nickname: string;
    vipLevel: number;
    role?: string;
    roles?: string[];
    avatarUrl?: string | null;
}

interface MobileProfileProps {
    profileData: ReturnType<typeof useProfileCollections>;
    onProfileCollection: (key: CollectionKey) => void;
    onNavigateDownloads: () => void;
    onNavigateHistory: () => void;
    onNavigateFavorites: () => void;
    profileOverride?: Partial<MobileProfileUser> | null;
    onOpenProfileEdit?: (user: { nickname: string; avatarUrl?: string | null }) => void;
    onOpenExternalSources?: () => void;
    externalSourceStatus?: { bound: boolean; online: boolean; label: string };
    canTransfer?: boolean;
    activeTransferCount?: number;
    onOpenTransfers?: () => void;
    onUserLoaded?: (user: MobileProfileUser | null) => void;
}

export const MobileProfile: React.FC<MobileProfileProps> = ({
    profileData, onProfileCollection,
    onNavigateDownloads,
    onNavigateHistory,
    onNavigateFavorites,
    profileOverride,
    onOpenProfileEdit,
    onOpenExternalSources,
    externalSourceStatus,
    canTransfer = false,
    activeTransferCount = 0,
    onOpenTransfers,
    onUserLoaded,
}) => {
    const [profile, setProfile] = useState<MobileProfileUser | null>(null);
    const { isSettingsOpen, onOpenSettings } = useSettingsNavigation();
    const { isProxyEnabled, setProxyEnabled } = usePlaybackTransportMode();

    useEffect(() => {
        void profileData.refresh();
        if (profileData.session.status !== 'ready') {
            onUserLoaded?.(null);
            return;
        }
        let active = true;
        apiClient.getMe()
            .then(data => {
                if (!active) return;
                const next: MobileProfileUser = {
                    id: data.user?.id || 'user',
                    username: data.user?.username || 'user',
                    nickname: data.user?.nickname || data.user?.username || '音乐爱好者',
                    vipLevel: data.user?.vipLevel || 0,
                    role: data.user?.role,
                    roles: (data.user as any)?.roles,
                    avatarUrl: (data.user as any)?.avatarUrl ?? null,
                };
                setProfile(next);
                onUserLoaded?.(next);
            })
            .catch(() => {
                if (active) {
                    setProfile(null);
                    onUserLoaded?.(null);
                }
            });
        return () => { active = false; };
    }, [profileData.session.generation, profileData.session.status]);

    const mergedProfile: MobileProfileUser | null = profile
        ? { ...profile, ...(profileOverride || {}) }
        : (profileOverride?.nickname ? {
            id: profileOverride.id || profileData.session.identity?.userId || 'user',
            nickname: profileOverride.nickname,
            vipLevel: profileOverride.vipLevel ?? 0,
            role: profileOverride.role,
            roles: profileOverride.roles,
            avatarUrl: profileOverride.avatarUrl ?? null,
        } : null);

    const user = mergedProfile || {
        nickname: profileData.session.status === 'not_authenticated'
            ? '未登录'
            : profileData.session.status === 'loading'
                ? '加载中…'
                : '个人资料读取失败',
        vipLevel: 0,
        avatarUrl: null,
    };

    const resolvedAvatar = user.avatarUrl && typeof resolveFileUrl === 'function'
        ? resolveFileUrl(user.avatarUrl)
        : (user.avatarUrl || '');
    const canEditProfile = profileData.session.status === 'ready' && Boolean(onOpenProfileEdit);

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
            <div
                data-testid="mobile-profile-card"
                onClick={() => {
                    if (canEditProfile) {
                        onOpenProfileEdit?.({ nickname: user.nickname, avatarUrl: user.avatarUrl });
                    }
                }}
                className={`bg-white rounded-[28px] p-6 shadow-xl shadow-slate-200/50 mb-6 relative overflow-hidden ${canEditProfile ? 'cursor-pointer active:scale-[0.99] transition-transform' : ''}`}
            >
                <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-bl from-blue-100 to-transparent rounded-bl-full opacity-50 pointer-events-none"></div>

                <div className="flex items-center gap-4 relative z-10">
                    <div className="w-16 h-16 rounded-full p-1 bg-gradient-to-tr from-blue-500 to-blue-500 shrink-0">
                        {resolvedAvatar ? (
                            <img
                                src={resolvedAvatar}
                                alt="avatar"
                                className="w-full h-full rounded-full border-2 border-white object-cover"
                            />
                        ) : (
                            <div className="w-full h-full rounded-full border-2 border-white bg-blue-50 text-blue-600 flex items-center justify-center text-xl font-black">
                                {(user.nickname || 'M').slice(0, 1).toUpperCase()}
                            </div>
                        )}
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                            <h2 className="text-xl font-bold text-slate-800 truncate">{user.nickname}</h2>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="flex items-center gap-1 text-[10px] font-black bg-slate-900 text-amber-400 px-2 py-0.5 rounded-full uppercase tracking-wider">
                                <Crown size={10} fill="currentColor" /> SVIP {user.vipLevel}
                            </span>
                            {canEditProfile && (
                                <span className="text-xs text-blue-500 font-semibold">点击编辑资料</span>
                            )}
                        </div>
                    </div>
                    <ChevronRight size={20} className="text-slate-300 shrink-0" />
                </div>
            </div>

            <ProfileCollectionGrid collections={profileData.collections} onNavigate={onProfileCollection} onRetry={() => { void profileData.refresh(); }} onRetryIdentity={() => { void profileData.retryIdentity(); }} includePurchased={false} />

            {/* External Sources & Cloud Transfers Entries */}
            {(onOpenExternalSources || (canTransfer && onOpenTransfers)) && (
                <>
                    <h3 className="text-xs font-bold text-slate-400 tracking-wider mb-3 px-2">扩展与云端</h3>
                    <div className="bg-white rounded-2xl shadow-sm border border-slate-100 mb-6 divide-y divide-slate-100 overflow-hidden">
                        {onOpenExternalSources && (
                            <button
                                type="button"
                                data-testid="mobile-open-external-sources"
                                onClick={onOpenExternalSources}
                                className="w-full min-h-12 px-4 py-3.5 flex items-center justify-between gap-3 text-left active:bg-slate-50 transition-colors"
                            >
                                <div className="min-w-0">
                                    <div className="text-sm font-semibold text-slate-800">外部音乐源</div>
                                    <div className="text-xs text-slate-500 mt-0.5">在线搜索、授权试听与评论服务</div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    {externalSourceStatus && (
                                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                            !externalSourceStatus.bound
                                                ? 'bg-slate-100 text-slate-500'
                                                : externalSourceStatus.online
                                                    ? 'bg-emerald-50 text-emerald-600'
                                                    : 'bg-rose-50 text-rose-500'
                                        }`}>
                                            {externalSourceStatus.label}
                                        </span>
                                    )}
                                    <ChevronRight size={18} className="text-slate-300" />
                                </div>
                            </button>
                        )}
                        {canTransfer && onOpenTransfers && (
                            <button
                                type="button"
                                data-testid="mobile-open-cloud-transfers"
                                onClick={onOpenTransfers}
                                className="w-full min-h-12 px-4 py-3.5 flex items-center justify-between gap-3 text-left active:bg-slate-50 transition-colors"
                            >
                                <div className="min-w-0">
                                    <div className="text-sm font-semibold text-slate-800">云端转存队列</div>
                                    <div className="text-xs text-slate-500 mt-0.5">查看转存进度、失败重试与入库播放</div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    {activeTransferCount > 0 && (
                                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 text-[11px] font-bold">
                                            {activeTransferCount} 进行中
                                        </span>
                                    )}
                                    <ChevronRight size={18} className="text-slate-300" />
                                </div>
                            </button>
                        )}
                    </div>
                </>
            )}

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
