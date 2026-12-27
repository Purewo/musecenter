import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import { useWebUpgrade } from '../../contexts/WebUpgradeContext';
import type { UserProfile } from '../../webUpgradeTypes';
import { resolveFileUrl } from '../../utils/apiClient';
import { validateAvatarFile, validateProfileNickname } from './mobileWebUpgradeHelpers';

interface MobileProfileEditSheetProps {
    isOpen: boolean;
    initialNickname: string;
    initialAvatarUrl?: string | null;
    onClose: () => void;
    onUpdated: (user: UserProfile) => void;
    onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const MobileProfileEditSheet: React.FC<MobileProfileEditSheetProps> = ({
    isOpen,
    initialNickname,
    initialAvatarUrl,
    onClose,
    onUpdated,
    onToast,
}) => {
    const core = useWebUpgrade();
    const [nickname, setNickname] = useState(initialNickname);
    const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl ?? null);
    const [uploadingAvatar, setUploadingAvatar] = useState(false);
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

    const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        const check = validateAvatarFile(file);
        if (check.valid === false) {
            setError(check.error);
            return;
        }
        setUploadingAvatar(true);
        setError(null);
        try {
            const res = await core.uploadAvatar(file);
            if (res?.user) {
                setAvatarUrl(res.user.avatarUrl);
                onUpdated(res.user);
            }
            onToast?.('头像已更新', 'success');
        } catch (err: any) {
            setError(err?.message || '头像上传失败');
        } finally {
            setUploadingAvatar(false);
        }
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        const check = validateProfileNickname(nickname);
        if (check.valid === false) {
            setError(check.error);
            return;
        }
        setError(null);
        try {
            const res = await core.updateProfile(check.nickname);
            if (res?.user) {
                onUpdated(res.user);
            }
            onToast?.('个人资料已保存', 'success');
            onClose();
        } catch (err: any) {
            setError(err?.message || '保存昵称失败');
        }
    };

    const resolvedAvatar = avatarUrl ? resolveFileUrl(avatarUrl) : '';

    return (
        <div
            className="fixed inset-0 z-[245] flex items-end justify-center bg-black/55 backdrop-blur-sm"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="编辑个人资料"
                data-testid="mobile-profile-edit-sheet"
                className="w-full max-w-lg rounded-t-[28px] bg-white text-slate-900 shadow-2xl max-h-[85dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-center pt-3 pb-1">
                    <div className="w-10 h-1 rounded-full bg-slate-200" />
                </div>

                <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
                    <h2 className="text-base font-black text-slate-800">编辑资料</h2>
                    <button
                        type="button"
                        aria-label="关闭编辑资料"
                        onClick={onClose}
                        className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
                    >
                        <X size={20} />
                    </button>
                </div>

                <form onSubmit={handleSave} className="px-5 py-5 space-y-5 overflow-y-auto">
                    {/* Avatar Picker */}
                    <div className="flex flex-col items-center gap-2">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={handleAvatarChange}
                        />
                        <button
                            type="button"
                            data-testid="profile-avatar-upload-btn"
                            disabled={uploadingAvatar || core.busy}
                            onClick={() => fileInputRef.current?.click()}
                            className="relative w-20 h-20 rounded-full overflow-hidden border-2 border-blue-200 bg-slate-100 flex items-center justify-center"
                        >
                            {resolvedAvatar ? (
                                <img src={resolvedAvatar} alt="头像预览" className="w-full h-full object-cover" />
                            ) : (
                                <span className="text-xl font-black text-slate-500">
                                    {(nickname.trim() || 'M').slice(0, 1).toUpperCase()}
                                </span>
                            )}
                            <span className="absolute inset-0 bg-black/35 flex items-center justify-center text-white">
                                {uploadingAvatar ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />}
                            </span>
                        </button>
                        <span className="text-xs text-slate-400">支持 PNG / JPEG / WebP，最大 5 MiB</span>
                    </div>

                    {/* Nickname */}
                    <div>
                        <label htmlFor="mobile-profile-nickname" className="block text-xs font-bold text-slate-600 mb-1.5">
                            昵称
                        </label>
                        <input
                            id="mobile-profile-nickname"
                            type="text"
                            maxLength={32}
                            value={nickname}
                            onChange={e => {
                                setNickname(e.target.value);
                                if (error) setError(null);
                            }}
                            placeholder="输入 1–32 字符昵称"
                            className="w-full min-h-12 px-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-blue-500"
                        />
                    </div>

                    {error && (
                        <div role="alert" data-testid="profile-edit-error" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-600">
                            {error}
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-3 pt-1">
                        <button
                            type="button"
                            onClick={onClose}
                            className="min-h-12 rounded-2xl bg-slate-100 text-slate-700 text-sm font-bold"
                        >
                            取消
                        </button>
                        <button
                            type="submit"
                            data-testid="profile-edit-save-btn"
                            disabled={core.busy || uploadingAvatar}
                            className="min-h-12 rounded-2xl bg-blue-600 text-white text-sm font-bold disabled:opacity-50 flex items-center justify-center gap-1.5"
                        >
                            {core.busy && <Loader2 size={16} className="animate-spin" />}
                            保存
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
