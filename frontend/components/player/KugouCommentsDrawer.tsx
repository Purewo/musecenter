import React, { useEffect, useRef, useState } from 'react';
import { KugouArtwork } from '../common/KugouArtwork';
import {
    AlertCircle,
    ArrowLeft,
    ChevronRight,
    Heart,
    ImageOff,
    Loader2,
    MessageSquareText,
    RefreshCw,
    X,
} from 'lucide-react';
import { useCommentThread } from '../../hooks/useCommentThread';
import { kugouReplyKey } from '../../utils/kugouPlayback';
import type { Song } from '../../types';
import type { CommentSort, KugouComment } from '../../webUpgradeTypes';

export interface KugouCommentsDrawerProps {
    isOpen: boolean;
    song: Song | null;
    onClose: () => void;
    onCountChange?: (label: string | null) => void;
}

const SORT_TABS: ReadonlyArray<{ id: CommentSort; label: string }> = [
    { id: 'hot', label: '最热' },
    { id: 'topliked', label: '最赞' },
    { id: 'newest', label: '最新' },
];

const CommentImageThumb: React.FC<{ src: string; onOpen: (url: string) => void }> = ({ src, onOpen }) => {
    const [failed, setFailed] = useState(false);
    if (failed) {
        return (
            <div className="h-16 w-16 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center text-white/30" title="配图暂不可用">
                <ImageOff size={16} />
            </div>
        );
    }
    return (
        <button
            type="button"
            onClick={() => onOpen(src)}
            className="h-16 w-16 overflow-hidden rounded-xl bg-white/10 border border-white/15 hover:opacity-90 transition-opacity shadow-sm"
        >
            <KugouArtwork
                src={src}
                alt="评论配图"
                loading="lazy"
                onError={() => setFailed(true)}
                className="h-full w-full object-cover"
            />
        </button>
    );
}

function CommentAvatar({ src, name }: { src: string | null; name: string }) {
    const [failed, setFailed] = useState(false);
    if (!src || failed) {
        return (
            <div className="h-8 w-8 shrink-0 rounded-full bg-white/15 text-white/80 flex items-center justify-center text-xs font-bold">
                {(name || '?').slice(0, 1)}
            </div>
        );
    }
    return (
        <KugouArtwork
            src={src}
            alt=""
            onError={() => setFailed(true)}
            className="h-8 w-8 shrink-0 rounded-full object-cover bg-white/10"
        />
    );
}

