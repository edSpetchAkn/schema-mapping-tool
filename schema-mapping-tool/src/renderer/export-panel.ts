/**
 * export-panel.ts — Export Summary modal panel.
 *
 * Secondary developer artifact. Mappings are already persisted in the reference
 * entity. This export is for audit, documentation, and developer onboarding purposes.
 *
 * Renders:
 *   - JSON mapping object (attributeCode → schemaProperty) with Copy + Download buttons
 *   - Markdown table with Copy button
 *   - Summary counts
 *   - A note pointing to the reference entity as the source of truth
 */

import { generateExportSummary } from '../export/config-exporter';
import { SCHEMA_PROPERTIES } from '../matching/fuzzy-matcher';
import * as MappingStore from '../state/mapping-store';

const IMPACT_LEVELS_ORDER = ['core', 'identity', 'commercial', 'physical', 'agentic'];
const IMPACT_COLORS: Record<string, string> = {
  core: '#4a6fa5',
  identity: '#7b4f9a',
  commercial: '#c46b1a',
  physical: '#2a8a6e',
  agentic: '#8a4a2a',
};

const C = {
  primary: '#5C4F8F',
  success: '#3EA17D',
  neutral: '#F5F5F5',
  text: '#1D1D1B',
  border: '#D9D9D9',
  overlay: 'rgba(0,0,0,0.5)',
};

/**
 * Renders the Export Summary button and wires up the modal.
 *
 * @param container - The element that will contain the export button.
 * @param mappingEntityCode - The reference entity code (shown in the export note).
 * @param totalUnmatched - Count of attributes below the fuzzy threshold.
 */
export function renderExportPanel(
  container: HTMLElement,
  mappingEntityCode: string,
  totalUnmatched: number
): void {
  container.innerHTML = '';

  const btn = document.createElement('button');
  btn.id = 'export-summary-btn';
  btn.setAttribute('style', `
    background: none;
    border: 2px solid #fff;
    border-radius: 4px;
    padding: 6px 16px;
    font-size: 13px;
    color: #fff;
    cursor: pointer;
    font-family: system-ui, -apple-system, sans-serif;
    font-weight: 600;
  `);
  btn.textContent = '↗ Export Summary';
  container.appendChild(btn);

  btn.addEventListener('click', () => {
    openExportModal(mappingEntityCode, totalUnmatched);
  });
}

function openExportModal(mappingEntityCode: string, totalUnmatched: number): void {
  // Remove any existing modal
  document.getElementById('schema-export-modal')?.remove();

  const summary = generateExportSummary(totalUnmatched, mappingEntityCode);

  const overlay = document.createElement('div');
  overlay.id = 'schema-export-modal';
  overlay.setAttribute('style', `
    position: fixed;
    inset: 0;
    background: ${C.overlay};
    z-index: 10000;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 40px 20px;
    overflow-y: auto;
    font-family: system-ui, -apple-system, sans-serif;
  `);

  const modal = document.createElement('div');
  modal.setAttribute('style', `
    background: #fff;
    border-radius: 8px;
    width: 100%;
    max-width: 800px;
    box-shadow: 0 8px 40px rgba(0,0,0,0.2);
    overflow: hidden;
  `);

  // Modal header
  const header = document.createElement('div');
  header.setAttribute('style', `
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 24px;
    background: ${C.primary};
    color: #fff;
  `);
  header.innerHTML = `
    <div>
      <h2 style="margin:0;font-size:18px;font-weight:600;">Export Summary</h2>
      <p style="margin:4px 0 0;font-size:12px;opacity:0.85;">
        Mappings are stored in the <code style="background:rgba(255,255,255,0.2);padding:1px 5px;border-radius:3px;">${escapeHtml(mappingEntityCode)}</code>
        reference entity. This export is for audit and documentation purposes.
      </p>
    </div>
    <button id="close-modal-btn" style="
      background: none;
      border: none;
      color: #fff;
      font-size: 22px;
      cursor: pointer;
      padding: 0 4px;
      line-height: 1;
    ">×</button>
  `;
  modal.appendChild(header);

  // Summary stats
  const stats = document.createElement('div');
  stats.setAttribute('style', `
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0;
    border-bottom: 1px solid ${C.border};
  `);
  stats.innerHTML = [
    { label: 'Total Confirmed', value: summary.totalConfirmed, color: C.success },
    { label: '→ additionalProperty', value: summary.totalAdditionalProperty, color: '#6c757d' },
    { label: 'Dismissed (session)', value: summary.totalDismissedThisSession, color: '#999' },
    { label: 'Unmatched', value: summary.totalUnmatched, color: '#c0842a' },
  ].map(({ label, value, color }) => `
    <div style="padding:16px 20px;border-right:1px solid ${C.border};">
      <div style="font-size:24px;font-weight:700;color:${color};">${value}</div>
      <div style="font-size:12px;color:#666;margin-top:4px;">${label}</div>
    </div>
  `).join('');
  modal.appendChild(stats);

  const body = document.createElement('div');
  body.setAttribute('style', 'padding: 24px;');

  // JSON-LD template block
  body.appendChild(buildCodeSection(
    'JSON-LD Template',
    summary.jsonLd,
    'application/json',
    `schema_org_jsonld_${new Date().toISOString().slice(0, 10)}.json`,
    'JSON-LD'
  ));

  // Unmapped schema.org properties section
  body.appendChild(buildUnmappedSchemaSection());

  modal.appendChild(body);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);

  // Close handlers
  overlay.querySelector('#close-modal-btn')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.remove();
  });
}

