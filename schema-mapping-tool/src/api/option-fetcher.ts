/**
 * option-fetcher.ts — Fetches attribute options via the Akeneo Extension SDK.
 *
 * Uses PIM.api.attribute_option_v1.list() which proxies via postMessage, avoiding CORS.
 * Option fetching is best-effort — errors are logged but do not block initialisation.
 */

import type { PIMAttribute, PIMAttributeOption } from '../types';
import { CONFIG } from '../config';
import { createDebug } from '../debug';

const debug = createDebug('option-fetcher');

/** Akeneo attribute types that have options fetchable from the options endpoint. */
const SELECT_TYPES = new Set([
  'pim_catalog_simpleselect',
  'pim_catalog_multiselect',
]);

export function isSelectType(attributeType: string): boolean {
  return SELECT_TYPES.has(attributeType);
}

/**
 * Fetches up to CONFIG.MAX_OPTIONS_PER_ATTRIBUTE options for a single attribute.
 * Returns an empty array on any error.
 */
export async function fetchAttributeOptions(
  attributeCode: string
): Promise<PIMAttributeOption[]> {
  try {
    const response = await (globalThis.PIM.api as any).attribute_option_v1.list({
      attribute_code: attributeCode,
      limit: CONFIG.MAX_OPTIONS_PER_ATTRIBUTE,
      page: 1,
    });

    const items: any[] = response.items ?? [];
    return items.map((opt: any): PIMAttributeOption => ({
      code: opt.code,
      attribute: opt.attribute ?? attributeCode,
      sort_order: opt.sortOrder ?? 0,
      labels: opt.labels ?? {},
    }));
  } catch (err) {
    debug.error(`Options fetch for "${attributeCode}" threw an error:`, err);
    return [];
  }
}

/**
 * Fetches options for all select-type attributes.
 * Runs fetches sequentially to avoid overwhelming the API.
 */
export async function fetchAllSelectOptions(
  attributes: PIMAttribute[]
): Promise<Map<string, PIMAttributeOption[]>> {
  const result = new Map<string, PIMAttributeOption[]>();
  const selectAttributes = attributes.filter(attr => isSelectType(attr.type));

  debug.log(`Fetching options for ${selectAttributes.length} select-type attributes...`);
  debug.time('fetch-all-options');

  for (const attr of selectAttributes) {
    const options = await fetchAttributeOptions(attr.code);
    if (options.length > 0) {
      result.set(attr.code, options);
      debug.log(`"${attr.code}": ${options.length} options`);
    }
  }

  debug.log(`Option fetch complete: ${result.size} attributes have options`);
  debug.timeEnd('fetch-all-options');

  return result;
}
