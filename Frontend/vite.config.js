import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const foodSrc = path.resolve(__dirname, './src/modules/Food')
const servicesApi = path.resolve(__dirname, './src/services/api')

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: '@food/api/axios', replacement: path.resolve(servicesApi, 'axios.js') },
      { find: '@food/api/config', replacement: path.resolve(servicesApi, 'config.js') },
      { find: '@food/api', replacement: servicesApi },
      { find: '@food', replacement: foodSrc },
      { find: '@delivery', replacement: path.resolve(__dirname, './src/modules/DeliveryV2') },
      // Quick Commerce admin module support (ported from Blaze) — scoped additions only,
      // the Food aliases above are untouched.
      { find: '@core', replacement: path.resolve(__dirname, './src/core') },
      { find: '@shared', replacement: path.resolve(__dirname, './src/shared') },
      { find: '@common', replacement: path.resolve(__dirname, './src/modules/common') },
      { find: '@quickCommerce', replacement: path.resolve(__dirname, './src/modules/quickCommerce') },
      // Taxi module (ported rides + parcel for riders and admin).
      { find: '@taxi', replacement: path.resolve(__dirname, './src/modules/taxi') },
      { find: '@', replacement: path.resolve(__dirname, './src') },
    ],
    dedupe: ['react', 'react-dom', 'react-router-dom'],
  },
  optimizeDeps: {
    include: [
      '@emotion/react',
      '@emotion/styled',
      '@mui/material',
      '@mui/x-date-pickers',
    ],
  },
  // Production build: no console.log/debug/info (they printed OTPs, tokens and API payloads) and no debugger.
  esbuild: { pure: ['console.log', 'console.debug', 'console.info'], drop: ['debugger'] },
  build: {
    rollupOptions: {
      output: {
        // Opaque file names: the DevTools Sources tree no longer lists module names like adminAccess / adminRoutes.
        chunkFileNames: 'assets/c-[hash].js',
        entryFileNames: 'assets/e-[hash].js',
        assetFileNames: 'assets/a-[hash][extname]',
        // Stable vendor chunks: cached across deploys (app code changes, libraries do not) and loaded in parallel.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\/]node_modules[\/](react|react-dom|react-router|react-router-dom|scheduler)[\/]/.test(id)) return 'vendor-react';
          if (/[\/]node_modules[\/](@firebase|firebase)[\/]/.test(id)) return 'vendor-firebase';
          if (/[\/]node_modules[\/](framer-motion|motion-dom|motion-utils)[\/]/.test(id)) return 'vendor-motion';
          if (/[\/]node_modules[\/](leaflet|@react-google-maps|react-leaflet)[\/]/.test(id)) return 'vendor-maps';
          return undefined;
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api/v1': {
        target: process.env.VITE_BACKEND_PROXY_TARGET || 'http://localhost:9000',
        changeOrigin: true,
      },
    },
  },
});
