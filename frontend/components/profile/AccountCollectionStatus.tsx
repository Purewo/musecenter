import React from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import type { CollectionState } from '../../types';

export const AccountCollectionStatus: React.FC<{ state: CollectionState; onRetry: () => void }> = ({ state, onRetry }) => {
    if (state.status === 'ready') return null;
    const text = state.status === 'loading' ? '正在读取当前账号数据…' : state.status === 'not_authenticated' ? '请登录后查看当前账号内容' : state.status === 'error' ? (state.error || '读取失败，请重试') : state.reason === 'SAVE_CONFIRMATION_UNSUPPORTED' ? '浏览器无法确认文件保存，暂无可确认的下载记录' : '当前数据不可获取';
    return <div role={state.status === 'error' ? 'alert' : 'status'} className="p-6 text-sm text-slate-500 flex flex-wrap items-center justify-center gap-3">
        {state.status === 'loading' && <Loader2 size={18} className="animate-spin" />}
        <span>{text}</span>
        {state.status !== 'loading' && <button type="button" onClick={onRetry} className="min-h-11 px-3 rounded-xl text-blue-600 hover:bg-blue-50 flex items-center gap-1"><RefreshCw size={14} />{state.status === 'not_authenticated' ? '重新验证登录' : '重试'}</button>}
    </div>;
};
