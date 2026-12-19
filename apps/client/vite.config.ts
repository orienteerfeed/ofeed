import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react-swc';
import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import svgr from 'vite-plugin-svgr';

const require = createRequire(import.meta.url);
const rootPackage = require('../../package.json');
/** API dev server (apps/server PORT default). Only used by the dev proxy. */
const DEV_API_TARGET = 'http://localhost:3001';

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(rootPackage.version),
  },
  plugins: [
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
    }),
    react(),
    svgr(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        // Only Vite's content-hashed build artifacts are safe to precache.
        // index.html and public files use stable URLs and must be revalidated.
        globPatterns: ['assets/**/*'],
        // Source maps are useful to error-reporting and debugging tools, but
        // must never be downloaded into every user's offline cache.
        globIgnores: ['**/*.map'],
        navigateFallback: null,
        runtimeCaching: [
          {
            // OAuth authorize/consent navigations must always reach the network.
            urlPattern: ({ request, url }) =>
              request.mode === 'navigate' &&
              !url.pathname.startsWith('/oauth/') &&
              !url.pathname.startsWith('/connect/'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'pages',
            },
          },
          {
            urlPattern: ({ request }) => request.destination === 'image',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'images',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 24 * 60 * 60 }, // 60 days
            },
          },
        ],
      },
      manifest: {
        name: 'OFeed – live orienteering',
        short_name: 'OFeed',
        description:
          'Live results, splits, online punches and event changes for orienteering events.',
        theme_color: '#FCFCFC',
        background_color: '#FCFCFC',
        display: 'standalone',
        orientation: 'portrait-primary',
        categories: ['sports', 'entries', 'events', 'results'],
        scope: '/',
        start_url: '/',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Events',
            short_name: 'Events',
            description: 'Browse live and upcoming events',
            url: '/',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192' }],
          },
          {
            name: 'My events',
            short_name: 'My events',
            description: 'Manage your events',
            url: '/my-events',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192' }],
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 3000,
    strictPort: true,
    open: true,
    // Mirrors nginx.conf.template: the MCP connector and its OAuth server are
    // served from the web origin (issuer http://localhost:3000 in development).
    proxy: Object.fromEntries(
      ['/mcp', '/oauth/', '/.well-known/oauth-'].map(path => [
        path,
        { target: DEV_API_TARGET, changeOrigin: false },
      ])
    ),
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    // Reduce that ~1.56 MB chunk by splitting vendors
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('react')) return 'react';
          if (id.includes('@tanstack')) return 'tanstack';
          if (id.includes('@radix-ui')) return 'radix';
          if (id.includes('recharts')) return 'recharts';
          if (id.includes('@apollo')) return 'apollo';
          return 'vendor';
        },
      },
    },
  },
});
