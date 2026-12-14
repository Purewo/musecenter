import React from 'react';
import { AlignLeft, Clock, FileText } from 'lucide-react';
import { formatLyricsTimestamp, type LyricsDraftSummary } from './lyricsDialogHelpers';

interface DesktopLyricsPreviewProps {
    summary: LyricsDraftSummary;
    rawText: string;
}

export const DesktopLyricsPreview: React.FC<DesktopLyricsPreviewProps> = ({ summary, rawText }) => {
    if (!summary.hasContent) {
        return (
            <div className="flex h-[220px] flex-col items-center justify-center gap-2 rounded-[18px] border border-slate-200/80 bg-slate-50/70 px-6 text-center text-slate-400">
                <FileText size={20} aria-hidden="true" className="text-slate-300" />
                <p className="text-sm text-slate-500">暂无可预览的歌词内容</p>
            </div>
        );
    }

    if (summary.mode === 'synced') {
        return (
            <div className="h-[220px] overflow-y-auto overscroll-contain custom-scrollbar rounded-[18px] border border-slate-200/80 bg-slate-50/70 p-3.5">
                <div className="mb-2.5 flex items-center gap-1.5 px-1.5 text-xs font-medium text-blue-600">
                    <Clock size={13} aria-hidden="true" />
                    <span>同步歌词 · {summary.lineCount} 行</span>
                </div>
                <ol className="space-y-1.5">
                    {summary.syncedLines.map((line, index) => (
                        <li
                            key={`${line.time}-${index}`}
                            className="flex items-start gap-3 rounded-xl px-2 py-1.5 text-sm leading-relaxed hover:bg-white/90 transition-colors"
                        >
                            <span className="shrink-0 rounded-md bg-blue-50 px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums text-blue-600">
                                {formatLyricsTimestamp(line.time)}
                            </span>
                            <span className={`min-w-0 break-words ${line.text ? 'text-slate-800' : 'text-slate-400 italic'}`}>
                                {line.text || '···'}
                            </span>
                        </li>
                    ))}
                </ol>
            </div>
        );
    }

    return (
        <div className="h-[220px] overflow-y-auto overscroll-contain custom-scrollbar rounded-[18px] border border-slate-200/80 bg-slate-50/70 p-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <AlignLeft size={13} aria-hidden="true" />
                <span>纯文本歌词 · 播放时静态展示</span>
            </div>
            <div className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-800">
                {rawText}
            </div>
        </div>
    );
};
