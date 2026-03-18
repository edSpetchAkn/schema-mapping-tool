/**
 * mapping-table.ts — The main mapping suggestion table.
 *
 * Renders two sections:
 *   1. "Confirmed Mappings" — attributes with confirmed mappings (from reference entity)
 *   2. "Suggestions" — attributes with fuzzy match suggestions above the threshold
 *   3. "Unmapped Attributes" — attributes that scored below the threshold
 *
 * Actions: Confirm, Map to additionalProperty, Dismiss, Re-evaluate
 * Pagination: CONFIG.ROWS_PER_PAGE rows per page with prev/next controls
 */

import type { MatchSuggestion, ConfirmedMapping, SchemaMatch } from '../types';
import * as MappingStore from '../state/mapping-store';
import { deleteMapping } from '../api/persistence';
import { createDebug } from '../debug';
import { CONFIG } from '../config';
import { SCHEMA_PROPERTIES } from '../matching/fuzzy-matcher';

const debug = createDebug('mapping-store');

// Akeneo brand palette
const C = {
  primary: '#5C4F8F',
  success: '#3EA17D',
  warning: '#E07F00',
  error: '#CC1A1A',
  neutral: '#F5F5F5',
  text: '#1D1D1B',
  border: '#D9D9D9',
  bg: '#fff',
};

const IMPACT_COLORS: Record<string, string> = {
  core: '#4a6fa5',
  identity: '#7b4f9a',
  commercial: '#c46b1a',
  physical: '#2a8a6e',
  agentic: '#8a4a2a',
};

const IMPACT_LEVELS: Array<'core' | 'identity' | 'commercial' | 'physical' | 'agentic'> = [
  'core', 'identity', 'commercial', 'physical', 'agentic',
];

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function scoreColor(score: number): string {
  return score >= 80 ? C.success : C.warning;
}

function impactBadge(level: string): string {
  const color = IMPACT_COLORS[level] ?? '#666';
  return `<span style="
    background: ${color}22;
    color: ${color};
    border-radius: 4px;
    padding: 1px 7px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  ">${escapeHtml(level)}</span>`;
}

function typeBadge(type: string): string {
  return `<span style="
    background: ${C.neutral};
    color: #555;
    border-radius: 4px;
    padding: 1px 7px;
    font-size: 11px;
    font-family: monospace;
  ">${escapeHtml(type.replace('pim_catalog_', ''))}</span>`;
}

function familyPills(families: string[]): string {
  if (families.length === 0) {
    return `<span style="color:#999;font-style:italic;font-size:12px;">No family</span>`;
  }
  const visible = families.slice(0, 3);
  const rest = families.length - 3;
  const pills = visible.map(f =>
    `<span style="
      background: ${C.neutral};
      border-radius: 10px;
      padding: 2px 8px;
      font-size: 11px;
      color: #555;
    ">${escapeHtml(f)}</span>`
  ).join('');
  const more = rest > 0
    ? `<span style="font-size:11px;color:#999;">+${rest} more</span>`
    : '';
  return `<span style="display:inline-flex;flex-wrap:wrap;gap:4px;align-items:center;">${pills}${more}</span>`;
}

const SCORE_TOOLTIP = [
  'How the match score is calculated:',
  '• 100 — Exact match (attribute code or label equals schema property name)',
  '• 60–80 — High token overlap between attribute name and schema property',
  '• 50–60 — Substring match found within the name',
  '• 0–50 — Levenshtein similarity (approximate string distance)',
  '',
  'Scores below 55 are filtered out as too uncertain.',
  '"matched on" shows whether the score came from the attribute code, label, or a schema alias.',
].join('\n');

// ---------------------------------------------------------------------------
// Confirmed Mappings Section
// ---------------------------------------------------------------------------

