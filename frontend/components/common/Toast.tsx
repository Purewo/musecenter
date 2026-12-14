
import React, { useEffect, useState } from 'react';
import { Check, X, Sparkles, AlertTriangle, Heart, SkipForward, Download } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info' | 'warning' | 'love' | 'play_next' | 'download_start';

interface ToastProps {
  message: string;
  type?: ToastType;
  isVisible: boolean;
  onClose: () => void;
}

export const Toast: React.FC<ToastProps> = ({ message, type = 'success', isVisible, onClose }) => {
  const [shouldRender, setShouldRender] = useState(false);

  useEffect(() => {
    if (isVisible) {
      setShouldRender(true);
    } else {
      const timer = setTimeout(() => setShouldRender(false), 500); // Allow exit animation to finish
      return () => clearTimeout(timer);
    }
  }, [isVisible]);

  if (!shouldRender) return null;

  // Candy Bubble Themes
  const themes: Record<string, any> = {
    success: {
      bg: 'bg-gradient-to-r from-emerald-400 to-teal-400',
      shadow: 'shadow-[0_8px_20px_-6px_rgba(52,211,153,0.6)]',
      icon: <Check size={18} strokeWidth={3} className="text-emerald-500" />,
      iconBg: 'bg-white',
      textColor: 'text-white'
    },
    error: {
      bg: 'bg-gradient-to-r from-red-500 to-rose-600',
      shadow: 'shadow-[0_8px_20px_-6px_rgba(239,68,68,0.6)]',
      icon: <X size={18} strokeWidth={3} className="text-red-500" />,
      iconBg: 'bg-white',
      textColor: 'text-white'
    },
    info: {
      bg: 'bg-gradient-to-r from-sky-400 to-blue-500',
      shadow: 'shadow-[0_8px_20px_-6px_rgba(56,189,248,0.6)]',
      icon: <Sparkles size={18} strokeWidth={3} className="text-blue-500" />,
      iconBg: 'bg-white',
      textColor: 'text-white'
    },
    warning: {
      bg: 'bg-gradient-to-r from-amber-400 to-orange-400',
      shadow: 'shadow-[0_8px_20px_-6px_rgba(251,191,36,0.6)]',
      icon: <AlertTriangle size={18} strokeWidth={3} className="text-orange-500" />,
      iconBg: 'bg-white',
      textColor: 'text-white'
    },
    love: {
      bg: 'bg-gradient-to-r from-pink-400 to-rose-500',
      shadow: 'shadow-[0_8px_20px_-6px_rgba(244,63,94,0.6)]',
      icon: <Heart size={18} strokeWidth={3} className="text-rose-500 fill-rose-500" />,
      iconBg: 'bg-white',
      textColor: 'text-white'
    },
    play_next: {
      // Light Purple Theme matching the user request
      bg: 'bg-blue-50 border border-blue-100/50',
      shadow: 'shadow-[0_8px_20px_-6px_rgba(168,85,247,0.3)]',
      icon: <SkipForward size={18} strokeWidth={3} className="text-white fill-white" />,
      iconBg: 'bg-[#3b82f6]', // Purple-500
      textColor: 'text-blue-600'
    },
    download_start: {
      // Reference: Mint green background, solid green icon, green dot
      bg: 'bg-[#ecfdf5] border border-emerald-100/50',
      shadow: 'shadow-[0_8px_20px_-6px_rgba(16,185,129,0.25)]',
      icon: <Download size={18} strokeWidth={2.5} className="text-white" />,
      iconBg: 'bg-[#10b981]', // Emerald-500
      textColor: 'text-[#065f46]', // Emerald-800
      extra: <div className="w-2 h-2 rounded-full bg-[#34d399] ml-3 mr-1 animate-pulse motion-reduce:animate-none"></div> // Emerald-400 Dot
    }
  };

  const theme = themes[type] || themes.success;

  return (
    <div className={`
        fixed z-[10000] flex justify-center pointer-events-none perspective-1000
        top-6 left-1/2 -translate-x-1/2
        md:top-24 md:left-[calc(50%+9rem)]
    `}>
      <div 
        className={`
          pointer-events-auto
          flex items-center gap-3 pl-2 pr-4 py-2 rounded-full
          ${theme.bg} ${theme.shadow}
          ${theme.textColor} ring-1 ring-white/20 backdrop-blur-md
          transform transition-all duration-500 cubic-bezier(0.34, 1.56, 0.64, 1)
          ${isVisible ? 'translate-y-0 opacity-100 scale-100 rotate-x-0' : '-translate-y-16 opacity-0 scale-75 rotate-x-90'}
        `}
      >
        {/* Icon Circle */}
        <div className={`w-8 h-8 rounded-full ${theme.iconBg} flex items-center justify-center shrink-0 shadow-sm transform transition-transform duration-300 hover:scale-110`}>
            {theme.icon}
        </div>
        
        {/* Message Text */}
        <span className="text-sm font-bold tracking-wide drop-shadow-sm pr-1 select-none whitespace-nowrap">
            {message}
        </span>

        {/* Extra Element (e.g. Dot for Download) */}
        {theme.extra}

        {/* Close Button */}
        {type !== 'download_start' && (
            <button 
                onClick={onClose}
                className={`ml-2 p-1 rounded-full hover:bg-black/5 transition-colors ${type === 'play_next' ? 'text-blue-400 hover:text-blue-600' : 'text-white/70 hover:text-white'}`}
            >
                <X size={14} strokeWidth={3} />
            </button>
        )}
      </div>
    </div>
  );
};