export const KugouCommentsDrawer: React.FC<KugouCommentsDrawerProps> = ({
    isOpen,
    song,
    onClose,
    onCountChange,
}) => {
    const [sort, setSort] = useState<CommentSort>('hot');
    const thread = useCommentThread(song, sort, isOpen);
    const { comments: commentsQuery, replies: repliesQuery, selectedComment } = thread;
    const items = commentsQuery.data?.list ?? [];
    const replyItems = repliesQuery.data?.list ?? [];
    const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

    const listScrollRef = useRef<HTMLDivElement>(null);
    const savedScrollTopRef = useRef(0);
    const activeReplyIdRef = useRef<string | null>(null);
    const replyTriggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const backBtnRef = useRef<HTMLButtonElement>(null);
    const sortTabRefs = useRef<Record<CommentSort, HTMLButtonElement | null>>({
        hot: null,
        topliked: null,
        newest: null,
    });

    useEffect(() => {
        setLightboxUrl(null);
        savedScrollTopRef.current = 0;
        activeReplyIdRef.current = null;
        if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
    }, [thread.scope]);

    useEffect(() => {
        if (!isOpen) return;
        if (selectedComment) {
            requestAnimationFrame(() => backBtnRef.current?.focus());
        } else {
            requestAnimationFrame(() => sortTabRefs.current[sort]?.focus());
        }
    }, [isOpen, selectedComment]);

    const closeReplies = () => {
        const returnId = activeReplyIdRef.current;
        thread.closeReplies();
        requestAnimationFrame(() => {
            if (listScrollRef.current) listScrollRef.current.scrollTop = savedScrollTopRef.current;
            if (returnId) replyTriggerRefs.current[returnId]?.focus();
        });
    };

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            if (lightboxUrl) {
                event.preventDefault();
                event.stopPropagation();
                setLightboxUrl(null);
            } else if (selectedComment) {
                event.preventDefault();
                event.stopPropagation();
                closeReplies();
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [isOpen, lightboxUrl, selectedComment]);

    const countLabel = commentsQuery.data?.strCount || (commentsQuery.data?.count ? String(commentsQuery.data.count) : null);
    useEffect(() => { onCountChange?.(countLabel); }, [countLabel, onCountChange]);

    if (!isOpen || !song) return null;

    const openReplies = (comment: KugouComment) => {
        savedScrollTopRef.current = listScrollRef.current?.scrollTop ?? 0;
        activeReplyIdRef.current = comment.id;
        thread.openReplies(comment);
    };

    const handleSortKeyDown = (event: React.KeyboardEvent, idx: number) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const nextIdx = (idx + (event.key === 'ArrowRight' ? 1 : -1) + SORT_TABS.length) % SORT_TABS.length;
        const nextSort = SORT_TABS[nextIdx].id;
        setSort(nextSort);
        sortTabRefs.current[nextSort]?.focus();
    };

    const totalLabel = commentsQuery.data?.strCount || (commentsQuery.data?.count ? String(commentsQuery.data.count) : null);

    return (
        <>
            <aside
                role="dialog"
                aria-label="歌曲评论"
                className="absolute top-20 right-5 bottom-28 z-[85] w-[356px] xl:w-[408px] max-w-[calc(100%-2rem)] rounded-[26px] bg-slate-900/78 backdrop-blur-2xl border border-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.55)] flex flex-col overflow-hidden text-white animate-in slide-in-from-right-8 duration-200"
            >
                <header className="flex items-center justify-between px-4 py-3.5 border-b border-white/10 shrink-0">
                    {selectedComment ? (
                        <div className="flex items-center gap-2 min-w-0">
                            <button
                                ref={backBtnRef}
                                type="button"
                                aria-label="返回评论列表"
                                onClick={closeReplies}
                                className="rounded-full p-1.5 text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                            >
                                <ArrowLeft size={17} />
                            </button>
                            <span className="text-sm font-bold truncate">
                                回复详情{selectedComment.replyCount > 0 ? `（${selectedComment.replyCount}）` : ''}
                            </span>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2 min-w-0">
                            <MessageSquareText size={16} className="text-sky-400 shrink-0" />
                            <span className="text-sm font-bold truncate">
                                评论{totalLabel ? ` · ${totalLabel}` : ''}
                            </span>
                        </div>
                    )}
                    <button
                        type="button"
                        aria-label="关闭评论抽屉"
                        onClick={onClose}
                        className="rounded-full p-1.5 text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                    >
                        <X size={17} />
                    </button>
                </header>

                {!selectedComment && (
                    <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/5 shrink-0">
                        <div role="tablist" aria-label="评论排序" className="inline-flex rounded-full bg-white/10 p-0.5 gap-0.5">
                            {SORT_TABS.map((tab, idx) => (
                                <button
                                    key={tab.id}
                                    ref={el => { sortTabRefs.current[tab.id] = el; }}
                                    type="button"
                                    role="tab"
                                    aria-selected={sort === tab.id}
                                    onClick={() => setSort(tab.id)}
                                    onKeyDown={e => handleSortKeyDown(e, idx)}
                                    className={`rounded-full px-3 py-1 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                        sort === tab.id
                                            ? 'bg-white/25 text-white'
                                            : 'text-white/50 hover:text-white/80'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {selectedComment ? (
                    <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 custom-scrollbar">
                        {/* Pinned parent comment */}
                        <div className="rounded-xl bg-white/10 p-3.5 border border-white/10 space-y-2">
                            <div className="flex items-center gap-2.5">
                                <CommentAvatar src={selectedComment.userAvatar} name={selectedComment.userName} />
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-xs font-bold text-white/95">{selectedComment.userName}</div>
                                    <div className="text-[10px] text-white/45">
                                        {selectedComment.addTime}{selectedComment.location ? ` · ${selectedComment.location}` : ''}
                                    </div>
                                </div>
                                <div className="inline-flex items-center gap-1 text-[11px] text-white/55">
                                    <Heart size={12} /> {selectedComment.likeCount}
                                </div>
                            </div>
                            <p className="text-[13px] leading-relaxed text-white/90 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                {selectedComment.content}
                            </p>
                        </div>

                        {repliesQuery.error && replyItems.length === 0 ? (
                            <div role="alert" className="py-8 text-center space-y-2 text-xs text-rose-300">
                                <p>回复加载失败：{repliesQuery.error}</p>
                                <button
                                    type="button"
                                    onClick={() => void repliesQuery.refresh()}
                                    className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-white hover:bg-white/20"
                                >
                                    <RefreshCw size={12} /> 重试
                                </button>
                            </div>
                        ) : repliesQuery.loading && replyItems.length === 0 ? (
                            <div role="status" className="py-10 flex items-center justify-center gap-2 text-xs text-white/50">
                                <Loader2 size={15} className="animate-spin" /> 正在加载回复…
                            </div>
                        ) : replyItems.length === 0 ? (
                            <div className="py-10 text-center text-xs text-white/40">暂无楼层回复</div>
                        ) : (
                            <>
                                {replyItems.map(reply => (
                                    <div key={reply.id} className="rounded-xl bg-white/5 p-3 space-y-1.5 border border-white/5">
                                        <div className="flex items-center gap-2">
                                            <CommentAvatar src={reply.userAvatar} name={reply.userName} />
                                            <div className="min-w-0 flex-1">
                                                <div className="truncate text-xs font-semibold text-white/90">{reply.userName}</div>
                                                <div className="text-[10px] text-white/40">
                                                    {reply.addTime}{reply.location ? ` · ${reply.location}` : ''}
                                                </div>
                                            </div>
                                            <span className="inline-flex items-center gap-1 text-[11px] text-white/45">
                                                <Heart size={11} /> {reply.likeCount}
                                            </span>
                                        </div>
                                        {reply.replyToUser && (
                                            <div className="rounded-lg bg-white/5 px-2.5 py-1.5 text-[11px] text-white/60 border-l-2 border-sky-400/60">
                                                <span className="font-semibold text-sky-300">回复 @{reply.replyToUser}</span>
                                                {reply.replyToContent ? `：${reply.replyToContent}` : ''}
                                            </div>
                                        )}
                                        <p className="text-[13px] leading-relaxed text-white/85 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                            {reply.content}
                                        </p>
                                    </div>
                                ))}
                                {repliesQuery.error && replyItems.length > 0 && (
                                    <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border border-rose-400/25 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                                        <span>回复加载失败</span>
                                        <button type="button" onClick={() => void repliesQuery.refresh()} className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 font-bold text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
                                            <RefreshCw size={11} /> 重试
                                        </button>
                                    </div>
                                )}
                                {repliesQuery.data?.hasMore && (
                                    <button
                                        type="button"
                                        disabled={repliesQuery.loading || Boolean(repliesQuery.error)}
                                        onClick={() => void repliesQuery.loadMore()}
                                        className="w-full rounded-xl bg-white/10 py-2 text-xs font-bold text-white/80 hover:bg-white/15 disabled:opacity-50"
                                    >
                                        {repliesQuery.loading ? '加载中…' : '加载更多回复'}
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                ) : (
                    <div ref={listScrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3 custom-scrollbar">
                        {commentsQuery.error && items.length === 0 ? (
                            <div role="alert" className="py-12 text-center space-y-3 text-xs text-rose-300">
                                <AlertCircle size={24} className="mx-auto text-rose-400" />
                                <p>评论加载失败：{commentsQuery.error}</p>
                                <button
                                    type="button"
                                    onClick={() => void commentsQuery.refresh()}
                                    className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-1.5 text-white hover:bg-white/20"
                                >
                                    <RefreshCw size={12} /> 重试
                                </button>
                            </div>
                        ) : commentsQuery.loading && items.length === 0 ? (
                            <div role="status" className="py-14 flex items-center justify-center gap-2 text-xs text-white/50">
                                <Loader2 size={16} className="animate-spin" /> 正在加载评论…
                            </div>
                        ) : items.length === 0 ? (
                            <div className="py-16 text-center text-xs text-white/45">暂无评论</div>
                        ) : (
                            <>
                                {items.map(comment => {
                                    const canOpenReplies = comment.replyCount > 0 && !!kugouReplyKey(comment, commentsQuery.data?.matched?.albumAudioId);
                                    return (
                                        <article key={comment.id} className="rounded-xl bg-white/5 p-3.5 space-y-2 border border-white/5">
                                            <div className="flex items-center gap-2.5">
                                                <CommentAvatar src={comment.userAvatar} name={comment.userName} />
                                                <div className="min-w-0 flex-1">
                                                    <div className="truncate text-xs font-bold text-white/95">{comment.userName}</div>
                                                    <div className="text-[10px] text-white/45">
                                                        {comment.addTime}{comment.location ? ` · ${comment.location}` : ''}
                                                    </div>
                                                </div>
                                                <span className="inline-flex items-center gap-1 text-[11px] text-white/50">
                                                    <Heart size={12} /> {comment.likeCount}
                                                </span>
                                            </div>
                                            <p className="text-[13px] leading-relaxed text-white/90 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                                {comment.content}
                                            </p>
                                            {comment.images && comment.images.length > 0 && (
                                                <div className="flex flex-wrap gap-2 pt-1">
                                                    {comment.images.slice(0, 4).map((img, i) => (
                                                        <CommentImageThumb key={`${comment.id}-img-${i}`} src={img} onOpen={setLightboxUrl} />
                                                    ))}
                                                </div>
                                            )}
                                            {canOpenReplies && (
                                                <button
                                                    ref={el => { replyTriggerRefs.current[comment.id] = el; }}
                                                    type="button"
                                                    onClick={() => openReplies(comment)}
                                                    className="inline-flex items-center gap-0.5 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                                                >
                                                    {comment.replyCount} 条回复 <ChevronRight size={12} />
                                                </button>
                                            )}
                                        </article>
                                    );
                                })}
                                {commentsQuery.error && items.length > 0 && (
                                    <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border border-rose-400/25 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                                        <span>评论加载失败</span>
                                        <button type="button" onClick={() => void commentsQuery.refresh()} className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 font-bold text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
                                            <RefreshCw size={11} /> 重试
                                        </button>
                                    </div>
                                )}
                                {commentsQuery.data?.hasMore && (
                                    <button
                                        type="button"
                                        disabled={commentsQuery.loading || Boolean(commentsQuery.error)}
                                        onClick={() => void commentsQuery.loadMore()}
                                        className="w-full rounded-xl bg-white/10 py-2 text-xs font-bold text-white/80 hover:bg-white/15 disabled:opacity-50"
                                    >
                                        {commentsQuery.loading ? '加载中…' : '加载更多评论'}
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                )}
            </aside>

            {lightboxUrl && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="评论大图预览"
                    onClick={() => setLightboxUrl(null)}
                    className="fixed inset-0 z-[260] bg-black/85 backdrop-blur-sm flex items-center justify-center p-6"
                >
                    <button
                        type="button"
                        aria-label="关闭大图"
                        onClick={() => setLightboxUrl(null)}
                        className="absolute top-6 right-6 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
                    >
                        <X size={20} />
                    </button>
                    <KugouArtwork
                        src={lightboxUrl}
                        alt="评论大图"
                        className="max-h-[85vh] max-w-[90vw] rounded-xl object-contain shadow-2xl"
                        onClick={e => e.stopPropagation()}
                    />
                </div>
            )}
        </>
    );
};