function buildCodeSection(
  title: string,
  content: string,
  mimeType: string,
  filename: string,
  label: string
): HTMLElement {
  const section = document.createElement('div');
  section.setAttribute('style', 'margin-bottom: 24px;');

  const sectionHeader = document.createElement('div');
  sectionHeader.setAttribute('style', `
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  `);
  sectionHeader.innerHTML = `
    <h3 style="margin:0;font-size:14px;font-weight:600;color:${C.text};">${escapeHtml(title)}</h3>
    <div style="display:flex;gap:8px;">
      <button class="copy-btn" data-content="${escapeHtml(content.slice(0, 0))}" style="
        background: ${C.primary};
        color: #fff;
        border: none;
        border-radius: 4px;
        padding: 5px 12px;
        font-size: 12px;
        cursor: pointer;
      ">Copy ${label}</button>
      <button class="download-btn" style="
        background: none;
        border: 1px solid ${C.border};
        border-radius: 4px;
        padding: 5px 12px;
        font-size: 12px;
        cursor: pointer;
        color: ${C.text};
      ">↓ Download .${filename.split('.').pop()}</button>
    </div>
  `;
  section.appendChild(sectionHeader);

  const pre = document.createElement('pre');
  pre.setAttribute('style', `
    background: #1e1e1e;
    color: #d4d4d4;
    border-radius: 6px;
    padding: 14px;
    font-family: 'Courier New', Courier, monospace;
    font-size: 12px;
    line-height: 1.5;
    overflow: auto;
    max-height: 300px;
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
  `);
  pre.textContent = content;
  section.appendChild(pre);

  // Copy button — uses execCommand fallback for iframe clipboard compatibility
  const copyBtn = sectionHeader.querySelector('.copy-btn') as HTMLButtonElement;
  copyBtn.addEventListener('click', () => {
    const copied = copyTextToClipboard(content);
    if (copied) {
      const orig = copyBtn.textContent;
      copyBtn.textContent = '✓ Copied!';
      copyBtn.style.background = C.success;
      setTimeout(() => {
        copyBtn.textContent = orig;
        copyBtn.style.background = C.primary;
      }, 2000);
    } else {
      // Last resort: select the pre element text so the user can Ctrl+C
      const range = document.createRange();
      range.selectNodeContents(pre);
      const sel = window.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(range); }
      copyBtn.textContent = 'Selected — press Ctrl+C';
      setTimeout(() => { copyBtn.textContent = `Copy ${label}`; }, 3000);
    }
  });

  // Download button
  const downloadBtn = sectionHeader.querySelector('.download-btn') as HTMLButtonElement;
  downloadBtn.addEventListener('click', () => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  });

  return section;
}

