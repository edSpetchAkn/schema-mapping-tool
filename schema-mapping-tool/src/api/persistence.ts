/**
 * persistence.ts — Read/write confirmed mappings via Akeneo Reference Entity records.
 *
 * Uses PIM.api.reference_entity_* SDK methods which proxy via postMessage, avoiding CORS.
 *
 * The reference entity acts as the persistent store for confirmed mappings.
 * Each mapping is stored as a record where the record code = pim_attribute_code.
 *
 * NOTE: Akeneo Reference Entity attributes do not have a native boolean type.
 * Boolean fields (mapped_to_additional_property, user_overridden) are stored as
 * text strings "true" / "false" and parsed back at read time.
 *
 * NOTE: The SDK does not provide a delete method for reference entity records.
 * deleteMapping is therefore a no-op — dismissals are session-only as indicated
 * by the session banner in the UI.
 */

import type { ConfirmedMapping, SetupResult } from '../types';
import { createDebug } from '../debug';

const debug = createDebug('persistence');

// ---------------------------------------------------------------------------
// Reference Entity Attribute Definitions (SDK camelCase format)
// ---------------------------------------------------------------------------

interface REAttributeDef {
  code: string;
  type: 'text' | 'number';
  labels: Record<string, string>;
  isRequiredForCompleteness: boolean;
  valuePerLocale: boolean;
  valuePerChannel: boolean;
  maxCharacters?: number;
  isTextarea?: boolean;
  decimalsAllowed?: boolean;
  minValue?: string;
  maxValue?: string;
}

