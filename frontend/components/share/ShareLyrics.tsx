import React from 'react';
import type { ShareLyricsState } from '../../utils/shareLyrics';

export interface ShareLyricsProps {
    state: ShareLyricsState;
    className?: string;
    onRetry?: () => unknown;
    onSeek?: (seconds: number) => unknown;
}
/** Controlled text-only lyrics. Parent owns placement/scroll behaviour; the
 * active row exposes data-lyric-index and aria-current for either layout.
 */
export const ShareLyrics: React.FC<ShareLyricsProps> = ({ state, className = '', onRetry, onSeek }) => {
    if (state.status === 'idle') return null;
    return <section aria-label="歌词" className={`min-w-0 break-words [overflow-wrap:anywhere] ${className}`}>
        {state.status === 'loading' ? <p role="status">歌词加载中</p>
            : state.status === 'empty' ? <p>暂无歌词</p>
            : state.status === 'error' ? <div><p role="status">{state.error?.terminal ? state.error.message : '歌词暂不可用'}</p>{onRetry && !state.error?.terminal && <button type="button" onClick={() => { void onRetry(); }} className="text-blue-600 hover:text-blue-500 focus-visible:outline-blue-500">重试</button>}</div>
            : state.format === 'text' ? <p className="whitespace-pre-wrap">{state.text}</p>
            : <ol>{state.lines.map((line, index) => <li key={`${line.time}-${index}`} data-lyric-index={index} aria-current={index === state.activeLineIndex ? 'true' : undefined} className={index === state.activeLineIndex ? 'text-blue-600 font-semibold text-[1.1em]' : 'text-slate-400'}>
                {onSeek ? <button type="button" onClick={() => onSeek(line.time)} className="py-2 w-full text-inherit text-center focus-visible:outline-blue-500">{line.text || '\u00a0'}</button> : <span className="block py-2">{line.text || '\u00a0'}</span>}
            </li>)}</ol>}
    </section>;
};
