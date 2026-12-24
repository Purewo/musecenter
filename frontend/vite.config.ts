
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, __dirname, '');
    // Server-side only: browsers keep using the same-origin /api contract.
    const backendTarget = process.env.MUSECENTER_BACKEND_URL || env.MUSECENTER_BACKEND_URL || 'http://127.0.0.1:5003';
    const apiProxy = {
      '/api/mcp': {
        target: backendTarget,
        changeOrigin: false,
      },
      '/mcp': {
        target: backendTarget,
        changeOrigin: false,
      },
      '/api': {
        target: backendTarget,
        changeOrigin: true,
      },
    };
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        proxy: apiProxy,
      },
      preview: { proxy: apiProxy },
      plugins: [react()],
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