export function renderConfirmedSection(
  container: HTMLElement,
  entityCode: string,
  onReEvaluate: (attributeCode: string) => void
): void {
  const confirmed = MappingStore.getAll();

  const section = document.createElement('div');
  section.id = 'confirmed-section';
  section.setAttribute('style', 'margin-bottom: 32px;');

  if (confirmed.length === 0) {
    section.innerHTML = `
      <h3 style="color:${C.primary};font-family:system-ui,sans-serif;margin:0 0 8px;">
        Confirmed Mappings <span style="font-weight:400;color:#999;font-size:14px;">(0)</span>
      </h3>
      <p style="color:#999;font-style:italic;font-size:13px;font-family:system-ui,sans-serif;">
        No mappings confirmed yet. Confirm suggestions below to populate this section.
      </p>
    `;
    container.appendChild(section);
    return;
  }

  section.innerHTML = `
    <h3 style="color:${C.primary};font-family:system-ui,sans-serif;margin:0 0 12px;">
      Confirmed Mappings <span style="font-weight:400;color:#999;font-size:14px;">(${confirmed.length})</span>
    </h3>
  `;

  const table = buildConfirmedTable(confirmed, entityCode, onReEvaluate);
  section.appendChild(table);
  container.appendChild(section);
}

function buildConfirmedTable(
  confirmed: ConfirmedMapping[],
  entityCode: string,
  onReEvaluate: (attributeCode: string) => void
): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.setAttribute('style', 'overflow-x:auto;');

  const table = document.createElement('table');
  table.setAttribute('style', `
    width: 100%;
    border-collapse: collapse;
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 13px;
    background: #fff;
    border: 1px solid ${C.border};
    border-radius: 6px;
    overflow: hidden;
  `);

  table.innerHTML = `
    <thead>
      <tr style="background:${C.neutral};border-bottom:2px solid ${C.border};">
        <th style="padding:10px 12px;text-align:left;font-weight:600;color:${C.text};">PIM Attribute</th>
        <th style="padding:10px 12px;text-align:left;font-weight:600;color:${C.text};">Families</th>
        <th style="padding:10px 12px;text-align:left;font-weight:600;color:${C.text};">Schema.org Mapping</th>
        <th style="padding:10px 12px;text-align:center;font-weight:600;color:${C.text};">
          Score
          <span title="${escapeHtml(SCORE_TOOLTIP)}" style="cursor:help;font-size:11px;margin-left:3px;opacity:0.55;">ⓘ</span>
        </th>
        <th style="padding:10px 12px;text-align:left;font-weight:600;color:${C.text};">Confirmed By</th>
        <th style="padding:10px 12px;text-align:center;font-weight:600;color:${C.text};">Actions</th>
      </tr>
    </thead>
    <tbody id="confirmed-tbody"></tbody>
  `;

  const tbody = table.querySelector('#confirmed-tbody')!;

  for (const mapping of confirmed) {
    const tr = document.createElement('tr');
    tr.id = `confirmed-row-${mapping.attributeCode}`;
    tr.setAttribute('style', `border-bottom: 1px solid ${C.border};`);
    tr.innerHTML = `
      <td style="padding:10px 12px;vertical-align:top;">
        <code style="background:${C.neutral};padding:2px 5px;border-radius:3px;font-size:12px;">${escapeHtml(mapping.attributeCode)}</code>
        <br/>
        <span style="color:#555;font-size:12px;">${escapeHtml(mapping.attributeLabel)}</span>
        <br/>
        ${typeBadge(mapping.attributeType)}
      </td>
      <td style="padding:10px 12px;vertical-align:top;">
        <span style="color:#999;font-size:12px;font-style:italic;">—</span>
      </td>
      <td style="padding:10px 12px;vertical-align:top;">
        <a href="${escapeHtml(mapping.schemaOrgUri)}" target="_blank" rel="noopener"
           style="color:${C.primary};font-weight:600;font-size:13px;">${escapeHtml(mapping.schemaProperty)}</a>
        <br/>
        ${impactBadge(mapping.impactLevel)}
        ${mapping.mappedToAdditionalProperty ? `<span style="margin-left:4px;font-size:11px;color:#888;">→ additionalProperty</span>` : ''}
      </td>
      <td style="padding:10px 12px;vertical-align:top;text-align:center;">
        <span style="
          background: ${scoreColor(mapping.matchScore)}22;
          color: ${scoreColor(mapping.matchScore)};
          border-radius: 4px;
          padding: 3px 10px;
          font-size: 14px;
          font-weight: 700;
        ">${mapping.matchScore}</span>
        ${mapping.userOverridden ? `<br/><span style="font-size:10px;color:#888;">overridden</span>` : ''}
      </td>
      <td style="padding:10px 12px;vertical-align:top;font-size:12px;color:#555;">
        ${escapeHtml(mapping.confirmedBy)}<br/>
        <span style="color:#999;">${escapeHtml(mapping.confirmedAt.slice(0, 10))}</span>
      </td>
      <td style="padding:10px 12px;vertical-align:top;text-align:center;">
        <button data-re-evaluate="${escapeHtml(mapping.attributeCode)}" style="
          background: none;
          border: 1px solid ${C.border};
          border-radius: 4px;
          padding: 4px 10px;
          font-size: 12px;
          cursor: pointer;
          color: ${C.primary};
        ">↺ Re-evaluate</button>
      </td>
    `;
    tbody.appendChild(tr);
  }

  wrapper.appendChild(table);

  // Delegate re-evaluate clicks
  tbody.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const btn = target.closest('[data-re-evaluate]') as HTMLElement | null;
    if (!btn) return;

    const attrCode = btn.dataset['reEvaluate'];
    if (!attrCode) return;

    btn.textContent = '⟳ Removing...';
    btn.setAttribute('disabled', 'true');

    deleteMapping(entityCode, attrCode)
      .then(() => {
        MappingStore.remove(attrCode);
        onReEvaluate(attrCode);
      })
      .catch((err) => {
        debug.error(`Re-evaluate delete failed for "${attrCode}":`, err);
        MappingStore.remove(attrCode);
        onReEvaluate(attrCode);
      });
  });

  return wrapper;
}

