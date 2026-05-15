import React, { useState, useEffect } from 'react';
import { X, Save, Key, Loader2, Music, User, Disc, Tag, Calendar, ListOrdered } from 'lucide-react';
import { Song } from '../types';
import { apiClient } from '../utils/apiClient';
import { useToast } from '../contexts/ToastContext';

interface MetadataEditModalProps {
    song: Song;
    onClose: () => void;
}

export const MetadataEditModal: React.FC<MetadataEditModalProps> = ({ song, onClose }) => {
    const { showToast } = useToast();
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [userRole, setUserRole] = useState<'user' | 'admin'>('user');

    // Values
    const [form, setForm] = useState({
        title: song.title || '',
        artist: song.artist || '',
        album: song.album || '',
        genre: '',
        year: '',
        trackNumber: ''
    });

    useEffect(() => {
        const init = async () => {
            try {
                // Determine user role
                const me = await apiClient.getMe();
                setUserRole(me.user?.role || 'user');

                // Get full metadata if available
                const detail: any = await apiClient.getLibrarySongDetail(song.id);
                setForm({
                    title: detail.title || song.title || '',
                    artist: detail.artist || song.artist || '',
                    album: detail.album || song.album || '',
                    genre: detail.genre || '',
                    year: detail.year ? String(detail.year) : '',
                    trackNumber: detail.trackNumber ? String(detail.trackNumber) : ''
                });
            } catch (error) {
                // If API fails, just use the local song data
            } finally {
                setIsLoading(false);
            }
        };
        init();
    }, [song.id]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSaving(true);
        try {
            const patch: any = {
                title: form.title,
                artist: form.artist,
                album: form.album,
                genre: form.genre,
            };
            if (userRole === 'admin') {
                if (form.year) patch.year = parseInt(form.year, 10);
                if (form.trackNumber) patch.trackNumber = parseInt(form.trackNumber, 10);
            }
            await apiClient.updateSongMetadata(song.id, patch);
            showToast("元数据更新成功", "success");
            onClose();
            // Fire an event to tell parent lists to refresh or update
            window.dispatchEvent(new CustomEvent('song-metadata-updated', { detail: { id: song.id, patch } }));
        } catch (error: any) {
            showToast(error.message || "更新失败", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setForm({ ...form, [e.target.name]: e.target.value });
    };

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-lg flex flex-col animate-in fade-in zoom-in-95 duration-200">
                {/* Header */}
                <div className="flex items-center justify-between p-5 pb-3 border-b border-slate-100">
                    <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                        <Tag size={18} className="text-blue-500" /> 编辑元数据
                    </h3>
                    <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 mb-2">
                        <X size={20} />
                    </button>
                </div>

                {/* Content */}
                <div className="p-6 overflow-y-auto max-h-[70vh]">
                    {isLoading ? (
                        <div className="flex justify-center p-10">
                            <Loader2 size={24} className="animate-spin text-slate-400" />
                        </div>
                    ) : (
                        <form id="metadata-form" onSubmit={handleSubmit} className="space-y-4">
                            <div className="space-y-4">
                                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">基本信息</h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">
                                            <Music size={12} /> 标题 (Title)
                                        </label>
                                        <input 
                                            name="title" value={form.title} onChange={handleChange} required
                                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">
                                            <User size={12} /> 艺术家 (Artist)
                                        </label>
                                        <input 
                                            name="artist" value={form.artist} onChange={handleChange}
                                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">
                                            <Disc size={12} /> 专辑 (Album)
                                        </label>
                                        <input 
                                            name="album" value={form.album} onChange={handleChange}
                                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">
                                            <Tag size={12} /> 流派 (Genre)
                                        </label>
                                        <input 
                                            name="genre" value={form.genre} onChange={handleChange}
                                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors"
                                        />
                                    </div>
                                </div>
                            </div>
                            
                            <div className="pt-4 mt-2 border-t border-slate-100">
                                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center justify-between">
                                    <span>高级信息</span>
                                    {userRole !== 'admin' && <span className="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded font-black">仅管理员可修改</span>}
                                </h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">
                                            <Calendar size={12} /> 年份 (Year)
                                        </label>
                                        <input 
                                            type="number" name="year" value={form.year} onChange={handleChange}
                                            disabled={userRole !== 'admin'}
                                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">
                                            <ListOrdered size={12} /> 音轨号 (Track No.)
                                        </label>
                                        <input 
                                            type="number" name="trackNumber" value={form.trackNumber} onChange={handleChange}
                                            disabled={userRole !== 'admin'}
                                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                        />
                                    </div>
                                </div>
                            </div>
                        </form>
                    )}
                </div>

                {/* Footer */}
                <div className="p-5 border-t border-slate-100 flex justify-end gap-3">
                    <button 
                        onClick={onClose}
                        className="px-4 py-2 text-slate-500 hover:bg-slate-100 rounded-lg text-sm font-bold transition-colors"
                        type="button"
                    >
                        取消
                    </button>
                    <button
                        form="metadata-form"
                        type="submit"
                        disabled={isSaving || isLoading}
                        className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-bold shadow-sm transition-colors flex items-center gap-2 disabled:opacity-50"
                    >
                        {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        保存
                    </button>
                </div>
            </div>
        </div>
    );
};
