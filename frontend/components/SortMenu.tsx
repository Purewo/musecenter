
import React, { useState, useRef, useEffect } from 'react';
import { ArrowUpDown, Check, ArrowUp, ArrowDown } from 'lucide-react';
import { SortType, SortDirection } from '../hooks/useSongSort';

interface SortMenuProps {
  currentSort: SortType;
  sortDirection: SortDirection;
  onSort: (type: SortType) => void;
  customTriggerClass?: string;
}

export const SortMenu: React.FC<SortMenuProps> = ({ currentSort, sortDirection, onSort, customTriggerClass }) => {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const renderSortItem = (label: string, type: SortType) => {
    const isActive = currentSort === type;
    return (
        <div 
            className={`px-4 py-2.5 text-sm cursor-pointer hover:bg-slate-50 transition-colors flex items-center justify-between group ${isActive ? 'text-blue-600 font-medium' : 'text-slate-600'}`}
            onClick={() => {
                onSort(type);
                setIsOpen(false); 
            }}
        >
            <span>{label}</span>
            <div className="flex items-center gap-1">
                {isActive && type !== 'random' && type !== 'default' && (
                    sortDirection === 'asc' 
                    ? <ArrowUp size={14} className="text-blue-400" /> 
                    : <ArrowDown size={14} className="text-blue-400" />
                )}
                {isActive && <Check size={14} />}
            </div>
        </div>
    );
  };

  return (
    <div className="relative" ref={menuRef}>
        <button 
            className={customTriggerClass || `p-2 rounded-full transition-colors ${isOpen ? 'bg-slate-100 text-slate-800' : 'hover:bg-slate-100 text-slate-500'}`} 
            onClick={() => setIsOpen(!isOpen)}
            title="排序"
        >
            <ArrowUpDown size={18} />
        </button>
        
        {isOpen && (
            <div className="absolute top-full right-0 mt-2 w-40 bg-white rounded-xl shadow-xl border border-slate-100 py-1.5 z-30 animate-in fade-in zoom-in-95 duration-200 origin-top-right">
                {renderSortItem('默认排序', 'default')}
                <div className="h-[1px] bg-slate-50 my-1"></div>
                {renderSortItem('歌曲名', 'title')}
                {renderSortItem('歌手', 'artist')}
                {renderSortItem('时长', 'duration')}
                {renderSortItem('文件大小', 'size')}
                {renderSortItem('播放次数', 'playCount')}
                <div className="h-[1px] bg-slate-50 my-1"></div>
                {renderSortItem('随机排序', 'random')}
            </div>
        )}
    </div>
  );
};