// ---------------------------------------------------------------------------
// Suggestion Table (main section)
// ---------------------------------------------------------------------------

export interface MappingTableCallbacks {
  onConfirm: (suggestion: MatchSuggestion, selectedMatch: SchemaMatch, userOverridden: boolean) => Promise<void>;
  onMapToAdditionalProperty: (suggestion: MatchSuggestion) => Promise<void>;
  onDismiss: (attributeCode: string) => void;
  onRestore: (attributeCode: string) => void;
  onPageChange: (page: number) => void;
}

export function renderSuggestionTable(
  container: HTMLElement,
  suggestions: MatchSuggestion[],
  currentPage: number,
  callbacks: MappingTableCallbacks,
  unmatchedCount: number
): void {
  container.innerHTML = '';

  const matched = suggestions.filter(s => s.topMatch !== null && !MappingStore.isConfirmed(s.attributeCode));
  const unmatched = suggestions.filter(s => s.topMatch === null && !MappingStore.isConfirmed(s.attributeCode));

  if (matched.length > 0) {
    const section = renderSuggestionsSection(matched, currentPage, callbacks);
    container.appendChild(section);
  } else if (unmatchedCount === 0) {
    const empty = document.createElement('div');
    empty.setAttribute('style', `
      text-align: center;
      padding: 40px;
      color: #999;
      font-family: system-ui, sans-serif;
    `);
    empty.innerHTML = `
      <div style="font-size:32px;margin-bottom:12px;">✓</div>
      <div style="font-size:16px;font-weight:600;">All attributes mapped!</div>
      <div style="font-size:13px;margin-top:8px;">Every attribute has a confirmed schema.org mapping.</div>
    `;
    container.appendChild(empty);
  }

  if (unmatched.length > 0) {
    const unmatchedSection = renderUnmatchedSection(unmatched, callbacks);
    container.appendChild(unmatchedSection);
  }
}

