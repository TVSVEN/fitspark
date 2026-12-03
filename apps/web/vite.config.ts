import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'FITSPARK_');
  return {
    plugins: [react()],
    server: { proxy: { '/api': env.FITSPARK_API_TARGET || 'http://127.0.0.1:4173' } },
  };
});
