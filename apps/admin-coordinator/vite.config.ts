import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { createVersionManifestPlugin } from '../../scripts/versionPlugin.mts'
import { createSupabaseEnvironmentGuardPlugin } from '../../scripts/supabaseEnvironmentGuardPlugin.mts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    createVersionManifestPlugin({
      swCachePrefix: 'kits-eos-admin',
    }),
    createSupabaseEnvironmentGuardPlugin({
      appName: 'Admin-Coordinator Portal',
    }),
  ],
  server: {
    port: 5173,
    host: true,
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react-router-dom',
      '@supabase/supabase-js',
      'lucide-react',
      'exceljs',
      'jspdf',
      'jszip',
      'qrcode.react',
      'jsqr',
      'lottie-web/build/player/lottie_light',
    ],
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/');

          // Never place Vite's preload helper, CommonJS helpers, or Rolldown runtime inside lazy vendor chunks
          if (
            normalizedId.startsWith('\0') ||
            normalizedId.includes('vite/preload-helper') ||
            normalizedId.includes('rolldown')
          ) {
            return 'rolldown-runtime';
          }

          if (
            normalizedId.includes('/node_modules/react/') ||
            normalizedId.includes('/node_modules/react-dom/') ||
            normalizedId.includes('/node_modules/react-router') ||
            normalizedId.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (normalizedId.includes('/node_modules/@supabase/')) {
            return 'vendor-supabase';
          }
          if (normalizedId.includes('/node_modules/exceljs/')) {
            return 'vendor-excel';
          }
          if (normalizedId.includes('/node_modules/jspdf/') || normalizedId.includes('/node_modules/html2canvas/')) {
            return 'vendor-pdf';
          }
          if (normalizedId.includes('/node_modules/lucide-react/')) {
            return 'vendor-icons';
          }
        },
      },
    },
  },
})