function renderSuggestionsSection(
  suggestions: MatchSuggestion[],
  currentPage: number,
  callbacks: MappingTableCallbacks
): HTMLElement {
  const section = document.createElement('div');
  section.setAttribute('style', 'margin-bottom: 32px;');

  const header = document.createElement('h3');
  header.setAttribute('style', `color:${C.primary};font-family:system-ui,sans-serif;margin:0 0 12px;`);
  header.innerHTML = `
    Suggestions <span style="font-weight:400;color:#999;font-size:14px;">(${suggestions.length})</span>
  `;
  section.appendChild(header);

  const totalPages = Math.ceil(suggestions.length / CONFIG.ROWS_PER_PAGE);
  const pageStart = currentPage * CONFIG.ROWS_PER_PAGE;
  const pageEnd = Math.min(pageStart + CONFIG.ROWS_PER_PAGE, suggestions.length);
  const pageSuggestions = suggestions.slice(pageStart, pageEnd);

  if (totalPages > 1) {
    section.appendChild(buildPaginationControls(currentPage, totalPages, suggestions.length, callbacks));
  }

  const tableWrapper = document.createElement('div');
  tableWrapper.setAttribute('style', 'overflow-x:auto;');

  const table = document.createElement('table');
  table.setAttribute('style', `
    width: 100%;
    border-collapse: collapse;
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 13px;
    background: #fff;
    border: 1px solid ${C.border};
    border-radius: 6px;
    overflow: hidden;
  `);

  table.innerHTML = `
    <thead>
      <tr style="background:${C.neutral};border-bottom:2px solid ${C.border};">
        <th style="padding:10px 12px;text-align:left;font-weight:600;color:${C.text};min-width:180px;">PIM Attribute</th>
        <th style="padding:10px 12px;text-align:left;font-weight:600;color:${C.text};">Families</th>
        <th style="padding:10px 12px;text-align:left;font-weight:600;color:${C.text};min-width:200px;">Suggested Mapping</th>
        <th style="padding:10px 12px;text-align:center;font-weight:600;color:${C.text};min-width:80px;">
          Score
          <span title="${escapeHtml(SCORE_TOOLTIP)}" style="cursor:help;font-size:11px;margin-left:3px;opacity:0.55;">ⓘ</span>
        </th>
        <th style="padding:10px 12px;text-align:center;font-weight:600;color:${C.text};min-width:200px;">Actions</th>
      </tr>
    </thead>
    <tbody id="suggestion-tbody"></tbody>
  `;

  const tbody = table.querySelector('#suggestion-tbody')!;

  for (const suggestion of pageSuggestions) {
    const tr = buildSuggestionRow(suggestion);
    tbody.appendChild(tr);
  }

  tableWrapper.appendChild(table);
  section.appendChild(tableWrapper);

  if (totalPages > 1) {
    section.appendChild(buildPaginationControls(currentPage, totalPages, suggestions.length, callbacks));
  }

  // Event delegation for table actions
  tbody.addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;

    // Confirm — always uses topMatch (no alt-select)
    const confirmBtn = target.closest('[data-action="confirm"]') as HTMLElement | null;
    if (confirmBtn) {
      const code = confirmBtn.dataset['code'];
      if (!code) return;
      const suggestion = suggestions.find(s => s.attributeCode === code);
      if (!suggestion?.topMatch) return;

      setRowSaving(tbody, code, true);
      try {
        await callbacks.onConfirm(suggestion, suggestion.topMatch, false);
        removeRow(tbody, code);
      } catch (err) {
        setRowSaving(tbody, code, false);
        showRowError(tbody, code, 'Save failed — mapping held in memory only');
        debug.error(`Confirm failed for "${code}":`, err);
      }
      return;
    }

    // Map to additionalProperty
    const addlBtn = target.closest('[data-action="additional"]') as HTMLElement | null;
    if (addlBtn) {
      const code = addlBtn.dataset['code'];
      if (!code) return;
      const suggestion = suggestions.find(s => s.attributeCode === code);
      if (!suggestion) return;
      setRowSaving(tbody, code, true);
      try {
        await callbacks.onMapToAdditionalProperty(suggestion);
        removeRow(tbody, code);
      } catch (err) {
        setRowSaving(tbody, code, false);
        showRowError(tbody, code, 'Save failed — mapping held in memory only');
        debug.error(`additionalProperty map failed for "${code}":`, err);
      }
      return;
    }

    // Dismiss
    const dismissBtn = target.closest('[data-action="dismiss"]') as HTMLElement | null;
    if (dismissBtn) {
      const code = dismissBtn.dataset['code'];
      if (!code) return;
      collapseRow(tbody, code, callbacks.onRestore);
      callbacks.onDismiss(code);
      return;
    }

    // Restore
    const restoreBtn = target.closest('[data-action="restore"]') as HTMLElement | null;
    if (restoreBtn) {
      const code = restoreBtn.dataset['code'];
      if (!code) return;
      const row = tbody.querySelector(`#row-${code}`);
      if (row) row.remove();
      callbacks.onRestore(code);
      return;
    }
  });

  return section;
}

