
import React, { useEffect, useState } from 'react';
import { 
    Settings, 
    Crown, 
    ChevronRight, 
    Download, 
    Clock, 
    Heart, 
    LogOut, 
    Moon, 
    Volume2, 
    Wifi, 
    HardDrive,
    User,
    Shield
} from 'lucide-react';
import { apiClient } from '../../utils/apiClient';

import { SettingsModal } from '../SettingsModal';

interface MobileProfileProps {
    onNavigateDownloads: () => void;
    onNavigateHistory: () => void;
    onNavigateFavorites: () => void;
}

export const MobileProfile: React.FC<MobileProfileProps> = ({
    onNavigateDownloads,
    onNavigateHistory,
    onNavigateFavorites
}) => {
    const [profile, setProfile] = useState<{ id: string, username: string, nickname: string, vipLevel: number, role?: string } | null>(null);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);

    useEffect(() => {
        apiClient.getMe()
            .then(data => setProfile({
                id: data.user?.id || 'user',
                username: data.user?.username || 'user',
                nickname: data.user?.nickname || data.user?.username || '音乐爱好者',
                vipLevel: data.user?.vipLevel || 0,
                role: data.user?.role
            }))
            .catch(() => setProfile({ id: 'guest', username: 'guest', nickname: '音乐爱好者', vipLevel: 0, role: 'user' }));
    }, []);

    const user = profile || { nickname: '加载中...', vipLevel: 0 };

    return (
        <div className="pb-32 pt-14 px-4 bg-[#f2f4f6] min-h-full">
            
            {/* Header Title */}
            <div className="flex items-center justify-between mb-6 px-2">
                <h1 className="text-3xl font-black text-slate-800">Me</h1>
                <button onClick={() => setIsSettingsOpen(true)} className="p-2 bg-white rounded-full text-slate-400 hover:text-slate-800 shadow-sm transition-colors">
                    <Settings size={20} />
                </button>
            </div>

            {/* Profile Card */}
            <div className="bg-white rounded-[28px] p-6 shadow-xl shadow-slate-200/50 mb-6 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-bl from-blue-100 to-transparent rounded-bl-full opacity-50 pointer-events-none"></div>
                
                <div className="flex items-center gap-4 relative z-10">
                    <div className="w-16 h-16 rounded-full p-1 bg-gradient-to-tr from-blue-500 to-purple-500 shrink-0">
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
                            <span className="text-xs text-slate-400 font-medium">ID: 8839201</span>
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

            {/* Feature Grid */}
            <div className="grid grid-cols-2 gap-4 mb-8">
                <FeatureCard 
                    icon={Download} 
                    label="下载" 
                    sub="本地缓存" 
                    color="bg-emerald-100 text-emerald-600" 
                    onClick={onNavigateDownloads}
                />
                <FeatureCard 
                    icon={Clock} 
                    label="历史记录" 
                    sub="最近播放" 
                    color="bg-blue-100 text-blue-600" 
                    onClick={onNavigateHistory}
                />
                <FeatureCard 
                    icon={Heart} 
                    label="收藏" 
                    sub="我喜欢的音乐" 
                    color="bg-rose-100 text-rose-600" 
                    onClick={onNavigateFavorites}
                />
                <FeatureCard 
                    icon={HardDrive} 
                    label="云盘" 
                    sub="20GB 免费空间" 
                    color="bg-indigo-100 text-indigo-600" 
                    onClick={() => {}}
                />
            </div>

            {/* Settings List Group */}
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 px-2">偏好设置</h3>
            <div className="bg-white rounded-2xl overflow-hidden shadow-sm border border-slate-100 mb-8">
                <ListItem icon={Volume2} label="音质" value="高解析度" />
                <ListItem icon={Moon} label="深色模式" value="跟随系统" />
                <ListItem icon={Wifi} label="使用移动数据播放" toggle />
                <ListItem icon={Shield} label="隐私" />
            </div>

            <button 
                onClick={() => apiClient.logout()}
                className="w-full py-4 bg-white text-rose-500 font-bold rounded-2xl shadow-sm border border-slate-100 flex items-center justify-center gap-2 active:scale-[0.98] transition-transform">
                <LogOut size={18} /> 退出登录
            </button>

            <div className="text-center mt-8 mb-4">
                <p className="text-[10px] text-slate-300 font-bold uppercase tracking-widest">MuseCenter v3.7.0</p>
            </div>
            
            {isSettingsOpen && <SettingsModal user={profile} onClose={() => setIsSettingsOpen(false)} />}
        </div>
    );
};

const FeatureCard = ({ icon: Icon, label, sub, color, onClick }: any) => (
    <div 
        onClick={onClick}
        className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex flex-col gap-3 active:scale-[0.98] transition-transform cursor-pointer"
    >
        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${color}`}>
            <Icon size={20} />
        </div>
        <div>
            <div className="font-bold text-slate-800">{label}</div>
            <div className="text-[10px] text-slate-400 font-medium">{sub}</div>
        </div>
    </div>
);

const ListItem = ({ icon: Icon, label, value, toggle }: any) => (
    <div className="flex items-center justify-between p-4 border-b border-slate-50 last:border-0 active:bg-slate-50 transition-colors cursor-pointer">
        <div className="flex items-center gap-3">
            <div className="text-slate-400"><Icon size={18} /></div>
            <span className="text-sm font-bold text-slate-700">{label}</span>
        </div>
        <div className="flex items-center gap-2">
            {value && <span className="text-xs font-medium text-slate-400">{value}</span>}
            {toggle ? (
                <div className="w-10 h-6 bg-slate-200 rounded-full relative">
                    <div className="absolute left-1 top-1 w-4 h-4 bg-white rounded-full shadow-sm"></div>
                </div>
            ) : (
                <ChevronRight size={16} className="text-slate-300" />
            )}
        </div>
    </div>
);
