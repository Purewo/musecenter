import type { SearchSuggestions, SearchSuggestion, SearchTarget } from '../types';
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.length <= 256;
export function parseSearchSuggestions(value: unknown): SearchSuggestions {
    const body = value as SearchSuggestions;
    if (!body || !Array.isArray(body.keywords) || !body.keywords.every(text) || !Array.isArray(body.suggestions) || body.suggestions.length > 8)
        throw new Error('搜索建议数据异常');
    const keys = new Set<string>();
    const suggestions = body.suggestions.map((item): SearchSuggestion => {
        if (!item || !text(item.label) || typeof item.key !== 'string' || !item.key.startsWith(item.type + ':') || keys.has(item.key) ||
            !item.target || item.target.q !== item.label ||
            !(item.type === 'song' && item.target.kind === 'search' || item.type === 'artist' && item.target.kind === 'artist' && item.target.artist === item.label))
            throw new Error('搜索建议数据异常');
        keys.add(item.key);
        return item.type === 'artist' ? { type: 'artist', key: item.key, label: item.label, target: { kind: 'artist', q: item.target.q, artist: item.target.artist } }
            : { type: 'song', key: item.key, label: item.label, target: { kind: 'search', q: item.target.q } };
    });
    return { keywords: [...body.keywords], suggestions }; // Preserve server order; never split/rank artist names here.
}
export function suggestionTarget(item: SearchSuggestion): SearchTarget {
    return parseSearchSuggestions({ keywords: [item.label], suggestions: [item] }).suggestions[0].target;
}
