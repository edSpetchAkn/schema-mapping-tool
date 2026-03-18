/**
 * mapping-store.ts — In-memory session state for confirmed and rejected mappings.
 *
 * Seeded on load from the reference entity records fetched by persistence.ts.
 * Acts as a runtime cache — the reference entity is the source of truth, the
 * store is the working copy for the current session.
 *
 * Rejected mappings are session-only and are NOT written to the reference entity.
 * A dismissed attribute will re-appear on next load unless added to
 * CONFIG.EXCLUDED_ATTRIBUTE_CODES.
 */

import type { ConfirmedMapping } from '../types';
import { createDebug } from '../debug';

const debug = createDebug('mapping-store');

/** The in-memory mapping store singleton. */
const store = {
  /** Confirmed mappings keyed by attributeCode — seeded from reference entity on load. */
  confirmed: new Map<string, ConfirmedMapping>(),
  /** Session-only: attribute codes dismissed by the user this session. */
  rejected: new Set<string>(),
};

/**
 * Seeds the store with mappings loaded from the reference entity.
 * Called once on component initialisation. Replaces any existing state.
 *
 * @param mappings - Array of confirmed mappings from the reference entity.
 */
export function seed(mappings: ConfirmedMapping[]): void {
  store.confirmed.clear();
  store.rejected.clear();

  for (const mapping of mappings) {
    store.confirmed.set(mapping.attributeCode, mapping);
  }

  debug.log(`Store seeded with ${store.confirmed.size} confirmed mappings`);
}

/**
 * Adds or updates a confirmed mapping in the store.
 * This is called after a successful saveMapping() to the reference entity.
 *
 * @param mapping - The mapping to confirm.
 */
export function confirm(mapping: ConfirmedMapping): void {
  store.confirmed.set(mapping.attributeCode, mapping);
  // Remove from rejected if it was there
  store.rejected.delete(mapping.attributeCode);
  debug.log(`Confirmed mapping: "${mapping.attributeCode}" → "${mapping.schemaProperty}"`);
}

/**
 * Marks an attribute as rejected (dismissed) for this session.
 * Rejection is session-only — not persisted to the reference entity.
 *
 * @param attributeCode - The PIM attribute code to reject.
 */
export function reject(attributeCode: string): void {
  store.rejected.add(attributeCode);
  debug.log(`Rejected (session-only): "${attributeCode}"`);
}

/**
 * Removes a confirmed mapping from the store.
 * Called when a user clicks "Re-evaluate" — the record has already been deleted
 * from the reference entity by this point.
 *
 * @param attributeCode - The attribute code to remove from confirmed mappings.
 */
export function remove(attributeCode: string): void {
  const existed = store.confirmed.delete(attributeCode);
  debug.log(`Removed confirmed mapping for "${attributeCode}" (was present: ${existed})`);
}

/**
 * Returns all confirmed mappings as an array.
 */
export function getAll(): ConfirmedMapping[] {
  return Array.from(store.confirmed.values());
}

/**
 * Returns a specific confirmed mapping by attribute code, or undefined if not found.
 */
export function getConfirmed(attributeCode: string): ConfirmedMapping | undefined {
  return store.confirmed.get(attributeCode);
}

/**
 * Returns true if this attribute code has a confirmed mapping.
 */
export function isConfirmed(attributeCode: string): boolean {
  return store.confirmed.has(attributeCode);
}

/**
 * Returns true if this attribute code was rejected (dismissed) this session.
 */
export function isRejected(attributeCode: string): boolean {
  return store.rejected.has(attributeCode);
}

/**
 * Returns the count of confirmed mappings.
 */
export function confirmedCount(): number {
  return store.confirmed.size;
}

/**
 * Returns the count of session-only rejections.
 */
export function rejectedCount(): number {
  return store.rejected.size;
}

/**
 * Returns the number of confirmed mappings that are mapped to additionalProperty.
 */
export function additionalPropertyCount(): number {
  let count = 0;
  for (const mapping of store.confirmed.values()) {
    if (mapping.mappedToAdditionalProperty) count++;
  }
  return count;
}
