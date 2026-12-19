import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repoRoot, '');
  const rawHomepage = String(process.env.HOMEPAGE_URL ?? env.HOMEPAGE_URL ?? '').trim();
  let homepageUrl = '';
  if (rawHomepage) {
    try {
      const parsed = new URL(rawHomepage);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        homepageUrl = parsed.toString().replace(/\/+$/, '');
      }
    } catch {
      // 非法地址保持为空，落地页按钮保持隐藏
    }
  }
  return {
    root: rootDir,
    publicDir: fileURLToPath(new URL('./public', import.meta.url)),
    plugins: [
      {
        name: 'dev-inject-homepage-url',
        apply: 'serve',
        transformIndexHtml(html) {
          return html.replaceAll('__HOMEPAGE_URL__', escapeHtmlAttr(homepageUrl));
        },
      },
    ],
    build: {
      outDir: fileURLToPath(new URL('./dist', import.meta.url)),
      emptyOutDir: true,
      rollupOptions: {
        input: {
          index: fileURLToPath(new URL('./index.html', import.meta.url)),
          app: fileURLToPath(new URL('./app.html', import.meta.url)),
        },
      },
    },
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: true,
        },
      },
    },
  };
});
