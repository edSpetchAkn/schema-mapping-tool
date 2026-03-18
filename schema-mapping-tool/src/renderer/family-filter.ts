/**
 * family-filter.ts — Multi-select family filter panel above the mapping table.
 *
 * Allows users to filter the mapping table to show only attributes belonging
 * to selected families. "All families" is the default (no filter applied).
 */

import type { PIMFamily } from '../types';
import { getFamilyLabel } from '../api/family-fetcher';
import { CONFIG } from '../config';

const COLORS = {
  primary: '#5C4F8F',
  neutral: '#F5F5F5',
  text: '#1D1D1B',
  border: '#D9D9D9',
};

export interface FamilyFilterState {
  selected: Set<string>;
}

/**
 * Renders the family filter panel.
 *
 * @param container - The container element to render into.
 * @param families - All available families.
 * @param attributeFamilyMap - Map from attributeCode → family codes.
 * @param state - Current filter state (mutated on user interaction).
 * @param onChange - Called when the filter selection changes.
 */
export function renderFamilyFilter(
  container: HTMLElement,
  families: PIMFamily[],
  attributeFamilyMap: Map<string, string[]>,
  state: FamilyFilterState,
  onChange: () => void
): void {
  container.innerHTML = '';

  // Build attribute count per family
  const familyAttrCount = new Map<string, number>();
  for (const [, familyCodes] of attributeFamilyMap) {
    for (const fc of familyCodes) {
      familyAttrCount.set(fc, (familyAttrCount.get(fc) ?? 0) + 1);
    }
  }

  const wrapper = document.createElement('div');
  wrapper.setAttribute('style', `
    background: #fff;
    border: 1px solid ${COLORS.border};
    border-radius: 6px;
    padding: 12px 16px;
    margin-bottom: 16px;
    font-family: system-ui, -apple-system, sans-serif;
  `);

  // Header row
  const header = document.createElement('div');
  header.setAttribute('style', 'display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;');
  header.innerHTML = `
    <span style="font-size:13px;font-weight:600;color:${COLORS.text};">Filter by Family</span>
    <button id="filter-clear-all" style="
      background:none;border:none;padding:0;cursor:pointer;
      font-size:12px;color:${COLORS.primary};text-decoration:underline;
    ">Clear all (show all families)</button>
  `;
  wrapper.appendChild(header);

  // Family chips container
  const chipsContainer = document.createElement('div');
  chipsContainer.setAttribute('style', 'display:flex;flex-wrap:wrap;gap:8px;');

  const renderChips = (): void => {
    chipsContainer.innerHTML = '';

    for (const family of families) {
      const isSelected = state.selected.has(family.code);
      const count = familyAttrCount.get(family.code) ?? 0;
      const label = getFamilyLabel(family, CONFIG.LABEL_LOCALE);

      const chip = document.createElement('button');
      chip.setAttribute('style', `
        padding: 4px 10px;
        border-radius: 20px;
        border: 1.5px solid ${isSelected ? COLORS.primary : COLORS.border};
        background: ${isSelected ? COLORS.primary : '#fff'};
        color: ${isSelected ? '#fff' : COLORS.text};
        font-size: 12px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        transition: all 0.1s;
      `);
      chip.innerHTML = `
        ${escapeHtml(label)}
        <span style="
          background: ${isSelected ? 'rgba(255,255,255,0.3)' : COLORS.neutral};
          color: ${isSelected ? '#fff' : '#666'};
          border-radius: 10px;
          padding: 1px 6px;
          font-size: 11px;
        ">${count}</span>
      `;

      chip.addEventListener('click', () => {
        if (state.selected.has(family.code)) {
          state.selected.delete(family.code);
        } else {
          state.selected.add(family.code);
        }
        renderChips();
        onChange();
      });

      chipsContainer.appendChild(chip);
    }

    // "No family" chip
    const noFamilyCount = countAttributesInNoFamily(attributeFamilyMap);
    if (noFamilyCount > 0) {
      const noFamilySelected = state.selected.has('__no_family__');
      const noFamilyChip = document.createElement('button');
      noFamilyChip.setAttribute('style', `
        padding: 4px 10px;
        border-radius: 20px;
        border: 1.5px solid ${noFamilySelected ? COLORS.primary : COLORS.border};
        background: ${noFamilySelected ? COLORS.primary : '#fff'};
        color: ${noFamilySelected ? '#fff' : COLORS.text};
        font-size: 12px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-style: italic;
      `);
      noFamilyChip.innerHTML = `
        No family
        <span style="
          background: ${noFamilySelected ? 'rgba(255,255,255,0.3)' : COLORS.neutral};
          color: ${noFamilySelected ? '#fff' : '#666'};
          border-radius: 10px;
          padding: 1px 6px;
          font-size: 11px;
        ">${noFamilyCount}</span>
      `;
      noFamilyChip.addEventListener('click', () => {
        if (state.selected.has('__no_family__')) {
          state.selected.delete('__no_family__');
        } else {
          state.selected.add('__no_family__');
        }
        renderChips();
        onChange();
      });
      chipsContainer.appendChild(noFamilyChip);
    }
  };

  renderChips();
  wrapper.appendChild(chipsContainer);
  container.appendChild(wrapper);

  // Clear all button handler
  container.querySelector('#filter-clear-all')?.addEventListener('click', () => {
    state.selected.clear();
    renderChips();
    onChange();
  });
}

/**
 * Filters a list of match suggestions to only those whose attributes
 * belong to at least one of the selected families.
 * If the filter is empty (no families selected), returns all suggestions.
 *
 * @param suggestions - All match suggestions.
 * @param selectedFamilies - Set of selected family codes. '__no_family__' is a
 *   virtual code meaning "attributes that belong to no family".
 * @param attributeFamilyMap - Reverse index from attributeCode → family codes.
 */
export function applyFamilyFilter<T extends { attributeCode: string; families: string[] }>(
  suggestions: T[],
  selectedFamilies: Set<string>,
  _attributeFamilyMap: Map<string, string[]>
): T[] {
  if (selectedFamilies.size === 0) return suggestions;

  return suggestions.filter(s => {
    const families = s.families;
    if (families.length === 0 && selectedFamilies.has('__no_family__')) return true;
    return families.some(f => selectedFamilies.has(f));
  });
}

function countAttributesInNoFamily(attributeFamilyMap: Map<string, string[]>): number {
  // This is approximate — we count attributes not in the map
  // The actual count is determined by the total attributes minus those in the map
  // This helper is used for the chip display
  let inNoFamily = 0;
  for (const [, families] of attributeFamilyMap) {
    if (families.length === 0) inNoFamily++;
  }
  return inNoFamily;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
