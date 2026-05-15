
import React, { useEffect, useState, useRef } from 'react';
import { Calendar, BarChart2, LayoutGrid, Disc, Trash2, ChevronDown, Search, Flame, Clock, Sparkles, ArrowRight } from 'lucide-react';
import { apiClient } from '../utils/apiClient';

interface SearchPopupProps {
    query: string;
    onSelect: (val: string) => void;
}

export const SearchPopup: React.FC<SearchPopupProps> = ({ query, onSelect }) => {
  const [hotSearch, setHotSearch] = useState<{ rank: number, keyword: string, trend: string }[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loadingSuggest, setLoadingSuggest] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fetch Hot Search on mount
  useEffect(() => {
      apiClient.getHotSearch()
        .then(data => {
            // API client returns unwrapped data
            setHotSearch(Array.isArray(data) ? data : []);
        })
        .catch(err => {
            // Silently fail or set mock hot search
            setHotSearch([
                { rank: 1, keyword: "Demo Hit 1", trend: "2M" },
                { rank: 2, keyword: "Offline Mode", trend: "1.5M" },
                { rank: 3, keyword: "Pop Music", trend: "900k" }
            ]);
        });
  }, []);

  // Fetch Suggestions when query changes
  useEffect(() => {
      if (!query.trim()) {
          setSuggestions([]);
          return;
      }

      if (debounceRef.current) clearTimeout(debounceRef.current);

      setLoadingSuggest(true);
      debounceRef.current = setTimeout(() => {
          apiClient.getSearchSuggestions(query)
            .then(data => {
                setSuggestions(data.keywords || []);
            })
            .catch(err => {
                // Mock suggestions on failure
                setSuggestions([
                    `${query} Remix`,
                    `${query} Live`,
                    `${query} Cover`,
                    `Best of ${query}`
                ]);
            })
            .finally(() => setLoadingSuggest(false));
      }, 300); // 300ms debounce

      return () => {
          if (debounceRef.current) clearTimeout(debounceRef.current);
      };
  }, [query]);

  // --- RENDER 1: Suggestions List (When user is typing) ---
  if (query.trim()) {
      return (
        <div className="absolute top-full left-0 w-full mt-3 bg-white/80 backdrop-blur-2xl rounded-2xl shadow-[0_10px_40px_-10px_rgba(0,0,0,0.1)] border border-white/50 p-2 z-50 animate-in fade-in slide-in-from-top-2 duration-200 origin-top select-none overflow-hidden ring-1 ring-black/5">
            <div className="px-4 py-2.5 text-xs font-bold text-slate-400 border-b border-slate-100/50 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5"><Sparkles size={12} className="text-blue-500" /> 搜索建议</span>
                {loadingSuggest && <span className="animate-pulse text-blue-500">搜索中...</span>}
            </div>
            {suggestions.length === 0 && !loadingSuggest ? (
                <div className="p-6 text-center text-slate-400 text-sm font-medium">未找到匹配项</div>
            ) : (
                <div className="flex flex-col gap-1">
                    {suggestions.map((keyword, idx) => (
                        <div 
                            key={idx}
                            onClick={() => onSelect(keyword)}
                            className="group/item flex items-center justify-between px-3 py-2.5 cursor-pointer rounded-xl transition-all duration-300 hover:bg-blue-50 border border-transparent hover:border-blue-100/50"
                        >
                            {/* NOTE: overflow-hidden removed from this inner flex container to prevent clipping the scaled icon */}
                            <div className="flex items-center gap-3.5 min-w-0 flex-1">
                                <div className="w-9 h-9 rounded-full bg-blue-100/50 flex items-center justify-center text-blue-500 transition-all duration-300 group-hover/item:bg-blue-500 group-hover/item:text-white group-hover/item:scale-105 shadow-sm group-hover/item:shadow-blue-200 shrink-0">
                                    <Search size={16} strokeWidth={2.5} />
                                </div>
                                <span className="text-sm font-medium text-slate-600 group-hover/item:text-blue-600 transition-colors truncate">
                                    {keyword}
                                </span>
                            </div>
                            <ArrowRight size={16} className="text-blue-400 opacity-0 -translate-x-2 group-hover/item:opacity-100 group-hover/item:translate-x-0 transition-all duration-300 shrink-0" />
                        </div>
                    ))}
                </div>
            )}
        </div>
      );
  }

  // --- RENDER 2: Default View (History & Hot) ---
  return (
    <div className="absolute top-full left-0 w-full mt-3 bg-white/90 backdrop-blur-2xl rounded-2xl shadow-[0_20px_50px_-12px_rgba(0,0,0,0.15)] border border-white/60 p-5 z-50 animate-in fade-in zoom-in-95 duration-200 origin-top select-none ring-1 ring-black/5">
        
        {/* Quick Actions */}
        <div className="grid grid-cols-4 gap-2 mb-6">
            {[
                { label: '每日推荐', icon: Calendar, color: 'text-red-500', bg: 'bg-red-50 hover:bg-red-100' },
                { label: '排行榜', icon: BarChart2, color: 'text-sky-500', bg: 'bg-sky-50 hover:bg-sky-100' },
                { label: '曲风', icon: LayoutGrid, color: 'text-indigo-500', bg: 'bg-indigo-50 hover:bg-indigo-100' },
                { label: '最新上架', icon: Disc, color: 'text-emerald-500', bg: 'bg-emerald-50 hover:bg-emerald-100' },
            ].map((item, i) => (
                <div key={i} className="flex flex-col items-center gap-2 cursor-pointer group">
                    <div className={`p-3.5 ${item.bg} ${item.color} rounded-2xl transition-all duration-300 group-hover:scale-110 shadow-sm group-hover:shadow-md`}>
                        <item.icon size={20} />
                    </div>
                    <span className="text-[10px] font-bold text-slate-500 group-hover:text-slate-700 transition-colors">{item.label}</span>
                </div>
            ))}
        </div>

        {/* History (Static for now, could be dynamic later) */}
        <div className="mb-6">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-3 px-1">
                <span className="font-bold text-slate-700 flex items-center gap-1.5"><Clock size={14} className="text-slate-400"/> 搜索历史</span>
                <button className="p-1.5 hover:bg-red-50 text-slate-300 hover:text-red-500 rounded-full transition-all">
                    <Trash2 size={14} />
                </button>
            </div>
            <div className="flex flex-wrap gap-2">
                 {['雪花', '笑傲江湖', '科目三'].map((tag, i) => (
                     <span 
                        key={i} 
                        onClick={() => onSelect(tag)}
                        className="px-3.5 py-1.5 bg-slate-100/80 hover:bg-slate-200 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer transition-all border border-transparent hover:border-slate-300/50"
                     >
                        {tag}
                     </span>
                 ))}
            </div>
        </div>

        {/* Hot Search */}
        <div>
             <div className="flex items-center gap-2 text-xs font-bold mb-3 px-1">
                 <div className="flex items-center gap-1.5 text-orange-500">
                    <Flame size={16} className="fill-current animate-pulse" />
                    <span className="text-slate-700">热搜榜</span>
                 </div>
             </div>
             
             <div className="space-y-2">
                {hotSearch.length === 0 ? (
                    <div className="text-center text-xs text-slate-400 py-4">加载热搜中...</div>
                ) : (
                    hotSearch.map((item) => (
                        <div 
                            key={item.rank} 
                            onClick={() => onSelect(item.keyword)}
                            className="group flex items-center gap-4 text-xs cursor-pointer hover:bg-gradient-to-r hover:from-orange-50/50 hover:to-white p-2 rounded-xl transition-all border border-transparent hover:border-orange-100/50"
                        >
                            <span className={`w-5 h-5 flex items-center justify-center rounded-md font-black text-[10px] ${item.rank <= 3 ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-500'}`}>
                                {item.rank}
                            </span>
                            <div className="flex-1 flex flex-col justify-center">
                                <span className="text-slate-700 font-bold text-sm group-hover:text-orange-600 transition-colors truncate">{item.keyword}</span>
                                <span className="text-slate-400 text-[10px] font-medium">{item.trend} 次搜索</span>
                            </div>
                        </div>
                    ))
                )}
             </div>
        </div>
    </div>
  );
};
