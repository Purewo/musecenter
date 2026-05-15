
import React, { useState, useEffect } from 'react';
import { X, Copy, Check, Link, Music, Download } from 'lucide-react';
import { Song } from '../types';
import { LazyImage } from './common/LazyImage';
import { resolveAudioUrl } from '../utils/audioPlayer';

interface ShareModalProps {
  song: Song;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ song, onClose }) => {
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState('');

  useEffect(() => {
    // Generate Download/Stream Link
    let downloadUrl = '';
    
    if (song.source === 'backend' && (song.song_id || song.id)) {
        // Backend Source: Use ID-based resolution
        downloadUrl = resolveAudioUrl(undefined, song.song_id || song.id);
    } else {
        // WebDAV/Other: Use URL-based resolution (ignoring fake IDs like '0')
        downloadUrl = resolveAudioUrl(song.url);
    }
    
    setLink(downloadUrl);
  }, [song]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy', err);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200"
        onClick={onClose}
      ></div>

      {/* Modal Card */}
      <div className="relative bg-white rounded-[32px] shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-200 border border-white/50 flex flex-col">
        
        {/* Close Button */}
        <button 
            onClick={onClose}
            className="absolute top-4 right-4 z-20 p-2 bg-black/20 hover:bg-black/40 text-white rounded-full backdrop-blur-md transition-colors"
        >
            <X size={20} />
        </button>

        {/* Visual Header */}
        <div className="relative h-64 w-full bg-slate-100 flex items-center justify-center overflow-hidden">
            {/* Blurry BG */}
            <div className="absolute inset-0">
                <img src={song.coverUrl} className="w-full h-full object-cover blur-xl opacity-60 scale-110" />
                <div className="absolute inset-0 bg-gradient-to-t from-white via-transparent to-black/30"></div>
            </div>

            {/* Album Art Card */}
            <div className="relative z-10 w-40 h-40 rounded-2xl shadow-[0_20px_50px_-12px_rgba(0,0,0,0.5)] border-4 border-white/80 overflow-hidden bg-slate-200">
                {song.coverUrl ? (
                    <LazyImage src={song.coverUrl} className="w-full h-full object-cover" />
                ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400 bg-slate-100">
                        <Music size={48} />
                    </div>
                )}
            </div>
        </div>

        {/* Content Body */}
        <div className="px-6 pt-2 pb-8 text-center -mt-6 relative z-10">
            <h2 className="text-2xl font-black text-slate-800 leading-tight line-clamp-1 drop-shadow-sm mb-1">{song.title}</h2>
            <p className="text-sm font-medium text-slate-500 mb-6">{song.artist}</p>

            {/* Link Input Area */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-1.5 flex items-center shadow-inner mb-6">
                <div className="p-2 text-slate-400">
                    <Download size={18} />
                </div>
                <input 
                    type="text" 
                    value={link} 
                    readOnly
                    className="bg-transparent border-none outline-none text-xs text-slate-600 font-mono flex-1 w-full"
                />
            </div>

            {/* Actions */}
            <button 
                onClick={handleCopy}
                className={`
                    w-full py-3.5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-lg
                    ${copied 
                        ? 'bg-emerald-500 text-white shadow-emerald-200 scale-95' 
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-200 hover:scale-[1.02]'
                    }
                `}
            >
                {copied ? (
                    <>
                        <Check size={18} /> 已复制
                    </>
                ) : (
                    <>
                        <Copy size={18} /> 复制下载链接
                    </>
                )}
            </button>
        </div>
      </div>
    </div>
  );
};
