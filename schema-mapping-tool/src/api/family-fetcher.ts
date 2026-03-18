/**
 * family-fetcher.ts — Fetches all PIM families via the Akeneo Extension SDK.
 *
 * Uses PIM.api.family_v1.list() which proxies via postMessage, avoiding CORS.
 * Also builds a reverse index from attribute code to family codes.
 */

import type { PIMFamily } from '../types';
import { CONFIG } from '../config';
import { createDebug } from '../debug';

const debug = createDebug('family-fetcher');

/** Maps the SDK Family shape (camelCase) to our internal PIMFamily (snake_case). */
function mapSdkFamily(family: any): PIMFamily {
  return {
    code: family.code,
    labels: family.labels ?? {},
    attributes: family.attributes ?? [],
    attribute_as_label: family.attributeAsLabel ?? '',
    attribute_as_image: family.attributeAsImage ?? null,
    attribute_requirements: family.attributeRequirements ?? {},
  };
}

export interface FamilyFetchResult {
  families: PIMFamily[];
  /** Map from attributeCode → array of family codes containing that attribute. */
  attributeFamilyMap: Map<string, string[]>;
}

/**
 * Fetches all PIM families and builds a reverse index of attribute→families.
 */
export async function fetchAllFamilies(): Promise<FamilyFetchResult> {
  debug.time('fetch-all-families');
  debug.log('Starting family fetch...');

  const allFamilies: PIMFamily[] = [];

  let page = 1;
  let hasMore = true;

  while (hasMore) {
    try {
      const response = await (globalThis.PIM.api as any).family_v1.list({ page, limit: 100 });
      const items: any[] = response.items ?? [];
      debug.log(`Page ${page}: received ${items.length} families`);

      for (const family of items) {
        allFamilies.push(mapSdkFamily(family));
      }

      hasMore = !!response.links?.next;
      page++;
    } catch (err) {
      if (page === 1) throw err;
      debug.error(`Failed to fetch family page ${page}, stopping pagination:`, err);
      hasMore = false;
    }
  }

  debug.log(`Family fetch complete: ${allFamilies.length} families total`);

  // Build reverse index: attributeCode → [familyCodes]
  const attributeFamilyMap = new Map<string, string[]>();
  for (const family of allFamilies) {
    for (const attrCode of family.attributes) {
      const existing = attributeFamilyMap.get(attrCode);
      if (existing) {
        existing.push(family.code);
      } else {
        attributeFamilyMap.set(attrCode, [family.code]);
      }
    }
  }

  // Respect EXCLUDED_ATTRIBUTE_CODES in the family map too
  const excluded = new Set(CONFIG.EXCLUDED_ATTRIBUTE_CODES);
  if (excluded.size > 0) {
    for (const code of excluded) {
      attributeFamilyMap.delete(code);
    }
  }

  debug.log(`Built attribute→family map: ${attributeFamilyMap.size} attributes`);
  debug.timeEnd('fetch-all-families');

  return { families: allFamilies, attributeFamilyMap };
}

/**
 * Returns the human-readable label for a family in the given locale.
 */
export function getFamilyLabel(family: PIMFamily, locale: string): string {
  return (
    family.labels[locale] ??
    Object.values(family.labels)[0] ??
    family.code
  );
}
