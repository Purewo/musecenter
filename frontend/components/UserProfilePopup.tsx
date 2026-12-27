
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
  Loader2,
  Camera,
  Edit3
} from 'lucide-react';
import { apiClient, resolveFileUrl } from '../utils/apiClient';
import { ProfileEditModal } from './profile/ProfileEditModal';
import { accountSession } from '../utils/accountSession';
import { ProfileCollectionGrid } from './profile/ProfileCollectionGrid';
import type { useProfileCollections } from '../hooks/useProfileCollections';
import type { CollectionKey } from '../types';


import { useSettingsNavigation } from '../contexts/SettingsNavigationContext';

export const UserProfilePopup: React.FC<{ onClose: () => void; data: ReturnType<typeof useProfileCollections>; onCollection: (key: CollectionKey) => void }> = ({ onClose, data, onCollection }) => {
  const [profile, setProfile] = useState<{ id: string, username: string, nickname: string, vipLevel: number, role?: string, avatarUrl?: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const { onOpenSettings } = useSettingsNavigation();

  const [profileError, setProfileError] = useState<string | null>(null);
  useEffect(() => {
      void data.refresh();
      const captured = data.session;
      const controller = new AbortController();
      setProfile(null); setProfileError(null); setLoading(captured.status === 'ready');
      if (captured.status === 'ready') apiClient.getMe(controller.signal).then(result => {
          if (!controller.signal.aborted && accountSession.isCurrent(captured) && result.user.id === captured.identity?.userId) setProfile(result.user as any);
      }).catch(() => { if (!controller.signal.aborted) setProfileError('资料读取失败'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
      return () => controller.abort();
  }, [data.session.generation, data.session.status]);
  useEffect(() => {
      const onUpdated = (e: Event) => {
          const detail = (e as CustomEvent).detail;
          if (detail) setProfile(prev => ({ ...(prev || { id: detail.id, username: '', vipLevel: detail.vipLevel ?? 0 }), nickname: detail.nickname, avatarUrl: detail.avatarUrl }));
      };
      window.addEventListener('profile:updated', onUpdated);
      return () => window.removeEventListener('profile:updated', onUpdated);
  }, []);
  const user = profile || { id: data.session.identity?.userId || '', nickname: loading || data.session.status === 'loading' ? '加载中…' : profileError || (data.session.status === 'error' ? '账号验证失败' : '未登录'), vipLevel: 0, avatarUrl: null };
  const avatarSrc = user.avatarUrl ? resolveFileUrl(user.avatarUrl) : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.nickname)}&background=random`;

  return (
    <>
    {/* Backdrop for clicking outside */}
    <div className="fixed inset-0 z-[55]" onClick={onClose}></div>

    <div className="absolute top-14 right-0 w-[340px] max-w-[calc(100vw-1.5rem)] bg-white rounded-xl shadow-2xl border border-slate-100 z-[60] overflow-hidden animate-in fade-in zoom-in-95 duration-200 origin-top-right select-none">

      {/* Header Info */}
      <div className="p-5 pb-2">
        <div className="flex items-start justify-between mb-3">
           <div className="flex gap-4">
              <button type="button" onClick={() => profile && setEditOpen(true)} title="编辑个人资料" aria-label="编辑头像与昵称" className="relative shrink-0 group rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500">
                 <img src={avatarSrc} alt="Avatar" className="w-14 h-14 rounded-full border-2 border-white shadow-sm object-cover bg-slate-100" />
                 {profile && (
                     <span className="absolute inset-0 rounded-full bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                         <Camera size={16} />
                     </span>
                 )}
              </button>
              <div>
                 <div className="flex items-center gap-1.5 mb-2 mt-0.5">
                    <button type="button" onClick={() => profile && setEditOpen(true)} className="text-lg font-bold text-slate-800 hover:text-blue-600 transition-colors inline-flex items-center gap-1">
                        <span>{user.nickname}</span>
                        {profile && <Edit3 size={12} className="text-slate-400" />}
                    </button>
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
              <button type="button" aria-label="设置" aria-haspopup="dialog" onClick={() => { onOpenSettings(); onClose(); }} className="hover:text-slate-600 transition-colors bg-slate-100 p-1.5 rounded-full text-slate-500"><Settings size={18} /></button>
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

      <ProfileCollectionGrid collections={data.collections} onNavigate={onCollection} onRetry={() => { void data.refresh(); }} onRetryIdentity={() => { void data.retryIdentity(); }} />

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

    <ProfileEditModal
        isOpen={editOpen}
        initialNickname={profile?.nickname || ''}
        initialAvatarUrl={profile?.avatarUrl ?? null}
        onClose={() => setEditOpen(false)}
        onSaved={updated => setProfile(prev => ({ ...(prev || { id: updated.id, username: '', vipLevel: updated.vipLevel }), nickname: updated.nickname, avatarUrl: updated.avatarUrl }))}
    />

    </>
  );
};

const FooterLink = ({ label, onClick }: { label: string, onClick?: () => void }) => (
   <div className="flex-1 hover:bg-slate-100 py-4 text-center cursor-pointer transition-colors hover:text-slate-800" onClick={onClick}>
      {label}
   </div>
);
