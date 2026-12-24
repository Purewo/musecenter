import React, { useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Link2 } from 'lucide-react';
import type { McpExamples } from '../../types';
import type { ToastType } from '../common/Toast';
import { copyTextWithFallback, formatMcpEndpointUrl } from './mcpUiModel';

export interface McpConnectionCardProps {
    endpoint: string;
    examples: McpExamples | null;
    isLoading: boolean;
    onRequestExamples?: () => void;
    showToast: (message: string, type?: ToastType) => void;
}

export const McpConnectionCard: React.FC<McpConnectionCardProps> = ({
    endpoint,
    examples,
    isLoading,
    onRequestExamples,
    showToast,
}) => {
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [examplesOpen, setExamplesOpen] = useState(false);
    const endpointRef = useRef<HTMLDivElement>(null);
    const initRef = useRef<HTMLPreElement>(null);
    const callRef = useRef<HTMLPreElement>(null);

    const fullEndpointUrl = formatMcpEndpointUrl(endpoint || '/mcp');

    const handleCopy = async (key: string, value: string, fallbackEl: HTMLElement | null) => {
        const ok = await copyTextWithFallback(value, fallbackEl);
        if (ok) {
            setCopiedKey(key);
            showToast('已复制到剪贴板', 'success');
            window.setTimeout(() => {
                setCopiedKey(prev => (prev === key ? null : prev));
            }, 2000);
        } else {
            showToast('自动复制失败，请手动选中复制', 'warning');
        }
    };

    const handleToggleExamples = () => {
        const next = !examplesOpen;
        setExamplesOpen(next);
        if (next && !examples && !isLoading && onRequestExamples) {
            onRequestExamples();
        }
    };

    const initJson = examples ? JSON.stringify(examples.initialize, null, 2) : '';
    const callJson = examples ? JSON.stringify(examples.call, null, 2) : '';

    return (
        <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1">
                        <Link2 size={13} className="text-blue-600 shrink-0" />
                        <span>连接地址</span>
                    </div>
                    <div
                        ref={endpointRef}
                        className="font-mono text-xs text-slate-800 bg-white border border-slate-200/80 rounded-lg px-2.5 py-2 overflow-x-auto whitespace-nowrap select-all"
                    >
                        {fullEndpointUrl}
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => void handleCopy('endpoint', fullEndpointUrl, endpointRef.current)}
                    className="min-h-11 sm:min-h-9 sm:self-end shrink-0 px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors inline-flex items-center justify-center gap-1.5"
                >
                    {copiedKey === 'endpoint' ? (
                        <>
                            <Check size={14} className="text-emerald-600" />
                            <span>已复制</span>
                        </>
                    ) : (
                        <>
                            <Copy size={14} className="text-slate-500" />
                            <span>复制</span>
                        </>
                    )}
                </button>
            </div>

            <div className="mt-2.5 pt-2.5 border-t border-slate-200/70">
                <button
                    type="button"
                    aria-expanded={examplesOpen}
                    onClick={handleToggleExamples}
                    className="w-full min-h-11 sm:min-h-8 flex items-center justify-between text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
                >
                    <span>查看接入示例</span>
                    {examplesOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>

                {examplesOpen ? (
                    <div className="mt-2.5 space-y-3">
                        {examples ? (
                            <>
                                <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-1.5">
                                    <div className="text-[11px] font-semibold text-slate-500">请求头</div>
                                    <div className="font-mono text-xs text-slate-700 space-y-1 overflow-x-auto">
                                        <div className="whitespace-nowrap">
                                            <span className="text-slate-400">Authorization: </span>
                                            <span>{examples.authorization || 'Bearer mcpa_...'}</span>
                                        </div>
                                        {Object.entries(examples.headers).map(([key, val]) => (
                                            <div key={key} className="whitespace-nowrap">
                                                <span className="text-slate-400">{key}: </span>
                                                <span>{val}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="rounded-xl bg-white border border-slate-200/80 p-3">
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                        <span className="text-[11px] font-semibold text-slate-500">initialize</span>
                                        <button
                                            type="button"
                                            onClick={() => void handleCopy('init', initJson, initRef.current)}
                                            className="min-h-9 sm:min-h-7 px-2.5 py-1 rounded-md border border-slate-200 text-[11px] font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1"
                                        >
                                            {copiedKey === 'init' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                                            <span>{copiedKey === 'init' ? '已复制' : '复制'}</span>
                                        </button>
                                    </div>
                                    <pre
                                        ref={initRef}
                                        className="font-mono text-xs text-slate-700 overflow-x-auto max-h-56 leading-relaxed select-all"
                                    >
                                        {initJson}
                                    </pre>
                                </div>

                                <div className="rounded-xl bg-white border border-slate-200/80 p-3">
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                        <span className="text-[11px] font-semibold text-slate-500">tools/call</span>
                                        <button
                                            type="button"
                                            onClick={() => void handleCopy('call', callJson, callRef.current)}
                                            className="min-h-9 sm:min-h-7 px-2.5 py-1 rounded-md border border-slate-200 text-[11px] font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1"
                                        >
                                            {copiedKey === 'call' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                                            <span>{copiedKey === 'call' ? '已复制' : '复制'}</span>
                                        </button>
                                    </div>
                                    <pre
                                        ref={callRef}
                                        className="font-mono text-xs text-slate-700 overflow-x-auto max-h-56 leading-relaxed select-all"
                                    >
                                        {callJson}
                                    </pre>
                                </div>
                            </>
                        ) : (
                            <div className="text-xs text-slate-400 py-2">
                                {isLoading ? '正在加载接入示例…' : '暂无接入示例，请刷新后重试'}
                            </div>
                        )}
                    </div>
                ) : null}
            </div>
        </div>
    );
};
