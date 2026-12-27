import { useSettingsNavigation } from '../contexts/SettingsNavigationContext';
import { suggestionKey, useSuggestionSelection } from './SearchSuggestionRows';
import { useRankedSearch } from '../hooks/useRankedSearch';
import type { useProfileCollections } from '../hooks/useProfileCollections';
import type { CollectionKey } from '../types';

import React, { useRef, useEffect, useState } from 'react';
import { apiClient, resolveFileUrl } from '../utils/apiClient';
import { accountSession } from '../utils/accountSession';
import { Search, Shirt, Bell, Settings } from 'lucide-react';
import { View } from '../types';
import { SearchPopup } from './SearchPopup';
import { UserProfilePopup } from './UserProfilePopup';

interface HeaderProps {
  profileData: ReturnType<typeof useProfileCollections>;
  onProfileCollection: (key: CollectionKey) => void;
  currentView: View;
  onNavigate: (view: View) => void;
  inputValue: string;
  setInputValue: (val: string) => void;
  isSearchOpen: boolean;
  setIsSearchOpen: (val: boolean) => void;
  executeSearch: (term?: string) => void;
  isProfileOpen: boolean;
  setIsProfileOpen: (val: boolean) => void;
}

export const Header: React.FC<HeaderProps> = ({
  profileData,
  onProfileCollection,
  currentView,
  onNavigate,
  inputValue,
  setInputValue,
  isSearchOpen,
  setIsSearchOpen,
  executeSearch,
  isProfileOpen,
  setIsProfileOpen
}) => {
  const { onOpenSettings } = useSettingsNavigation();
  const ranked = useRankedSearch('suggest');
  const selection = useSuggestionSelection(ranked.suggestions);
  const selectSuggestion = (item: (typeof ranked.suggestions)[number]) => { ranked.selectSuggestion(item); setIsSearchOpen(false); };
  useEffect(() => { ranked.query(inputValue); }, [inputValue, ranked.query]);
  const searchRef = useRef<HTMLDivElement>(null);
  const [headerProfile, setHeaderProfile] = useState<{ nickname: string; avatarUrl: string | null } | null>(null);
  useEffect(() => {
      const captured = profileData.session;
      const controller = new AbortController();
      setHeaderProfile(null);
      if (captured.status === 'ready') {
          apiClient.getMe(controller.signal).then(res => {
              if (!controller.signal.aborted && accountSession.isCurrent(captured)) {
                  setHeaderProfile({ nickname: res.user.nickname, avatarUrl: (res.user as any).avatarUrl ?? null });
              }
          }).catch(() => {});
      }
      return () => controller.abort();
  }, [profileData.session.generation, profileData.session.status]);
  useEffect(() => {
      const onUpdated = (e: Event) => {
          const detail = (e as CustomEvent).detail;
          if (detail) setHeaderProfile({ nickname: detail.nickname, avatarUrl: detail.avatarUrl ?? null });
      };
      window.addEventListener('profile:updated', onUpdated);
      return () => window.removeEventListener('profile:updated', onUpdated);
  }, []);

  // Close search popup when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setIsSearchOpen(false);
      }
    };

    if (isSearchOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isSearchOpen, setIsSearchOpen]);

  const handleSearchKeyDown = (e: React.KeyboardEvent) => {
    suggestionKey(e, isSearchOpen ? ranked.suggestions : [], selection.index, index => { selection.move(index); setIsSearchOpen(true); }, selectSuggestion, () => { executeSearch(); setIsSearchOpen(false); }, () => setIsSearchOpen(false));
  };

  return (
    <div className="h-16 flex items-center justify-between px-6 bg-gradient-to-r from-sky-100/80 via-blue-50/40 to-white select-none z-[90] shrink-0 relative border-b border-blue-50/50">
      {/* Left Spacer (Arrows Removed) */}
      <div className="w-64 flex items-center gap-4 pl-2">
      </div>

      <div className="flex-1 max-w-xl mx-auto z-50">
          <div ref={searchRef} className="relative group">
              {/* Optimization: removed transition-all, replaced with transition-[background-color,border-color,box-shadow] */}
              <input
                  type="text"
                  placeholder="搜索音乐..."
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onFocus={() => setIsSearchOpen(true)}
                  onKeyDown={handleSearchKeyDown}
                  onCompositionStart={ranked.compositionStart}
                  onCompositionEnd={e => ranked.compositionEnd(e.currentTarget.value)}
                  className="w-full bg-white/60 hover:bg-white focus:bg-white border-transparent focus:border-blue-300 border transition-[background-color,border-color,box-shadow] duration-200 rounded-full py-2 pl-10 pr-4 text-sm text-slate-700 outline-none placeholder:text-slate-400 shadow-sm"
              />
              <button
                  onClick={() => executeSearch()}
                  className="absolute left-0 top-0 bottom-0 pl-3.5 pr-2 flex items-center justify-center text-slate-400 hover:text-blue-600 transition-colors cursor-pointer"
              >
                  <Search size={16} />
              </button>
              {isSearchOpen && (
                  <SearchPopup ranked={ranked} activeIndex={selection.index} onSelectSuggestion={selectSuggestion}
                      query={inputValue}
                      onSelect={(term) => executeSearch(term)}
                  />
              )}
          </div>
      </div>

      <div className="flex items-center justify-end gap-5 w-64 text-slate-500 relative">
          <div className="flex items-center gap-2 cursor-pointer hover:opacity-80 relative" onClick={() => setIsProfileOpen(!isProfileOpen)}>
              {headerProfile?.avatarUrl ? (
                  <img src={resolveFileUrl(headerProfile.avatarUrl)} className="w-7 h-7 rounded-full border border-white/80 shadow-sm object-cover bg-slate-100" alt="Avatar" />
              ) : (
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shadow-sm ring-1 ring-white/60">
                      {(headerProfile?.nickname || '净').slice(0, 1).toUpperCase()}
                  </div>
              )}
              <span className="text-xs font-medium text-slate-700 max-w-[96px] truncate">{headerProfile?.nickname || '个人资料'}</span>
          </div>
          {isProfileOpen && <UserProfilePopup key={profileData.session.generation} data={profileData} onCollection={onProfileCollection} onClose={() => setIsProfileOpen(false)} />}
          <div className="h-4 w-[1px] bg-slate-300"></div>
          <button className="hover:text-blue-600"><Shirt size={18} /></button>
          <button className="hover:text-blue-600"><Bell size={18} /></button>
          <button type="button" aria-label="设置" aria-haspopup="dialog" onClick={() => { setIsProfileOpen(false); setIsSearchOpen(false); onOpenSettings(); }} className="hover:text-blue-600 focus-visible:outline-blue-500 rounded"><Settings size={18} /></button>
      </div>
    </div>
  );
};