const REQUIRED_RE_ATTRIBUTES: REAttributeDef[] = [
  { code: 'pim_attribute_code',            type: 'text',   labels: { en_GB: 'PIM Attribute Code' },             isRequiredForCompleteness: true,  valuePerLocale: false, valuePerChannel: false, maxCharacters: 255, isTextarea: false },
  { code: 'pim_attribute_label',           type: 'text',   labels: { en_GB: 'PIM Attribute Label' },            isRequiredForCompleteness: false, valuePerLocale: false, valuePerChannel: false, maxCharacters: 255, isTextarea: false },
  { code: 'pim_attribute_type',            type: 'text',   labels: { en_GB: 'PIM Attribute Type' },             isRequiredForCompleteness: false, valuePerLocale: false, valuePerChannel: false, maxCharacters: 255, isTextarea: false },
  { code: 'schema_property',               type: 'text',   labels: { en_GB: 'Schema.org Property' },            isRequiredForCompleteness: true,  valuePerLocale: false, valuePerChannel: false, maxCharacters: 255, isTextarea: false },
  { code: 'schema_org_uri',                type: 'text',   labels: { en_GB: 'Schema.org URI' },                 isRequiredForCompleteness: false, valuePerLocale: false, valuePerChannel: false, maxCharacters: 500, isTextarea: false },
  { code: 'impact_level',                  type: 'text',   labels: { en_GB: 'Impact Level' },                   isRequiredForCompleteness: false, valuePerLocale: false, valuePerChannel: false, maxCharacters: 50,  isTextarea: false },
  { code: 'mapped_to_additional_property', type: 'text',   labels: { en_GB: 'Mapped to additionalProperty' },  isRequiredForCompleteness: false, valuePerLocale: false, valuePerChannel: false, maxCharacters: 5,   isTextarea: false },
  { code: 'match_score',                   type: 'number', labels: { en_GB: 'Match Score' },                    isRequiredForCompleteness: false, valuePerLocale: false, valuePerChannel: false, decimalsAllowed: false, minValue: '0', maxValue: '100' },
  { code: 'user_overridden',               type: 'text',   labels: { en_GB: 'User Overridden' },                isRequiredForCompleteness: false, valuePerLocale: false, valuePerChannel: false, maxCharacters: 5,   isTextarea: false },
  { code: 'confirmed_by',                  type: 'text',   labels: { en_GB: 'Confirmed By' },                   isRequiredForCompleteness: false, valuePerLocale: false, valuePerChannel: false, maxCharacters: 255, isTextarea: false },
  { code: 'confirmed_at',                  type: 'text',   labels: { en_GB: 'Confirmed At' },                   isRequiredForCompleteness: false, valuePerLocale: false, valuePerChannel: false, maxCharacters: 50,  isTextarea: false },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Builds a non-localisable, non-scopable record value entry. */
function textValue(data: string | null): [{ locale: null; channel: null; data: string | null }] {
  return [{ locale: null, channel: null, data }];
}

/** Converts a ConfirmedMapping to the RE record values payload. */
function mappingToRecordValues(
  mapping: ConfirmedMapping
): Record<string, [{ locale: null; channel: null; data: string | null }]> {
  return {
    pim_attribute_code:            textValue(mapping.attributeCode),
    pim_attribute_label:           textValue(mapping.attributeLabel),
    pim_attribute_type:            textValue(mapping.attributeType),
    schema_property:               textValue(mapping.schemaProperty),
    schema_org_uri:                textValue(mapping.schemaOrgUri),
    impact_level:                  textValue(mapping.impactLevel),
    mapped_to_additional_property: textValue(mapping.mappedToAdditionalProperty ? 'true' : 'false'),
    match_score:                   textValue(String(mapping.matchScore)),
    user_overridden:               textValue(mapping.userOverridden ? 'true' : 'false'),
    confirmed_by:                  textValue(mapping.confirmedBy),
    confirmed_at:                  textValue(mapping.confirmedAt),
  };
}

/** Extracts a scalar string from a reference entity record value array. */
function extractValue(
  values: Record<string, Array<{ locale?: string | null; channel?: string | null; data: unknown }>>,
  key: string
): string {
  const entries = values[key];
  if (!entries || entries.length === 0) return '';
  const data = entries[0]?.data;
  return data !== null && data !== undefined ? String(data) : '';
}

/** Converts a raw SDK reference entity record into a ConfirmedMapping. */
function recordToMapping(record: any): ConfirmedMapping | null {
  const v = record.values as Record<string, Array<{ locale?: string | null; channel?: string | null; data: unknown }>>;

  const attributeCode  = extractValue(v, 'pim_attribute_code');
  const schemaProperty = extractValue(v, 'schema_property');

  if (!attributeCode || !schemaProperty) {
    debug.warn(`Skipping incomplete record "${record.code}": missing required fields`);
    return null;
  }

  return {
    attributeCode,
    attributeLabel:           extractValue(v, 'pim_attribute_label'),
    attributeType:            extractValue(v, 'pim_attribute_type'),
    schemaProperty,
    schemaOrgUri:             extractValue(v, 'schema_org_uri'),
    impactLevel:              extractValue(v, 'impact_level'),
    mappedToAdditionalProperty: extractValue(v, 'mapped_to_additional_property') === 'true',
    matchScore:               parseInt(extractValue(v, 'match_score'), 10) || 0,
    userOverridden:           extractValue(v, 'user_overridden') === 'true',
    confirmedBy:              extractValue(v, 'confirmed_by'),
    confirmedAt:              extractValue(v, 'confirmed_at'),
    expectedType: '',  // not persisted — resolved from schema reference data on load
  };
}

/** Extracts the search_after cursor value from a pagination next-link href. */
function extractSearchAfter(href: string): string | null {
  try {
    const url = new URL(href);
    return url.searchParams.get('search_after');
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Ensures the mapping reference entity and all required attributes exist.
 * Uses SDK upsert methods (idempotent — safe to call on every init).
 */
export async function ensureReferenceEntityExists(entityCode: string): Promise<SetupResult> {
  debug.log(`Checking reference entity "${entityCode}"...`);

  const api = globalThis.PIM.api as any;
  let entityStatus: 'existing' | 'created' = 'existing';

  // Check if the entity already exists
  try {
    await api.reference_entity_v1.get({ code: entityCode });
    debug.log(`Reference entity "${entityCode}" already exists`);
  } catch {
    // Entity not found (or other error) — attempt creation
    debug.log(`Reference entity "${entityCode}" not found — creating...`);
    try {
      await api.reference_entity_v1.upsert({
        code: entityCode,
        data: {
          code: entityCode,
          labels: { en_GB: 'Schema.org Attribute Mapping' },
        },
      });
      entityStatus = 'created';
      debug.log(`Reference entity "${entityCode}" created successfully`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      debug.error('Failed to create reference entity:', message);
      return {
        status: 'error',
        error: `Failed to create reference entity "${entityCode}": ${message}. ` +
               `Ensure your user has the "pim_api_reference_entity_edit" permission.`,
      };
    }
  }

  // Always ensure all required attributes exist (idempotent upserts)
  for (const attrDef of REQUIRED_RE_ATTRIBUTES) {
    try {
      await api.reference_entity_attribute_v1.upsert({
        referenceEntityCode: entityCode,
        attributeCode: attrDef.code,
        data: attrDef,
      });
      debug.log(`Ensured RE attribute "${attrDef.code}"`);
    } catch (err) {
      debug.warn(`Failed to upsert RE attribute "${attrDef.code}":`, err);
      // Non-fatal — continue creating other attributes
    }
  }

  return { status: entityStatus };
}

/**
 * Fetches all confirmed mapping records from the reference entity.
 * Uses cursor-based pagination (searchAfter) supported by the SDK.
 */
export async function loadConfirmedMappings(entityCode: string): Promise<ConfirmedMapping[]> {
  debug.time('load-confirmed-mappings');
  debug.log(`Loading confirmed mappings from "${entityCode}"...`);

  const api = globalThis.PIM.api as any;
  const allMappings: ConfirmedMapping[] = [];
  let searchAfter: string | undefined = undefined;

  while (true) {
    try {
      const response = await api.reference_entity_record_v1.list({
        referenceEntityCode: entityCode,
        ...(searchAfter ? { searchAfter } : {}),
      });

      const items: any[] = response.items ?? [];
      debug.log(`Loaded ${items.length} records (searchAfter: ${searchAfter ?? 'start'})`);

      for (const record of items) {
        const mapping = recordToMapping(record);
        if (mapping) allMappings.push(mapping);
      }

      // Advance cursor if there's a next page
      const nextHref: string | undefined = response.links?.next?.href;
      if (!nextHref) break;

      const cursor = extractSearchAfter(nextHref);
      if (!cursor) break;
      searchAfter = cursor;
    } catch (err) {
      debug.error('Error during record pagination:', err);
      break;
    }
  }

  debug.log(`Loaded ${allMappings.length} confirmed mappings total`);
  debug.timeEnd('load-confirmed-mappings');

  return allMappings;
}

/**
 * Upserts a single confirmed mapping record to the reference entity.
 * Throws on failure so the caller can show inline UI feedback.
 */
export async function saveMapping(entityCode: string, mapping: ConfirmedMapping): Promise<void> {
  debug.log(`Saving mapping for "${mapping.attributeCode}" to "${entityCode}"...`);

  const api = globalThis.PIM.api as any;

  const result = await api.reference_entity_record_v1.upsert({
    referenceEntityCode: entityCode,
    data: [
      {
        code: mapping.attributeCode,
        values: mappingToRecordValues(mapping),
      },
    ],
  });

  // Check for errors in the upsert result
  const items: any[] = result?.items ?? [];
  const failed = items.filter((item: any) => item.status === 'error');
  if (failed.length > 0) {
    const msg = failed.map((f: any) => `${f.code}: ${f.message ?? JSON.stringify(f.errors)}`).join('; ');
    throw new Error(`Save mapping failed: ${msg}`);
  }

  debug.log(`Mapping for "${mapping.attributeCode}" saved successfully`);
}

/**
 * No-op: The SDK does not provide a delete method for reference entity records.
 * Dismissals are session-only as indicated by the session banner in the UI.
 */
export async function deleteMapping(_entityCode: string, _attributeCode: string): Promise<void> {
  debug.log(`deleteMapping: SDK has no delete for RE records — skipping (dismissals are session-only)`);
}
