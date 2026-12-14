import React, { useRef, useState } from 'react';
import { ImagePlus, Loader2, Music2, RotateCcw, Trash2 } from 'lucide-react';

export interface MetadataCoverEditorProps {
    coverUrl: string | null;
    canRestore: boolean;
    busy: boolean;
    disabled?: boolean;
    onUpload: (file: File) => void | Promise<void>;
    onRestore: () => void;
    onClear: () => void;
}

// Keyed by URL below: an old image's load/error event cannot affect a new preview.
const CoverPreview: React.FC<{ url: string | null }> = ({ url }) => {
    const [imageState, setImageState] = useState<'loading' | 'ready' | 'failed'>('loading');
    const hasImage = !!url?.trim();

    return (
        <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl border border-slate-200/70 bg-slate-50 shadow-sm sm:h-32 sm:w-32">
            {hasImage && imageState !== 'failed' ? (
                <>
                    <img
                        src={url!}
                        alt="歌曲海报"
                        className="h-full w-full object-contain"
                        onLoad={() => setImageState('ready')}
                        onError={() => setImageState('failed')}
                    />
                    {imageState === 'loading' && (
                        <span role="status" aria-label="海报加载中" className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-white/90 p-1.5 text-blue-500 shadow-sm">
                            <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                        </span>
                    )}
                </>
            ) : (
                <div role="img" aria-label={hasImage ? '海报加载失败' : '暂无海报'} className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
                    <Music2 size={30} strokeWidth={1.4} className="text-blue-300" aria-hidden="true" />
                    <span className="text-[11px]">{hasImage ? '加载失败' : '暂无海报'}</span>
                </div>
            )}
        </div>
    );
};

export const MetadataCoverEditor: React.FC<MetadataCoverEditorProps> = ({
    coverUrl,
    canRestore,
    busy,
    disabled = false,
    onUpload,
    onRestore,
    onClear,
}) => {
    const inputRef = useRef<HTMLInputElement>(null);
    const blocked = busy || disabled;
    const hasCover = !!coverUrl?.trim();

    const chooseFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0];
        // A replacement attempt may select the same file again, including after failure.
        event.currentTarget.value = '';
        if (!file || blocked) return;
        try {
            await onUpload(file);
        } catch {
            // Error feedback belongs to the parent. Never invent a preview or success here.
        }
    };

    return (
        <section aria-label="歌曲海报编辑" aria-busy={busy} className="min-w-0 rounded-2xl border border-slate-100 bg-white p-4">
            <div className="flex min-w-0 flex-col items-center gap-4 sm:flex-row sm:items-center sm:gap-5">
                <CoverPreview key={coverUrl ?? ''} url={coverUrl} />
                <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-500">海报</span>
                        <button
                            type="button"
                            aria-label="还原海报"
                            title="还原海报"
                            disabled={blocked || !canRestore}
                            onClick={() => { if (!blocked && canRestore) onRestore(); }}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-blue-500 transition-colors hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                        >
                            <RotateCcw size={16} strokeWidth={1.8} aria-hidden="true" />
                        </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={blocked}
                            onClick={() => { if (!blocked) inputRef.current?.click(); }}
                            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none sm:flex-none"
                        >
                            {busy ? <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ImagePlus size={15} aria-hidden="true" />}
                            {busy ? '处理中' : '上传图片'}
                        </button>
                        <input
                            ref={inputRef}
                            type="file"
                            accept="image/*"
                            aria-label="选择歌曲海报图片"
                            hidden
                            disabled={blocked}
                            onChange={chooseFile}
                        />
                        <button
                            type="button"
                            disabled={blocked || !hasCover}
                            onClick={() => { if (!blocked && hasCover) onClear(); }}
                            className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-500 transition-colors hover:border-rose-100 hover:bg-rose-50 hover:text-rose-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:border-slate-100 disabled:text-slate-300 disabled:hover:bg-transparent"
                        >
                            <Trash2 size={14} aria-hidden="true" />
                            清除
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
};
