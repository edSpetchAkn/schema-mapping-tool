/**
 * main.ts — Entry point for the Schema.org Attribute Discovery & Mapping Tool.
 *
 * Orchestrates the full initialisation lifecycle:
 *   1. Read custom variables from PIM.custom_variables
 *   2. Validate mappingEntityCode — halt with config error if absent
 *   3. Ensure reference entity exists (create if needed)
 *   4. Load previously confirmed mappings from reference entity → seed MappingStore
 *   5. Fetch attributes + families + options in parallel
 *   6. Run fuzzy matching engine
 *   7. Render the full UI
 *
 * EXTENSION POSITION ASSUMPTION:
 *   This component uses position `pim.activity.navigation.tab` as specified.
 *   If the actual SDK uses a different position string for standalone navigation pages
 *   (e.g. `pim.menu.item`, `pim.page.custom`), update the registration call below.
 *   The component is designed to be mounted into any full-page container element.
 *
 * MOUNTING ASSUMPTION:
 *   The Extension SDK mounts the component by providing a container element.
 *   We look for the container in the following order:
 *     1. An element matching the SDK's registration callback (if using SDK API)
 *     2. An element with id `root` (conventional for single-page apps)
 *     3. `document.body` as last resort
 *   When integrating with the actual Akeneo Extension SDK, replace the mount
 *   logic with the SDK's `onMount` callback pattern.
 */

import { readCustomVariables } from './config';
import { ensureReferenceEntityExists, loadConfirmedMappings } from './api/persistence';
import { fetchAllAttributes } from './api/attribute-fetcher';
import { fetchAllFamilies } from './api/family-fetcher';
import { fetchAllSelectOptions } from './api/option-fetcher';
import { runFuzzyMatching } from './matching/fuzzy-matcher';
import * as MappingStore from './state/mapping-store';
import { renderApp, renderEmptyState } from './renderer/app';
import {
  renderConfigError,
  renderSetupError,
  renderSetupSuccess,
  renderLoadingSteps,
} from './renderer/setup-status';
import { createDebug } from './debug';
import type { AppState, LoadingStep, MatchSuggestion } from './types';

const debug = createDebug('main');

// ---------------------------------------------------------------------------
// Component Initialisation
// ---------------------------------------------------------------------------

/**
 * Resolves the root container element for the component.
 * Tries #root first, then document.body.
 */
function getRootContainer(): HTMLElement {
  return (
    document.getElementById('root') ??
    document.querySelector('[data-schema-mapper-root]') ??
    document.body
  );
}

/**
 * Main initialisation function. Called on DOMContentLoaded.
 */
