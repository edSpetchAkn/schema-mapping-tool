/**
 * http.ts — Shared authenticated fetch wrapper for Akeneo REST API calls.
 *
 * The extension loads in an iframe context where window.location.origin may be
 * a blob: or opaque origin. Relative URLs like /api/rest/v1/... have no base to
 * resolve against and throw "Failed to parse URL". We must construct absolute URLs.
 *
 * PIM origin detection strategy (tried in order):
 *   1. window.location.ancestorOrigins — Chrome/Edge: gives all ancestor frame origins
 *   2. document.referrer — the URL of the page that loaded this iframe
 *   3. window.location.origin — fallback if somehow running same-origin
 *
 * NOTE: PIM.fetch does not exist. The SDK does not provide a generic fetch wrapper.
 */

let _pimOrigin: string | null = null;

/**
 * Detects and caches the PIM instance origin (e.g. "https://example.cloud.akeneo.com").
 * Tries multiple strategies to handle the iframe/blob URL context.
 */
export function getPimOrigin(): string {
  if (_pimOrigin) return _pimOrigin;

  // Strategy 1: ancestorOrigins (Chrome/Edge) — most reliable when in iframe
  if (
    typeof window !== 'undefined' &&
    window.location.ancestorOrigins &&
    window.location.ancestorOrigins.length > 0
  ) {
    const topOrigin = window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1];
    if (topOrigin && topOrigin !== 'null') {
      _pimOrigin = topOrigin;
      return _pimOrigin;
    }
  }

  // Strategy 2: document.referrer — set when the parent page loaded the iframe
  if (typeof document !== 'undefined' && document.referrer) {
    try {
      _pimOrigin = new URL(document.referrer).origin;
      return _pimOrigin;
    } catch {
      // continue
    }
  }

  // Strategy 3: current origin (works if running same-origin, not blob/opaque)
  if (
    typeof window !== 'undefined' &&
    window.location.origin &&
    window.location.origin !== 'null'
  ) {
    _pimOrigin = window.location.origin;
    return _pimOrigin;
  }

  throw new Error(
    'Cannot determine PIM instance origin. ' +
    'window.location.origin is opaque and no ancestor/referrer origin is available. ' +
    'Ensure the extension is loaded inside the Akeneo PIM iframe.'
  );
}

/**
 * Converts a path like "/api/rest/v1/attributes" to an absolute URL
 * using the detected PIM origin.
 */
function toAbsoluteUrl(url: string): string {
  // Already absolute — leave it alone
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  const origin = getPimOrigin();
  return `${origin}${url.startsWith('/') ? '' : '/'}${url}`;
}

/**
 * Makes an authenticated request to the Akeneo REST API.
 * Converts relative paths to absolute URLs using the detected PIM origin,
 * and includes session credentials for same-origin authentication.
 *
 * @param url - Relative path (e.g. "/api/rest/v1/attributes") or absolute URL.
 * @param init - Optional fetch init options (method, headers, body, etc.).
 */
export function pimFetch(url: string, init?: RequestInit): Promise<Response> {
  const absoluteUrl = toAbsoluteUrl(url);
  return fetch(absoluteUrl, {
    credentials: 'include',
    ...init,
    headers: {
      'X-Requested-With': 'XMLHttpRequest',
      ...(init?.headers ?? {}),
    },
  });
}
