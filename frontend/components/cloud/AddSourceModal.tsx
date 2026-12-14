
import React, { useState } from 'react';
import { Server, X, Check, Loader2, Save, FolderOpen, Folder, ChevronDown, ChevronUp } from 'lucide-react';
import { StorageSourceCreateRequest } from '../../types';
import { apiClient } from '../../utils/apiClient';
import { FilePickerModal } from './FilePickerModal';

interface AddSourceModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    showToast?: (msg: string, type?: any) => void;
}

export const AddSourceModal: React.FC<AddSourceModalProps> = ({ isOpen, onClose, onSuccess, showToast }) => {
    const [newSourceType, setNewSourceType] = useState<'local' | 'smb' | 'ftp' | 'sftp' | 'webdav'>('local');
    const [newSourceConfig, setNewSourceConfig] = useState<any>({});
    const [configCache, setConfigCache] = useState<Record<string, any>>({});
    
    const [newSourceName, setNewSourceName] = useState('');
    const [isTestingConnection, setIsTestingConnection] = useState(false);
    const [testResult, setTestResult] = useState<{ success: boolean, message: string } | null>(null);
    const [showFilePicker, setShowFilePicker] = useState(false);
    const [showAdvanced, setShowAdvanced] = useState(false);

    if (!isOpen) return null;

    const getDefaults = (type: string) => {
        if (type === 'webdav') {
            return {
                secure: false, // Default to HTTP (User request)
                skipCertVerify: false,
                port: 5005, // Default Alist port
                root: '/dav',
                path: '/'
            };
        } else if (type === 'ftp') {
            return {
                port: 21,
                path: '/'
            };
        } else if (type === 'sftp') {
            return {
                port: 22,
                path: '/'
            };
        } else if (type === 'smb') {
            return {
                workgroup: '', 
                path: '/'
            };
        }
        return {};
    };

    const handleTypeSelect = (type: any) => {
        // Save current config to cache before switching
        setConfigCache(prev => ({
            ...prev,
            [newSourceType]: newSourceConfig
        }));

        setNewSourceType(type);
        setTestResult(null);
        
        // Restore from cache or set defaults
        if (configCache[type]) {
            setNewSourceConfig(configCache[type]);
        } else {
            setNewSourceConfig(getDefaults(type));
        }
    };

    const handleTestConnection = async () => {
        // Basic validation before test
        if (!newSourceConfig.host && newSourceType !== 'local') {
            if (showToast) showToast('请先输入主机IP', 'error');
            return;
        }

        setIsTestingConnection(true);
        setTestResult(null);
        try {
            const req: StorageSourceCreateRequest = {
                name: newSourceName || 'Test',
                type: newSourceType,
                config: newSourceConfig
            };
            const res = await apiClient.testStorageConnection(req);
            setTestResult({ success: res.success, message: res.message });
        } catch (e: any) {
            setTestResult({ success: false, message: e.message || '连接失败' });
        } finally {
            setIsTestingConnection(false);
        }
    };

    const handleAddSource = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newSourceName.trim()) return;
        
        try {
            const req: StorageSourceCreateRequest = {
                name: newSourceName,
                type: newSourceType,
                config: newSourceConfig
            };
            await apiClient.addStorageSource(req);
            if (showToast) showToast('存储源添加成功', 'success');
            onSuccess();
            onClose();
        } catch (e: any) {
            if (showToast) showToast('添加存储源失败', 'error');
        }
    };

    // Render Form Fields based on Type
    const renderFormFields = () => {
        switch (newSourceType) {
            case 'local':
                return (
                    <div>
                        <label className="block text-xs font-bold text-slate-500 uppercase mb-1 ml-1">路径</label>
                        <div className="flex gap-2">
                            <input type="text" value={newSourceConfig.path || ''} onChange={e => setNewSourceConfig({...newSourceConfig, path: e.target.value})} className="w-full bg-white border border-slate-200 rounded-xl py-2.5 px-3 text-sm focus:border-blue-500 outline-none font-mono" placeholder="/var/media/music" />
                        </div>
                    </div>
                );
            
            case 'smb':
            case 'ftp':
            case 'sftp':
            case 'webdav':
                return (
                    <>
                        <div className="grid grid-cols-3 gap-4">
                            <div className="col-span-2">
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1 ml-1">主机 / IP</label>
                                <input type="text" value={newSourceConfig.host || ''} onChange={e => setNewSourceConfig({...newSourceConfig, host: e.target.value})} className="w-full bg-white border border-slate-200 rounded-xl py-2.5 px-3 text-sm focus:border-blue-500 outline-none font-mono" placeholder={newSourceType === 'smb' ? "192.168.1.100 (无 \\\\)" : "example.com"} />
                            </div>
                            {newSourceType !== 'smb' && (
                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1 ml-1">端口</label>
                                    <input 
                                        type="number" 
                                        value={newSourceConfig.port || ''}
                                        onChange={e => setNewSourceConfig({...newSourceConfig, port: parseInt(e.target.value)})} 
                                        className="w-full bg-white border border-slate-200 rounded-xl py-2.5 px-3 text-sm focus:border-blue-500 outline-none font-mono"
                                        placeholder={newSourceType === 'ftp' ? '21' : newSourceType === 'sftp' ? '22' : '443'} 
                                    />
                                </div>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1 ml-1">用户名</label>
                                <input type="text" value={newSourceConfig.username || ''} onChange={e => setNewSourceConfig({...newSourceConfig, username: e.target.value})} className="w-full bg-white border border-slate-200 rounded-xl py-2.5 px-3 text-sm focus:border-blue-500 outline-none" placeholder="必填" />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1 ml-1">密码</label>
                                <input type="password" value={newSourceConfig.password || ''} onChange={e => setNewSourceConfig({...newSourceConfig, password: e.target.value})} className="w-full bg-white border border-slate-200 rounded-xl py-2.5 px-3 text-sm focus:border-blue-500 outline-none" placeholder="必填" />
                            </div>
                        </div>

                        {newSourceType === 'webdav' && (
                            <div>
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-1 ml-1">根路径 (挂载点)</label>
                                <input 
                                type="text" 
                                value={newSourceConfig.root ?? '/dav'}
                                onChange={e => setNewSourceConfig({...newSourceConfig, root: e.target.value})} 
                                className="w-full bg-white border border-slate-200 rounded-xl py-2.5 px-3 text-sm focus:border-blue-500 outline-none font-mono"
                                placeholder="/dav"
                                />
                                <p className="text-[10px] text-slate-400 mt-1 ml-1">Alist 默认: /dav, Nextcloud: /remote.php/webdav</p>
                            </div>
                        )}

                        {/* Smart Path Picker - Unlocked Input */}
                        <div>
                            <label className="block text-xs font-bold text-slate-500 uppercase mb-1 ml-1">
                                {newSourceType === 'smb' ? '路径 (共享的子文件夹)' : '路径'}
                            </label>
                            <div className="flex gap-2">
                                <div className="relative flex-1">
                                    <input 
                                    type="text" 
                                    value={newSourceConfig.path || ''}
                                    onChange={(e) => setNewSourceConfig({...newSourceConfig, path: e.target.value})}
                                    className="w-full bg-white border border-slate-200 rounded-xl py-3 pl-10 pr-3 text-sm text-slate-700 outline-none font-mono focus:border-blue-500"
                                    placeholder={newSourceType === 'smb' ? "选择文件夹或输入路径..." : "/"} 
                                    />
                                    <FolderOpen size={16} className="absolute left-3 top-3.5 text-slate-400" />
                                </div>
                                <button 
                                type="button"
                                onClick={() => {
                                    if (!newSourceConfig.host) {
                                        if (showToast) showToast("请先输入主机IP", "error");
                                        return;
                                    }
                                    setShowFilePicker(true);
                                }}
                                className="flex items-center gap-2 px-4 bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200 rounded-xl transition-all font-bold text-xs shadow-sm hover:shadow-md shrink-0"
                                title="浏览远程目录"
                                >
                                    <Folder size={16} /> 浏览
                                </button>
                            </div>
                            {newSourceType === 'smb' && newSourceConfig.share && (
                                <div className="mt-2 ml-1 text-[10px] text-emerald-600 font-bold bg-emerald-50 inline-block px-2 py-0.5 rounded border border-emerald-100">
                                    共享: {newSourceConfig.share}
                                </div>
                            )}
                        </div>

                        {/* Advanced Toggle */}
                        {(newSourceType === 'smb' || newSourceType === 'webdav') && (
                            <div>
                                <button 
                                    type="button" 
                                    onClick={() => setShowAdvanced(!showAdvanced)} 
                                    className="text-xs font-bold text-blue-500 hover:text-blue-600 flex items-center gap-1 mb-2 ml-1"
                                >
                                    {showAdvanced ? <ChevronUp size={12}/> : <ChevronDown size={12}/>} 
                                    高级选项
                                </button>
                                {showAdvanced && (
                                    <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-100 animate-in fade-in slide-in-from-top-2 duration-200">
                                        {newSourceType === 'smb' && (
                                            <div>
                                                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Workgroup</label>
                                                <input 
                                                    type="text" 
                                                    value={newSourceConfig.workgroup || ''} 
                                                    onChange={e => setNewSourceConfig({...newSourceConfig, workgroup: e.target.value})} 
                                                    className="w-full bg-white border border-slate-200 rounded-lg py-2 px-3 text-xs focus:border-blue-500 outline-none font-mono"
                                                    placeholder="WORKGROUP"
                                                />
                                            </div>
                                        )}
                                        {newSourceType === 'webdav' && (
                                         <div className="space-y-2 mt-1">
                                             <label className="flex items-center gap-2">
                                                 <input
                                                     type="checkbox"
                                                     checked={newSourceConfig.secure === true}
                                                     onChange={e => setNewSourceConfig({...newSourceConfig, secure: e.target.checked})}
                                                     className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                                 />
                                          <span className="text-xs text-slate-600 font-medium">使用 HTTPS</span>
                                             </label>
                                             <label className="flex items-center gap-2">
                                                 <input
                                                     type="checkbox"
                                                     checked={newSourceConfig.skipCertVerify === true}
                                                     onChange={e => setNewSourceConfig({...newSourceConfig, skipCertVerify: e.target.checked})}
                                                     className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                                                 />
                                          <span className="text-xs text-amber-700 font-medium">忽略 HTTPS 证书校验（不安全）</span>
                                             </label>
                                         </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                );
            default:
                return null;
        }
    };

    return (
        <>
        <div className="fixed inset-0 z-[100] bg-black/30 backdrop-blur-md flex items-center justify-center p-4">
             <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-lg p-8 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto custom-scrollbar border border-white/50">
                 <div className="flex items-center justify-between mb-6">
                     <h2 className="text-2xl font-black text-slate-800 flex items-center gap-2"><Server size={24} className="text-blue-600" /> 添加数据源</h2>
                     <button onClick={onClose} className="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"><X size={24} /></button>
                 </div>
                 
                 <form onSubmit={handleAddSource} className="space-y-5">
                     {/* Type Selection */}
                     <div className="grid grid-cols-5 gap-2 mb-4">
                         {['local', 'smb', 'ftp', 'sftp', 'webdav'].map((t) => (
                             <div 
                                key={t}
                                onClick={() => handleTypeSelect(t)}
                                className={`cursor-pointer rounded-xl py-3 flex flex-col items-center justify-center gap-1 border-2 transition-all ${newSourceType === t ? 'border-blue-500 bg-blue-50 text-blue-700 shadow-sm' : 'border-slate-100 bg-white text-slate-500 hover:border-blue-200 hover:bg-slate-50'}`}
                             >
                                 <span className="uppercase text-[10px] font-bold">{t}</span>
                             </div>
                         ))}
                     </div>

                     <div>
                         <label className="block text-xs font-bold text-slate-500 uppercase mb-1 ml-1">数据源名称</label>
                         <input type="text" value={newSourceName} onChange={e => setNewSourceName(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm focus:border-blue-500 outline-none font-bold" placeholder="例如：客厅 NAS" required />
                     </div>

                     {/* Dynamic Config Fields */}
                     <div className="space-y-4 p-5 bg-slate-50/50 rounded-2xl border border-slate-100">
                         {renderFormFields()}
                     </div>

                     {/* Test & Result */}
                     {testResult && (
                         <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${testResult.success ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
                             {testResult.success ? <Check size={16}/> : <X size={16}/>}
                             {testResult.message}
                         </div>
                     )}

                     <div className="flex gap-3 pt-2">
                         <button 
                            type="button" 
                            onClick={handleTestConnection} 
                            disabled={isTestingConnection}
                            className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold transition-colors flex items-center justify-center gap-2"
                         >
                             {isTestingConnection ? <Loader2 size={16} className="animate-spin"/> : '测试连接'}
                         </button>
                         <button type="submit" className="flex-[2] py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold transition-colors shadow-lg shadow-blue-200 flex items-center justify-center gap-2">
                             <Save size={18} /> 保存数据源
                         </button>
                     </div>
                 </form>
             </div>
        </div>

        <FilePickerModal 
            isOpen={showFilePicker}
            onClose={() => setShowFilePicker(false)}
            onConfirm={(path, updatedConfig) => {
                const newConfig = { ...newSourceConfig, ...updatedConfig, path };
                setNewSourceConfig(newConfig);
            }}
            sourceType={newSourceType}
            config={newSourceConfig}
            initialPath={newSourceConfig.path || '/'}
            showToast={showToast}
        />
        </>
    );
};
