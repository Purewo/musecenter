import React, { useState } from 'react';
import { User, Lock, Music, ArrowRight, Sparkles, UserPlus } from 'lucide-react';
import { apiClient, TOKEN_KEY } from '../utils/apiClient';

interface AuthPageProps {
  onSuccess: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onSuccess }) => {
  const [isLogin, setIsLogin] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError('请输入用户名和密码');
      return;
    }
    if (!isLogin && !nickname.trim()) {
      setError('请输入昵称');
      return;
    }

    setLoading(true);
    setError('');

    try {
      let res;
      if (isLogin) {
        res = await apiClient.login(username, password);
      } else {
        res = await apiClient.register(username, password, nickname);
      }
      
      if (res && res.token) {
        localStorage.setItem(TOKEN_KEY, res.token);
        // Clear inputs
        setUsername('');
        setPassword('');
        setNickname('');
        onSuccess();
      }
    } catch (err: any) {
      console.error('Auth error:', err);
      setError(err.message || '操作失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-gradient-to-br from-pink-100 via-blue-100 to-blue-100 overflow-hidden">
      {/* Background decorations */}
      <div className="absolute top-10 left-10 w-32 h-32 bg-pink-300 rounded-full mix-blend-multiply filter blur-2xl opacity-70 animate-blob"></div>
      <div className="absolute top-20 right-20 w-40 h-40 bg-blue-300 rounded-full mix-blend-multiply filter blur-2xl opacity-70 animate-blob animation-delay-2000"></div>
      <div className="absolute -bottom-10 left-1/2 w-48 h-48 bg-blue-300 rounded-full mix-blend-multiply filter blur-2xl opacity-70 animate-blob animation-delay-4000"></div>

      <div className="relative w-full max-w-md mx-4 p-8 clay-card animate-slide-up">
        <div className="flex flex-col items-center mb-8">
          <div className="w-16 h-16 bg-gradient-to-br from-pink-400 to-blue-500 rounded-2xl flex items-center justify-center shadow-lg transform -rotate-6 hover:rotate-0 transition-transform duration-300">
            <Music className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-3xl font-bold mt-4 text-gray-800 tracking-tight">
            Sonic<span className="text-pink-500">Flow</span>
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {isLogin ? '欢迎回来，我的朋友！' : '加入我们，开启音乐之旅！'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <User className="h-5 w-5 text-gray-400" />
            </div>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="block w-full pl-10 pr-3 py-3 border-none rounded-xl bg-white/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-pink-400 
                         transition-all duration-300 placeholder-gray-400 text-gray-700 shadow-sm"
              placeholder="你的账号"
              disabled={loading}
            />
          </div>

          {!isLogin && (
            <div className="relative animate-fadeIn">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <UserPlus className="h-5 w-5 text-gray-400" />
              </div>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="block w-full pl-10 pr-3 py-3 border-none rounded-xl bg-white/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-pink-400 
                           transition-all duration-300 placeholder-gray-400 text-gray-700 shadow-sm"
                placeholder="你想叫什么名字呢？"
                disabled={loading}
              />
            </div>
          )}

          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Lock className="h-5 w-5 text-gray-400" />
            </div>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="block w-full pl-10 pr-3 py-3 border-none rounded-xl bg-white/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-pink-400 
                         transition-all duration-300 placeholder-gray-400 text-gray-700 shadow-sm"
              placeholder="你的密码"
              disabled={loading}
            />
          </div>

          {error && (
            <div className="text-pink-500 text-sm text-center animate-shake">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="group relative w-full flex justify-center py-3 px-4 border border-transparent text-sm font-medium rounded-xl text-white 
                       bg-gradient-to-r from-pink-400 to-blue-500 hover:from-pink-500 hover:to-blue-600 focus:outline-none focus:ring-2
                       focus:ring-offset-2 focus:ring-pink-400 shadow-md transform transition-all duration-300 hover:-translate-y-0.5
                       disabled:opacity-70 disabled:cursor-not-allowed"
          >
            {loading ? (
              <span className="flex items-center">
                <svg className="animate-spin -ml-1 mr-2 h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                请稍候...
              </span>
            ) : (
              <span className="flex items-center">
                {isLogin ? '登录' : '注册'}
                {isLogin ? <ArrowRight className="ml-2 h-4 w-4 group-hover:translate-x-1 transition-transform" /> : <Sparkles className="ml-2 h-4 w-4" />}
              </span>
            )}
          </button>
        </form>

        <div className="mt-6 text-center">
          <button
            type="button"
            onClick={() => {
              setIsLogin(!isLogin);
              setError('');
            }}
            className="inline-flex items-center text-sm font-medium text-blue-600 hover:text-pink-500 transition-colors"
          >
            {isLogin ? '还没有账号？点我注册' : '已有账号？去登录'}
            <ArrowRight className="ml-1 h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
};
