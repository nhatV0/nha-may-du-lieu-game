import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: process.env.VITE_BASE_PATH || './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['assets/**/*'],
      manifest: {
        name: 'Nhà Máy Dữ Liệu — Python 10',
        short_name: 'Nhà Máy Dữ Liệu',
        description: 'Trò chơi học lập trình Python Tin học 10 (Chủ đề F — Bài 16 đến Bài 28) chạy offline.',
        theme_color: '#0B1220',
        background_color: '#0B1220',
        display: 'standalone',
        lang: 'vi',
        icons: [
          {
            src: 'assets/ui/pwa_icon.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,webp,svg,woff2,json}'],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        ignoreURLParametersMatching: [/^v$/],
      },
    }),
  ],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
  },
});