async function init(): Promise<void> {
  debug.time('full-init');
  debug.log('Schema.org Mapping Tool starting...');

  const container = getRootContainer();

  // -----------------------------------------------------------
  // Step 1: Read and validate custom variables
  // -----------------------------------------------------------
  const customVars = readCustomVariables();

  if (!customVars.mappingEntityCode) {
    debug.error('mappingEntityCode custom variable is not set — halting');
    renderConfigError(container);
    return;
  }

  const { mappingEntityCode } = customVars;
  debug.log(`Using reference entity: "${mappingEntityCode}"`);

  // -----------------------------------------------------------
  // Step 2: Show loading indicator
  // -----------------------------------------------------------
  const loadingSteps: LoadingStep[] = [
    { id: 'entity', label: 'Checking reference entity for persisted mappings...', status: 'loading' },
    { id: 'mappings', label: 'Loading previously confirmed mappings...', status: 'pending' },
    { id: 'attributes', label: 'Fetching PIM attribute catalogue...', status: 'pending' },
    { id: 'families', label: 'Fetching PIM families...', status: 'pending' },
    { id: 'matching', label: 'Running fuzzy match engine...', status: 'pending' },
  ];

  const updateStep = renderLoadingSteps(container, loadingSteps);

  // -----------------------------------------------------------
  // Step 3: Ensure reference entity exists
  // -----------------------------------------------------------
  let setupResult;
  try {
    setupResult = await ensureReferenceEntityExists(mappingEntityCode);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    debug.error('Unexpected error during entity setup:', message);
    renderSetupError(container, { status: 'error', error: message }, mappingEntityCode);
    return;
  }

  if (setupResult.status === 'error') {
    renderSetupError(container, setupResult, mappingEntityCode);
    return;
  }

  updateStep('entity', 'done');

  // -----------------------------------------------------------
  // Step 4: Load confirmed mappings
  // -----------------------------------------------------------
  updateStep('mappings', 'loading');
  let confirmedMappings;
  try {
    confirmedMappings = await loadConfirmedMappings(mappingEntityCode);
    MappingStore.seed(confirmedMappings);
    updateStep('mappings', 'done');
    debug.log(`Seeded MappingStore with ${confirmedMappings.length} confirmed mappings`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    debug.error('Failed to load confirmed mappings:', message);
    // Non-fatal — proceed with empty confirmed mappings
    MappingStore.seed([]);
    updateStep('mappings', 'error', `Could not load existing mappings: ${message}. Proceeding without them.`);
  }

  // -----------------------------------------------------------
  // Step 5: Fetch attributes + families + options in parallel
  // -----------------------------------------------------------
  updateStep('attributes', 'loading');
  updateStep('families', 'loading');

  let attributes;
  let familyResult;

  try {
    // Attributes and families can be fetched in parallel
    [attributes, familyResult] = await Promise.all([
      fetchAllAttributes(),
      fetchAllFamilies(),
    ]);
    updateStep('attributes', 'done');
    updateStep('families', 'done');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    debug.error('Critical fetch failure:', message);
    // If we can't get the attribute catalogue at all, the tool is non-functional
    updateStep('attributes', 'error', message);
    updateStep('families', 'error', 'Fetch aborted due to attribute fetch failure');
    return;
  }

  // Fetch options in background (best-effort, non-blocking for the main flow)
  // Option labels are not currently used in the fuzzy matcher directly,
  // but this fetch is included as specified and can be extended in Phase 2.
  fetchAllSelectOptions(attributes).catch(err => {
    debug.error('Background option fetch failed:', err);
  });

  // -----------------------------------------------------------
  // Step 6: Run fuzzy matching
  // -----------------------------------------------------------
  updateStep('matching', 'loading');

  const confirmedCodes = new Set(MappingStore.getAll().map(m => m.attributeCode));

  let suggestions: MatchSuggestion[];
  try {
    suggestions = runFuzzyMatching(
      attributes,
      familyResult.attributeFamilyMap,
      confirmedCodes
    );
    updateStep('matching', 'done');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    debug.error('Fuzzy matching threw an error:', message);
    updateStep('matching', 'error', `Matching failed: ${message}`);
    // Recover with empty suggestions
    suggestions = [];
  }

  // -----------------------------------------------------------
  // Step 7: Render the full UI
  // -----------------------------------------------------------
  debug.log('All init steps complete — rendering app...');
  debug.timeEnd('full-init');

  if (attributes.length === 0) {
    renderEmptyState(container);
    return;
  }

  const appState: AppState = {
    mappingEntityCode,
    attributes,
    families: familyResult.families,
    attributeFamilyMap: familyResult.attributeFamilyMap,
    suggestions,
    selectedFamilies: new Set(),
    currentPage: 0,
    loadingSteps,
    isInitialised: true,
    fatalError: null,
  };

  renderApp(container, appState);

  // Show first-time setup success banner if the entity was just created
  if (setupResult.status === 'created') {
    renderSetupSuccess(container, mappingEntityCode);
  }

  debug.log('App rendered successfully');
  debug.log('Summary:', {
    attributes: attributes.length,
    families: familyResult.families.length,
    confirmedMappings: MappingStore.confirmedCount(),
    suggestions: suggestions.filter(s => s.topMatch !== null).length,
    unmatched: suggestions.filter(s => s.topMatch === null).length,
  });
}

// ---------------------------------------------------------------------------
// SDK Registration & Mount
// ---------------------------------------------------------------------------

/**
 * ASSUMPTION: The Akeneo Extension SDK fires DOMContentLoaded (or an equivalent
 * lifecycle event) when the custom component's container is ready.
 *
 * For Akeneo Custom Components (Advanced Extensions):
 *   - The extension is registered in the PIM admin with position `pim.activity.navigation.tab`
 *   - The SDK loads this bundle as a <script> tag inside the extension's iframe/page
 *   - The bundle's IIFE executes and registers via DOMContentLoaded
 *
 * If the SDK provides an explicit `onMount(callback)` or `register({ onMount })` API,
 * replace the DOMContentLoaded listener below with the SDK's registration call.
 * Example (hypothetical SDK API):
 *   window.akeneoExtensionSDK?.register({
 *     position: 'pim.activity.navigation.tab',
 *     label: CONFIG.COMPONENT_LABEL,
 *     onMount: (container) => { init(container); }
 *   });
 */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    init().catch(err => {
      console.error('[SCHEMA-MAPPER] Fatal unhandled error during init:', err);
      const container = getRootContainer();
      container.innerHTML = `
        <div style="
          font-family: system-ui, sans-serif;
          color: #CC1A1A;
          padding: 32px;
          max-width: 600px;
          margin: 80px auto;
          background: #fff5f5;
          border: 1px solid #ffc5c5;
          border-radius: 8px;
        ">
          <h2 style="margin: 0 0 12px;">Schema.org Mapping Tool — Fatal Error</h2>
          <p style="margin: 0;font-family:monospace;font-size:13px;">${String(err)}</p>
          <p style="margin:12px 0 0;font-size:13px;color:#555;">
            Please check the browser console for details and ensure the extension is
            correctly configured with the required custom variables.
          </p>
        </div>
      `;
    });
  });
} else {
  // Document already loaded (e.g. SDK injected the script after DOMContentLoaded)
  init().catch(err => {
    console.error('[SCHEMA-MAPPER] Fatal unhandled error during init:', err);
  });
}
