import React, { useState } from 'react';
import { Music2, UserRound } from 'lucide-react';

export const ShareArtwork: React.FC<{ src: string | null | undefined; alt: string; avatar?: boolean; className?: string }> = ({ src, alt, avatar, className = '' }) => {
    const [failed, setFailed] = useState<string | null>(null);
    return <div className={`overflow-hidden bg-gradient-to-br from-rose-50 via-slate-50 to-blue-100 flex items-center justify-center ${className}`}>
        {src && failed !== src
            ? <img src={src} alt={alt} referrerPolicy="no-referrer" className="w-full h-full object-cover" onError={() => setFailed(src)} />
            : avatar ? <UserRound aria-label={alt} size={20} className="text-slate-400" /> : <Music2 aria-label={alt} className="w-1/3 h-1/3 text-blue-300" strokeWidth={1.25} />}
    </div>;
};
