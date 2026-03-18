/**
 * app.ts — Root renderer. Builds the full page layout and orchestrates all
 * sub-renderers. Called by main.ts after initialisation is complete.
 *
 * Layout:
 *   [Fixed header bar] — title, session warning, export button
 *   [Scrollable main content]
 *     [Family filter]
 *     [Confirmed Mappings section]
 *     [Suggestion table section]
 *     [JSON-LD preview panel]
 */

import type { AppState, MatchSuggestion, SchemaMatch } from '../types';
import type { FamilyFilterState } from './family-filter';
import * as MappingStore from '../state/mapping-store';
import { saveMapping } from '../api/persistence';
import { renderConfirmedSection, renderSuggestionTable } from './mapping-table';
import { renderFamilyFilter, applyFamilyFilter } from './family-filter';
import { renderJsonLdPreview } from './json-ld-preview';
import { renderExportPanel } from './export-panel';
import { rematchAttribute } from '../matching/fuzzy-matcher';
import { CONFIG } from '../config';

const C = {
  primary: '#5C4F8F',
  warning: '#E07F00',
  text: '#1D1D1B',
  border: '#D9D9D9',
  neutral: '#F5F5F5',
  success: '#3EA17D',
  error: '#CC1A1A',
};

// ---------------------------------------------------------------------------
// Main App Render
// ---------------------------------------------------------------------------

/**
 * Renders the full Schema.org Mapping Tool UI.
 * Called once initialisation (entity check, data fetches, fuzzy matching) is complete.
 *
 * @param container - Root DOM container provided by the host.
 * @param state - Full application state.
 */
export function renderApp(container: HTMLElement, state: AppState): void {
  container.innerHTML = '';
  container.setAttribute('style', `
    font-family: system-ui, -apple-system, sans-serif;
    color: ${C.text};
    min-height: 100vh;
    background: #f8f8f8;
  `);

  // Fixed header
  const header = buildHeader(state);
  container.appendChild(header);

  // Session warning banner (permanent, non-dismissable)
  const sessionBanner = buildSessionBanner();
  container.appendChild(sessionBanner);

  // Main scrollable content area
  const main = document.createElement('main');
  main.id = 'schema-main';
  main.setAttribute('style', `
    max-width: 1280px;
    margin: 0 auto;
    padding: 24px 24px 60px;
  `);
  container.appendChild(main);

  renderMainContent(main, state);
}

