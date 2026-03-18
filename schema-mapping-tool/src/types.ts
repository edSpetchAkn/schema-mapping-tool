/**
 * types.ts — All TypeScript interfaces for the Schema.org Mapping Tool.
 * No external dependencies. All data contracts live here.
 */

// ---------------------------------------------------------------------------
// PIM SDK Global Type Declaration
// ---------------------------------------------------------------------------

/**
 * The global PIM object injected by the Akeneo Extension SDK at runtime.
 *
 * The extension runs as an `sdk_script` type — the JS executes directly inside
 * the PIM page context. PIM provides structured methods (custom_variables, context,
 * api.*) but does NOT provide a generic `fetch` wrapper.
 *
 * REST API calls use native `fetch` with `credentials: 'include'` via src/api/http.ts,
 * which works because the extension runs same-origin as the PIM instance.
 */
declare global {
  // eslint-disable-next-line no-var
  var PIM: PIMGlobal;
  // Vite injects this boolean at build time from the VITE_DEBUG_MODE env var
  const __DEBUG_MODE__: boolean;
}

export interface PIMGlobal {
  /** Custom variables configured in the extension admin panel (flat key-value object). */
  custom_variables: Record<string, string>;
  /** Currently authenticated user context. */
  user: {
    username: string;
    /** The user's catalogue locale preference, e.g. "en_GB". */
    catalog_locale: string;
  };
  /** Structured PIM API methods provided by the SDK (typed as any for flexibility). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  api: any;
  /** Current page context (product UUID, family, etc.). Available on product pages. */
  context: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Custom Variables
// ---------------------------------------------------------------------------

/** Expected shape of PIM.custom_variables for this extension. */
export interface CustomVariables {
  /**
   * The reference entity code used to persist confirmed mappings.
   * Must be set in the extension's Custom Variables configuration before use.
   * Example value: "schema_org_mapping"
   */
  mappingEntityCode: string;
}

// ---------------------------------------------------------------------------
// Akeneo PIM REST API Types
// ---------------------------------------------------------------------------

/** Standard paginated list response from Akeneo REST API. */
export interface AkeneoListResponse<T> {
  _links: {
    self: { href: string };
    first: { href: string };
    next?: { href: string };
  };
  current_page: number;
  _embedded: {
    items: T[];
  };
}

/** A single Akeneo PIM attribute from GET /api/rest/v1/attributes. */
export interface PIMAttribute {
  code: string;
  type: string;
  labels: Record<string, string>;
  group: string;
  group_labels: Record<string, string>;
  sort_order: number;
  localizable: boolean;
  scopable: boolean;
  available_locales: string[];
  unique: boolean;
  useable_as_grid_filter: boolean;
  max_characters: number | null;
  validation_rule: string | null;
  validation_regexp: string | null;
  wysiwyg_enabled: boolean | null;
  number_min: string | null;
  number_max: string | null;
  decimals_allowed: boolean | null;
  negative_values_allowed: boolean | null;
  date_min: string | null;
  date_max: string | null;
  max_file_size: string | null;
  allowed_extensions: string[];
  metric_family: string | null;
  default_metric_unit: string | null;
  reference_data_name: string | null;
  default_value: boolean | null;
  is_read_only: boolean;
}

/** A single Akeneo PIM family from GET /api/rest/v1/families. */
export interface PIMFamily {
  code: string;
  attribute_as_label: string;
  attribute_as_image: string | null;
  attributes: string[];
  attribute_requirements: Record<string, string[]>;
  labels: Record<string, string>;
}

/** A single attribute option from GET /api/rest/v1/attributes/{code}/options. */
export interface PIMAttributeOption {
  code: string;
  attribute: string;
  sort_order: number;
  labels: Record<string, string>;
}

/**
 * Akeneo Reference Entity record value entry.
 * Each attribute value in a reference entity record has this structure.
 */
export interface ReferenceEntityValueEntry {
  locale: string | null;
  channel: string | null;
  data: string | number | boolean | null;
}

/** A reference entity record from the Akeneo REST API. */
export interface ReferenceEntityRecord {
  _links: Record<string, { href: string }>;
  code: string;
  values: Record<string, ReferenceEntityValueEntry[]>;
}

/** Paginated response for reference entity records. */
export interface ReferenceEntityRecordListResponse {
  _links: {
    self: { href: string };
    first: { href: string };
    next?: { href: string };
  };
  _embedded: {
    items: ReferenceEntityRecord[];
  };
}

// ---------------------------------------------------------------------------
// Schema.org Reference Data
// ---------------------------------------------------------------------------

export type ImpactLevel = 'core' | 'identity' | 'commercial' | 'physical' | 'agentic';

/** A single schema.org property entry from the bundled reference data file. */
export interface SchemaProperty {
  /** schema.org property name, e.g. "name" or "gtin13" */
  property: string;
  /** Dot-notation path in JSON-LD output, e.g. "name" or "offers.price" */
  path: string;
  /** Canonical schema.org URI, e.g. "https://schema.org/name" */
  schemaOrgUri: string;
  /** Expected value type, e.g. "Text", "URL", "Number", "QuantitativeValue" */
  expectedType: string;
  /** Brief human-readable description shown in the UI tooltip */
  description: string;
  /**
   * Alternative names and codes that should match this property.
   * Drives fuzzy match quality — more aliases = better matching.
   */
  aliases: string[];
  /** How impactful this mapping is for AI/LLM/structured data consumers */
  impactLevel: ImpactLevel;
  /** Optional special handling notes for the developer or mapper */
  notes?: string;
}

// ---------------------------------------------------------------------------
// Fuzzy Matching
// ---------------------------------------------------------------------------

/** A single schema.org property match candidate with confidence score. */
export interface SchemaMatch {
  /** e.g. "offers.price" */
  schemaProperty: string;
  /** e.g. "https://schema.org/price" */
  schemaOrgUri: string;
  /** 0–100 confidence score */
  score: number;
  /** Which input field the match was found on */
  matchedOn: 'code' | 'label' | 'alias';
  /** e.g. "Number", "Text", "QuantitativeValue" */
  expectedType: string;
  impactLevel: string;
  description: string;
}

/** Full match result for a single PIM attribute. */
export interface MatchSuggestion {
  attributeCode: string;
  attributeLabel: string;
  attributeType: string;
  /** Family codes this attribute belongs to */
  families: string[];
  /** Highest-scoring schema.org match, or null if nothing exceeds the threshold */
  topMatch: SchemaMatch | null;
  /** Next 2 best matches above the threshold (for the Alternatives dropdown) */
  alternativeMatches: SchemaMatch[];
  /** If topMatch is null, an explanation of the best candidate and its score */
  noMatchReason?: string;
}

// ---------------------------------------------------------------------------
// Mapping State
// ---------------------------------------------------------------------------

/** A confirmed mapping between a PIM attribute and a schema.org property. */
export interface ConfirmedMapping {
  attributeCode: string;
  attributeLabel: string;
  attributeType: string;
  schemaProperty: string;
  schemaOrgUri: string;
  expectedType: string;
  impactLevel: string;
  mappedToAdditionalProperty: boolean;
  matchScore: number;
  userOverridden: boolean;
  confirmedBy: string;
  confirmedAt: string;
}

// ---------------------------------------------------------------------------
// Persistence / Setup
// ---------------------------------------------------------------------------

export type SetupStatus = 'existing' | 'created' | 'error';

export interface SetupResult {
  status: SetupStatus;
  error?: string;
}

// ---------------------------------------------------------------------------
// UI Component State
// ---------------------------------------------------------------------------

/** Loading state for a multi-step initialisation sequence. */
export interface LoadingStep {
  id: string;
  label: string;
  status: 'pending' | 'loading' | 'done' | 'error';
  error?: string;
}

/** Full application state passed between renderers. */
export interface AppState {
  mappingEntityCode: string;
  attributes: PIMAttribute[];
  families: PIMFamily[];
  /** Map from attributeCode → family codes that contain it */
  attributeFamilyMap: Map<string, string[]>;
  suggestions: MatchSuggestion[];
  selectedFamilies: Set<string>;
  /** Current page index (0-based) for the mapping table pagination */
  currentPage: number;
  loadingSteps: LoadingStep[];
  isInitialised: boolean;
  fatalError: string | null;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/** Summary object produced by the config exporter. */
export interface ExportSummary {
  totalConfirmed: number;
  totalAdditionalProperty: number;
  totalDismissedThisSession: number;
  totalUnmatched: number;
  mappings: Record<string, string>;
  markdownTable: string;
  jsonBlob: string;
  jsonLd: string;
}
