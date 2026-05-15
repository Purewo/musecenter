
import React, { useEffect, useState } from 'react';
import { 
  Settings, 
  BarChart2, 
  UserPlus, 
  Heart, 
  Music, 
  Clock, 
  Download, 
  Cloud, 
  ShoppingBag,
  ChevronRight,
  Gem,
  Coins,
  Loader2
} from 'lucide-react';
import { apiClient } from '../utils/apiClient';

import { SettingsModal } from './SettingsModal';

export const UserProfilePopup: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [profile, setProfile] = useState<{ id: string, username: string, nickname: string, vipLevel: number, role?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  useEffect(() => {
      apiClient.getMe()
        .then(data => setProfile({
            id: data.user?.id || 'user',
            username: data.user?.username || 'user',
            nickname: data.user?.nickname || data.user?.username || 'User',
            vipLevel: data.user?.vipLevel || 0,
            role: data.user?.role
        }))
        .catch(console.error)
        .finally(() => setLoading(false));
  }, []);

  if (loading) {
      return (
        <>
        <div className="fixed inset-0 z-[55]" onClick={onClose}></div>
        <div className="absolute top-14 right-0 w-[340px] bg-white rounded-xl shadow-2xl border border-slate-100 z-[60] p-8 flex justify-center animate-in fade-in zoom-in-95 duration-200 origin-top-right">
            <Loader2 className="animate-spin text-slate-300" />
        </div>
        </>
      );
  }

  const user = profile || { id: 'guest', nickname: '游客', vipLevel: 0 };

  return (
    <>
    {/* Backdrop for clicking outside */}
    <div className="fixed inset-0 z-[55]" onClick={onClose}></div>
    
    <div className="absolute top-14 right-0 w-[340px] bg-white rounded-xl shadow-2xl border border-slate-100 z-[60] overflow-hidden animate-in fade-in zoom-in-95 duration-200 origin-top-right select-none">
      
      {/* Header Info */}
      <div className="p-5 pb-2">
        <div className="flex items-start justify-between mb-3">
           <div className="flex gap-4">
              <div className="relative shrink-0">
                 <img src={`https://ui-avatars.com/api/?name=${user.nickname}&background=random`} alt="Avatar" className="w-14 h-14 rounded-full border-2 border-white shadow-sm" />
              </div>
              <div>
                 <div className="flex items-center gap-1.5 mb-2 mt-0.5">
                    <span className="text-lg font-bold text-slate-800">{user.nickname}</span>
                    <div className="bg-sky-500 text-white p-[1px] rounded-full" title="Verified">
                       <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                    </div>
                    <span className="text-[10px] bg-gradient-to-r from-amber-700 to-amber-900 text-amber-100 px-1.5 rounded-[3px] border border-amber-800/50 font-black italic tracking-tighter shadow-sm transform -skew-x-12">
                        SVIP{user.vipLevel}
                    </span>
                 </div>
                 <div className="flex items-center gap-4 text-xs text-slate-500 font-medium">
                    <span className="hover:text-blue-600 cursor-pointer transition-colors">8 <span className="text-slate-400 font-normal">关注</span></span>
                    <div className="w-[1px] h-2 bg-slate-200"></div>
                    <span className="hover:text-blue-600 cursor-pointer transition-colors">0 <span className="text-slate-400 font-normal">粉丝</span></span>
                    <div className="w-[1px] h-2 bg-slate-200"></div>
                    <span className="hover:text-blue-600 cursor-pointer transition-colors flex items-center gap-1"><UserPlus size={12}/> 好友</span>
                 </div>
              </div>
           </div>
           
           <div className="flex gap-3 text-slate-300">
              <button onClick={() => setIsSettingsOpen(true)} className="hover:text-slate-600 transition-colors bg-slate-100 p-1.5 rounded-full text-slate-500"><Settings size={18} /></button>
           </div>
        </div>
      </div>

      {/* VIP & Coins Cards */}
      <div className="grid grid-cols-2 gap-3 px-4 mb-6">
         <div className="bg-gradient-to-br from-orange-50 via-orange-50/50 to-white border border-orange-100/50 rounded-lg p-3 cursor-pointer hover:shadow-md hover:shadow-orange-100/50 transition-all group">
            <div className="flex items-center gap-1.5 text-amber-600 font-bold text-sm mb-1">
               <div className="bg-amber-100 p-0.5 rounded-full"><Gem size={10} className="fill-amber-600" /></div> 会员中心
            </div>
            <div className="text-[10px] text-slate-400 mb-2 scale-90 origin-left">26-12-5 超级会员过期</div>
            <div className="text-xs text-amber-500 font-bold flex items-center group-hover:translate-x-1 transition-transform">
               续费SVIP <ChevronRight size={12} />
            </div>
         </div>
         <div className="bg-gradient-to-br from-orange-50 via-orange-50/50 to-white border border-orange-100/50 rounded-lg p-3 cursor-pointer hover:shadow-md hover:shadow-orange-100/50 transition-all group">
            <div className="flex items-center gap-1.5 text-amber-600 font-bold text-sm mb-1">
                <div className="bg-amber-100 p-0.5 rounded-full"><Coins size={10} className="fill-amber-600" /></div> 金币中心
            </div>
            <div className="text-[10px] text-slate-400 mb-2 scale-90 origin-left">做任务领现金</div>
            <div className="text-xs text-amber-500 font-bold flex items-center group-hover:translate-x-1 transition-transform">
               0 金币 <ChevronRight size={12} />
            </div>
         </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-3 gap-y-6 gap-x-2 px-4 mb-6">
         <GridItem icon={<Heart size={24} className="text-red-500 fill-red-500 drop-shadow-sm" />} label="我喜欢的音乐" count="492" />
         <GridItem icon={<div className="bg-slate-800 text-white p-1 rounded-md shadow-sm"><Music size={16} /></div>} label="我的歌单" count="20" />
         <GridItem icon={<div className="bg-slate-800 text-white p-1 rounded-full shadow-sm"><Clock size={16} /></div>} label="最近播放" count="1000" />
         
         <GridItem icon={<div className="bg-slate-800 text-white p-1 rounded-md shadow-sm"><Download size={16} /></div>} label="本地与下载" count="102" />
         <GridItem icon={<Cloud size={24} className="text-slate-600 fill-slate-100" />} label="云盘" count="292" />
         <GridItem icon={<div className="bg-slate-800 text-white p-1 rounded-md shadow-sm"><ShoppingBag size={16} /></div>} label="已购" count="0" />
      </div>

      {/* Footer Links */}
      <div className="border-t border-slate-100 flex items-center text-xs text-slate-500 bg-slate-50/80">
          <FooterLink label="个人主页" />
          <div className="w-[1px] h-3 bg-slate-200"></div>
          <FooterLink label="消息中心" />
          <div className="w-[1px] h-3 bg-slate-200"></div>
          <div className="flex-1 hover:bg-slate-100 py-4 text-center cursor-pointer relative transition-colors">
             音乐圈
             <span className="absolute top-4 right-3 w-1.5 h-1.5 bg-red-500 rounded-full border border-white"></span>
          </div>
          <div className="w-[1px] h-3 bg-slate-200"></div>
          <FooterLink label="退出登录" onClick={() => apiClient.logout()} />
      </div>

    </div>

    {isSettingsOpen && <SettingsModal user={profile} onClose={() => setIsSettingsOpen(false)} />}
    </>
  );
};

const GridItem = ({ icon, label, count }: { icon: React.ReactNode, label: string, count: string }) => (
  <div className="flex flex-col items-center justify-center gap-1.5 cursor-pointer group">
     <div className="mb-0.5 transform group-hover:-translate-y-1 transition-transform duration-200">{icon}</div>
     <div className="text-xs text-slate-700 font-medium group-hover:text-blue-600 transition-colors">{label}</div>
     <div className="text-[10px] text-slate-400 group-hover:text-blue-400 transition-colors">{count}</div>
  </div>
);

const FooterLink = ({ label, onClick }: { label: string, onClick?: () => void }) => (
   <div className="flex-1 hover:bg-slate-100 py-4 text-center cursor-pointer transition-colors hover:text-slate-800" onClick={onClick}>
      {label}
   </div>
);