function buildUnmappedSchemaSection(): HTMLElement {
  const confirmedPaths = new Set(MappingStore.getAll().map(m => m.schemaProperty));
  const unmapped = SCHEMA_PROPERTIES.filter(p => !confirmedPaths.has(p.path));
  const total = SCHEMA_PROPERTIES.length;

  const section = document.createElement('div');
  section.setAttribute('style', 'margin-bottom: 24px;');

  const sectionHeader = document.createElement('div');
  sectionHeader.setAttribute('style', `
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  `);
  sectionHeader.innerHTML = `
    <h3 style="margin:0;font-size:14px;font-weight:600;color:${C.text};">Unmapped Schema.org Properties</h3>
    <span style="font-size:12px;color:#888;">${unmapped.length} of ${total} schema.org Product properties not yet mapped</span>
  `;
  section.appendChild(sectionHeader);

  if (unmapped.length === 0) {
    const allMapped = document.createElement('div');
    allMapped.setAttribute('style', `
      padding: 16px;
      background: #f0faf5;
      border: 1px solid #3EA17D44;
      border-radius: 6px;
      font-size: 13px;
      color: #2a7a5a;
      text-align: center;
    `);
    allMapped.textContent = 'All schema.org Product properties have a confirmed PIM attribute mapping.';
    section.appendChild(allMapped);
    return section;
  }

  // Group by impact level
  const tableWrapper = document.createElement('div');
  tableWrapper.setAttribute('style', 'overflow-x:auto;');

  const table = document.createElement('table');
  table.setAttribute('style', `
    width: 100%;
    border-collapse: collapse;
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 12px;
    background: #fff;
    border: 1px solid ${C.border};
    border-radius: 6px;
    overflow: hidden;
  `);

  table.innerHTML = `
    <thead>
      <tr style="background:${C.neutral};border-bottom:2px solid ${C.border};">
        <th style="padding:8px 12px;text-align:left;font-weight:600;color:${C.text};">Property</th>
        <th style="padding:8px 12px;text-align:left;font-weight:600;color:${C.text};">Expected Type</th>
        <th style="padding:8px 12px;text-align:left;font-weight:600;color:${C.text};">Description</th>
      </tr>
    </thead>
    <tbody id="unmapped-schema-tbody"></tbody>
  `;

  const tbody = table.querySelector('#unmapped-schema-tbody')!;

  for (const level of IMPACT_LEVELS_ORDER) {
    const propsForLevel = unmapped.filter(p => p.impactLevel === level);
    if (propsForLevel.length === 0) continue;

    const color = IMPACT_COLORS[level] ?? '#666';

    const groupRow = document.createElement('tr');
    groupRow.innerHTML = `
      <td colspan="3" style="
        padding:6px 12px;
        background:${color}11;
        border-top:1px solid ${C.border};
        border-bottom:1px solid ${C.border};
      ">
        <span style="
          background:${color}22;color:${color};border-radius:4px;
          padding:1px 7px;font-size:11px;font-weight:600;
          text-transform:uppercase;letter-spacing:0.5px;
        ">${escapeHtml(level)}</span>
        <span style="font-size:11px;color:#888;margin-left:6px;">${propsForLevel.length} unmapped</span>
      </td>
    `;
    tbody.appendChild(groupRow);

    for (const prop of propsForLevel) {
      const tr = document.createElement('tr');
      tr.setAttribute('style', `border-bottom:1px solid ${C.border};`);
      tr.innerHTML = `
        <td style="padding:8px 12px;vertical-align:top;white-space:nowrap;">
          <a href="${escapeHtml(prop.schemaOrgUri)}" target="_blank" rel="noopener"
             style="color:${C.primary};font-weight:600;font-size:12px;text-decoration:none;">
            ${escapeHtml(prop.property)}
          </a>
        </td>
        <td style="padding:8px 12px;vertical-align:top;">
          <span style="
            background:${C.neutral};color:#555;border-radius:4px;
            padding:1px 7px;font-size:11px;font-family:monospace;
          ">${escapeHtml(prop.expectedType)}</span>
        </td>
        <td style="padding:8px 12px;vertical-align:top;color:#555;font-size:12px;line-height:1.4;">
          ${escapeHtml(prop.description)}
        </td>
      `;
      tbody.appendChild(tr);
    }
  }

  tableWrapper.appendChild(table);
  section.appendChild(tableWrapper);
  return section;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Copies text to clipboard using execCommand for iframe compatibility.
 * navigator.clipboard requires clipboard-write permission which iframes don't always have.
 */
function copyTextToClipboard(text: string): boolean {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none;';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const success = document.execCommand('copy');
    document.body.removeChild(textarea);
    return success;
  } catch {
    return false;
  }
}
