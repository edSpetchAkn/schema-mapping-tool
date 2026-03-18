/**
 * attribute-fetcher.ts — Fetches all PIM attributes via the Akeneo Extension SDK.
 *
 * Uses PIM.api.attribute_v1.list() which proxies via postMessage, avoiding CORS.
 * Handles page-based pagination automatically.
 */

import type { PIMAttribute } from '../types';
import { CONFIG } from '../config';
import { createDebug } from '../debug';

const debug = createDebug('attribute-fetcher');

/** Maps the SDK Attribute shape (camelCase) to our internal PIMAttribute (snake_case). */
function mapSdkAttribute(attr: any): PIMAttribute {
  return {
    code: attr.code,
    type: attr.type,
    labels: attr.labels ?? {},
    group: attr.group ?? '',
    group_labels: attr.groupLabels ?? {},
    sort_order: attr.sortOrder ?? 0,
    localizable: attr.localizable ?? false,
    scopable: attr.scopable ?? false,
    available_locales: attr.availableLocales ?? [],
    unique: attr.unique ?? false,
    useable_as_grid_filter: attr.usableInGrid ?? false,
    max_characters: attr.maxCharacters ?? null,
    validation_rule: attr.validationRule ?? null,
    validation_regexp: attr.validationRegexp ?? null,
    wysiwyg_enabled: attr.wysiwygEnabled ?? null,
    number_min: attr.minValue != null ? String(attr.minValue) : null,
    number_max: attr.maxValue != null ? String(attr.maxValue) : null,
    decimals_allowed: attr.decimalsAllowed ?? null,
    negative_values_allowed: attr.negativeAllowed ?? null,
    date_min: attr.dateMin ?? null,
    date_max: attr.dateMax ?? null,
    max_file_size: attr.maxFileSize != null ? String(attr.maxFileSize) : null,
    allowed_extensions: attr.allowedExtensions ?? [],
    metric_family: attr.metricFamily ?? null,
    default_metric_unit: attr.defaultMetricUnit ?? null,
    reference_data_name: attr.referenceDataName ?? null,
    default_value: attr.defaultValue ?? null,
    is_read_only: false,
  };
}

/**
 * Fetches all PIM attributes from the catalogue, handling pagination automatically.
 *
 * @returns Array of all non-excluded PIM attributes.
 */
export async function fetchAllAttributes(): Promise<PIMAttribute[]> {
  debug.time('fetch-all-attributes');
  debug.log('Starting full attribute catalogue fetch...');

  const excluded = new Set(CONFIG.EXCLUDED_ATTRIBUTE_CODES);
  const allAttributes: PIMAttribute[] = [];

  let page = 1;
  let hasMore = true;

  while (hasMore) {
    try {
      const response = await (globalThis.PIM.api as any).attribute_v1.list({ page, limit: 100 });
      const items: any[] = response.items ?? [];
      debug.log(`Page ${page}: received ${items.length} attributes`);

      for (const attr of items) {
        allAttributes.push(mapSdkAttribute(attr));
      }

      hasMore = !!response.links?.next;
      page++;
    } catch (err) {
      if (page === 1) throw err;
      debug.error(`Failed to fetch attribute page ${page}, stopping pagination:`, err);
      hasMore = false;
    }
  }

  const filtered = excluded.size > 0
    ? allAttributes.filter(attr => !excluded.has(attr.code))
    : allAttributes;

  debug.log(`Attribute fetch complete: ${allAttributes.length} total, ${filtered.length} usable`);
  debug.timeEnd('fetch-all-attributes');

  return filtered;
}

/**
 * Returns the human-readable label for an attribute in the configured locale.
 */
export function getAttributeLabel(attribute: PIMAttribute, locale: string): string {
  return (
    attribute.labels[locale] ??
    Object.values(attribute.labels)[0] ??
    attribute.code
  );
}
