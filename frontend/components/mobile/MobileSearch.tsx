
import React, { useState, useEffect } from 'react';
import { Search, X, Clock, Trash2, ArrowRight } from 'lucide-react';
import { apiClient } from '../../utils/apiClient';

interface MobileSearchProps {
    isOpen: boolean;
    onClose: () => void;
    onSearch: (query: string) => void;
}

export const MobileSearch: React.FC<MobileSearchProps> = ({ isOpen, onClose, onSearch }) => {
    const [query, setQuery] = useState('');
    const [history, setHistory] = useState(['Lo-Fi Mix', 'Pop 2024', 'Jazz']); // Mock history
    const [suggestions, setSuggestions] = useState<string[]>([]);

    useEffect(() => {
        if (!query.trim()) {
            setSuggestions([]);
            return;
        }
        // Debounce search suggestions
        const timer = setTimeout(() => {
            apiClient.getSearchSuggestions(query).then(res => setSuggestions(res.keywords)).catch(() => {});
        }, 300);
        return () => clearTimeout(timer);
    }, [query]);

    if (!isOpen) return null;

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSearch(query);
    };

    return (
        <div className="fixed inset-0 z-[150] bg-[#f8fafc] flex flex-col animate-in slide-in-from-bottom-full duration-300">
            {/* Header */}
            <div className="px-4 py-4 flex items-center gap-3 border-b border-slate-100 bg-white/80 backdrop-blur-md">
                <form onSubmit={handleSubmit} className="flex-1 relative">
                    <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input 
                        autoFocus
                        type="text" 
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="你想听什么？" 
                        className="w-full bg-slate-100 rounded-xl py-3 pl-10 pr-4 text-sm font-medium outline-none focus:ring-2 ring-blue-500/20 text-slate-800"
                    />
                </form>
                <button onClick={onClose} className="text-slate-500 font-bold text-sm px-2">
                    取消
                </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-6">
                {query.trim() ? (
                    /* Suggestions List */
                    <div className="space-y-1">
                        {suggestions.map((s, i) => (
                            <div 
                                key={i} 
                                onClick={() => onSearch(s)}
                                className="flex items-center justify-between py-3 border-b border-slate-50 active:bg-slate-50 -mx-2 px-2 rounded-lg"
                            >
                                <div className="flex items-center gap-3 text-slate-700">
                                    <Search size={16} className="text-slate-400" />
                                    <span className="text-sm font-medium">{s}</span>
                                </div>
                                <ArrowRight size={16} className="text-slate-300" />
                            </div>
                        ))}
                    </div>
                ) : (
                    /* Default State: History & Tags */
                    <div className="space-y-8 animate-in fade-in duration-500">
                        {/* History */}
                        <div>
                            <div className="flex items-center justify-between mb-3">
                                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">最近搜索</h3>
                                <button className="text-slate-300"><Trash2 size={14} /></button>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {history.map((tag, i) => (
                                    <span 
                                        key={i} 
                                        onClick={() => onSearch(tag)}
                                        className="px-3 py-1.5 bg-white border border-slate-100 rounded-lg text-xs font-medium text-slate-600 shadow-sm active:bg-slate-50"
                                    >
                                        {tag}
                                    </span>
                                ))}
                            </div>
                        </div>

                        {/* Discover Categories (Mock) */}
                        <div>
                            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4">发现心情</h3>
                            <div className="grid grid-cols-2 gap-3">
                                {['放松', '派对', '专注', '健身'].map((mood, i) => (
                                    <div 
                                        key={i} 
                                        className={`h-20 rounded-2xl flex items-end p-3 text-white font-bold text-lg shadow-md relative overflow-hidden`}
                                        style={{ background: `linear-gradient(135deg, hsl(${i * 60 + 200}, 70%, 60%), hsl(${i * 60 + 240}, 70%, 70%))` }}
                                    >
                                        {mood}
                                        <div className="absolute top-0 right-0 w-16 h-16 bg-white/20 rounded-full blur-xl -translate-y-4 translate-x-4"></div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
