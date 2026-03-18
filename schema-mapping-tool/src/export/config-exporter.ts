/**
 * config-exporter.ts — Generates a human-readable export of all confirmed mappings.
 *
 * This is a secondary developer artifact. Confirmed mappings are already persisted
 * in the reference entity. The export is useful for: auditing the full mapping in
 * one place, onboarding new developers, seeding a new environment, and documentation.
 *
 * Produces:
 *   1. A JSON object keyed by pim_attribute_code → schema_property path
 *   2. A Markdown table of all confirmed mappings
 */

import type { ExportSummary } from '../types';
import { createDebug } from '../debug';
import * as MappingStore from '../state/mapping-store';
import { buildJsonLdTemplate } from '../renderer/json-ld-preview';

const debug = createDebug('exporter');

/**
 * Generates a full export summary from the current state of the MappingStore.
 *
 * @param totalUnmatched - Count of attributes that scored below the fuzzy threshold.
 * @param mappingEntityCode - The reference entity code (shown in the export note).
 */
export function generateExportSummary(
  totalUnmatched: number,
  mappingEntityCode: string
): ExportSummary {
  debug.time('generate-export');

  const confirmed = MappingStore.getAll();

  debug.log(`Generating export summary: ${confirmed.length} confirmed mappings`);

  // Build JSON mapping object: { pim_attribute_code: schema_property_path }
  const mappings: Record<string, string> = {};
  for (const m of confirmed) {
    mappings[m.attributeCode] = m.schemaProperty;
  }

  // Build Markdown table
  const tableHeader = [
    '| PIM Attribute Code | PIM Label | Type | Schema.org Property | URI | Impact Level | Match Score | Additional Property | Confirmed By | Confirmed At |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ].join('\n');

  const tableRows = confirmed
    .sort((a, b) => a.attributeCode.localeCompare(b.attributeCode))
    .map(m =>
      `| \`${m.attributeCode}\` | ${m.attributeLabel} | ${m.attributeType} | \`${m.schemaProperty}\` | [Link](${m.schemaOrgUri}) | ${m.impactLevel} | ${m.matchScore} | ${m.mappedToAdditionalProperty ? 'Yes' : 'No'} | ${m.confirmedBy} | ${m.confirmedAt} |`
    )
    .join('\n');

  const markdownTable = `# Schema.org Mapping Export\n\n` +
    `> Mappings stored in the \`${mappingEntityCode}\` reference entity in this PIM instance.\n` +
    `> This export is for audit and documentation purposes.\n\n` +
    `${tableHeader}\n${tableRows}`;

  const jsonBlob = JSON.stringify(mappings, null, 2);

  const jsonLd = JSON.stringify(buildJsonLdTemplate(), null, 2);

  const summary: ExportSummary = {
    totalConfirmed: MappingStore.confirmedCount(),
    totalAdditionalProperty: MappingStore.additionalPropertyCount(),
    totalDismissedThisSession: MappingStore.rejectedCount(),
    totalUnmatched,
    mappings,
    markdownTable,
    jsonBlob,
    jsonLd,
  };

  debug.log('Export summary generated:', {
    totalConfirmed: summary.totalConfirmed,
    totalAdditionalProperty: summary.totalAdditionalProperty,
    totalDismissedThisSession: summary.totalDismissedThisSession,
    totalUnmatched: summary.totalUnmatched,
  });

  debug.timeEnd('generate-export');

  return summary;
}
