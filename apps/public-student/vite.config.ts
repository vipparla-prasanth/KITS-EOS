import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { createVersionManifestPlugin } from '../../scripts/versionPlugin.mts'
import { createSupabaseEnvironmentGuardPlugin } from '../../scripts/supabaseEnvironmentGuardPlugin.mts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    createVersionManifestPlugin({
      swCachePrefix: 'kits-eos-public',
    }),
    createSupabaseEnvironmentGuardPlugin({
      appName: 'Public-Student Portal',
    }),
  ],
  server: {
    port: 5174,
    host: true,
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/');

          // Never place Vite's preload helper or Rolldown runtime inside vendor-export
          if (
            normalizedId.startsWith('\0') ||
            normalizedId.includes('vite/preload-helper') ||
            normalizedId.includes('rolldown')
          ) {
            return undefined;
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
          if (
            normalizedId.includes('/node_modules/jspdf/') ||
            normalizedId.includes('/node_modules/html2canvas/')
          ) {
            return 'vendor-pdf';
          }
          if (normalizedId.includes('/node_modules/lucide-react/')) {
            return 'vendor-icons';
          }

          // Isolate shared runtime utilities and constants away from the entry chunk
          if (
            normalizedId.includes('/packages/shared/src/constants/') ||
            normalizedId.includes('/packages/shared/src/config/') ||
            normalizedId.includes('/packages/shared/src/utils/date.ts') ||
            normalizedId.includes('/packages/shared/src/utils/errorUtils.ts') ||
            normalizedId.includes('/packages/shared/src/utils/cookieConsent.ts') ||
            normalizedId.includes('/packages/shared/src/utils/scrollLock.ts') ||
            normalizedId.includes('/packages/shared/src/utils/scrollRestoration.ts') ||
            normalizedId.includes('/packages/shared/src/utils/sessionLifecycle.ts') ||
            normalizedId.includes('/packages/shared/src/utils/privacyNotice.ts') ||
            normalizedId.includes('/packages/shared/src/utils/inputNormalization.ts') ||
            normalizedId.includes('/packages/shared/src/utils/eventLifecycle.ts') ||
            normalizedId.includes('/packages/shared/src/utils/authRedirect.ts') ||
            normalizedId.includes('/packages/shared/src/utils/analytics.ts') ||
            normalizedId.includes('/packages/shared/src/utils/ordinal.ts') ||
            normalizedId.includes('/packages/shared/src/utils/timeFormat.ts') ||
            normalizedId.includes('/packages/shared/src/utils/ranking.ts') ||
            normalizedId.includes('/packages/shared/src/utils/assessmentLifecycle.ts') ||
            normalizedId.includes('/packages/shared/src/utils/assessmentTimer.ts') ||
            normalizedId.includes('/packages/shared/src/utils/assessmentMessages.ts') ||
            normalizedId.includes('/packages/shared/src/utils/speedBonus.ts') ||
            normalizedId.includes('/packages/shared/src/utils/notificationCleanup.ts')
          ) {
            return 'shared-core';
          }

          // Isolate portal-wide context and lightweight landing UI helpers so lazy routes never back-import index-<hash>.js
          // Heavy authenticated/route helpers stay code-split with their respective consumers
          if (
            normalizedId.includes('/apps/public-student/src/context/AuthContext.tsx') ||
            normalizedId.includes('/apps/public-student/src/utils/routePrefetch.ts') ||
            normalizedId.includes('/apps/public-student/src/components/motion/RevealOnScroll.tsx') ||
            normalizedId.includes('/apps/public-student/src/components/ui/EventBannerImage.tsx')
          ) {
            return 'portal-shared';
          }
        },
      },
    },
  },
})
