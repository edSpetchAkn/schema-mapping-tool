# Schema.org Mapping Tool

An Akeneo Custom Component that discovers your PIM attribute catalogue, fuzzy-matches each attribute against the schema.org `Product` vocabulary, and lets you confirm, override, or dismiss each suggestion — persisting confirmed mappings in a Reference Entity for use in downstream JSON-LD generation.

---

## Table of Contents

1. [Overview](#1-overview)
2. [How It Works](#2-how-it-works)
3. [Prerequisites](#3-prerequisites)
4. [Quick Start](#4-quick-start)
5. [Configuration Reference](#5-configuration-reference)
6. [The Fuzzy Matching Algorithm](#6-the-fuzzy-matching-algorithm)
7. [Persistence Architecture](#7-persistence-architecture)
8. [Making Mappings Permanent](#8-making-mappings-permanent)
9. [Attribute Type Handling](#9-attribute-type-handling)
10. [schema.org Property Reference](#10-schemaorg-property-reference)
11. [Deploying to a New Client](#11-deploying-to-a-new-client)
12. [Debugging](#12-debugging)
13. [Known Limitations](#13-known-limitations)
14. [Roadmap](#14-roadmap)

---

## 1. Overview

Product data in Akeneo PIM is structured around a bespoke attribute catalogue — codes and labels that make sense internally but mean nothing to the outside world. AI agents, LLM-powered shopping assistants, and search engine crawlers all rely on structured, machine-readable product data annotated with a shared vocabulary. The dominant vocabulary for this is [schema.org](https://schema.org/Product).

The Schema.org Mapping Tool bridges this gap. It reads your entire attribute catalogue, uses a multi-strategy fuzzy matching engine to suggest the most likely schema.org `Product` property for each attribute, and presents those suggestions in a review table inside the PIM. You confirm, override, or dismiss each one. Confirmed mappings are stored persistently in a Reference Entity and can be exported as JSON or Markdown at any time.

**The problem it solves:** Manually mapping hundreds of PIM attributes to schema.org properties is error-prone, time-consuming, and undocumented. This tool automates the discovery phase and provides a repeatable, auditable process for every client deployment.

**Its role in agentic commerce:** As AI agents become primary shopping interfaces, structured product data becomes the mechanism by which products are discovered, compared, and recommended. A complete, accurate schema.org mapping is the foundation for:

- Injecting JSON-LD structured data into product page `<head>` elements
- Feeding AI agent APIs with type-annotated product payloads
- Passing Google Rich Results validation for products, prices, and reviews
- Making product attributes semantically interpretable by any consumer that understands schema.org

This tool is **Phase 1** of a three-phase approach: catalogue-level mapping. Phase 2 will apply confirmed mappings to live product values to generate real JSON-LD output. Phase 3 will validate that output against Google Rich Results requirements.

---

## 2. How It Works

The tool follows a four-step flow on every load:

### Step 1 — Fetch PIM Attribute Catalogue

On initialisation, the tool fetches all attributes from `/api/rest/v1/attributes` (paginated) and all families from `/api/rest/v1/families`. It builds a reverse index mapping each attribute code to the families that contain it. For `simpleselect` and `multiselect` attributes, it also fetches up to `MAX_OPTIONS_PER_ATTRIBUTE` option labels to improve matching quality. Any attribute code in `EXCLUDED_ATTRIBUTE_CODES` is suppressed before matching begins.

### Step 2 — Fuzzy Match Against schema.org Vocabulary

Each attribute is scored against all 50 bundled schema.org `Product` properties using four independent scoring strategies (exact match, token overlap, substring containment, Levenshtein distance). The highest score across all four strategies is the attribute's confidence score for that property. The engine runs across both the attribute label (in `LABEL_LOCALE`) and optionally the attribute code (controlled by `MATCH_ON_CODES`). Any attribute/property pair scoring at or above `FUZZY_MATCH_THRESHOLD` surfaces as a suggestion. Attributes that already have a confirmed mapping in the Reference Entity are skipped — the stored mapping is authoritative.

### Step 3 — User Confirms Mapping

The mapping table displays every attribute with a suggestion. Each row shows the attribute code, its label and type, the top suggested schema.org property with its confidence score, and an alternatives dropdown showing the next two best matches. The user can:

- **Confirm** the top suggestion as-is
- **Override** to a different property from the alternatives dropdown, then confirm
- **Dismiss** the row for the current session (dismissed rows do not write to the Reference Entity)
- **Map to `additionalProperty`** for attributes that have no good direct mapping

### Step 4 — Persisted to Reference Entity and Export Config Snippet

On confirmation, the mapping is immediately written to the Reference Entity via a bulk PATCH to `/api/rest/v1/reference-entities/{code}/records`. Each record uses the PIM attribute code as its record code, making upserts idempotent. At any point, the **Export Summary** button generates a JSON object (`{ pim_attribute_code: schema_property_path }`) and a Markdown table — both suitable for audit trails and developer handoff documentation.

---

## 3. Prerequisites

- **Node.js >= 18.0.0** (for local builds)
- An **Akeneo SaaS or Serenity** instance running the UI Extensions / Custom Components feature
- A PIM user or connection with the following API permissions granted:

| Permission | Purpose |
|---|---|
| `pim_api_attribute_list` | Fetch the full attribute catalogue |
| `pim_api_family_list` | Fetch family definitions to build attribute-to-family index |
| `pim_api_attribute_options_list` | Fetch select option labels for improved matching |
| `pim_api_reference_entity_edit` | Create the mapping Reference Entity and its attributes on first load |
| `pim_api_reference_entity_list` | Read existing mapping records on subsequent loads |

> **Note:** `pim_api_reference_entity_edit` is required only for the first load (entity auto-creation) and for saving confirmed mappings. If this permission is absent, the component will display a clear configuration error message explaining the missing permission rather than failing silently.

---

## 4. Quick Start

```bash
# 1. Clone the repository
git clone <repo-url> schema-mapping-tool
cd schema-mapping-tool

# 2. Install dependencies (dev dependencies only — no runtime dependencies)
npm install

# 3. Copy the environment example file
cp .env.example .env
```

```bash
# 4. Configure src/config.ts for your client
#    Minimum required changes:
#    - Set LABEL_LOCALE to the client's primary language (e.g. 'en_GB', 'fr_FR')
#    - Tune FUZZY_MATCH_THRESHOLD if attribute codes are abbreviated or non-English
#    - Populate EXCLUDED_ATTRIBUTE_CODES with any internal/technical attributes
#    See Section 5 for the full configuration reference.
```

```bash
# 5. Set the mappingEntityCode Custom Variable in the PIM admin
#    Navigate to: System > System Customization > UI Extensions > [your extension] > Custom Variables
#    Add a variable named: mappingEntityCode
#    Set the value to the Reference Entity code you want to use, e.g.: schema_org_mapping
#    See Section 7 for details on this variable.
```

```bash
# 6. Build the component
npm run build
#    Output: dist/schema-mapping-tool.js
#    This is a self-contained IIFE bundle with no external runtime dependencies.
```

```bash
# 7. Deploy to PIM as a Custom Component
#    In the Akeneo admin: System > System Customization > UI Extensions
#    Upload or reference dist/schema-mapping-tool.js as a Custom Component.
#    The component will appear in the PIM navigation under the label configured
#    in COMPONENT_LABEL (default: "Schema.org Mapping").
```

On first load, the component will automatically create the mapping Reference Entity and all required attributes using the `mappingEntityCode` value. Subsequent loads will detect the existing entity and load any previously confirmed mappings before running fuzzy matching on the remainder.

---

## 5. Configuration Reference

All client-specific configuration lives in `src/config.ts`. This is the **only file that changes between client deployments**.

### CONFIG Keys

| Key | Default | Description |
|---|---|---|
| `LABEL_LOCALE` | `'en_GB'` | The locale used to read attribute labels from the PIM. Labels in this locale are used as fuzzy match candidates. Choose the client's primary language. Example values: `'en_GB'`, `'en_US'`, `'fr_FR'`, `'de_DE'`. |
| `COMPONENT_LABEL` | `'Schema.org Mapping'` | Display label shown in the PIM navigation tab for this component. |
| `FUZZY_MATCH_THRESHOLD` | `55` | Minimum confidence score (0–100) for a schema.org suggestion to surface in the UI. Scores below this threshold are suppressed. See Section 6 for tuning guidance. |
| `MATCH_ON_CODES` | `true` | When `true`, the attribute code is used as a match candidate alongside the label. Set to `false` if attribute codes are opaque internal IDs (e.g. `attr_0042`) to avoid noise in match results. |
| `EXCLUDED_ATTRIBUTE_CODES` | `[]` | Array of attribute codes to exclude from discovery entirely. Use this to suppress internal, technical, or workflow attributes that are irrelevant to schema.org. Example: `['erp_sync_flag', 'workflow_status', 'internal_ref']`. |
| `ROWS_PER_PAGE` | `50` | Number of rows displayed per page in the mapping table. Increase for users who prefer scrolling; decrease on smaller screens. |
| `MAX_OPTIONS_PER_ATTRIBUTE` | `50` | Maximum number of attribute options fetched per `simpleselect` or `multiselect` attribute. Higher values improve label matching on attributes with many options but increase initialisation time on large catalogues. |

### The `mappingEntityCode` Custom Variable

`mappingEntityCode` is **not** set in `config.ts`. It is configured at runtime via the PIM admin UI so that the same built bundle can be reused across environments without a rebuild.

**How to set it:**

1. Navigate to **System > System Customization > UI Extensions** in the Akeneo PIM admin
2. Select the Schema.org Mapping Tool extension
3. Open the **Custom Variables** section
4. Add a variable with the key `mappingEntityCode`
5. Set the value to the Reference Entity code you want to use as the persistence store (e.g. `schema_org_mapping`)

The component reads this value at startup via `PIM.custom_variables.mappingEntityCode`. If the variable is absent or empty, the component will render a configuration error instead of loading, clearly indicating which variable needs to be set.

The Reference Entity does not need to exist before the first load — the component will create it automatically (see Section 7).

---

## 6. The Fuzzy Matching Algorithm

The matching engine is implemented in pure TypeScript with no external dependencies. It compares each PIM attribute against every bundled schema.org property using four independent scoring strategies. The **final score** for a given attribute/property pair is the **maximum** score across all four strategies.

### Strategy 1: Exact Match (score: 100)

Both strings are normalised (lowercased, underscores/hyphens/dots replaced with spaces, multiple spaces collapsed) and compared. If the normalised strings are identical, the score is 100. This handles cases like an attribute labelled `"color"` matching `schema.org/color` perfectly.

### Strategy 2: Token Overlap (score: 0–80)

Both strings are tokenised into lowercase words (single-character tokens are discarded as noise). The score is proportional to how many tokens are shared, weighted by the union of both token sets:

```
score = (intersecting tokens / union of tokens) × 80
```

For example, `"product weight"` and `"net weight"` share the token `"weight"`, giving a partial score. This strategy handles compound attribute names well, such as matching `product_net_weight` to `schema.org/weight` via the shared `weight` token.

### Strategy 3: Substring Containment (score: 60)

After normalisation, if either string contains the other as a substring, the score is 60. This catches cases where one name is a sub-string of the other, such as `"gtin"` being contained within `"product_gtin13"`.

### Strategy 4: Levenshtein Distance (score: 0–50)

Levenshtein edit distance measures how many single-character insertions, deletions, or substitutions are needed to transform one string into the other. This strategy only applies when the two normalised strings have a similar length (length ratio > 0.5) to avoid spurious matches between very short and very long strings. The score is:

```
score = max(0, 50 - distance × 10)
```

A distance of 0 scores 50. A distance of 5 scores 0. This handles typographical variants and minor spelling differences.

### How the Threshold Works

Only attribute/property pairs scoring at or above `FUZZY_MATCH_THRESHOLD` are shown as suggestions. Pairs below the threshold are still evaluated — the engine logs the best candidate and its score in the `noMatchReason` field (visible in debug mode) — but they are not surfaced in the UI.

When no property exceeds the threshold, the attribute row is shown as "No match found" and the user can manually assign it to `additionalProperty` as a catch-all.

### Tuning `FUZZY_MATCH_THRESHOLD`

| Attribute Code Style | Recommended Threshold |
|---|---|
| Descriptive English codes (`product_weight`, `ean_barcode`, `main_image`) | `55–65` |
| Abbreviated internal codes (`attr_0042`, `PD_W`, `REF_NR`) | `45–55` |
| Non-English labels (`gewicht`, `poids`, `couleur`) | `45–55` |

Lowering the threshold surfaces more suggestions but increases noise (false positives). Raising it reduces noise but may miss valid matches for non-standard naming conventions. When in doubt, start at `55` and adjust after reviewing the initial output. Set `MATCH_ON_CODES: false` when attribute codes are opaque internal IDs to prevent the code from contributing spurious scores.

---

## 7. Persistence Architecture

### Storage Mechanism

Confirmed mappings are stored as records in an Akeneo Reference Entity. The Reference Entity acts as a structured, queryable persistence layer within the PIM itself — no external database or file storage is required.

Each confirmed mapping corresponds to one Reference Entity record. The record code equals the PIM attribute code, making upserts fully idempotent: confirming the same attribute twice simply overwrites the previous record.

### Reference Entity Attribute Structure

The mapping Reference Entity is created with the following attributes:

| Attribute Code | Type | Description |
|---|---|---|
| `pim_attribute_code` | Text | The PIM attribute code. Also used as the record code. Required for completeness. |
| `pim_attribute_label` | Text | The attribute label in the configured locale at the time of confirmation. |
| `pim_attribute_type` | Text | The Akeneo attribute type (e.g. `pim_catalog_text`, `pim_catalog_metric`). |
| `schema_property` | Text | The confirmed schema.org property path (e.g. `weight`, `offers.price`). Required for completeness. |
| `schema_org_uri` | Text | The canonical schema.org URI (e.g. `https://schema.org/weight`). |
| `impact_level` | Text | The property's impact level: `core`, `identity`, `commercial`, `physical`, or `agentic`. |
| `mapped_to_additional_property` | Text | `"true"` if the user mapped this attribute to `additionalProperty` rather than a direct property. Stored as a text string because Reference Entity attributes have no native boolean type. |
| `match_score` | Number | The fuzzy match confidence score (0–100) at the time of confirmation. |
| `user_overridden` | Text | `"true"` if the user manually selected a different property than the top suggestion. Stored as text string. |
| `confirmed_by` | Text | Username of the PIM user who confirmed the mapping (from `PIM.user.username`). |
| `confirmed_at` | Text | ISO 8601 timestamp of when the mapping was confirmed. |

> **Note on boolean storage:** Akeneo Reference Entity attributes do not have a native boolean type. The fields `mapped_to_additional_property` and `user_overridden` are stored as the text strings `"true"` or `"false"` and parsed back into booleans at read time.

### Setting `mappingEntityCode`

Navigate to **System > System Customization > UI Extensions**, select this extension, and add the Custom Variable `mappingEntityCode` with the Reference Entity code you want to use (e.g. `schema_org_mapping`). The entity code must be a valid Akeneo code (lowercase letters, digits, underscores, maximum 100 characters).

### First Load: Auto-Creation

On the first load, the component calls `GET /api/rest/v1/reference-entities/{code}`. If it receives a `404`, it automatically:

1. Creates the Reference Entity via `PATCH /api/rest/v1/reference-entities/{code}`
2. Creates all 11 required attributes via individual `PATCH` calls to `/api/rest/v1/reference-entities/{code}/attributes/{attrCode}`

This auto-creation requires the `pim_api_reference_entity_edit` permission. If the permission is absent, the component surfaces a clear setup error message.

On subsequent loads, the `200` response from the check confirms the entity exists, and the component proceeds directly to loading records.

### If the Entity is Manually Deleted

If the Reference Entity is deleted via the PIM UI or API after mappings have been confirmed, all mapping records are lost from the PIM's perspective. The component will detect the `404` on next load and re-create the empty entity. Previously confirmed mappings will not be restored automatically. To restore them, re-confirm each attribute in the tool.

This is a known limitation of using the Reference Entity API as a persistence layer. For long-lived production deployments, it is advisable to treat the mapping Reference Entity as infrastructure (do not delete it) and include it in any PIM backup or migration process.

### Why Dismissals are Session-Only

When a user dismisses a row (hides it without confirming a mapping), the dismissal is stored only in JavaScript memory for the current browser session. It is not written to the Reference Entity.

This is an intentional design choice. Dismissed attributes are ones the user does not want to map — writing a record to the Reference Entity for every dismissed attribute would pollute the mapping store with negative signals and clutter the exported mapping data. If an attribute is dismissed in error, a page reload restores it.

---

## 8. Making Mappings Permanent

Mappings are saved automatically the moment you click **Confirm** on a row. There is no manual save step.

To inspect confirmed mappings directly in the PIM, navigate to:

**Reference Entities > [mappingEntityCode]**

Each record represents one confirmed attribute mapping. You can browse, filter, or edit records using the standard Reference Entity UI.

To generate a portable audit artifact, use the **Export Summary** button in the tool. This produces:

- A **JSON object** keyed by `pim_attribute_code` mapping to `schema_property` path, suitable for use in a Phase 2 JSON-LD generation pipeline
- A **Markdown table** with all confirmed mapping details including type, URI, impact level, match score, and the confirming user — suitable for documentation, onboarding, and code review

Both outputs are displayed inline and can be copied to the clipboard.

---

## 9. Attribute Type Handling

The table below describes how each Akeneo attribute type is expected to serialize to JSON-LD when confirmed mappings are applied in a Phase 2 implementation.

| Akeneo Attribute Type | JSON-LD Type | Notes |
|---|---|---|
| `pim_catalog_text` | `Text` | Direct string value. |
| `pim_catalog_textarea` | `Text` | May contain HTML. Strip tags before output in a production JSON-LD serializer. |
| `pim_catalog_number` | `Number` | Numeric value. |
| `pim_catalog_metric` | `QuantitativeValue` | Serialized as an object with `value` (Number) and `unitCode` (Text, using UN/CEFACT unit codes). Example: `{ "@type": "QuantitativeValue", "value": 1.5, "unitCode": "KGM" }`. |
| `pim_catalog_boolean` | `Boolean` | `true` or `false`. |
| `pim_catalog_date` | `Date` | ISO 8601 date string (e.g. `"2024-01-15"`). |
| `pim_catalog_simpleselect` | `Text` | The option label in the configured `LABEL_LOCALE`, not the option code. Fetched from attribute options API. |
| `pim_catalog_multiselect` | `Text` array | Array of option labels in the configured locale. |
| `pim_catalog_price_collection` | `PriceSpecification` array | One `PriceSpecification` object per currency. Each has `price` (Number) and `priceCurrency` (Text). |
| `pim_catalog_image` | `URL` | The public URL of the image asset. Requires resolution via the media file API. |
| `pim_catalog_file` | `URL` | The public URL of the file asset. Requires resolution via the media file API. |
| `pim_catalog_asset_collection` | `URL` array | Array of public URLs resolved via the Asset Manager API. |
| `pim_catalog_identifier` | `Text` | The product's unique identifier. Typically maps to `@id` or `sku` in the JSON-LD context. |
| `pim_catalog_reference_data_simpleselect` | `Text` | The label of the referenced reference data record in the configured locale. |
| `pim_catalog_reference_data_multiselect` | `Text` array | Array of reference data record labels. |
| `pim_reference_entity_simple_link` | `Text` or nested object | The label of the linked Reference Entity record, or a nested JSON-LD object if the entity maps to a schema.org type (e.g. `Brand`). |
| `pim_reference_entity_multiple_links` | array | Array of linked Reference Entity record labels or nested objects. |
| `pim_catalog_table` | `null` — flagged as unsupported | Table attributes have no direct schema.org equivalent. The tool flags these and recommends `additionalProperty` with a `PropertyValue` array for each table row. Phase 2 will require custom handling. |
| `pim_catalog_product_link` | `null` — flagged as unsupported | Product link attributes represent inter-product relationships. Use `isRelatedTo`, `isSimilarTo`, or `isVariantOf` schema.org properties as appropriate, but these require custom serialization logic beyond a simple value lookup. |

---

## 10. schema.org Property Reference

The tool bundles 50 schema.org `Product` properties organized into five impact levels. The impact level describes how important the property is for AI agent discoverability and structured data richness.

### Core Properties

| Property | Path | Impact Level | Expected Type | Notes |
|---|---|---|---|---|
| name | `name` | core | Text | The product name. |
| description | `description` | core | Text | Full product description. |
| image | `image` | core | URL | Primary product image. |
| url | `url` | core | URL | Canonical product page URL. |
| identifier | `identifier` | core | Text | Generic unique identifier. |
| sameAs | `sameAs` | core | URL | Reference URL unambiguously identifying the item. |
| additionalType | `additionalType` | core | URL | Additional type from an external vocabulary. |
| category | `category` | core | Text | Product category. |
| keywords | `keywords` | core | Text | Keywords or tags. |
| countryOfOrigin | `countryOfOrigin` | core | Country | Country where the product was made. |
| audience | `audience` | core | Audience | Intended audience (age group, gender, etc.). |
| inProductGroupWithID | `inProductGroupWithID` | core | Text | Product group / variant group identifier. |
| additionalProperty | `additionalProperty` | core | PropertyValue | Catch-all for attributes without a direct mapping. Use `PropertyValue` with `name` and `value` fields. |

### Identity Properties

| Property | Path | Impact Level | Expected Type | Notes |
|---|---|---|---|---|
| sku | `sku` | identity | Text | Stock Keeping Unit. |
| mpn | `mpn` | identity | Text | Manufacturer Part Number. |
| gtin | `gtin` | identity | Text | Generic GTIN (use the most specific sub-property when known). |
| gtin8 | `gtin8` | identity | Text | 8-digit GTIN. |
| gtin12 | `gtin12` | identity | Text | 12-digit UPC. |
| gtin13 | `gtin13` | identity | Text | 13-digit EAN / ISBN-13. |
| gtin14 | `gtin14` | identity | Text | 14-digit GTIN. |
| productID | `productID` | identity | Text | Internal product identifier (e.g. ISBN). |
| brand | `brand` | identity | Brand | Brand associated with the product. |
| manufacturer | `manufacturer` | identity | Organization | Manufacturer of the product. |
| logo | `logo` | identity | URL | Brand or product logo. |

### Commercial Properties

| Property | Path | Impact Level | Expected Type | Notes |
|---|---|---|---|---|
| offers.price | `offers.price` | commercial | Number | Offer price. |
| offers.priceCurrency | `offers.priceCurrency` | commercial | Text | ISO 4217 currency code. |
| offers.availability | `offers.availability` | commercial | ItemAvailability | e.g. `https://schema.org/InStock`. |
| offers.url | `offers.url` | commercial | URL | Direct URL to the offer page. |
| offers.seller | `offers.seller` | commercial | Organization | Entity selling the product. |
| offers.priceValidUntil | `offers.priceValidUntil` | commercial | Date | Date after which the price expires. |
| offers.itemCondition | `offers.itemCondition` | commercial | OfferItemCondition | e.g. `NewCondition`, `RefurbishedCondition`. |
| offers.shippingDetails | `offers.shippingDetails` | commercial | OfferShippingDetails | Shipping cost and delivery time information. |

### Physical Properties

| Property | Path | Impact Level | Expected Type | Notes |
|---|---|---|---|---|
| weight | `weight` | physical | QuantitativeValue | Product weight. |
| height | `height` | physical | QuantitativeValue | Product height. |
| width | `width` | physical | QuantitativeValue | Product width. |
| depth | `depth` | physical | QuantitativeValue | Product depth or length. |
| color | `color` | physical | Text | Product colour. |
| material | `material` | physical | Text | Material composition (fabric, substrate, etc.). |
| pattern | `pattern` | physical | Text | Surface pattern (e.g. striped, polka dot). |
| size | `size` | physical | Text | Standardised size label (clothing, shoe, etc.). |
| funding | `funding` | physical | Grant | Funding or sponsorship source. |

### Agentic Properties

These properties are particularly valuable for AI agent use cases — ratings, relationships, and media help agents compare, recommend, and contextualise products.

| Property | Path | Impact Level | Expected Type | Notes |
|---|---|---|---|---|
| aggregateRating.ratingValue | `aggregateRating.ratingValue` | agentic | Number | Average review rating. |
| aggregateRating.reviewCount | `aggregateRating.reviewCount` | agentic | Integer | Total number of reviews. |
| review | `review` | agentic | Review | Individual product review. |
| video | `video` | agentic | VideoObject | Product demo or explainer video. |
| subjectOf | `subjectOf` | agentic | CreativeWork | Related document, datasheet, or brochure. |
| isRelatedTo | `isRelatedTo` | agentic | Product | Cross-sell related products. |
| isSimilarTo | `isSimilarTo` | agentic | Product | Functionally similar alternative products. |
| isVariantOf | `isVariantOf` | agentic | ProductModel | Parent product this is a variant of. |
| hasVariant | `hasVariant` | agentic | Product | Child variants belonging to this product group. |

---

## 11. Deploying to a New Client

The tool is designed for zero-friction client deployments. Only `src/config.ts` changes between clients. The built bundle is identical across all clients.

### Deployment Checklist

1. **Update `src/config.ts`:**
   - Set `LABEL_LOCALE` to the client's primary language (e.g. `'fr_FR'`, `'de_DE'`)
   - Review `FUZZY_MATCH_THRESHOLD` — lower it (e.g. to `50`) if the client uses abbreviated or non-English attribute codes
   - Set `MATCH_ON_CODES: false` if attribute codes are opaque internal identifiers
   - Populate `EXCLUDED_ATTRIBUTE_CODES` with any codes the client wants suppressed (internal flags, ERP sync fields, workflow metadata)
   - Update `COMPONENT_LABEL` if the client requires a localised navigation label

2. **Set the `mappingEntityCode` Custom Variable in PIM admin:**
   - Navigate to **System > System Customization > UI Extensions**
   - Add the `mappingEntityCode` variable with the desired Reference Entity code
   - Choose a code that is descriptive and unique (e.g. `schema_org_mapping` or `schemaorg_attrs`)

3. **Build the bundle:**
   ```bash
   npm run build
   # Output: dist/schema-mapping-tool.js
   ```

4. **Deploy to the PIM** by uploading `dist/schema-mapping-tool.js` as a Custom Component in the Akeneo admin.

5. **Verify the first load:**
   - Open the tool in the PIM
   - Confirm the loading steps complete successfully (entity creation, attribute fetching, fuzzy matching)
   - If any step errors, check the browser console for messages prefixed `[SCHEMA-DEBUG]` (or enable debug mode — see Section 12)

On first load, the Reference Entity is auto-created. Subsequent loads will find the entity and load any existing mappings. No manual setup of the Reference Entity is required.

---

## 12. Debugging

All debug logging is gated behind a build-time flag and produces zero overhead in production builds. To enable debug output:

### Enabling Debug Mode

1. Set the environment variable in `.env` before building:

   ```env
   VITE_DEBUG_MODE=true
   ```

2. Rebuild the bundle:

   ```bash
   npm run build
   ```

3. Deploy the new bundle and reload the PIM.

4. Open the browser developer tools and filter the console by `[SCHEMA-DEBUG]`.

Source maps are automatically included in debug builds for easier stack trace navigation.

### Log Namespace Prefixes

Each module prefixes its logs with `[SCHEMA-DEBUG][namespace]`. The namespaces are:

| Prefix | Module |
|---|---|
| `[SCHEMA-DEBUG][attribute-fetcher]` | PIM attribute and family fetching |
| `[SCHEMA-DEBUG][option-fetcher]` | Attribute option label fetching |
| `[SCHEMA-DEBUG][fuzzy-matcher]` | Score calculations and match results |
| `[SCHEMA-DEBUG][mapping-store]` | In-memory mapping state management |
| `[SCHEMA-DEBUG][persistence]` | Reference Entity read/write operations |
| `[SCHEMA-DEBUG][exporter]` | Export summary generation |
| `[SCHEMA-DEBUG][main]` | Application bootstrap and initialisation |
| `[SCHEMA-DEBUG][app]` | UI rendering and state transitions |

### Reading Fuzzy Match Score Output

When debug mode is enabled, the fuzzy matcher logs a timing summary (`fuzzy-match-run`) and then calls `console.table()` with every attribute's match result. Each row in the table shows:

- `code` — the PIM attribute code
- `label` — the attribute label in the configured locale
- `topMatch` — the schema.org property path that scored highest (`"none"` if nothing exceeded the threshold)
- `score` — the highest score achieved (0–100)
- `matchedOn` — whether the match was driven by the attribute `"code"` or `"label"`

If an attribute scored below the threshold, `topMatch` will be `"none"` and the `noMatchReason` field (visible in the full suggestion object) will explain the best candidate that was found and its score. This is useful for threshold tuning: if a known good match scores just below the threshold, lower the threshold slightly.

---

## 13. Known Limitations

- **Dismissals are session-only.** Dismissed rows are stored only in browser memory and do not persist across page reloads. This is intentional (see Section 7). If an attribute is dismissed in error, reload the page to restore it.

- **No product-value resolution (Phase 1 only).** This tool operates at the attribute catalogue level. It maps PIM attribute definitions to schema.org properties but does not resolve actual product values or generate real JSON-LD output. That capability is Phase 2.

- **Option label resolution is limited to 50 options per attribute.** The `MAX_OPTIONS_PER_ATTRIBUTE` config key (default: `50`) caps the number of option labels fetched for `simpleselect` and `multiselect` attributes. Attributes with more than 50 options will have incomplete option label data, which may reduce match quality for those attributes.

- **`pim_catalog_table` and `pim_catalog_product_link` return null and are flagged as unsupported.** These attribute types have no straightforward scalar-to-schema.org mapping. The tool surfaces them with a flag rather than hiding them. Use `additionalProperty` as a fallback mapping for table attributes pending Phase 2 custom handling.

- **Fuzzy matching on non-English labels may require threshold tuning.** The default threshold of `55` is calibrated for English attribute labels. French, German, Spanish, and other language labels may produce lower scores against the English-language alias lists in the bundled schema.org reference data. Lower `FUZZY_MATCH_THRESHOLD` to `45–50` for non-English catalogues and consider also setting `MATCH_ON_CODES: false` if codes are equally non-English.

- **Reference entity creation requires `pim_api_reference_entity_edit` permission.** If the connecting user or API connection lacks this permission, the component will display a setup error on first load and will be unable to save confirmed mappings until the permission is granted.

- **If the reference entity is manually deleted, mappings appear lost.** The component will re-create the empty entity on the next load, but previously confirmed mappings will not be automatically restored. Re-confirming each attribute will rebuild the mapping store. Treat the mapping Reference Entity as infrastructure — do not delete it in production environments.

---

## 14. Roadmap

### Phase 2: Per-Product JSON-LD Generation

A per-product panel that reads confirmed mappings from the Reference Entity and resolves each mapped attribute to its live product value. For each product opened in the PIM, the panel will:

- Build a complete `schema.org/Product` JSON-LD object by applying the confirmed attribute-to-property mappings
- Handle type-specific serialization for all 19 attribute types (metric units, price collections, select option labels, etc.)
- Render the JSON-LD inline for the mapper to review
- Provide a copy-to-clipboard action for the `<script type="application/ld+json">` block
- Support injection into HTML `<head>` elements or export for API consumers

Phase 2 closes the loop from "we know what maps to what" to "here is the structured data for this specific product."

### Phase 3: Google Rich Results Validation

Automated validation of generated JSON-LD against the Google Rich Results requirements for Products. Phase 3 will:

- Parse the generated JSON-LD against Google's structured data guidelines
- Flag missing required properties (e.g. `name`, `image`, `offers.price` are required for Product rich results)
- Flag property values that do not match expected types or formats
- Provide an actionable checklist of fixes sorted by impact
- Link directly to the Google Rich Results Test documentation for each failing property

Phase 3 turns the mapping tool into a complete structured data audit and remediation workflow.
