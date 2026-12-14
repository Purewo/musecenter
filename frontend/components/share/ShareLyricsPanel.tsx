import React, { useEffect, useRef } from 'react';
import { ShareLyrics, type ShareLyricsProps } from './ShareLyrics';

/** Layout-only following: one scroll owner, no lyric clock or index changes. */
export const ShareLyricsPanel: React.FC<ShareLyricsProps> = ({ state, onSeek, onRetry }) => {
    const viewport = useRef<HTMLDivElement>(null);
    const follow = useRef<() => void>(() => {});
    const resume = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const browsing = useRef(false);
    useEffect(() => {
        const box = viewport.current;
        if (!box) return;
        follow.current = () => {
            if (browsing.current) return;
            const row = box.querySelector<HTMLElement>('[aria-current="true"]');
            if (!row) return;
            const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
            // Use the visible viewport and actual wrapped row height; never scroll the page.
            const target = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, top + row.offsetHeight / 2 - box.clientHeight / 2));
            box.scrollTo({ top: target, behavior: 'auto' });
        };
        follow.current();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => follow.current());
        observer?.observe(box);
        if (box.firstElementChild) observer?.observe(box.firstElementChild);
        return () => observer?.disconnect();
    }, [state.activeLineIndex, state.text, state.status]);
    useEffect(() => () => clearTimeout(resume.current), []);
    const browse = () => {
        browsing.current = true;
        clearTimeout(resume.current);
        resume.current = setTimeout(() => { browsing.current = false; follow.current(); }, 4000);
    };
    return <div ref={viewport} tabIndex={0} aria-label="歌词滚动区域" onWheel={browse} onTouchMove={browse} onPointerDown={browse} onKeyDown={event => {
        if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) browse();
    }} className="public-share-lyrics w-full max-w-sm md:max-w-3xl shrink-0 max-h-[32dvh] overflow-y-auto overscroll-contain text-center text-sm sm:text-base leading-relaxed px-3 py-3 rounded-2xl focus-visible:outline-blue-400 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <ShareLyrics state={state} onRetry={onRetry} onSeek={onSeek} />
    </div>;
};
