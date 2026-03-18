/**
 * debug.ts — Namespaced debug logger.
 *
 * All logging is gated behind the VITE_DEBUG_MODE build flag.
 * In production builds, all methods are compiled to no-ops and tree-shaken away.
 *
 * Usage:
 *   import { createDebug } from './debug';
 *   const debug = createDebug('attribute-fetcher');
 *   debug.log('Fetched page', page, 'items:', items.length);
 *   debug.time('full-fetch');
 *   // ... work ...
 *   debug.timeEnd('full-fetch');
 */

type DebugNamespace =
  | 'attribute-fetcher'
  | 'family-fetcher'
  | 'option-fetcher'
  | 'fuzzy-matcher'
  | 'mapping-store'
  | 'persistence'
  | 'exporter'
  | 'main'
  | 'app';

/** Debug logger instance for a specific namespace. */
export interface DebugLogger {
  log: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
  /** Output a tabular view of an array of objects. */
  table: (data: unknown[]) => void;
  /** Start a named timer. */
  time: (label: string) => void;
  /** End a named timer and print elapsed time. */
  timeEnd: (label: string) => void;
  /** Log a group of related messages. */
  group: (label: string) => void;
  groupEnd: () => void;
}

const noop = (): void => { /* intentional no-op */ };

/** No-op logger used in production builds. */
const noopLogger: DebugLogger = {
  log: noop,
  warn: noop,
  error: noop,
  table: noop,
  time: noop,
  timeEnd: noop,
  group: noop,
  groupEnd: noop,
};

/**
 * Creates a namespaced debug logger.
 * All output is prefixed with [SCHEMA-DEBUG][namespace] for easy console filtering.
 *
 * @param namespace - The module/area identifier for this logger instance.
 */
export function createDebug(namespace: DebugNamespace): DebugLogger {
  // __DEBUG_MODE__ is a boolean constant injected by Vite at build time.
  // When false, this entire block is dead code and tree-shaken away.
  if (!__DEBUG_MODE__) {
    return noopLogger;
  }

  const prefix = `[SCHEMA-DEBUG][${namespace}]`;

  return {
    log: (...args: unknown[]) => console.log(prefix, ...args),
    warn: (...args: unknown[]) => console.warn(prefix, ...args),
    error: (...args: unknown[]) => console.error(prefix, ...args),
    table: (data: unknown[]) => {
      console.log(prefix, `Table output (${data.length} rows):`);
      console.table(data);
    },
    time: (label: string) => console.time(`${prefix} ${label}`),
    timeEnd: (label: string) => console.timeEnd(`${prefix} ${label}`),
    group: (label: string) => console.group(`${prefix} ${label}`),
    groupEnd: () => console.groupEnd(),
  };
}
