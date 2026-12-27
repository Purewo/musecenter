import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, Loader2, User, X } from 'lucide-react';
import { useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useToast } from '../../contexts/ToastContext';
import { resolveFileUrl } from '../../utils/apiClient';
import type { UserProfile } from '../../webUpgradeTypes';

export interface ProfileEditModalProps {
    isOpen: boolean;
    initialNickname: string;
    initialAvatarUrl?: string | null;
    onClose: () => void;
    onSaved: (profile: UserProfile) => void;
}

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export const ProfileEditModal: React.FC<ProfileEditModalProps> = ({
    isOpen,
    initialNickname,
    initialAvatarUrl,
    onClose,
    onSaved,
}) => {
    const core = useWebUpgrade();
    const { showToast } = useToast();

    const [nickname, setNickname] = useState(initialNickname);
    const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl ?? null);
    const [uploadingAvatar, setUploadingAvatar] = useState(false);
    const [savingProfile, setSavingProfile] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isOpen) {
            setNickname(initialNickname);
            setAvatarUrl(initialAvatarUrl ?? null);
            setError(null);
        }
    }, [isOpen, initialNickname, initialAvatarUrl]);

    if (!isOpen) return null;

    const resolvedAvatar = avatarUrl ? resolveFileUrl(avatarUrl) : null;

    const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        if (!ALLOWED_MIME_TYPES.has(file.type)) {
            setError('仅支持 PNG、JPEG、WebP 格式的头像图片');
            return;
        }
        if (file.size > MAX_AVATAR_BYTES) {
            setError('头像图片大小不能超过 5 MB');
            return;
        }

        setUploadingAvatar(true);
        setError(null);
        try {
            const updated = await core.uploadAvatar(file);
            setAvatarUrl(updated.avatarUrl);
            onSaved(updated);
            window.dispatchEvent(new CustomEvent('profile:updated', { detail: updated }));
            showToast('头像更新成功', 'success');
        } catch (err: any) {
            setError(err?.message || '头像上传失败');
        } finally {
            setUploadingAvatar(false);
        }
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        const trimmed = nickname.trim();
        if (!trimmed || trimmed.length > 32) {
            setError('昵称长度需在 1 至 32 个字符之间');
            return;
        }

        setSavingProfile(true);
        setError(null);
        try {
            const updated = await core.updateProfile(trimmed);
            onSaved(updated);
            window.dispatchEvent(new CustomEvent('profile:updated', { detail: updated }));
            showToast('个人资料已保存', 'success');
            onClose();
        } catch (err: any) {
            setError(err?.message || '保存昵称失败');
        } finally {
            setSavingProfile(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[160] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
            <div
                role="dialog"
                aria-modal="true"
                aria-label="编辑个人资料"
                className="relative w-full max-w-md overflow-hidden rounded-[28px] bg-white shadow-2xl border border-slate-100"
            >
                <header className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
                    <h2 className="text-base font-bold text-slate-800">编辑个人资料</h2>
                    <button
                        type="button"
                        aria-label="关闭编辑资料"
                        onClick={onClose}
                        className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    >
                        <X size={18} />
                    </button>
                </header>

                <form onSubmit={handleSubmit} className="p-6 space-y-5">
                    <div className="flex flex-col items-center gap-3">
                        <div className="relative">
                            <div className="h-20 w-20 overflow-hidden rounded-full border-4 border-slate-100 bg-slate-100 shadow-sm flex items-center justify-center text-slate-400">
                                {resolvedAvatar ? (
                                    <img src={resolvedAvatar} alt="用户头像" className="h-full w-full object-cover" />
                                ) : (
                                    <User size={32} />
                                )}
                            </div>
                            <button
                                type="button"
                                disabled={uploadingAvatar || core.busy}
                                onClick={() => fileInputRef.current?.click()}
                                aria-label="上传新头像"
                                className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-white shadow-md hover:bg-blue-700 disabled:opacity-50"
                            >
                                {uploadingAvatar ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
                            </button>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={handleFileChange}
                                className="hidden"
                            />
                        </div>
                        <span className="text-[11px] text-slate-400">支持 PNG / JPEG / WebP，最大 5 MB</span>
                    </div>

                    <div>
                        <label htmlFor="profile-nickname" className="block text-xs font-bold text-slate-600 mb-1.5">
                            昵称
                        </label>
                        <input
                            id="profile-nickname"
                            type="text"
                            maxLength={32}
                            value={nickname}
                            onChange={e => {
                                setNickname(e.target.value);
                                setError(null);
                            }}
                            disabled={savingProfile || core.busy}
                            placeholder="请输入昵称（1-32字符）"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        />
                    </div>

                    {error && (
                        <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-600">
                            {error}
                        </div>
                    )}

                    <div className="flex items-center justify-end gap-2.5 pt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-xl px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100"
                        >
                            取消
                        </button>
                        <button
                            type="submit"
                            disabled={savingProfile || uploadingAvatar || core.busy}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                        >
                            {savingProfile ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                            保存资料
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
