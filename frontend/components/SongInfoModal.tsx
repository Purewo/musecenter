import { useSongMetadataUpdates } from '../hooks/useSongMetadataUpdates';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';

import React, { useEffect, useState, useMemo, useRef } from 'react';
import { X, Disc, FileAudio, HardDrive, Clock, Activity, Server, Cloud, Database, Network, FolderOpen, Edit3, ImagePlus, Save, Trash2, Loader2 } from 'lucide-react';
import { Song } from '../types';
import { apiClient, resolveFileUrl } from '../utils/apiClient';
import { formatSize, formatDuration, songAudioFormat } from '../utils/formatters';
import { LazyImage } from './common/LazyImage';
import { useToast } from '../contexts/ToastContext';

interface SongInfoModalProps {
  song: Song;
  onClose: () => void;
  onUpdate?: () => void; // Call when edits are saved to refresh parent UI
}

export const SongInfoModal: React.FC<SongInfoModalProps> = ({ song, onClose, onUpdate }) => {
  const [details, setDetails] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const { showToast } = useToast();
  
  // Edit State
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Admin Check
  const [isAdmin, setIsAdmin] = useState(false);

  // We need to re-fetch if cover is uploaded
  const request = useRef(0);
  useSongMetadataUpdates(event => {
      if (event.kind === 'reset') { request.current++; setDetails(null); return; }
      if (song.source === 'backend') setDetails(previous => previous ? songMetadataUpdates.reconcileApi(previous) : previous);
  });
  const lyricsInputRef = useRef<HTMLInputElement>(null);

  const fetchDetails = () => {
    const sequence = ++request.current;
    const context = songMetadataUpdates.getContext();
    if (song.source === 'backend' && (song.song_id || song.id)) {
      setLoading(true);
      const id = song.song_id || song.id;
      apiClient.getLibrarySongDetail(id)
        .then(data => {
            if (sequence !== request.current || context !== songMetadataUpdates.getContext()) return;
            data = songMetadataUpdates.reconcileApi(data);
            setDetails({ ...data, path: (data as any).path || '' });
            setEditForm({
                title: data.title || '',
                artist: data.artist || '',
                album: data.album || '',
                genre: data.genre || '',
                year: data.year ? String(data.year) : '',
                trackNumber: data.trackNumber != null ? String(data.trackNumber) : '',
            });
        })
        .catch(console.error)
        .finally(() => { if (sequence === request.current && context === songMetadataUpdates.getContext()) setLoading(false); });
    } else {
        setDetails(song);
    }
  };

  useEffect(() => {
    fetchDetails();
    let active = true;
    // Check role once
    apiClient.getMe()
        .then(res => {
            if (active && res.user && res.user.role === 'admin') setIsAdmin(true);
        })
        .catch(() => {});
    return () => { active = false; request.current++; };
  }, [song]);

  const handleSave = async () => {
    if (song.source !== 'backend') {
        showToast("仅支持远端音乐库元数据修改", "warning");
        return;
    }
    const id = song.song_id || song.id;
    setIsSaving(true);
    
    // Construct patch
    const patch: any = {
        title: editForm.title || null,
        artist: editForm.artist || null,
        album: editForm.album || null,
        genre: editForm.genre || null,
    };
    if (isAdmin) {
        patch.year = editForm.year || null;
        patch.trackNumber = editForm.trackNumber ? parseInt(editForm.trackNumber, 10) : null;
    }

    try {
        await apiClient.updateSongMetadata(id, patch);
        showToast("元数据更新成功", "success");
        setIsEditing(false);
        fetchDetails();
        if (onUpdate) onUpdate();
    } catch (e: any) {
        showToast(e.message || "更新失败", "error");
    } finally {
        setIsSaving(false);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const id = song.song_id || song.id;
      if (song.source !== 'backend' || !id) {
          showToast("仅支持远端音乐库封面修改", "warning");
          return;
      }
      
      try {
          showToast("正在上传...", "info");
          await apiClient.uploadSongCover(id, file);
          showToast("封面更新成功", "success");
          fetchDetails();
          if (onUpdate) onUpdate();
      } catch (err: any) {
          showToast(err.message || "封面更新失败", "error");
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDeleteCover = async () => {
      const id = song.song_id || song.id;
      if (song.source !== 'backend' || !id) return;
      try {
          await apiClient.deleteSongCover(id);
          showToast("封面已删除", "success");
          fetchDetails();
          if (onUpdate) onUpdate();
      } catch (err: any) {
          showToast(err.message || "封面删除失败", "error");
      }
  };

  const handleLyricsUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const id = song.song_id || song.id;
      if (song.source !== 'backend' || !id) {
          showToast("仅支持远端音乐库歌词修改", "warning");
          return;
      }
      
      try {
          showToast("正在上传歌词...", "info");
          await apiClient.uploadSongLyrics(id, file);
          showToast("歌词上传成功", "success");
      } catch (err: any) {
          showToast(err.message || "歌词上传失败", "error");
      }
      if (lyricsInputRef.current) lyricsInputRef.current.value = '';
  };

  const handleDeleteLyrics = async () => {
      const id = song.song_id || song.id;
      if (song.source !== 'backend' || !id) return;
      try {
          await apiClient.deleteSongLyrics(id);
          showToast("歌词已删除", "success");
      } catch (err: any) {
          showToast(err.message || "歌词删除失败", "error");
      }
  };

  // Merged Data (Props + Fetched)
  const displayTitle = details?.title || song.title;
  const displayArtist = details?.artist || song.artist;
  const displayAlbum = details?.album || song.album;
  const displayDuration = formatDuration(details?.duration || (typeof song.duration === 'number' ? song.duration : 0));
  const displaySize = details?.size ? formatSize(details.size) : (song.fileSize || 'Unknown');
  const formatDetails = details && String(details.id) === String(song.song_id || song.id) ? details : song;
  const displayFormat = songAudioFormat(formatDetails) || '-';
  
  const bitrate = details?.bitrate ? `${Math.round(details.bitrate / 1000)} kbps` : '-';
  const sampleRate = details?.sampleRate ? `${Math.round(details.sampleRate / 1000)} kHz` : '-';
  
  const coverUrl = resolveFileUrl(details?.coverUrl === undefined ? song.coverUrl : details.coverUrl);

  // Determine Source Style
  const sourceInfo = useMemo(() => {
      // Prioritize explicit sourceType from backend or object
      const type = details?.sourceType || song.sourceType;
      
      const THEMES = {
          webdav: {
              type: 'WEBDAV',
              label: 'WebDAV 存储',
              icon: <Cloud size={20} className="text-sky-500 fill-sky-500/20" />,
              gradient: 'from-sky-50 to-blue-50',
              border: 'border-sky-100',
              textColor: 'text-sky-700',
              iconBg: 'bg-white',
              decIcon: <Cloud size={100} />
          },
          smb: {
              type: 'SMB',
              label: '网络共享',
              icon: <FolderOpen size={20} className="text-amber-500 fill-amber-500/20" />,
              gradient: 'from-amber-50 to-orange-50',
              border: 'border-amber-100',
              textColor: 'text-amber-700',
              iconBg: 'bg-white',
              decIcon: <FolderOpen size={100} />
          },
          ftp: {
              type: 'FTP',
              label: 'FTP 服务器',
              icon: <Network size={20} className="text-blue-500 fill-blue-500/20" />,
              gradient: 'from-blue-50 to-blue-50',
              border: 'border-blue-100',
              textColor: 'text-blue-700',
              iconBg: 'bg-white',
              decIcon: <Network size={100} />
          },
          local: {
              type: 'LOCAL',
              label: '本地存储',
              icon: <Database size={20} className="text-emerald-500 fill-emerald-500/20" />,
              gradient: 'from-emerald-50 to-teal-50',
              border: 'border-emerald-100',
              textColor: 'text-emerald-700',
              iconBg: 'bg-white',
              decIcon: <Database size={100} />
          }
      };

      // Fallback logic for legacy/frontend-only objects
      if (!type) {
          if (song.source === 'webdav') return THEMES.webdav;
          if (song.source === 'local') return THEMES.local;
          return THEMES.local; // Default to Local if completely unknown
      }

      switch (type) {
          case 'webdav': return THEMES.webdav;
          case 'smb': return THEMES.smb;
          case 'ftp': return THEMES.ftp;
          case 'local': return THEMES.local;
          default: return THEMES.local;
      }
  }, [song.source, song.sourceType, details?.sourceType]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div 
        className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200"
        onClick={onClose}
      ></div>

      <div className="relative bg-white rounded-[32px] shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200 border border-white/50 flex flex-col max-h-[90vh]">
        {/* Header / Cover Area */}
        <div className="relative h-48 bg-slate-100 shrink-0">
            {/* Blurry Background */}
            <div className="absolute inset-0 overflow-hidden">
                <img src={coverUrl} className="w-full h-full object-cover blur-3xl opacity-50 scale-110" />
                <div className="absolute inset-0 bg-gradient-to-b from-black/10 to-black/60"></div>
            </div>
            
            <div className="absolute top-4 right-4 flex items-center gap-2 z-20">
                {song.source === 'backend' && (
                    <button 
                        onClick={() => isEditing ? handleSave() : setIsEditing(true)}
                        className={`p-2 rounded-full transition-colors ${isEditing ? 'bg-emerald-500 hover:bg-emerald-600 text-white' : 'bg-black/20 hover:bg-black/40 text-white backdrop-blur-md'}`}
                        disabled={isSaving}
                    >
                        {isSaving ? <Loader2 size={20} className="animate-spin" /> : isEditing ? <Save size={20} /> : <Edit3 size={20} />}
                    </button>
                )}
                <button 
                    onClick={onClose}
                    className="p-2 bg-black/20 hover:bg-black/40 text-white rounded-full backdrop-blur-md transition-colors"
                >
                    <X size={20} />
                </button>
            </div>

            <div className="absolute bottom-6 left-8 right-8 flex items-end gap-6 z-10">
                <div className="w-28 h-28 rounded-[20px] shadow-2xl overflow-hidden border-4 border-white/20 shrink-0 bg-slate-200 relative group">
                    <LazyImage src={coverUrl} className="w-full h-full object-cover" />
                    {isEditing && (
                        <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onClick={() => fileInputRef.current?.click()} className="p-1 hover:bg-white/20 rounded-full text-white mb-1"><ImagePlus size={20} /></button>
                            <button onClick={handleDeleteCover} className="p-1 hover:bg-white/20 rounded-full text-rose-300"><Trash2 size={16} /></button>
                            <input type="file" ref={fileInputRef} className="hidden" accept="image/jpeg,image/png" onChange={handleCoverUpload} />
                        </div>
                    )}
                </div>
                <div className="flex-1 min-w-0 pb-1 text-white text-shadow-sm">
                    {isEditing ? (
                        <>
                            <input 
                                value={editForm.title} onChange={e => setEditForm(f => ({...f, title: e.target.value}))}
                                className="w-full bg-black/20 border border-white/30 rounded px-2 py-1 mb-1 text-xl font-black text-white focus:outline-none focus:border-white/60 placeholder-white/40"
                            />
                            <input 
                                value={editForm.artist} onChange={e => setEditForm(f => ({...f, artist: e.target.value}))}
                                className="w-full bg-black/20 border border-white/30 rounded px-2 py-0.5 text-sm font-medium text-white focus:outline-none focus:border-white/60 placeholder-white/40"
                            />
                        </>
                    ) : (
                        <>
                            <h2 className="text-2xl font-black leading-tight line-clamp-2 mb-1">{displayTitle}</h2>
                            <p className="text-sm font-medium opacity-90">{displayArtist}</p>
                        </>
                    )}
                </div>
            </div>
        </div>

        {/* Content */}
        <div className="p-8 overflow-y-auto custom-scrollbar bg-white">
            
            {/* Info Grid */}
            <div className="grid grid-cols-2 gap-y-6 gap-x-4 mb-8">
                {isEditing ? (
                    <div className="col-span-2 space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-400 mb-1">专辑</label>
                                <input value={editForm.album} onChange={e => setEditForm(f => ({...f, album: e.target.value}))} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-400 mb-1">流派</label>
                                <input value={editForm.genre} onChange={e => setEditForm(f => ({...f, genre: e.target.value}))} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                            </div>
                        </div>
                        {isAdmin && (
                            <div className="space-y-4">
                                <div className="grid grid-cols-2 gap-4 border-t border-rose-100 pt-4 mt-2">
                                    <div>
                                        <label className="block text-xs font-bold text-rose-400 mb-1 flex justify-between">年份 <span>(Admin)</span></label>
                                        <input value={editForm.year} onChange={e => setEditForm(f => ({...f, year: e.target.value}))} className="w-full bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500" maxLength={4} />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-rose-400 mb-1 flex justify-between">音轨号 <span>(Admin)</span></label>
                                        <input value={editForm.trackNumber} onChange={e => setEditForm(f => ({...f, trackNumber: e.target.value.replace(/\D/g, '')}))} className="w-full bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500" />
                                    </div>
                                </div>
                                <div className="mt-2 pt-4 border-t border-rose-100 flex items-center justify-between">
                                    <h3 className="block text-xs font-bold text-rose-400 flex items-center gap-1">
                                        <FileAudio size={12} /> 歌词文件 <span>(Admin)</span>
                                    </h3>
                                    <div className="flex items-center gap-2">
                                        <input type="file" ref={lyricsInputRef} accept=".lrc,.txt" className="hidden" onChange={handleLyricsUpload} />
                                        <button type="button" onClick={() => lyricsInputRef.current?.click()} className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-xs font-bold transition-colors">
                                            上传歌词
                                        </button>
                                        <button type="button" onClick={handleDeleteLyrics} className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-500 rounded-lg text-xs font-bold transition-colors">
                                            重置/删除
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <>
                        <InfoItem icon={Disc} label="专辑" value={displayAlbum} />
                        <InfoItem icon={Clock} label="时长" value={displayDuration} />
                        <InfoItem icon={FileAudio} label="格式" value={displayFormat} />
                        <InfoItem icon={HardDrive} label="大小" value={displaySize} />
                        {details?.genre && <InfoItem icon={Activity} label="流派" value={details.genre} />}
                        {details?.year && <InfoItem icon={Clock} label="年份" value={String(details.year)} />}
                        {details?.trackNumber != null && <InfoItem icon={Disc} label="音轨号" value={String(details.trackNumber)} />}
                    </>
                )}
            </div>

            {/* Technical Specs (if valid) */}
            {(bitrate !== '-' || sampleRate !== '-') && (
                <div className="mb-8 p-4 rounded-2xl bg-slate-50 border border-slate-100">
                    <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                        <Activity size={14} /> 音质
                    </h3>
                    <div className="flex justify-between items-center text-sm font-mono text-slate-600">
                        <div className="flex flex-col items-center gap-1">
                            <span className="text-[10px] text-slate-400">比特率</span>
                            <span className="font-bold">{bitrate}</span>
                        </div>
                        <div className="w-[1px] h-8 bg-slate-200"></div>
                        <div className="flex flex-col items-center gap-1">
                            <span className="text-[10px] text-slate-400">采样率</span>
                            <span className="font-bold">{sampleRate}</span>
                        </div>
                    </div>
                </div>
            )}

            {/* Source Location */}
            <div className="space-y-3">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
                    <Server size={14} /> 来源
                </h3>
                
                <div className={`p-4 rounded-2xl border ${sourceInfo.border} bg-gradient-to-br ${sourceInfo.gradient} relative overflow-hidden group`}>
                    <div className="relative z-10 flex flex-col gap-3">
                        <div className="flex items-center gap-3">
                            <div className={`p-2.5 ${sourceInfo.iconBg} rounded-xl shadow-sm ring-1 ring-black/5`}>
                                {sourceInfo.icon}
                            </div>
                            <div className="flex flex-col">
                                <span className={`text-[10px] font-black tracking-widest uppercase opacity-60 ${sourceInfo.textColor}`}>{sourceInfo.type}</span>
                                <span className={`font-bold text-sm ${sourceInfo.textColor}`}>{sourceInfo.label}</span>
                            </div>
                        </div>
                        
                    </div>
                    
                    {/* Decorative Background Icon */}
                    <div className="absolute -right-4 -bottom-4 opacity-10 transform rotate-12 scale-150 pointer-events-none group-hover:scale-[1.6] transition-transform duration-500">
                        {sourceInfo.decIcon}
                    </div>
                </div>
            </div>

            {loading && (
                <div className="mt-4 text-center text-xs text-slate-400 animate-pulse">
                    正在获取元数据...
                </div>
            )}
        </div>
      </div>
    </div>
  );
};

const InfoItem = ({ icon: Icon, label, value }: { icon: any, label: string, value: string }) => (
    <div className="flex items-start gap-3">
        <div className="p-2 rounded-xl bg-slate-50 text-slate-400 shrink-0">
            <Icon size={18} />
        </div>
        <div className="min-w-0">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-0.5">{label}</div>
            <div className="text-sm font-bold text-slate-700 truncate" title={value}>{value || '-'}</div>
        </div>
    </div>
);
