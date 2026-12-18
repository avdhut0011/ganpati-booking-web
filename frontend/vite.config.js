import { apiOrigin } from './src/api/origin.js';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const origin = apiOrigin(env.VITE_API_ORIGIN, mode === 'android');
  return {
    define: { __API_ORIGIN__: JSON.stringify(origin) },
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true }
      }
    }
  };
});
