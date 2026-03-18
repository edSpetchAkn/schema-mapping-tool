/**
 * json-ld-preview.ts — Live JSON-LD template preview panel.
 *
 * Renders the JSON-LD structure that would be generated for a product
 * if the current confirmed mappings were applied. Uses placeholder values
 * in the format {{attributeCode}} since this is a catalogue-level tool
 * with no product context.
 *
 * Updates live as mappings are confirmed or removed.
 */

import * as MappingStore from '../state/mapping-store';

const COLORS = {
  primary: '#5C4F8F',
  success: '#3EA17D',
  neutral: '#F5F5F5',
  text: '#1D1D1B',
  border: '#D9D9D9',
};

// JSON-LD syntax highlighting token colours
const HIGHLIGHT = {
  key: '#881391',
  string: '#1a8a1a',
  number: '#1557b0',
  keyword: '#0000ff',
  punctuation: '#555',
};

// Properties that require a nested Offer object
const OFFER_PROPERTIES = new Set([
  'offers.price',
  'offers.priceCurrency',
  'offers.availability',
  'offers.url',
  'offers.seller',
  'offers.priceValidUntil',
  'offers.itemCondition',
  'offers.shippingDetails',
]);

// Properties that require a nested aggregateRating object
const RATING_PROPERTIES = new Set([
  'aggregateRating.ratingValue',
  'aggregateRating.reviewCount',
]);

/**
 * Builds the JSON-LD template object from confirmed mappings.
 * Uses {{attributeCode}} placeholders for values.
 * Exported so the export panel can reuse the same structure.
 */
export function buildJsonLdTemplate(): Record<string, unknown> {
  const confirmed = MappingStore.getAll();

  const template: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
  };

  const offerProperties: Record<string, string> = {};
  const ratingProperties: Record<string, string> = {};
  const additionalProperties: Array<Record<string, string>> = [];

  for (const mapping of confirmed) {
    const placeholder = `{{${mapping.attributeCode}}}`;

    if (mapping.mappedToAdditionalProperty) {
      additionalProperties.push({
        '@type': 'PropertyValue',
        name: mapping.attributeLabel,
        value: placeholder,
      });
      continue;
    }

    if (OFFER_PROPERTIES.has(mapping.schemaProperty)) {
      const subKey = mapping.schemaProperty.replace('offers.', '');
      offerProperties[subKey] = placeholder;
      continue;
    }

    if (RATING_PROPERTIES.has(mapping.schemaProperty)) {
      const subKey = mapping.schemaProperty.replace('aggregateRating.', '');
      ratingProperties[subKey] = placeholder;
      continue;
    }

    // Top-level property
    const topKey = mapping.schemaProperty.split('.')[0] ?? mapping.schemaProperty;
    template[topKey] = placeholder;
  }

  if (Object.keys(offerProperties).length > 0) {
    template['offers'] = { '@type': 'Offer', ...offerProperties };
  }

  if (Object.keys(ratingProperties).length > 0) {
    template['aggregateRating'] = { '@type': 'AggregateRating', ...ratingProperties };
  }

  if (additionalProperties.length > 0) {
    template['additionalProperty'] = additionalProperties;
  }

  return template;
}

/**
 * Applies basic JSON syntax highlighting to a JSON string.
 * Returns an HTML string suitable for a <pre> block.
 */
function highlightJson(json: string): string {
  return json
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    // Keys
    .replace(/"([^"]+)"(?=\s*:)/g, `<span style="color:${HIGHLIGHT.key};">"$1"</span>`)
    // String values (including placeholders)
    .replace(/:\s*"([^"]+)"/g, `: <span style="color:${HIGHLIGHT.string};">"$1"</span>`)
    // Numbers
    .replace(/:\s*(\d+)/g, `: <span style="color:${HIGHLIGHT.number};">$1</span>`)
    // Booleans / null
    .replace(/:\s*(true|false|null)/g, `: <span style="color:${HIGHLIGHT.keyword};">$1</span>`);
}

/**
 * Renders the JSON-LD preview panel.
 *
 * @param container - The container element to render into.
 */
export function renderJsonLdPreview(container: HTMLElement): void {
  container.innerHTML = '';

  const confirmedCount = MappingStore.confirmedCount();
  const template = buildJsonLdTemplate();
  const jsonString = JSON.stringify(template, null, 2);

  const section = document.createElement('div');
  section.setAttribute('style', `
    background: #fff;
    border: 1px solid ${COLORS.border};
    border-radius: 6px;
    overflow: hidden;
    font-family: system-ui, -apple-system, sans-serif;
  `);

  // Header
  const header = document.createElement('div');
  header.setAttribute('style', `
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    background: ${COLORS.neutral};
    border-bottom: 1px solid ${COLORS.border};
  `);
  header.innerHTML = `
    <div>
      <span style="font-weight:600;font-size:14px;color:${COLORS.text};">JSON-LD Template Preview</span>
      <span style="margin-left:8px;font-size:12px;color:#888;">
        ${confirmedCount === 0 ? 'No mappings confirmed yet' : `${confirmedCount} mapping${confirmedCount === 1 ? '' : 's'} included`}
      </span>
    </div>
    <button id="copy-jsonld-btn" style="
      background: ${COLORS.primary};
      color: #fff;
      border: none;
      border-radius: 4px;
      padding: 6px 14px;
      font-size: 12px;
      cursor: pointer;
    ">Copy JSON-LD Template</button>
  `;
  section.appendChild(header);

  // Code block
  if (confirmedCount === 0) {
    const empty = document.createElement('div');
    empty.setAttribute('style', `
      padding: 24px;
      text-align: center;
      color: #999;
      font-style: italic;
      font-size: 13px;
    `);
    empty.textContent = 'Confirm mappings above to see the JSON-LD template take shape.';
    section.appendChild(empty);
  } else {
    const pre = document.createElement('pre');
    pre.setAttribute('style', `
      margin: 0;
      padding: 16px;
      font-family: 'Courier New', Courier, monospace;
      font-size: 12px;
      line-height: 1.6;
      overflow-x: auto;
      background: #1e1e1e;
      color: #d4d4d4;
      max-height: 400px;
      overflow-y: auto;
    `);
    pre.innerHTML = highlightJson(jsonString);
    section.appendChild(pre);
  }

  // Note
  const note = document.createElement('div');
  note.setAttribute('style', `
    padding: 8px 16px;
    font-size: 11px;
    color: #999;
    border-top: 1px solid ${COLORS.border};
    background: ${COLORS.neutral};
  `);
  note.textContent =
    'Placeholders use the format {{attributeCode}}. Nest values under "offers" or "aggregateRating" as shown. ' +
    'Properties mapped to additionalProperty appear as PropertyValue objects.';
  section.appendChild(note);

  container.appendChild(section);

  // Copy button handler — execCommand fallback for iframe compatibility
  section.querySelector('#copy-jsonld-btn')?.addEventListener('click', () => {
    const btn = section.querySelector('#copy-jsonld-btn') as HTMLButtonElement;
    const original = btn.textContent;
    const copied = copyToClipboard(jsonString);
    if (copied) {
      btn.textContent = '✓ Copied!';
      btn.style.background = COLORS.success;
      setTimeout(() => {
        btn.textContent = original;
        btn.style.background = COLORS.primary;
      }, 2000);
    } else {
      btn.textContent = 'Select all + Ctrl+C';
      setTimeout(() => { btn.textContent = original; }, 3000);
    }
  });
}

function copyToClipboard(text: string): boolean {
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none;';
    document.body.appendChild(el);
    el.focus();
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}
