
import React, { useRef, useEffect } from 'react';
import { Search, Shirt, Bell, Settings } from 'lucide-react';
import { View } from '../types';
import { SearchPopup } from './SearchPopup';
import { UserProfilePopup } from './UserProfilePopup';

interface HeaderProps {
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
  const searchRef = useRef<HTMLDivElement>(null);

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
    if (e.key === 'Enter') {
        executeSearch();
        setIsSearchOpen(false); // Close on Enter
    }
  };

  return (
    <div className="h-16 flex items-center justify-between px-6 bg-gradient-to-r from-sky-100/80 via-indigo-50/40 to-white select-none z-[90] shrink-0 relative border-b border-indigo-50/50">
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
                  className="w-full bg-white/60 hover:bg-white focus:bg-white border-transparent focus:border-blue-300 border transition-[background-color,border-color,box-shadow] duration-200 rounded-full py-2 pl-10 pr-4 text-sm text-slate-700 outline-none placeholder:text-slate-400 shadow-sm"
              />
              <button 
                  onClick={() => executeSearch()}
                  className="absolute left-0 top-0 bottom-0 pl-3.5 pr-2 flex items-center justify-center text-slate-400 hover:text-blue-600 transition-colors cursor-pointer"
              >
                  <Search size={16} />
              </button>
              {isSearchOpen && (
                  <SearchPopup 
                      query={inputValue} 
                      onSelect={(term) => executeSearch(term)} 
                  />
              )}
          </div>
      </div>

      <div className="flex items-center justify-end gap-5 w-64 text-slate-500 relative">
          <div className="flex items-center gap-2 cursor-pointer hover:opacity-80 relative" onClick={() => setIsProfileOpen(!isProfileOpen)}>
              <img src="https://picsum.photos/id/64/40/40" className="w-7 h-7 rounded-full border border-slate-300" alt="Avatar" />
              <span className="text-xs font-medium text-slate-700">Alice</span>
          </div>
          {isProfileOpen && <UserProfilePopup onClose={() => setIsProfileOpen(false)} />}
          <div className="h-4 w-[1px] bg-slate-300"></div>
          <button className="hover:text-blue-600"><Shirt size={18} /></button>
          <button className="hover:text-blue-600"><Bell size={18} /></button>
          <button className="hover:text-blue-600"><Settings size={18} /></button>
      </div>
    </div>
  );
};
