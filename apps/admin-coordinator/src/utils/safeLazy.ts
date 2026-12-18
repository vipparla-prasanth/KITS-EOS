import React, { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * Institutional safe dynamic loader for Admin-Coordinator React components.
 * Solves React Error #306 and handles transient Vite dev-server HMR / dynamic chunk re-optimization errors.
 * 
 * Features:
 * 1. Automatic transient retry (up to 2 attempts) for dynamic import errors before failing.
 * 2. Resolves named export (if specified), default export, or component candidate.
 * 3. Graceful fallback on permanent failure with a self-contained refresh action.
 */
export function safeLazy<T extends ComponentType<any>>(
  loader: () => Promise<any>,
  namedExport?: string
): LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: any = null;

    // Retry up to 2 times with a slight backoff to gracefully absorb on-demand Vite dep optimization
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const module = await loader();
        if (!module) {
          console.error(`[safeLazy] Module resolved to null/undefined for ${namedExport || 'default'}`);
          return {
            default: (() => null) as unknown as T,
          };
        }

        // Check named export, default export, or nested properties
        let component: any = undefined;
        if (namedExport && module[namedExport]) {
          component = module[namedExport];
        } else if (module.default) {
          component = module.default;
          if (namedExport && component && typeof component === 'object' && component[namedExport]) {
            component = component[namedExport];
          }
        } else if (namedExport && module && typeof module === 'object') {
          component = module[namedExport];
        }

        // Fallback: look for the first valid React component function/class
        if (!component) {
          const keys = Object.keys(module);
          for (const k of keys) {
            const val = module[k];
            if (typeof val === 'function' || (typeof val === 'object' && val !== null && '$$typeof' in val)) {
              component = val;
              break;
            }
          }
        }

        const isValid =
          typeof component === 'function' ||
          (typeof component === 'object' && component !== null && '$$typeof' in component);

        if (!isValid) {
          console.error(
            `[safeLazy] Element type is invalid for ${namedExport || 'default'}. Received:`,
            component
          );
          return {
            default: ((_props: any) => {
              console.warn(`[safeLazy] Fallback rendered for unresolvable component: ${namedExport || 'default'}`);
              return null;
            }) as unknown as T,
          };
        }

        return { default: component };
      } catch (err: any) {
        lastError = err;
        const msg = String(err?.message || '');
        const isChunkOrTimeout =
          msg.includes('Failed to fetch dynamically imported module') ||
          msg.includes('error loading dynamically imported module') ||
          msg.includes('Importing a module script failed') ||
          msg.includes('504');

        if (isChunkOrTimeout && attempt === 0) {
          // Wait 300ms for Vite dependency optimization or network to settle before retrying
          await new Promise((res) => setTimeout(res, 300));
          continue;
        }
        break;
      }
    }

    console.error(`[safeLazy] Failed to dynamically load module (${namedExport || 'default'}):`, lastError);

    if (typeof window !== 'undefined') {
      const msg = String(lastError?.message || '');
      if (
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('error loading dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('504')
      ) {
        const key = 'kits_admin_chunk_error_ts';
        const lastAttempt = Number(sessionStorage.getItem(key) || '0');
        const now = Date.now();
        if (now - lastAttempt > 8000) {
          sessionStorage.setItem(key, String(now));
          window.location.reload();
        }
      }
    }

    return {
      default: (() => (
        React.createElement(
          'div',
          { className: 'min-h-[40vh] flex flex-col items-center justify-center p-6 text-center' },
          React.createElement('p', { className: 'text-sm font-semibold text-gray-700 mb-2' }, 'Notice: Component failed to load'),
          React.createElement('p', { className: 'text-xs text-gray-500 mb-4' }, 'Please reload the page to load the latest institutional assets.'),
          React.createElement(
            'button',
            {
              onClick: () => window.location.reload(),
              className: 'px-4 py-2 bg-gray-900 text-white text-xs font-bold rounded-xl hover:bg-black transition cursor-pointer',
            },
            'Reload Page'
          )
        )
      )) as unknown as T,
    };
  });
}
