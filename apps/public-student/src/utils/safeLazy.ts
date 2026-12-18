import React, { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import {
  attemptChunkErrorRecovery,
  forceCleanReload,
  isChunkLoadError,
} from './chunkRecovery';

export interface SafeLazyOptions {
  silentFallback?: boolean;
}

function isValidReactComponent(candidate: unknown): boolean {
  return (
    typeof candidate === 'function' ||
    (typeof candidate === 'object' && candidate !== null && '$$typeof' in candidate)
  );
}

/**
 * Institutional safe dynamic loader for React components.
 * Prevents React Error #306 ("Element type is invalid") and provides controlled,
 * single-attempt stale-deployment chunk recovery with an actionable fallback UI.
 */
export function safeLazy<T extends ComponentType<any>>(
  loader: () => Promise<any>,
  namedExport?: string,
  options?: SafeLazyOptions
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      const module = await loader();
      if (!module) {
        console.error(`[safeLazy] Module resolved to null/undefined for ${namedExport || 'default'}`);
        return {
          default: (() => null) as unknown as T,
        };
      }

      let component: any = undefined;
      if (namedExport && module[namedExport]) {
        component = module[namedExport];
      } else if (module.default) {
        component = module.default;
        // Support CJS/default-wrapped modules containing the named export
        if (namedExport && component && typeof component === 'object' && component[namedExport]) {
          component = component[namedExport];
        }
      } else if (!namedExport && typeof module === 'object') {
        for (const k of Object.keys(module)) {
          const val = module[k];
          if (isValidReactComponent(val)) {
            component = val;
            break;
          }
        }
      }

      if (!isValidReactComponent(component)) {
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
      console.error(`[safeLazy] Failed to dynamically load module (${namedExport || 'default'}):`, err);

      if (typeof window !== 'undefined' && isChunkLoadError(err)) {
        void attemptChunkErrorRecovery(`safeLazy:${namedExport || 'default'}`, err);
      }

      if (options?.silentFallback) {
        return {
          default: (() => null) as unknown as T,
        };
      }

      const errorDetail =
        err instanceof Error && err.message
          ? err.message
          : 'Dynamic module could not be loaded.';

      return {
        default: (() =>
          React.createElement(
            'div',
            {
              className: 'min-h-[40vh] flex flex-col items-center justify-center p-6 text-center',
              role: 'alert',
            },
            React.createElement(
              'div',
              { className: 'max-w-md w-full bg-white border border-gray-200 rounded-2xl p-6 shadow-xs space-y-3' },
              React.createElement(
                'p',
                { className: 'text-base font-black text-gray-900' },
                'Unable to load this page'
              ),
              React.createElement(
                'p',
                { className: 'text-xs text-gray-600 leading-relaxed' },
                'A recent portal update or network interruption prevented this module from loading cleanly even after refreshing.'
              ),
              React.createElement(
                'div',
                { className: 'bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-[11px] font-mono text-gray-600 text-left break-all' },
                errorDetail
              ),
              React.createElement(
                'div',
                { className: 'flex flex-wrap items-center justify-center gap-2 pt-1' },
                React.createElement(
                  'button',
                  {
                    type: 'button',
                    onClick: () => {
                      void forceCleanReload();
                    },
                    className:
                      'px-4 py-2 bg-gray-900 text-white text-xs font-bold rounded-xl hover:bg-black transition cursor-pointer',
                  },
                  'Clear Cache & Retry'
                ),
                React.createElement(
                  'button',
                  {
                    type: 'button',
                    onClick: () => {
                      window.location.assign('/');
                    },
                    className:
                      'px-4 py-2 bg-white border border-gray-300 text-gray-700 text-xs font-bold rounded-xl hover:bg-gray-50 transition cursor-pointer',
                  },
                  'Go to Home'
                )
              )
            )
          )) as unknown as T,
      };
    }
  });
}
