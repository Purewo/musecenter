
import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = "确认",
  cancelText = "取消",
  isDanger = false
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-slate-900/20 backdrop-blur-sm animate-in fade-in duration-200"
        onClick={onClose}
      ></div>
      
      {/* Modal Card */}
      <div className="relative bg-white rounded-[28px] shadow-[0_20px_60px_-15px_rgba(0,0,0,0.15)] w-full max-w-sm p-6 animate-in zoom-in-95 duration-200 border border-white/60">
        <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 text-slate-300 hover:text-slate-500 hover:bg-slate-100 rounded-full transition-colors"
        >
            <X size={20} />
        </button>

        <div className="flex flex-col items-center text-center pt-2">
            {/* Animated Icon Bubble */}
            <div className={`w-16 h-16 rounded-3xl flex items-center justify-center mb-5 shadow-sm ${isDanger ? 'bg-red-50 text-red-500' : 'bg-blue-50 text-blue-500'}`}>
                <AlertTriangle size={32} strokeWidth={2.5} className={isDanger ? "animate-pulse" : ""} />
            </div>

            <h3 className="text-xl font-black text-slate-800 mb-2 tracking-tight">{title}</h3>
            
            <p className="text-sm text-slate-500 font-medium leading-relaxed px-4 mb-2">
                {message}
            </p>

            {/* Actions */}
            <div className="flex gap-3 w-full mt-8">
                <button
                    onClick={onClose}
                    className="flex-1 py-3.5 text-slate-500 font-bold text-sm hover:bg-slate-100 hover:text-slate-700 rounded-2xl transition-colors"
                >
                    {cancelText}
                </button>
                <button
                    onClick={() => {
                        onConfirm();
                    }}
                    className={`flex-1 py-3.5 text-white font-bold text-sm rounded-2xl transition-all shadow-lg hover:scale-[1.02] active:scale-95 flex items-center justify-center gap-2
                        ${isDanger
                            ? 'bg-gradient-to-br from-red-500 to-rose-600 hover:from-red-600 hover:to-rose-700 shadow-red-200'
                            : 'bg-gradient-to-br from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 shadow-blue-200'
                        }
                    `}
                >
                    {confirmText}
                </button>
            </div>
        </div>
      </div>
    </div>
  );
};
