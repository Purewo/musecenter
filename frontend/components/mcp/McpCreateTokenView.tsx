import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, FolderPlus, Loader2, X } from 'lucide-react';
import type { McpCapabilities, McpCreateToken, McpScope } from '../../types';
import {
    describeCreateScopeGuidance,
    filterVisiblePermissionGroups,
    hasReplaceOrUploadPermissions,
    localDateTimeToIsoWithOffset,
    MCP_EXPIRY_PRESETS,
    MCP_MAX_SCOPES,
    resolveCreateTokenExpiry,
    validateAndNormalizeScopePath,
    validateExpiryIso,
    validateTokenName,
    type MappedMcpError,
    type McpExpiryMode,
} from './mcpUiModel';

export interface McpCreateTokenViewProps {
    capabilities: McpCapabilities | null;
    isSubmitting: boolean;
    serverError: MappedMcpError | null;
    resetSignal: number;
    onBack: () => void;
    onSubmit: (input: McpCreateToken) => Promise<boolean>;
}

export const McpCreateTokenView: React.FC<McpCreateTokenViewProps> = ({
    capabilities,
    isSubmitting,
    serverError,
    resetSignal,
    onBack,
    onSubmit,
}) => {
    const baseId = useId();
    const backBtnRef = useRef<HTMLButtonElement>(null);

    const availablePermissions = capabilities?.permissions ?? [];
    const defaultPermissions = capabilities?.default_permissions ?? [];
    const sources = capabilities?.sources ?? [];

    const visibleGroups = useMemo(
        () => filterVisiblePermissionGroups(availablePermissions),
        [availablePermissions],
    );
    const sourceNameById = useMemo(
        () => new Map(sources.map(s => [s.source_id, s.name] as const)),
        [sources],
    );

    const [name, setName] = useState('');
    const [expiryMode, setExpiryMode] = useState<McpExpiryMode>('30');
    const [customExpiry, setCustomExpiry] = useState('');
    const [selectedPermissions, setSelectedPermissions] = useState<string[]>(() => [...defaultPermissions]);
    const [scopes, setScopes] = useState<McpScope[]>([]);
    const [selectedSourceId, setSelectedSourceId] = useState<string>(() => sources[0]?.source_id ?? '');
    const [scopePathInput, setScopePathInput] = useState('');

    const [nameError, setNameError] = useState<string | null>(null);
    const [expiryError, setExpiryError] = useState<string | null>(null);
    const [scopeError, setScopeError] = useState<string | null>(null);

    useEffect(() => {
        backBtnRef.current?.focus();
    }, []);

    // Keep default source selection in sync when capabilities load.
    useEffect(() => {
        if (!selectedSourceId && sources.length > 0) {
            setSelectedSourceId(sources[0].source_id);
        } else if (selectedSourceId && sources.length > 0 && !sources.some(s => s.source_id === selectedSourceId)) {
            setSelectedSourceId(sources[0].source_id);
        }
    }, [sources, selectedSourceId]);

    // Initialize default permissions once capabilities arrive if nothing selected yet.
    const initializedPermsRef = useRef(defaultPermissions.length > 0);
    useEffect(() => {
        if (!initializedPermsRef.current && defaultPermissions.length > 0) {
            initializedPermsRef.current = true;
            setSelectedPermissions([...defaultPermissions]);
        }
    }, [defaultPermissions]);

    // Reset draft strictly on account/session change (never on ordinary submission failure).
    const prevResetRef = useRef(resetSignal);
    useEffect(() => {
        if (prevResetRef.current !== resetSignal) {
            prevResetRef.current = resetSignal;
            setName('');
            setExpiryMode('30');
            setCustomExpiry('');
            setSelectedPermissions([...defaultPermissions]);
            setScopes([]);
            setSelectedSourceId(sources[0]?.source_id ?? '');
            setScopePathInput('');
            setNameError(null);
            setExpiryError(null);
            setScopeError(null);
        }
    }, [resetSignal, defaultPermissions, sources]);

    const togglePermission = (code: string) => {
        // Strict independence: toggling fill never toggles replace and vice versa.
        setSelectedPermissions(prev =>
            prev.includes(code) ? prev.filter(item => item !== code) : [...prev, code],
        );
    };

    const handleAddScope = () => {
        setScopeError(null);
        if (sources.length === 0 || !selectedSourceId) {
            setScopeError('暂无可用媒体来源');
            return;
        }
        if (scopes.length >= MCP_MAX_SCOPES) {
            setScopeError(`最多 ${MCP_MAX_SCOPES} 个目录`);
            return;
        }
        const validated = validateAndNormalizeScopePath(scopePathInput);
        if (!validated.valid) {
            setScopeError(validated.error);
            return;
        }
        const duplicate = scopes.some(
            item => item.source_id === selectedSourceId && item.path === validated.normalized,
        );
        if (duplicate) {
            setScopeError('该目录已在列表中');
            return;
        }
        setScopes(prev => [...prev, { source_id: selectedSourceId, path: validated.normalized }]);
        setScopePathInput('');
    };

    const handleRemoveScope = (index: number) => {
        setScopes(prev => prev.filter((_, idx) => idx !== index));
        setScopeError(null);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;

        const nameCheck = validateTokenName(name);
        setNameError(nameCheck.error);

        const expiryResult = resolveCreateTokenExpiry(expiryMode, customExpiry);
        setExpiryError(expiryResult.error);

        if (!nameCheck.valid || !expiryResult.valid) {
            return;
        }

        // Preserve draft if onSubmit returns false.
        await onSubmit({
            name: nameCheck.trimmed,
            expires_at: expiryResult.expiresAt,
            permissions: selectedPermissions,
            scopes,
        });
    };

    const effectiveNameError = nameError || (serverError?.target === 'name' ? serverError.message : null);
    const effectiveExpiryError = expiryError || (serverError?.target === 'expiry' ? serverError.message : null);
    const effectivePermError = serverError?.target === 'permissions' ? serverError.message : null;
    const effectiveScopeError = scopeError || (serverError?.target === 'scopes' ? serverError.message : null);
    const formBannerError = serverError?.target === 'form' ? serverError.message : null;

    const showSensitiveWarning = hasReplaceOrUploadPermissions(selectedPermissions);
    const scopeGuidance = useMemo(
        () => describeCreateScopeGuidance(capabilities, scopes.length, selectedPermissions),
        [capabilities, scopes.length, selectedPermissions],
    );

    return (
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div className="flex items-center gap-2">
                <button
                    ref={backBtnRef}
                    type="button"
                    disabled={isSubmitting}
                    onClick={onBack}
                    className="min-h-11 sm:min-h-8 -ml-1.5 px-2 py-1 rounded-lg text-sm font-bold text-slate-800 hover:bg-slate-100 inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                >
                    <ChevronLeft size={17} />
                    <span>新建令牌</span>
                </button>
            </div>

            {formBannerError ? (
                <div
                    role="alert"
                    className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700 flex items-start gap-2"
                >
                    <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                    <span>{formBannerError}</span>
                </div>
            ) : null}

            {/* Name */}
            <div>
                <label htmlFor={`${baseId}-name`} className="block text-xs font-semibold text-slate-600 mb-1.5">
                    令牌名称
                </label>
                <input
                    id={`${baseId}-name`}
                    type="text"
                    maxLength={80}
                    value={name}
                    disabled={isSubmitting}
                    onChange={e => {
                        setName(e.target.value);
                        if (nameError) setNameError(validateTokenName(e.target.value).error);
                    }}
                    onBlur={() => setNameError(validateTokenName(name).error)}
                    aria-invalid={Boolean(effectiveNameError)}
                    aria-describedby={effectiveNameError ? `${baseId}-name-err` : undefined}
                    placeholder="例如：桌面 AI 助手"
                    className="w-full min-h-11 sm:min-h-10 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors disabled:opacity-60"
                />
                {effectiveNameError ? (
                    <p id={`${baseId}-name-err`} className="mt-1 text-xs text-rose-600">
                        {effectiveNameError}
                    </p>
                ) : null}
            </div>

            {/* Expiry */}
            <div>
                <div className="text-xs font-semibold text-slate-600 mb-1.5">有效期</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {MCP_EXPIRY_PRESETS.map(preset => {
                        const key = String(preset.days) as McpExpiryMode;
                        const active = expiryMode === key;
                        return (
                            <button
                                key={preset.days}
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => {
                                    setExpiryMode(key);
                                    setExpiryError(null);
                                }}
                                className={`min-h-11 sm:min-h-9 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                                    active
                                        ? 'bg-blue-600 text-white border-blue-600'
                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                            >
                                {preset.label}
                            </button>
                        );
                    })}
                    <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                            setExpiryMode('permanent');
                            setExpiryError(null);
                        }}
                        className={`min-h-11 sm:min-h-9 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                            expiryMode === 'permanent'
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                    >
                        永久有效
                    </button>
                    <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                            setExpiryMode('custom');
                            setExpiryError(null);
                        }}
                        className={`min-h-11 sm:min-h-9 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                            expiryMode === 'custom'
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                    >
                        自定义
                    </button>
                </div>

                {expiryMode === 'permanent' ? (
                    <p className="mt-2 rounded-lg bg-amber-50 border border-amber-200/80 px-3 py-2 text-xs text-amber-800">
                        永久令牌不会自动过期，可随时在列表中撤销。
                    </p>
                ) : null}

                {expiryMode === 'custom' ? (
                    <div className="mt-2.5">
                        <input
                            id={`${baseId}-custom-expiry`}
                            type="datetime-local"
                            value={customExpiry}
                            disabled={isSubmitting}
                            onChange={e => {
                                setCustomExpiry(e.target.value);
                                const iso = localDateTimeToIsoWithOffset(e.target.value);
                                setExpiryError(validateExpiryIso(iso).error);
                            }}
                            aria-invalid={Boolean(effectiveExpiryError)}
                            aria-describedby={effectiveExpiryError ? `${baseId}-expiry-err` : undefined}
                            className="w-full min-h-11 sm:min-h-10 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors"
                        />
                    </div>
                ) : null}

                {effectiveExpiryError ? (
                    <p id={`${baseId}-expiry-err`} className="mt-1 text-xs text-rose-600">
                        {effectiveExpiryError}
                    </p>
                ) : null}
            </div>

            {/* Permissions */}
            <div>
                <div className="text-xs font-semibold text-slate-600 mb-2">权限范围</div>
                {visibleGroups.length === 0 ? (
                    <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs text-slate-400">
                        暂无可配置权限
                    </div>
                ) : (
                    <div className="space-y-3">
                        {visibleGroups.map(group => (
                            <div
                                key={group.groupKey}
                                className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5"
                            >
                                <div className="flex items-center justify-between gap-2 mb-2.5">
                                    <span className="text-xs font-semibold text-slate-700">{group.title}</span>
                                    <span className="text-[11px] text-slate-400">{group.subtitle}</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {group.items.map(item => {
                                        const checked = selectedPermissions.includes(item.code);
                                        return (
                                            <label
                                                key={item.code}
                                                className={`min-h-11 px-3 py-2 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-colors ${
                                                    checked
                                                        ? item.sensitive
                                                            ? 'bg-amber-50/70 border-amber-200'
                                                            : 'bg-blue-50/60 border-blue-200'
                                                        : 'bg-white border-slate-200/80 hover:bg-slate-50'
                                                }`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    disabled={isSubmitting}
                                                    onChange={() => togglePermission(item.code)}
                                                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                                                />
                                                <span className="min-w-0 flex-1">
                                                    <span className="flex items-center gap-1.5 flex-wrap">
                                                        <span className="text-xs font-semibold text-slate-800">
                                                            {item.label}
                                                        </span>
                                                        {item.badge ? (
                                                            <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200/80">
                                                                {item.badge}
                                                            </span>
                                                        ) : null}
                                                    </span>
                                                    {item.hint ? (
                                                        <span className="block text-[11px] text-slate-500 mt-0.5">
                                                            {item.hint}
                                                        </span>
                                                    ) : null}
                                                </span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
                {effectivePermError ? (
                    <p className="mt-1.5 text-xs text-rose-600">{effectivePermError}</p>
                ) : null}
            </div>

            {/* Scopes */}
            <div>
                <div className="flex items-baseline justify-between gap-2 mb-1.5">
                    <span className="text-xs font-semibold text-slate-600">
                        {scopeGuidance.defaultAllLibrary ? '可访问目录（可选）' : '可访问目录'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                        {scopes.length}/{MCP_MAX_SCOPES}
                    </span>
                </div>
                {scopeGuidance.defaultAllLibrary && scopes.length === 0 ? (
                    <div className="mb-2.5 rounded-xl bg-blue-50/70 border border-blue-200/80 px-3 py-2.5 space-y-1">
                        <p className="text-xs font-semibold text-blue-800">
                            当前范围：默认全部账号可见曲库
                        </p>
                        <p className="text-xs text-blue-700/90 leading-relaxed">
                            {scopeGuidance.summary}
                        </p>
                        {scopeGuidance.writeNote ? (
                            <p
                                className={`text-[11px] leading-relaxed ${
                                    scopeGuidance.highlightWriteNote
                                        ? 'text-amber-700 font-medium'
                                        : 'text-slate-600'
                                }`}
                            >
                                {scopeGuidance.writeNote}
                            </p>
                        ) : null}
                    </div>
                ) : (
                    <div className="mb-2.5 space-y-1">
                        <p className="text-xs text-slate-500 leading-relaxed">{scopeGuidance.summary}</p>
                        {scopeGuidance.writeNote ? (
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                                {scopeGuidance.writeNote}
                            </p>
                        ) : null}
                    </div>
                )}

                {sources.length === 0 ? (
                    <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5 text-xs text-slate-400">
                        暂无可用媒体来源
                    </div>
                ) : (
                    <div className="flex flex-col sm:flex-row gap-2">
                        <select
                            aria-label="选择媒体来源"
                            value={selectedSourceId}
                            disabled={isSubmitting || scopes.length >= MCP_MAX_SCOPES}
                            onChange={e => {
                                setSelectedSourceId(e.target.value);
                                setScopeError(null);
                            }}
                            className="min-h-11 sm:min-h-10 sm:w-40 shrink-0 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                        >
                            {sources.map(src => (
                                <option key={src.source_id} value={src.source_id}>
                                    {src.name}
                                </option>
                            ))}
                        </select>
                        <input
                            type="text"
                            aria-label="目录路径"
                            value={scopePathInput}
                            disabled={isSubmitting || scopes.length >= MCP_MAX_SCOPES}
                            onChange={e => {
                                setScopePathInput(e.target.value);
                                if (scopeError) setScopeError(null);
                            }}
                            onKeyDown={e => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddScope();
                                }
                            }}
                            aria-invalid={Boolean(effectiveScopeError)}
                            aria-describedby={effectiveScopeError ? `${baseId}-scope-err` : undefined}
                            placeholder="留空表示该来源根目录，或输入如 Pop/2025"
                            className="flex-1 min-w-0 min-h-11 sm:min-h-10 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                        />
                        <button
                            type="button"
                            disabled={isSubmitting || scopes.length >= MCP_MAX_SCOPES}
                            onClick={handleAddScope}
                            className="min-h-11 sm:min-h-10 shrink-0 px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                            <FolderPlus size={14} />
                            <span>添加目录</span>
                        </button>
                    </div>
                )}

                {effectiveScopeError ? (
                    <p id={`${baseId}-scope-err`} className="mt-1.5 text-xs text-rose-600">
                        {effectiveScopeError}
                    </p>
                ) : null}

                {scopes.length > 0 ? (
                    <ul className="mt-2.5 flex flex-wrap gap-1.5">
                        {scopes.map((scope, idx) => (
                            <li
                                key={`${scope.source_id}:${scope.path}`}
                                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 max-w-full"
                            >
                                <span className="font-medium text-slate-500 shrink-0">
                                    {sourceNameById.get(scope.source_id) ?? scope.source_id}
                                </span>
                                <span className="font-mono text-slate-800 truncate">{scope.path}</span>
                                <button
                                    type="button"
                                    aria-label={`移除目录 ${scope.path}`}
                                    disabled={isSubmitting}
                                    onClick={() => handleRemoveScope(idx)}
                                    className="p-1 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-600 transition-colors"
                                >
                                    <X size={12} />
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </div>

            {/* Footer actions */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
                {showSensitiveWarning ? (
                    <p className="text-xs text-amber-700 flex items-center gap-1.5">
                        <AlertTriangle size={14} className="shrink-0" />
                        <span>已包含覆盖或上传权限，请确认仅授权可信客户端</span>
                    </p>
                ) : null}
                <div className="flex items-center justify-end gap-2.5">
                    <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={onBack}
                        className="min-h-11 sm:min-h-10 px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
                    >
                        取消
                    </button>
                    <button
                        type="submit"
                        disabled={isSubmitting || !capabilities}
                        className="min-h-11 sm:min-h-10 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                    >
                        {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : null}
                        <span>创建令牌</span>
                    </button>
                </div>
            </div>
        </form>
    );
};
