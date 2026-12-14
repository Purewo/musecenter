import { useCallback, useSyncExternalStore } from 'react';
import { useToast } from '../contexts/ToastContext';
import { getPlaybackTransportMode, setPlaybackTransportMode, subscribePlaybackTransportMode } from '../utils/playbackTransportPreference';
export function usePlaybackTransportMode() {
    const mode = useSyncExternalStore(subscribePlaybackTransportMode, getPlaybackTransportMode, () => 'proxy' as const);
    const { showToast } = useToast();
    const setProxyEnabled = useCallback((enabled: boolean) => {
        const result = setPlaybackTransportMode(enabled ? 'proxy' : 'redirect');
        showToast(result.saved ? '保存在本浏览器，下次播放生效' : '无法保存至本地存储，当前偏好仅本次会话有效，下次播放生效', result.saved ? 'success' : 'warning');
        return result;
    }, [showToast]);
    return { mode, isProxyEnabled: mode === 'proxy', setProxyEnabled };
}
