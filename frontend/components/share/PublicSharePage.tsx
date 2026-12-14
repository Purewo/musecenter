import React from 'react';
import { useSongSharePlayback } from '../../hooks/useSongSharePlayback';
import { PublicShareView } from './PublicShareView';

export const PublicSharePage: React.FC<{ token: string }> = ({ token }) => {
    const player = useSongSharePlayback(token);
    return <PublicShareView state={player.state} lyrics={player.lyrics} onRetryLyrics={player.retryLyrics} cover={player.cover} onCoverError={player.coverDisplayFailed} onRetryCover={player.refreshCover} audioRef={player.audioRef} onPlay={player.play} onPause={player.pause} onSeek={player.seek} onVolume={player.setVolume} onRetry={player.retry} />;
};
