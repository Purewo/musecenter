import { useEffect, useState } from 'react';
import type { ImgHTMLAttributes } from 'react';
import { useAccountSession } from '../../hooks/useAccountSession';
import { fetchKugouMedia } from '../../utils/apiClient';
import { isKugouMediaPath } from '../../utils/kugouMediaPath';

export function useKugouArtwork(src?: string | null) {
    const session = useAccountSession();
    const [image, setImage] = useState<{ path: string; generation: number; url: string }>();
    const path = isKugouMediaPath(src) ? src : undefined;
    useEffect(() => {
        if (!path || session.status !== 'ready') return;
        const controller = new AbortController();
        let url: string | undefined;
        void fetchKugouMedia(path, 'image', controller.signal).then(blob => {
            if (controller.signal.aborted) return;
            url = URL.createObjectURL(blob);
            setImage({ path, generation: session.generation, url });
        }).catch(() => {});
        return () => {
            controller.abort();
            if (url) URL.revokeObjectURL(url);
        };
    }, [path, session.generation, session.status]);
    if (!path) return src ?? undefined;
    if (session.status === 'ready' && image?.path === path && image.generation === session.generation) return image.url;
    return undefined;
}

function PrivateArtwork({ src, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
    const url = useKugouArtwork(src);
    return <img {...props} src={url} />;
}

export function KugouArtwork(props: ImgHTMLAttributes<HTMLImageElement>) {
    return isKugouMediaPath(props.src) ? <PrivateArtwork {...props} /> : <img {...props} />;
}
