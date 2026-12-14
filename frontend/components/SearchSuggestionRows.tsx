import React, { useState } from 'react';
import { Music, User } from 'lucide-react';
import type { SearchSuggestion } from '../types';

export function suggestionKey(event: { key: string; nativeEvent: { isComposing?: boolean }; keyCode?: number; preventDefault: () => void }, items: SearchSuggestion[], index: number, move: (index: number) => void, select: (item: SearchSuggestion) => void, submit: () => void, close: () => void) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) { if (event.key === 'Enter') event.preventDefault(); return; }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && items.length) {
        event.preventDefault(); move(index < 0 ? (event.key === 'ArrowDown' ? 0 : items.length - 1) : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (event.key === 'Enter') { event.preventDefault(); if (items[index]) select(items[index]); else submit(); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
}
export function useSuggestionSelection(items: SearchSuggestion[]) {
    const [selection, setSelection] = useState<{items: SearchSuggestion[]; index: number} | null>(null);
    return { index: selection?.items === items ? selection.index : -1, move: (index: number) => setSelection({items, index}) };
}
export const SearchSuggestionRows: React.FC<{items: SearchSuggestion[]; activeIndex?: number; onSelect: (item: SearchSuggestion) => void}> = ({items, activeIndex = -1, onSelect}) => <div className="flex flex-col gap-1">
    {items.map((item, index) => <button key={item.key} type="button" onMouseDown={event => event.preventDefault()} onClick={() => onSelect(item)} aria-label={`${item.type === 'artist' ? '歌手' : '歌曲'}：${item.label}`} className={`w-full min-h-11 flex items-center gap-3 px-3 py-2.5 text-left rounded-xl hover:bg-blue-50 focus-visible:outline-blue-400 ${index === activeIndex ? 'bg-blue-50 text-blue-600' : 'text-slate-600'}`}>
        <span className="w-9 h-9 shrink-0 rounded-full bg-blue-100/50 text-blue-500 grid place-items-center">{item.type === 'artist' ? <User size={16}/> : <Music size={16}/>}</span>
        <span className="text-sm font-medium truncate min-w-0 flex-1">{item.label}</span><span className="text-xs text-slate-400 shrink-0">{item.type === 'artist' ? '歌手' : '歌曲'}</span>
    </button>)}
</div>;
