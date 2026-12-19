import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the site from /escape-from-zombies/
const base = process.env.GITHUB_PAGES ? '/escape-from-zombies/' : '/';

export default defineConfig({
  base,
  build: { chunkSizeWarningLimit: 2000 },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon.png'],
      manifest: {
        name: 'Мёртвая Зона: Эвакуация',
        short_name: 'Мёртвая Зона',
        description: 'Экстракшн-шутер с видом сверху в мире зомби-апокалипсиса',
        lang: 'ru',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#0a0c0f',
        theme_color: '#0a0c0f',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,glb}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
});