function buildSuggestionRow(suggestion: MatchSuggestion): HTMLElement {
  const tr = document.createElement('tr');
  tr.id = `row-${suggestion.attributeCode}`;
  tr.setAttribute('style', `border-bottom: 1px solid ${C.border};`);

  const { topMatch } = suggestion;

  // Suggested mapping cell — no score (score is in its own column)
  const suggestedMappingHtml = topMatch
    ? `
      <a href="${escapeHtml(topMatch.schemaOrgUri)}" target="_blank" rel="noopener"
         title="${escapeHtml(topMatch.description)}"
         style="color:${C.primary};font-weight:600;font-size:13px;">${escapeHtml(topMatch.schemaProperty)}</a>
      <br/>
      ${impactBadge(topMatch.impactLevel)}
      <span style="font-size:11px;color:#888;margin-left:4px;">${escapeHtml(topMatch.expectedType)}</span>
    `
    : `<span style="color:#999;font-style:italic;font-size:12px;">${escapeHtml(suggestion.noMatchReason ?? 'No match')}</span>`;

  // Score cell
  const scoreCellHtml = topMatch
    ? `
      <span style="
        background: ${scoreColor(topMatch.score)}22;
        color: ${scoreColor(topMatch.score)};
        border-radius: 4px;
        padding: 3px 10px;
        font-size: 14px;
        font-weight: 700;
        display: inline-block;
      ">${topMatch.score}</span>
      <br/>
      <span style="font-size:10px;color:#888;">${escapeHtml(topMatch.matchedOn)}</span>
    `
    : `<span style="color:#ccc;">—</span>`;

  tr.innerHTML = `
    <td style="padding:10px 12px;vertical-align:top;">
      <code style="background:${C.neutral};padding:2px 5px;border-radius:3px;font-size:12px;">${escapeHtml(suggestion.attributeCode)}</code>
      <br/>
      <span style="color:#555;font-size:12px;">${escapeHtml(suggestion.attributeLabel)}</span>
      <br/>
      ${typeBadge(suggestion.attributeType)}
    </td>
    <td style="padding:10px 12px;vertical-align:top;">${familyPills(suggestion.families)}</td>
    <td style="padding:10px 12px;vertical-align:top;">${suggestedMappingHtml}</td>
    <td style="padding:10px 12px;vertical-align:top;text-align:center;">${scoreCellHtml}</td>
    <td style="padding:10px 12px;vertical-align:top;">
      <div id="actions-${suggestion.attributeCode}" style="display:flex;flex-direction:column;gap:4px;align-items:stretch;">
        ${topMatch ? `<button data-action="confirm" data-code="${escapeHtml(suggestion.attributeCode)}" style="
          background: ${C.success}; color: #fff; border: none; border-radius: 4px;
          padding: 4px 10px; font-size: 12px; cursor: pointer;">✅ Confirm</button>` : ''}
        <button data-action="additional" data-code="${escapeHtml(suggestion.attributeCode)}" style="
          background: #6c757d; color: #fff; border: none; border-radius: 4px;
          padding: 4px 10px; font-size: 12px; cursor: pointer;">➕ additionalProperty</button>
        <button data-action="dismiss" data-code="${escapeHtml(suggestion.attributeCode)}" style="
          background: none; color: ${C.error}; border: 1px solid ${C.error}; border-radius: 4px;
          padding: 4px 10px; font-size: 12px; cursor: pointer;">❌ Dismiss</button>
      </div>
      <div id="status-${suggestion.attributeCode}" style="display:none;font-size:12px;margin-top:6px;"></div>
    </td>
  `;

  return tr;
}

function buildSchemaPropertySelectHtml(selectId: string): string {
  const groups = IMPACT_LEVELS.map(level => {
    const props = SCHEMA_PROPERTIES.filter(p => p.impactLevel === level);
    const options = props.map(p => {
      const desc = p.description.length > 60 ? p.description.slice(0, 57) + '...' : p.description;
      return `<option value="${escapeHtml(p.property)}">${escapeHtml(p.property)} — ${escapeHtml(p.expectedType)} — ${escapeHtml(desc)}</option>`;
    }).join('');
    return `<optgroup label="${level}">${options}</optgroup>`;
  }).join('');
  return `<select id="${escapeHtml(selectId)}" style="
    width:100%;padding:4px 6px;font-size:12px;
    border:1px solid ${C.border};border-radius:4px;
    color:${C.text};background:#fff;
    font-family:system-ui,-apple-system,sans-serif;cursor:pointer;
  "><option value="" disabled selected>— select a schema.org property —</option>${groups}</select>`;
}

