import React, { useCallback, useEffect, useRef, useState } from 'react';
import { KugouArtwork } from '../common/KugouArtwork';
import { ArrowLeft, ChevronRight, ImageOff, Loader2, MessageSquare, RefreshCw, ThumbsUp, X } from 'lucide-react';
import type { Song } from '../../types';
import type { CommentSort, KugouComment } from '../../webUpgradeTypes';
import { useCommentThread } from '../../hooks/useCommentThread';
import { kugouReplyKey } from '../../utils/kugouPlayback';
import { formatCommentCountBadge } from './mobileWebUpgradeHelpers';

interface MobileCommentsSheetProps {
    isOpen: boolean;
    song: Song | null;
    onClose: () => void;
    closeTopRef?: React.MutableRefObject<(() => boolean) | null>;
}

const SORT_OPTIONS: { value: CommentSort; label: string }[] = [
    { value: 'hot', label: '最热' },
    { value: 'topliked', label: '最赞' },
    { value: 'newest', label: '最新' },
];

export const MobileCommentsSheet: React.FC<MobileCommentsSheetProps> = ({
    isOpen,
    song,
    onClose,
    closeTopRef,
}) => {
    const [sort, setSort] = useState<CommentSort>('hot');
    const thread = useCommentThread(song, sort, isOpen);
    const { comments: commentsQuery, replies: repliesQuery, selectedComment } = thread;
    const displayedItems = commentsQuery.data?.list ?? [];
    const displayedReplies = repliesQuery.data?.list ?? [];
    const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
    const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

    const listScrollRef = useRef<HTMLDivElement>(null);
    const savedScrollTopRef = useRef(0);

    useEffect(() => {
        setLightboxUrl(null);
        setFailedImages({});
        savedScrollTopRef.current = 0;
        if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
    }, [thread.scope]);

    const openReplies = (comment: KugouComment) => {
        savedScrollTopRef.current = listScrollRef.current?.scrollTop ?? 0;
        thread.openReplies(comment);
    };

    const closeReplies = useCallback(() => {
        thread.closeReplies();
        requestAnimationFrame(() => {
            if (listScrollRef.current) listScrollRef.current.scrollTop = savedScrollTopRef.current;
        });
    }, [thread.closeReplies]);

    useEffect(() => {
        if (!closeTopRef) return;
        if (!isOpen) {
            closeTopRef.current = null;
            return;
        }
        closeTopRef.current = () => {
            if (lightboxUrl) {
                setLightboxUrl(null);
                return true;
            }
            if (selectedComment) {
                closeReplies();
                return true;
            }
            return false;
        };
        return () => { closeTopRef.current = null; };
    }, [closeReplies, closeTopRef, isOpen, lightboxUrl, selectedComment]);

    if (!isOpen || !song) return null;
    const totalBadge = formatCommentCountBadge(commentsQuery.data?.count, commentsQuery.data?.strCount);

    const renderImages = (images: string[], commentId: string) => {
        if (!images || images.length === 0) return null;
        return (
            <div className="grid grid-cols-4 gap-1.5 mt-2">
                {images.slice(0, 4).map((url, idx) => {
                    const key = `${commentId}:${idx}`;
                    if (failedImages[key]) {
                        return (
                            <div
                                key={key}
                                className="aspect-square rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-white/30"
                                title="图片加载失败"
                            >
                                <ImageOff size={16} />
                            </div>
                        );
                    }
                    return (
                        <button
                            key={key}
                            type="button"
                            onClick={() => setLightboxUrl(url)}
                            className="aspect-square rounded-lg overflow-hidden bg-white/5 border border-white/10"
                        >
                            <KugouArtwork
                                src={url}
                                alt=""
                                loading="lazy"
                                onError={() => setFailedImages(prev => ({ ...prev, [key]: true }))}
                                className="w-full h-full object-cover"
                            />
                        </button>
                    );
                })}
            </div>
        );
    };

    return (
        <div
            className="fixed inset-0 z-[235] flex items-end justify-center bg-black/60 backdrop-blur-sm"
            onPointerDown={e => e.stopPropagation()}
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={selectedComment ? '评论楼层回复' : '歌曲评论'}
                data-testid="mobile-comments-sheet"
                className="w-full max-w-lg rounded-t-[28px] bg-slate-900 text-white border-t border-white/10 shadow-2xl h-[78dvh] max-h-[88dvh] [@media(max-height:660px)]:h-[86dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-center pt-3 pb-1 shrink-0" onClick={onClose}>
                    <div className="w-10 h-1 rounded-full bg-white/20" />
                </div>

                {/* Header */}
                <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                    {selectedComment ? (
                        <button
                            type="button"
                            data-testid="comments-back-to-list-btn"
                            onClick={closeReplies}
                            className="min-h-11 px-2 -ml-1 rounded-xl text-white/80 active:bg-white/10 flex items-center gap-1.5 text-sm font-bold"
                        >
                            <ArrowLeft size={18} />
                            返回评论
                        </button>
                    ) : (
                        <div className="flex items-center gap-2 min-w-0">
                            <MessageSquare size={18} className="text-sky-400 shrink-0" />
                            <h2 className="text-base font-bold truncate">评论</h2>
                            {totalBadge && (
                                <span className="text-xs font-mono text-white/50 shrink-0">{totalBadge}</span>
                            )}
                        </div>
                    )}

                    <button
                        type="button"
                        aria-label="关闭评论"
                        onClick={onClose}
                        className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-white/60 active:bg-white/10"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Sort Pills (main view only) */}
                {!selectedComment && (
                    <div className="px-4 py-2 flex items-center gap-1.5 border-b border-white/5 shrink-0">
                        {SORT_OPTIONS.map(opt => (
                            <button
                                key={opt.value}
                                type="button"
                                data-testid={`comments-sort-${opt.value}`}
                                aria-pressed={sort === opt.value}
                                onClick={() => setSort(opt.value)}
                                className={`min-h-10 px-3.5 rounded-full text-xs font-bold transition-colors ${
                                    sort === opt.value
                                        ? 'bg-sky-500/25 text-sky-300 border border-sky-400/40'
                                        : 'bg-white/5 text-white/60 active:bg-white/10'
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                )}

                {/* Main List vs Replies Subview */}
                {selectedComment ? (
                    <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3" data-testid="comments-replies-view">
                        {/* Root Comment */}
                        <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs text-white/60">
                                <span className="font-bold text-white/90 truncate">{selectedComment.userName}</span>
                                <span className="shrink-0">{selectedComment.addTime}{selectedComment.location ? ` · ${selectedComment.location}` : ''}</span>
                            </div>
                            <p className="text-sm text-white/90 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                {selectedComment.content}
                            </p>
                        </div>

                        {repliesQuery.error && displayedReplies.length === 0 ? (
                            <div role="alert" data-testid="replies-first-error" className="py-8 flex flex-col items-center justify-center gap-3 text-center">
                                <p className="text-xs text-rose-200">{repliesQuery.error}</p>
                                <button
                                    type="button"
                                    onClick={() => { void repliesQuery.refresh(); }}
                                    className="min-h-11 px-4 rounded-xl bg-white/10 text-xs font-bold text-white inline-flex items-center gap-1.5"
                                >
                                    <RefreshCw size={13} /> 重试
                                </button>
                            </div>
                        ) : repliesQuery.loading && displayedReplies.length === 0 ? (
                            <div className="py-10 flex items-center justify-center gap-2 text-xs text-white/50">
                                <Loader2 size={16} className="animate-spin" /> 加载回复中...
                            </div>
                        ) : displayedReplies.length === 0 ? (
                            <div className="py-8 text-center text-xs text-white/40">暂无更多回复</div>
                        ) : (
                            <div className="space-y-2.5">
                                {displayedReplies.map(reply => (
                                    <div key={reply.id} className="rounded-xl bg-white/[0.03] p-3 space-y-1.5">
                                        <div className="flex items-center justify-between gap-2 text-xs text-white/50">
                                            <span className="font-semibold text-white/85 truncate">{reply.userName}</span>
                                            <span className="inline-flex items-center gap-1 text-white/40 shrink-0">
                                                <ThumbsUp size={11} /> {reply.likeCount}
                                            </span>
                                        </div>
                                        {reply.replyToUser && (
                                            <div className="text-xs text-sky-300/80 bg-white/5 rounded-lg px-2.5 py-1.5 break-words [overflow-wrap:anywhere]">
                                                回复 @{reply.replyToUser}：{reply.replyToContent}
                                            </div>
                                        )}
                                        <p className="text-sm text-white/85 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                            {reply.content}
                                        </p>
                                        <div className="text-[11px] text-white/35">
                                            {reply.addTime}{reply.location ? ` · ${reply.location}` : ''}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                        {repliesQuery.error && displayedReplies.length > 0 ? (
                            <div role="alert" data-testid="replies-append-error" className="rounded-xl bg-rose-500/15 border border-rose-400/30 p-3 text-xs text-rose-200 flex items-center justify-between gap-2">
                                <span className="min-w-0 break-words">{repliesQuery.error}</span>
                                <button
                                    type="button"
                                    onClick={() => { void repliesQuery.refresh(); }}
                                    className="min-h-10 px-3 rounded-lg bg-white/10 font-bold shrink-0 inline-flex items-center gap-1"
                                >
                                    <RefreshCw size={12} /> 重试
                                </button>
                            </div>
                        ) : repliesQuery.data?.hasMore && (
                            <button
                                type="button"
                                disabled={repliesQuery.loading}
                                onClick={() => void repliesQuery.loadMore()}
                                className="w-full min-h-11 rounded-xl bg-white/10 text-xs font-bold text-white/80 disabled:opacity-50"
                            >
                                {repliesQuery.loading ? '加载中...' : '加载更多回复'}
                            </button>
                        )}
                    </div>
                ) : (
                    <div ref={listScrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3" data-testid="comments-main-list">
                        {commentsQuery.error && displayedItems.length === 0 ? (
                            <div role="alert" data-testid="comments-first-error" className="py-12 flex flex-col items-center justify-center gap-3 text-center">
                                <p className="text-xs text-rose-200">评论加载失败：{commentsQuery.error}</p>
                                <button
                                    type="button"
                                    onClick={() => { void commentsQuery.refresh(); }}
                                    className="min-h-11 px-4 rounded-xl bg-white/10 text-xs font-bold text-white inline-flex items-center gap-1.5"
                                >
                                    <RefreshCw size={13} /> 重试
                                </button>
                            </div>
                        ) : commentsQuery.loading && displayedItems.length === 0 ? (
                            <div className="py-12 flex items-center justify-center gap-2 text-xs text-white/50">
                                <Loader2 size={18} className="animate-spin" /> 加载评论中...
                            </div>
                        ) : displayedItems.length === 0 ? (
                            <div className="py-12 text-center text-sm text-white/40">暂无评论</div>
                        ) : (
                            displayedItems.map(comment => {
                                const avatarKey = `avatar:${comment.id}`;
                                const showAvatar = Boolean(comment.userAvatar) && !failedImages[avatarKey];
                                return (
                                    <div
                                        key={comment.id}
                                        data-testid={`comment-item-${comment.id}`}
                                        className="rounded-2xl bg-white/[0.04] border border-white/5 p-3.5 space-y-2"
                                    >
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-8 h-8 rounded-full bg-white/10 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold text-white/70">
                                                {showAvatar ? (
                                                    <KugouArtwork
                                                        src={comment.userAvatar!}
                                                        alt=""
                                                        className="w-full h-full object-cover"
                                                        loading="lazy"
                                                        onError={() => setFailedImages(prev => ({ ...prev, [avatarKey]: true }))}
                                                    />
                                                ) : (
                                                    (comment.userName || '?').slice(0, 1)
                                                )}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="text-xs font-bold text-white/90 truncate">{comment.userName}</div>
                                                <div className="text-[11px] text-white/40 truncate">
                                                    {comment.addTime}{comment.location ? ` · ${comment.location}` : ''}
                                                </div>
                                            </div>
                                            <span className="inline-flex items-center gap-1 text-xs text-white/45 shrink-0">
                                                <ThumbsUp size={12} />
                                                {comment.likeCount}
                                            </span>
                                        </div>

                                        <p className="text-sm text-white/90 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                            {comment.content}
                                        </p>

                                        {renderImages(comment.images, comment.id)}

                                        {comment.replyCount > 0 && kugouReplyKey(comment, commentsQuery.data?.matched?.albumAudioId) && (
                                            <button
                                                type="button"
                                                data-testid={`comment-replies-btn-${comment.id}`}
                                                onClick={() => openReplies(comment)}
                                                className="min-h-10 px-3 rounded-xl bg-white/5 active:bg-white/10 text-xs font-bold text-sky-300 inline-flex items-center gap-1"
                                            >
                                                {comment.replyCount} 条回复
                                                <ChevronRight size={14} />
                                            </button>
                                        )}
                                    </div>
                                );
                            })
                        )}
                        {commentsQuery.error && displayedItems.length > 0 ? (
                            <div role="alert" data-testid="comments-append-error" className="rounded-xl bg-rose-500/15 border border-rose-400/30 p-3 text-xs text-rose-200 flex items-center justify-between gap-2">
                                <span className="min-w-0 break-words">加载更多失败：{commentsQuery.error}</span>
                                <button
                                    type="button"
                                    onClick={() => { void commentsQuery.refresh(); }}
                                    className="min-h-10 px-3 rounded-lg bg-white/10 font-bold inline-flex items-center gap-1 shrink-0"
                                >
                                    <RefreshCw size={12} /> 重试
                                </button>
                            </div>
                        ) : commentsQuery.data?.hasMore && (
                            <button
                                type="button"
                                data-testid="comments-load-more-btn"
                                disabled={commentsQuery.loading}
                                onClick={() => void commentsQuery.loadMore()}
                                className="w-full min-h-11 rounded-xl bg-white/10 text-xs font-bold text-white/80 disabled:opacity-50"
                            >
                                {commentsQuery.loading ? '加载中...' : '加载更多评论'}
                            </button>
                        )}
                    </div>
                )}
            </div>

            {lightboxUrl && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="评论配图预览"
                    data-testid="comments-lightbox"
                    className="fixed inset-0 z-[260] bg-black/90 flex items-center justify-center p-4"
                    onClick={e => {
                        e.stopPropagation();
                        setLightboxUrl(null);
                    }}
                >
                    <button
                        type="button"
                        aria-label="关闭大图预览"
                        onClick={e => {
                            e.stopPropagation();
                            setLightboxUrl(null);
                        }}
                        className="absolute top-[calc(1rem+env(safe-area-inset-top))] right-4 min-w-11 min-h-11 rounded-full bg-white/15 text-white flex items-center justify-center active:bg-white/25"
                    >
                        <X size={20} />
                    </button>
                    <KugouArtwork src={lightboxUrl} alt="" className="max-w-full max-h-full rounded-xl object-contain" />
                </div>
            )}
        </div>
    );
};
