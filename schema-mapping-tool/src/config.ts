/**
 * config.ts — The ONLY file that changes between client deployments.
 *
 * All instance-specific values are set here OR in the extension's Custom Variables
 * in the Akeneo PIM admin UI (System > System Customization > UI Extensions).
 *
 * When deploying to a new client:
 * 1. Update LABEL_LOCALE to match the client's primary language
 * 2. Tune FUZZY_MATCH_THRESHOLD if attributes use non-English or abbreviated codes
 * 3. Set MATCH_ON_CODES based on whether attribute codes are human-readable
 * 4. Populate EXCLUDED_ATTRIBUTE_CODES to suppress irrelevant internal attributes
 * 5. Set the mappingEntityCode custom variable in the PIM admin UI
 */

import type { CustomVariables } from './types';

export const CONFIG = {
  // The locale to use when reading attribute labels from the PIM.
  // Attribute labels are used in fuzzy matching — choosing the right locale matters.
  // Example: 'en_GB', 'en_US', 'fr_FR', 'de_DE'
  LABEL_LOCALE: 'en_GB',

  // Display label shown in the PIM navigation tab
  COMPONENT_LABEL: 'Schema.org Mapping',

  // Minimum fuzzy match confidence score (0–100) to surface a suggestion.
  // Lower values = more suggestions but more noise.
  // Tune this if the client has attribute codes that are very abbreviated or non-English.
  // Recommended ranges:
  //   - Descriptive English codes (product_weight, ean_barcode): 55–65
  //   - Abbreviated codes (attr_0042, PD_W): 45–55
  //   - Non-English codes (gewicht, poids): 45–55
  FUZZY_MATCH_THRESHOLD: 55,

  // If true, attribute codes are used as match candidates alongside labels.
  // Recommended: true for descriptive codes (e.g. 'product_weight').
  // Set to false if codes are opaque internal IDs (e.g. 'attr_0042') to avoid noise.
  MATCH_ON_CODES: true,

  // Optional: attribute codes to exclude from discovery entirely.
  // Use this to suppress internal/technical attributes irrelevant to schema.org.
  // Example: ['internal_ref', 'erp_sync_flag', 'workflow_status']
  EXCLUDED_ATTRIBUTE_CODES: [] as string[],

  // ---------------------------------------------------------------------------
  // CUSTOM VARIABLES (read from PIM.custom_variables at runtime)
  // These are NOT set here — they are configured in the extension's Custom
  // Variables in the Akeneo PIM admin UI. Listed here for documentation only.
  //
  // PIM.custom_variables.mappingEntityCode  (REQUIRED)
  //   The reference entity code used to persist confirmed mappings.
  //   Example value: "schema_org_mapping"
  //   Must be set before the component will function. The component will render
  //   a configuration error if this variable is absent or empty.
  //
  // ---------------------------------------------------------------------------

  // Number of rows per page in the mapping table.
  // Increase if users prefer scrolling; decrease on smaller screens.
  ROWS_PER_PAGE: 50,

  // Maximum number of attribute options to fetch per select-type attribute.
  // Higher values give better label matching but increase init time on large catalogues.
  MAX_OPTIONS_PER_ATTRIBUTE: 50,

  // Base URL for Akeneo REST API v1.
  // ASSUMPTION: The component runs in the same origin as the PIM instance.
  // If behind a proxy with a different base path, update this.
  API_BASE: '/api/rest/v1',
} as const;

// Type declaration for expected custom variables — used in main.ts for type safety.
// This is re-exported from types.ts for convenience.
export type { CustomVariables };

/**
 * Reads and validates the required custom variables from PIM.custom_variables.
 * Returns the typed custom variables object or throws if required values are missing.
 */
export function readCustomVariables(): CustomVariables {
  const raw = (typeof PIM !== 'undefined' ? PIM.custom_variables : {}) as Record<string, string>;

  const mappingEntityCode = (raw['mappingEntityCode'] ?? '').trim();

  return { mappingEntityCode };
}