function buildUnmatchedRow(suggestion: MatchSuggestion, callbacks: MappingTableCallbacks): HTMLElement {
  const tr = document.createElement('tr');
  tr.id = `row-${suggestion.attributeCode}`;
  tr.setAttribute('style', `border-bottom: 1px solid ${C.border};`);

  const selectId = `schema-select-${suggestion.attributeCode}`;
  const confirmBtnId = `schema-confirm-${suggestion.attributeCode}`;

  tr.innerHTML = `
    <td style="padding:10px 12px;vertical-align:top;">
      <code style="background:${C.neutral};padding:2px 5px;border-radius:3px;font-size:12px;">${escapeHtml(suggestion.attributeCode)}</code>
      <br/>
      <span style="color:#555;font-size:12px;">${escapeHtml(suggestion.attributeLabel)}</span>
      <br/>
      ${typeBadge(suggestion.attributeType)}
    </td>
    <td style="padding:10px 12px;vertical-align:top;">${familyPills(suggestion.families)}</td>
    <td style="padding:10px 12px;vertical-align:middle;min-width:240px;">
      ${buildSchemaPropertySelectHtml(selectId)}
      <div style="font-size:11px;color:#bbb;margin-top:4px;font-style:italic;">
        ${escapeHtml(suggestion.noMatchReason ?? 'No confident match above threshold')}
      </div>
    </td>
    <td style="padding:10px 12px;vertical-align:middle;text-align:center;min-width:90px;">
      <button id="${escapeHtml(confirmBtnId)}" style="
        display:none;background:${C.success};color:#fff;border:none;border-radius:4px;
        padding:5px 10px;font-size:12px;cursor:pointer;white-space:nowrap;
      ">✅ Confirm</button>
    </td>
    <td style="padding:10px 12px;vertical-align:top;">
      <div id="actions-${escapeHtml(suggestion.attributeCode)}" style="display:flex;flex-direction:column;gap:4px;">
        <button data-action="additional" data-code="${escapeHtml(suggestion.attributeCode)}" style="
          background: #6c757d; color: #fff; border: none; border-radius: 4px;
          padding: 4px 10px; font-size: 12px; cursor: pointer;">➕ additionalProperty</button>
        <button data-action="dismiss" data-code="${escapeHtml(suggestion.attributeCode)}" style="
          background: none; color: ${C.error}; border: 1px solid ${C.error}; border-radius: 4px;
          padding: 4px 10px; font-size: 12px; cursor: pointer;">❌ Dismiss</button>
      </div>
      <div id="status-${escapeHtml(suggestion.attributeCode)}" style="display:none;font-size:12px;margin-top:6px;"></div>
    </td>
  `;

  const selectEl = tr.querySelector(`#${selectId}`) as HTMLSelectElement;
  const confirmBtn = tr.querySelector(`#${confirmBtnId}`) as HTMLButtonElement;

  selectEl.addEventListener('change', () => {
    confirmBtn.style.display = selectEl.value ? 'block' : 'none';
  });

  confirmBtn.addEventListener('click', async () => {
    const selectedProperty = SCHEMA_PROPERTIES.find(p => p.property === selectEl.value);
    if (!selectedProperty) return;

    const schemaMatch: SchemaMatch = {
      schemaProperty: selectedProperty.path,
      schemaOrgUri: selectedProperty.schemaOrgUri,
      score: 0,
      matchedOn: 'code',
      expectedType: selectedProperty.expectedType,
      impactLevel: selectedProperty.impactLevel,
      description: selectedProperty.description,
    };

    confirmBtn.disabled = true;
    confirmBtn.textContent = '⟳ Saving...';
    selectEl.disabled = true;
    const actionsEl = tr.querySelector(`#actions-${suggestion.attributeCode}`) as HTMLElement | null;
    actionsEl?.querySelectorAll('button').forEach(b => { (b as HTMLButtonElement).disabled = true; });

    try {
      await callbacks.onConfirm(suggestion, schemaMatch, true);
    } catch {
      confirmBtn.disabled = false;
      confirmBtn.textContent = '✅ Confirm';
      selectEl.disabled = false;
      actionsEl?.querySelectorAll('button').forEach(b => { (b as HTMLButtonElement).disabled = false; });
      const statusEl = tr.querySelector(`#status-${suggestion.attributeCode}`) as HTMLElement | null;
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.innerHTML = `<span style="color:${C.error};">⚠ Save failed — mapping held in memory only</span>`;
      }
    }
  });

  return tr;
}

