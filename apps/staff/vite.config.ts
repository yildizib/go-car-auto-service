import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const hmrClientPort = process.env.VITE_HMR_CLIENT_PORT
  ? Number(process.env.VITE_HMR_CLIENT_PORT)
  : undefined;

export default defineConfig({
  base: '/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      // Registration is bundled via `virtual:pwa-register/react` (an external hashed file),
      // so no inline script is needed and the CSP can forbid inline scripts.
      injectRegister: false,
      includeAssets: ['favicon.ico', 'logo.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        id: '/',
        scope: '/',
        start_url: '/',
        name: 'Go Electric Servis',
        short_name: 'Go Electric',
        lang: 'tr',
        display: 'standalone',
        theme_color: '#0e3b2e',
        background_color: '#f4f6f3',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/admin\//, /^\/api\//],
        runtimeCaching: [],
      },
    }),
  ],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    ...(hmrClientPort ? { hmr: { clientPort: hmrClientPort } } : {}),
  },
});
