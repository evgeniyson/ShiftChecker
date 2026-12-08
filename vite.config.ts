import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** В однофайловой сборке нет манифеста и иконок — убираем ссылки на них. */
const stripPwa = (): Plugin => ({
  name: 'strip-pwa',
  transformIndexHtml: (html) => html.replace(/^\s*<link data-pwa[^>]*>\n/gm, ''),
});

// `npm run build` — обычная сборка (Vercel, любой статический хостинг).
// `npm run build:single` — один самодостаточный index.html в dist-single/.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'single' ? [react(), viteSingleFile(), stripPwa()] : [react()],
  publicDir: mode === 'single' ? false : 'public',
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    target: 'es2020',
  },
  test: {
    environment: 'node',
  },
}));
