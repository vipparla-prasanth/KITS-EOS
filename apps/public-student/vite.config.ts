import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { createVersionManifestPlugin } from '../../scripts/versionPlugin.mts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    createVersionManifestPlugin({
      swCachePrefix: 'kits-eos-public',
    }),
  ],
  server: {
    port: 5174,
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/react-router')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/@supabase/')) {
            return 'vendor-supabase';
          }
          if (id.includes('node_modules/exceljs/') || id.includes('node_modules/jspdf/') || id.includes('node_modules/html2canvas/')) {
            return 'vendor-export';
          }
          if (id.includes('node_modules/lucide-react/')) {
            return 'vendor-icons';
          }
        },
      },
    },
  },
})
