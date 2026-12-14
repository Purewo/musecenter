
import React, { useState, useRef, useEffect } from 'react';
import { X, ListMusic, Loader2, Edit3 } from 'lucide-react';

interface CreatePlaylistModalProps {
  onClose: () => void;
  // Renamed to 'onSubmit' to be generic for Create or Update
  onSubmit: (name: string, description: string) => Promise<boolean>;
  initialName?: string;
  initialDescription?: string;
  mode?: 'create' | 'edit';
}

export const CreatePlaylistModal: React.FC<CreatePlaylistModalProps> = ({ 
    onClose, 
    onSubmit,
    initialName = '',
    initialDescription = '',
    mode = 'create'
}) => {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Focus input on mount
    if (inputRef.current) {
        inputRef.current.focus();
        // Select text if editing
        if (mode === 'edit') {
            inputRef.current.select();
        }
    }
  }, [mode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setIsSubmitting(true);
    // Wait for the creation/update to finish
    const success = await onSubmit(name, description);
    setIsSubmitting(false);
    
    if (success) {
        onClose();
    }
  };

  const isEdit = mode === 'edit';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/30 backdrop-blur-sm animate-in fade-in duration-200"
        onClick={onClose}
      ></div>

      {/* Modal Content */}
      <div className="relative bg-white rounded-[24px] shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95 duration-200 border border-white/50">
        <button 
            onClick={onClose}
            className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
        >
            <X size={20} />
        </button>

        <div className="flex items-center gap-3 mb-6">
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-sm ${isEdit ? 'bg-blue-50 text-blue-600' : 'bg-blue-50 text-blue-600'}`}>
                {isEdit ? <Edit3 size={24} /> : <ListMusic size={24} />}
            </div>
            <div>
                <h2 className="text-xl font-bold text-slate-800">{isEdit ? '编辑歌单' : '新建歌单'}</h2>
                <p className="text-xs text-slate-400 font-medium mt-0.5">{isEdit ? '更新您的歌单详情' : '在您的音乐库中添加新收藏'}</p>
            </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-500 uppercase ml-1">名称</label>
                <input 
                    ref={inputRef}
                    type="text" 
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="我最爱的歌单"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:border-blue-500 focus:bg-white outline-none transition-all placeholder:text-slate-400 font-medium shadow-sm focus:shadow-md"
                    maxLength={50}
                />
            </div>

            <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-500 uppercase ml-1">描述 <span className="font-normal text-slate-400 normal-case">（可选）</span></label>
                <textarea 
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="添加描述..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:border-blue-500 focus:bg-white outline-none transition-all placeholder:text-slate-400 resize-none h-24 shadow-sm focus:shadow-md"
                    maxLength={200}
                />
            </div>

            <div className="pt-4 flex gap-3">
                <button 
                    type="button" 
                    onClick={onClose}
                    className="flex-1 py-3 text-slate-600 font-bold text-sm hover:bg-slate-100 rounded-xl transition-colors"
                >
                    取消
                </button>
                <button 
                    type="submit" 
                    disabled={!name.trim() || isSubmitting}
                    className={`flex-1 py-3 text-white font-bold text-sm rounded-xl transition-all shadow-lg disabled:shadow-none flex items-center justify-center gap-2
                        ${isEdit 
                            ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-200 disabled:bg-slate-200 disabled:text-slate-400'
                            : 'bg-blue-600 hover:bg-blue-700 shadow-blue-200 disabled:bg-slate-200 disabled:text-slate-400'
                        }
                    `}
                >
                    {isSubmitting ? (
                        <>
                            <Loader2 size={18} className="animate-spin" /> {isEdit ? '保存中...' : '创建中...'}
                        </>
                    ) : (
                        isEdit ? '保存更改' : '创建歌单'
                    )}
                </button>
            </div>
        </form>
      </div>
    </div>
  );
};