function renderUnmatchedSection(
  unmatched: MatchSuggestion[],
  callbacks: MappingTableCallbacks
): HTMLElement {
  const section = document.createElement('div');
  section.setAttribute('style', 'margin-bottom: 32px;');

  section.innerHTML = `
    <h3 style="color:#999;font-family:system-ui,sans-serif;margin:0 0 8px;">
      Unmapped Attributes <span style="font-weight:400;font-size:14px;">(${unmatched.length})</span>
    </h3>
    <p style="
      background: #fff8e6;
      border: 1px solid #f0c060;
      border-radius: 6px;
      padding: 10px 14px;
      font-size: 13px;
      color: #7a5a00;
      font-family: system-ui, sans-serif;
      margin: 0 0 12px;
    ">
      💡 These attributes had no schema.org match above the confidence threshold.
      Consider mapping them to <strong>additionalProperty</strong> (PropertyValue) to maximise schema.org completeness.
    </p>
  `;

  const tableWrapper = document.createElement('div');
  tableWrapper.setAttribute('style', 'overflow-x:auto;');

  const table = document.createElement('table');
  table.setAttribute('style', `
    width: 100%;
    border-collapse: collapse;
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 13px;
    background: #fff;
    border: 1px solid ${C.border};
    border-radius: 6px;
    overflow: hidden;
    opacity: 0.8;
  `);

  table.innerHTML = `
    <thead>
      <tr style="background:${C.neutral};border-bottom:2px solid ${C.border};">
        <th style="padding:10px 12px;text-align:left;font-weight:600;color:${C.text};">PIM Attribute</th>
        <th style="padding:10px 12px;text-align:left;font-weight:600;color:${C.text};">Families</th>
        <th style="padding:10px 12px;text-align:left;font-weight:600;color:${C.text};min-width:240px;">Manual Mapping</th>
        <th style="padding:10px 12px;text-align:center;font-weight:600;color:${C.text};min-width:90px;">Confirm</th>
        <th style="padding:10px 12px;text-align:center;font-weight:600;color:${C.text};">Actions</th>
      </tr>
    </thead>
    <tbody id="unmatched-tbody"></tbody>
  `;

  const tbody = table.querySelector('#unmatched-tbody')!;
  for (const suggestion of unmatched) {
    tbody.appendChild(buildUnmatchedRow(suggestion, callbacks));
  }

  tableWrapper.appendChild(table);
  section.appendChild(tableWrapper);

  // Event delegation
  tbody.addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;

    const addlBtn = target.closest('[data-action="additional"]') as HTMLElement | null;
    if (addlBtn) {
      const code = addlBtn.dataset['code'];
      if (!code) return;
      const suggestion = unmatched.find(s => s.attributeCode === code);
      if (!suggestion) return;
      setRowSaving(tbody, code, true);
      try {
        await callbacks.onMapToAdditionalProperty(suggestion);
        removeRow(tbody, code);
      } catch (err) {
        setRowSaving(tbody, code, false);
        showRowError(tbody, code, 'Save failed — mapping held in memory only');
      }
      return;
    }

    const dismissBtn = target.closest('[data-action="dismiss"]') as HTMLElement | null;
    if (dismissBtn) {
      const code = dismissBtn.dataset['code'];
      if (!code) return;
      collapseRow(tbody, code, callbacks.onRestore);
      callbacks.onDismiss(code);
      return;
    }
  });

  return section;
}

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

