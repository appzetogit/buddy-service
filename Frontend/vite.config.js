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

// Customer-facing pages only: every <img> that does not choose for itself gets loading="lazy" decoding="async",
// so a screen opens with the pictures in view and fetches the rest while the user scrolls.
// A tag that already sets loading= / decoding= is left as it is, and the attributes go FIRST in the tag,
// so a {...props} spread written later still wins.
// Headers, logos and map/animation images are left alone (they sit above the fold or are drawn immediately).
const CUSTOMER_PAGES = [
  /[\\/]modules[\\/]Food[\\/](pages|components)[\\/]user[\\/]/,
  /[\\/]modules[\\/]quickCommerce[\\/]user[\\/]/,
  /[\\/]modules[\\/]taxi[\\/]modules[\\/]user[\\/]/,
  /[\\/]modules[\\/](Food|quickCommerce|taxi)[\\/].*admin[\\/]/i,
]
const KEEP_EAGER = /(Header|Navbar|Logo|Splash|AddToCartAnimation|DeliveryTrackingMap|RideTracking|SearchingDriver)[^\\/]*\.jsx$/
const addLazy = (code) => {
  const tagStart = /<img(?=\s)/g
  let out = ''
  let copied = 0
  let match
  while ((match = tagStart.exec(code))) {
    // Find the end of the opening tag: the first ">" outside {...} and outside quotes.
    let i = match.index + 4
    let depth = 0
    let quote = ''
    for (; i < code.length; i += 1) {
      const ch = code[i]
      if (quote) { if (ch === quote) quote = ''; continue }
      if (ch === '"' || ch === "'" || ch === '`') quote = ch
      else if (ch === '{') depth += 1
      else if (ch === '}') depth -= 1
      else if (ch === '>' && depth === 0) break
    }
    if (/\s(loading|decoding)\s*=/.test(code.slice(match.index, i))) continue
    out += `${code.slice(copied, match.index + 4)} loading="lazy" decoding="async"`
    copied = match.index + 4
  }
  return out + code.slice(copied)
}
const lazyCustomerImages = () => ({
  name: 'lazy-customer-images',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0]
    if (!file.endsWith('.jsx') || KEEP_EAGER.test(file) || !CUSTOMER_PAGES.some((re) => re.test(file))) return null
    const next = addLazy(code)
    return next === code ? null : { code: next, map: null }
  },
})

export default defineConfig({
  plugins: [lazyCustomerImages(), react(), tailwindcss()],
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
          if (/[\/]node_modules[\/](@mui|@emotion)[\/]/.test(id)) return 'vendor-mui';
          if (/[\/]node_modules[\/](recharts|d3-|victory-vendor)[\/]/.test(id)) return 'vendor-charts';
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
