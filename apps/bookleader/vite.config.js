import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// STUDY ORBIT의 /bookleader/ 페이지로 빌드한다. 결과물은 ../../public/bookleader 에 커밋한다.
export default defineConfig({
  base: '/bookleader/',
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL('../../public/bookleader', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: { external: ['/shared/session.js'] },
  },
  server: {
    port: 5174,
    proxy: { '/api': 'http://localhost:8000', '/shared': 'http://localhost:8000' },
  },
});
