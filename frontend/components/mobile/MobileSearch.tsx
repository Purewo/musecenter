import { SearchSuggestionRows, suggestionKey, useSuggestionSelection } from '../SearchSuggestionRows';
import { useRankedSearch } from '../../hooks/useRankedSearch';
import { useSearchHistory } from '../../hooks/useSearchHistory';

import React, { useState, useEffect } from 'react';
import { Search, Trash2 } from 'lucide-react';

interface MobileSearchProps {
    isOpen: boolean;
    onClose: () => void;
    onSearch: (query: string) => void;
}

export const MobileSearch: React.FC<MobileSearchProps> = ({ isOpen, onClose, onSearch }) => {
    const [query, setQuery] = useState('');
    const history = useSearchHistory(isOpen);
    const ranked = useRankedSearch('suggest');
    const composing = React.useRef(false);
    const suggestions = ranked.suggestions;
    useEffect(() => { ranked.query(isOpen ? query : ''); }, [query, isOpen, ranked.query]);

    const selection = useSuggestionSelection(suggestions);
    const selectSuggestion = (item: (typeof suggestions)[number]) => { ranked.selectSuggestion(item); onClose(); };
    if (!isOpen) return null;

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!composing.current) onSearch(query);
    };

    return (
        <div className="fixed inset-0 z-[150] bg-[#f8fafc] flex flex-col animate-in slide-in-from-bottom-full duration-300">
            {/* Header */}
            <div className="px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-3 flex items-center gap-2 border-b border-slate-100 bg-white/80 backdrop-blur-md">
                <form onSubmit={handleSubmit} className="flex-1 relative">
                    <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input 
                        autoFocus
                        type="text" 
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onCompositionStart={() => { composing.current = true; ranked.compositionStart(); }}
                        onCompositionEnd={e => { composing.current = false; ranked.compositionEnd(e.currentTarget.value); }}
                        onKeyDown={e => suggestionKey(e, suggestions, selection.index, selection.move, selectSuggestion, () => onSearch(query), onClose)}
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
                        {ranked.error && <div role="alert" className="text-red-500 text-sm">{ranked.error}</div>}
                        {ranked.status === 'loading' && <div className="text-sm text-slate-400">搜索中…</div>}
                        {ranked.status === 'ready' && !suggestions.length && <div className="text-sm text-slate-400">未找到匹配项</div>}
                        <SearchSuggestionRows items={suggestions} activeIndex={selection.index} onSelect={selectSuggestion} />
                    </div>
                ) : (
                    /* Default State: History & Tags */
                    <div className="space-y-8 animate-in fade-in duration-500">
                        {/* History */}
                        <div>
                            <div className="flex items-center justify-between mb-3">
                                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">最近搜索</h3>
                                <button type="button" aria-label="清空搜索历史"
                                    disabled={!history.list.length || history.status === 'loading' || history.status === 'not_authenticated'}
                                    onClick={() => { void history.clear(); }}
                                    className="min-h-11 min-w-11 flex items-center justify-center text-slate-400 disabled:opacity-40 active:text-blue-500"><Trash2 size={16} /></button>
                            </div>
                            <div aria-live="polite" className="text-xs text-slate-400 mb-2">
                                {(history.status === 'idle' || history.status === 'loading') && <p>正在同步搜索历史…</p>}
                                {history.status === 'not_authenticated' && <p>登录后同步搜索历史</p>}
                                {history.status === 'ready' && !history.list.length && <p>暂无搜索历史</p>}
                                {history.status === 'error' && <div role="alert" className="text-red-500">
                                    <p>{history.error || '搜索历史同步失败'}</p>
                                    <button type="button" onClick={() => { void history.refresh(); }} className="min-h-11 text-blue-500 font-medium">重试同步</button>
                                </div>}
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {history.list.map(tag => (
                                    <button type="button"
                                        key={tag}
                                        onClick={() => onSearch(tag)}
                                        className="max-w-full min-h-11 px-3 py-1.5 break-words text-left bg-white border border-slate-100 rounded-lg text-xs font-medium text-slate-600 shadow-sm active:bg-slate-50"
                                    >
                                        {tag}
                                    </button>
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