function buildPaginationControls(
  currentPage: number,
  totalPages: number,
  totalItems: number,
  callbacks: MappingTableCallbacks
): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.setAttribute('style', `
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 0;
    font-family: system-ui, sans-serif;
    font-size: 13px;
    color: #555;
  `);

  const pageStart = currentPage * CONFIG.ROWS_PER_PAGE + 1;
  const pageEnd = Math.min((currentPage + 1) * CONFIG.ROWS_PER_PAGE, totalItems);

  wrapper.innerHTML = `
    <span>Showing ${pageStart}–${pageEnd} of ${totalItems} attributes</span>
    <div style="display:flex;gap:8px;">
      <button id="pg-prev" ${currentPage === 0 ? 'disabled' : ''} style="
        padding: 4px 12px;
        border: 1px solid ${C.border};
        border-radius: 4px;
        background: ${currentPage === 0 ? C.neutral : '#fff'};
        color: ${currentPage === 0 ? '#ccc' : C.primary};
        cursor: ${currentPage === 0 ? 'default' : 'pointer'};
        font-size: 12px;
      ">← Prev</button>
      <span style="padding:4px 8px;font-weight:600;">${currentPage + 1} / ${totalPages}</span>
      <button id="pg-next" ${currentPage >= totalPages - 1 ? 'disabled' : ''} style="
        padding: 4px 12px;
        border: 1px solid ${C.border};
        border-radius: 4px;
        background: ${currentPage >= totalPages - 1 ? C.neutral : '#fff'};
        color: ${currentPage >= totalPages - 1 ? '#ccc' : C.primary};
        cursor: ${currentPage >= totalPages - 1 ? 'default' : 'pointer'};
        font-size: 12px;
      ">Next →</button>
    </div>
  `;

  wrapper.querySelector('#pg-prev')?.addEventListener('click', () => {
    if (currentPage > 0) callbacks.onPageChange(currentPage - 1);
  });
  wrapper.querySelector('#pg-next')?.addEventListener('click', () => {
    if (currentPage < totalPages - 1) callbacks.onPageChange(currentPage + 1);
  });

  return wrapper;
}

// ---------------------------------------------------------------------------
// Row Helpers
// ---------------------------------------------------------------------------

function setRowSaving(tbody: Element, code: string, saving: boolean): void {
  const statusEl = tbody.querySelector(`#status-${code}`) as HTMLElement | null;
  const actionsEl = tbody.querySelector(`#actions-${code}`) as HTMLElement | null;
  if (statusEl) {
    statusEl.style.display = saving ? 'block' : 'none';
    statusEl.innerHTML = saving ? `<span style="color:${C.primary};">⟳ Saving...</span>` : '';
  }
  if (actionsEl) {
    actionsEl.querySelectorAll('button').forEach(btn => {
      (btn as HTMLButtonElement).disabled = saving;
    });
  }
}

function showRowError(tbody: Element, code: string, message: string): void {
  const statusEl = tbody.querySelector(`#status-${code}`) as HTMLElement | null;
  if (statusEl) {
    statusEl.style.display = 'block';
    statusEl.innerHTML = `<span style="color:${C.error};">⚠ ${escapeHtml(message)}</span>`;
  }
  const actionsEl = tbody.querySelector(`#actions-${code}`) as HTMLElement | null;
  if (actionsEl) {
    actionsEl.querySelectorAll('button').forEach(btn => {
      (btn as HTMLButtonElement).disabled = false;
    });
  }
}

function removeRow(tbody: Element, code: string): void {
  const row = tbody.querySelector(`#row-${code}`);
  row?.remove();
}

function collapseRow(tbody: Element, code: string, _onRestore: (code: string) => void): void {
  const row = tbody.querySelector(`#row-${code}`) as HTMLElement | null;
  if (!row) return;

  row.setAttribute('style', `
    border-bottom: 1px solid ${C.border};
    opacity: 0.5;
    text-decoration: line-through;
  `);

  const actionsEl = row.querySelector(`#actions-${code}`) as HTMLElement | null;
  if (actionsEl) {
    actionsEl.innerHTML = `
      <span style="font-size:12px;color:#999;font-family:system-ui,sans-serif;">Dismissed</span>
      <button data-action="restore" data-code="${escapeHtml(code)}" style="
        background: none; border: none; color: ${C.primary};
        font-size: 12px; cursor: pointer; text-decoration: underline; padding: 2px 0;
      ">Restore</button>
    `;
  }
}
