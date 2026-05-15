import React, { useState, useEffect } from 'react';
import { X, Key, Shield, UserX, Loader2 } from 'lucide-react';
import { apiClient } from '../utils/apiClient';
import { useToast } from '../contexts/ToastContext';

export const SettingsModal: React.FC<{ onClose: () => void; user: any }> = ({ onClose, user }) => {
    const { showToast } = useToast();
    
    // --- Profile State ---
    const [oldPassword, setOldPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handlePasswordChange = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!oldPassword || !newPassword) return showToast("请输入完整密码信息", "warning");

        setIsSubmitting(true);
        try {
            await apiClient.changePassword(oldPassword, newPassword);
            showToast("密码修改成功，请重新登录", "success");
            setTimeout(() => apiClient.logout(), 1500); // Trigger logout
        } catch (e: any) {
            showToast(e.message || "修改密码失败", "error");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[85vh] flex flex-col animate-in fade-in zoom-in-95 duration-200">
                
                {/* Header */}
                <div className="flex items-center justify-between p-5 pb-3 border-b border-slate-100">
                    <div className="flex gap-4">
                        <button 
                            className={`text-sm font-bold pb-2 border-b-2 transition-colors border-blue-500 text-blue-600`}
                        >
                            个人设置
                        </button>
                    </div>
                    <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 mb-2">
                        <X size={20} />
                    </button>
                </div>

                {/* Content */}
                <div className="p-6 overflow-y-auto min-h-[300px]">
                    <div>
                        <h3 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <Key size={16} className="text-blue-500" /> 修改密码
                        </h3>
                        <form onSubmit={handlePasswordChange} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-500 mb-1">当前密码</label>
                                <input 
                                    type="password"
                                    value={oldPassword}
                                    onChange={e => setOldPassword(e.target.value)}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors"
                                    placeholder="输入当前密码"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 mb-1">新密码</label>
                                <input 
                                    type="password"
                                    value={newPassword}
                                    onChange={e => setNewPassword(e.target.value)}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors"
                                    placeholder="输入新密码 (至少6位)"
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-sm shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                            >
                                {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : null}
                                确认修改
                            </button>
                        </form>
                    </div>
                </div>
            </div>
        </div>
    );
};