function buildHeader(state: AppState): HTMLElement {
  const header = document.createElement('header');
  header.setAttribute('style', `
    position: sticky;
    top: 0;
    z-index: 100;
    background: ${C.primary};
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 24px;
    box-shadow: 0 2px 8px rgba(0,0,0,0.15);
  `);

  header.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;">
      <span style="font-size:20px;font-weight:700;">Schema.org Mapping Tool</span>
      <span style="
        background: rgba(255,255,255,0.15);
        border-radius: 4px;
        padding: 2px 8px;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
      ">${escapeHtml(state.mappingEntityCode)}</span>
    </div>
    <div style="display:flex;align-items:center;gap:12px;" id="header-right"></div>
  `;

  const headerRight = header.querySelector('#header-right')!;

  // Stats chips
  const statsEl = document.createElement('div');
  statsEl.setAttribute('style', 'display:flex;align-items:center;gap:8px;font-size:12px;');
  statsEl.innerHTML = `
    <span style="
      background: rgba(255,255,255,0.15);
      border-radius: 12px;
      padding: 3px 10px;
    ">
      ✓ <span id="header-confirmed-count">${MappingStore.confirmedCount()}</span> confirmed
    </span>
  `;
  headerRight.appendChild(statsEl);

  // Export button
  const exportContainer = document.createElement('div');
  const unmatchedCount = state.suggestions.filter(s => s.topMatch === null).length;
  renderExportPanel(exportContainer, state.mappingEntityCode, unmatchedCount);
  headerRight.appendChild(exportContainer);

  return header;
}

function buildSessionBanner(): HTMLElement {
  const banner = document.createElement('div');
  banner.setAttribute('style', `
    background: #fff3cd;
    border-bottom: 2px solid ${C.warning};
    padding: 10px 24px;
    font-size: 13px;
    color: #6b4800;
    display: flex;
    align-items: center;
    gap: 8px;
  `);
  banner.innerHTML = `
    <span style="font-size:16px;">⚠</span>
    <span>
      <strong>Dismissals are session-only.</strong>
      Confirmed mappings are automatically saved to the
      <strong>${CONFIG.COMPONENT_LABEL}</strong> reference entity in this PIM instance.
      Dismissed attributes will reappear on the next page load.
    </span>
  `;
  return banner;
}

// ---------------------------------------------------------------------------
// Main Content
// ---------------------------------------------------------------------------

/**
 * Renders all main content sections into the provided container.
 * Extracts family filter state from the app state and wires up re-render on changes.
 */
function renderMainContent(main: HTMLElement, state: AppState): void {
  const filterState: FamilyFilterState = { selected: state.selectedFamilies };

  // Family filter section
  const filterContainer = document.createElement('div');
  filterContainer.id = 'family-filter';
  main.appendChild(filterContainer);

  if (state.families.length > 0) {
    renderFamilyFilter(
      filterContainer,
      state.families,
      state.attributeFamilyMap,
      filterState,
      () => {
        state.selectedFamilies = filterState.selected;
        state.currentPage = 0;
        reRenderTableSections(main, state);
      }
    );
  }

  // Table sections container
  const tableSectionsContainer = document.createElement('div');
  tableSectionsContainer.id = 'table-sections';
  main.appendChild(tableSectionsContainer);

  renderTableSections(tableSectionsContainer, state);

  // JSON-LD preview
  const previewContainer = document.createElement('div');
  previewContainer.id = 'jsonld-preview';
  previewContainer.setAttribute('style', 'margin-top: 32px;');
  main.appendChild(previewContainer);

  renderJsonLdPreview(previewContainer);
}

function renderTableSections(container: HTMLElement, state: AppState): void {
  container.innerHTML = '';

  // Get filtered suggestions
  const allSuggestions = applyFamilyFilter(
    state.suggestions.filter(s => !MappingStore.isRejected(s.attributeCode)),
    state.selectedFamilies,
    state.attributeFamilyMap
  );

  // Confirmed section
  const confirmedContainer = document.createElement('div');
  renderConfirmedSection(
    confirmedContainer,
    state.mappingEntityCode,
    (attributeCode) => {
      // Re-evaluate: attribute removed from confirmed, re-run matcher for it
      const attrObj = state.attributes.find(a => a.code === attributeCode);
      if (attrObj) {
        const families = state.attributeFamilyMap.get(attributeCode) ?? [];
        const newSuggestion = rematchAttribute(attrObj, families);

        // Replace or add suggestion in state
        const idx = state.suggestions.findIndex(s => s.attributeCode === attributeCode);
        if (idx >= 0) {
          state.suggestions[idx] = newSuggestion;
        } else {
          state.suggestions.push(newSuggestion);
        }
      }
      reRenderAll(container.parentElement as HTMLElement, state);
    }
  );
  container.appendChild(confirmedContainer);

  // Suggestion + unmatched table
  const tableContainer = document.createElement('div');
  renderSuggestionTable(
    tableContainer,
    allSuggestions,
    state.currentPage,
    {
      onConfirm: async (suggestion, selectedMatch, userOverridden) => {
        const mapping = buildConfirmedMapping(suggestion, selectedMatch, userOverridden);
        await saveMapping(state.mappingEntityCode, mapping);
        MappingStore.confirm(mapping);
        reRenderAll(container.parentElement as HTMLElement, state);
        updateHeaderCount();
      },
      onMapToAdditionalProperty: async (suggestion) => {
        const mapping = buildAdditionalPropertyMapping(suggestion);
        await saveMapping(state.mappingEntityCode, mapping);
        MappingStore.confirm(mapping);
        reRenderAll(container.parentElement as HTMLElement, state);
        updateHeaderCount();
      },
      onDismiss: (attributeCode) => {
        MappingStore.reject(attributeCode);
        updateHeaderCount();
      },
      onRestore: (_attributeCode) => {
        // Restore: re-render so the attribute reappears in suggestions
        reRenderTableSections(container.parentElement as HTMLElement, state);
      },
      onPageChange: (page) => {
        state.currentPage = page;
        reRenderTableSections(container.parentElement as HTMLElement, state);
      },
    },
    allSuggestions.filter(s => s.topMatch === null).length
  );
  container.appendChild(tableContainer);
}

// ---------------------------------------------------------------------------
// Re-render helpers
// ---------------------------------------------------------------------------

/** Re-renders only the table sections (after filter change or page change). */
function reRenderTableSections(main: HTMLElement, state: AppState): void {
  const tableSections = main.querySelector('#table-sections') as HTMLElement | null;
  if (tableSections) {
    renderTableSections(tableSections, state);
  }
}

/** Re-renders all sections including JSON-LD preview. */
function reRenderAll(main: HTMLElement, state: AppState): void {
  const tableSections = main.querySelector('#table-sections') as HTMLElement | null;
  if (tableSections) {
    renderTableSections(tableSections, state);
  }

  const previewContainer = main.querySelector('#jsonld-preview') as HTMLElement | null;
  if (previewContainer) {
    renderJsonLdPreview(previewContainer);
  }
}

function updateHeaderCount(): void {
  const el = document.getElementById('header-confirmed-count');
  if (el) el.textContent = String(MappingStore.confirmedCount());
}

// ---------------------------------------------------------------------------
// Mapping Builders
// ---------------------------------------------------------------------------

function buildConfirmedMapping(
  suggestion: MatchSuggestion,
  match: SchemaMatch,
  userOverridden: boolean
): import('../types').ConfirmedMapping {
  return {
    attributeCode: suggestion.attributeCode,
    attributeLabel: suggestion.attributeLabel,
    attributeType: suggestion.attributeType,
    schemaProperty: match.schemaProperty,
    schemaOrgUri: match.schemaOrgUri,
    expectedType: match.expectedType,
    impactLevel: match.impactLevel,
    mappedToAdditionalProperty: false,
    matchScore: match.score,
    userOverridden,
    confirmedBy: (typeof PIM !== 'undefined' ? PIM.user?.username : '') ?? 'unknown',
    confirmedAt: new Date().toISOString(),
  };
}

function buildAdditionalPropertyMapping(
  suggestion: MatchSuggestion
): import('../types').ConfirmedMapping {
  return {
    attributeCode: suggestion.attributeCode,
    attributeLabel: suggestion.attributeLabel,
    attributeType: suggestion.attributeType,
    schemaProperty: 'additionalProperty',
    schemaOrgUri: 'https://schema.org/additionalProperty',
    expectedType: 'PropertyValue',
    impactLevel: 'core',
    mappedToAdditionalProperty: true,
    matchScore: suggestion.topMatch?.score ?? 0,
    userOverridden: false,
    confirmedBy: (typeof PIM !== 'undefined' ? PIM.user?.username : '') ?? 'unknown',
    confirmedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

/**
 * Renders the empty state when no attributes are found.
 */
export function renderEmptyState(container: HTMLElement): void {
  container.innerHTML = `
    <div style="
      text-align: center;
      padding: 60px 24px;
      font-family: system-ui, sans-serif;
      color: #999;
    ">
      <div style="font-size:40px;margin-bottom:16px;">📭</div>
      <h3 style="color:#555;margin:0 0 8px;">No attributes found</h3>
      <p style="margin:0;font-size:13px;max-width:400px;margin:0 auto;line-height:1.6;">
        Either the attribute catalogue is empty or all attributes are in
        <code>CONFIG.EXCLUDED_ATTRIBUTE_CODES</code>.
        Check your PIM configuration and the exclusion list in <code>src/config.ts</code>.
      </p>
    </div>
  `;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
