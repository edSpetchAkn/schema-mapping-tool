/**
 * setup-status.ts — Renders first-time setup progress, configuration errors,
 * and permission error messages.
 *
 * Called by main.ts before the main app is shown, and during entity creation.
 */

import type { SetupResult, LoadingStep } from '../types';

// Akeneo brand palette
const COLORS = {
  primary: '#5C4F8F',
  success: '#3EA17D',
  warning: '#E07F00',
  error: '#CC1A1A',
  neutral: '#F5F5F5',
  text: '#1D1D1B',
  border: '#D9D9D9',
};

const BASE_STYLE = `
  font-family: system-ui, -apple-system, sans-serif;
  color: ${COLORS.text};
  max-width: 640px;
  margin: 80px auto;
  padding: 32px;
  background: #fff;
  border-radius: 8px;
  box-shadow: 0 2px 16px rgba(0,0,0,0.08);
`;

/**
 * Renders a fatal configuration error — missing or empty mappingEntityCode.
 * Halts the component; no further rendering should occur.
 *
 * @param container - The root DOM container.
 */
export function renderConfigError(container: HTMLElement): void {
  container.innerHTML = '';
  const el = document.createElement('div');
  el.setAttribute('style', BASE_STYLE);
  el.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px;">
      <span style="font-size:24px;">⚠️</span>
      <h2 style="margin:0;font-size:18px;color:${COLORS.error};">Configuration Required</h2>
    </div>
    <p style="margin:0 0 16px;line-height:1.6;">
      The custom variable <code style="background:${COLORS.neutral};padding:2px 6px;border-radius:4px;font-size:13px;">mappingEntityCode</code>
      is not set. The Schema.org Mapping Tool cannot start without it.
    </p>
    <div style="background:${COLORS.neutral};border-radius:6px;padding:16px;margin-bottom:16px;">
      <strong>To fix this:</strong>
      <ol style="margin:8px 0 0;padding-left:20px;line-height:1.8;">
        <li>In the Akeneo PIM, go to <strong>System → System Customization → UI Extensions</strong></li>
        <li>Find the <em>Schema.org Mapping Tool</em> extension</li>
        <li>In the <strong>Custom Variables</strong> section, add a variable named <code style="background:#e8e8e8;padding:1px 5px;border-radius:3px;">mappingEntityCode</code></li>
        <li>Set its value to a valid reference entity code, e.g. <code style="background:#e8e8e8;padding:1px 5px;border-radius:3px;">schema_org_mapping</code></li>
        <li>Save and reload the page</li>
      </ol>
    </div>
    <p style="margin:0;font-size:13px;color:#666;">
      The reference entity will be created automatically on first load if it does not already exist.
    </p>
  `;
  container.appendChild(el);
}

/**
 * Renders setup error with details and manual steps required.
 *
 * @param container - The root DOM container.
 * @param result - The SetupResult with status 'error'.
 * @param entityCode - The reference entity code that failed to create.
 */
export function renderSetupError(
  container: HTMLElement,
  result: SetupResult,
  entityCode: string
): void {
  container.innerHTML = '';
  const el = document.createElement('div');
  el.setAttribute('style', BASE_STYLE);
  el.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px;">
      <span style="font-size:24px;">❌</span>
      <h2 style="margin:0;font-size:18px;color:${COLORS.error};">Reference Entity Setup Failed</h2>
    </div>
    <p style="margin:0 0 12px;line-height:1.6;">
      The component tried to create the reference entity
      <code style="background:${COLORS.neutral};padding:2px 6px;border-radius:4px;">${entityCode}</code>
      but encountered an error.
    </p>
    <div style="background:#fff5f5;border:1px solid #ffc5c5;border-radius:6px;padding:12px;margin-bottom:16px;font-family:monospace;font-size:13px;word-break:break-word;">
      ${escapeHtml(result.error ?? 'Unknown error')}
    </div>
    <div style="background:${COLORS.neutral};border-radius:6px;padding:16px;">
      <strong>Most likely cause:</strong> Your PIM user account does not have the
      <code style="background:#e8e8e8;padding:1px 5px;border-radius:3px;">pim_api_reference_entity_edit</code> permission.
      <br/><br/>
      <strong>Manual setup steps:</strong>
      <ol style="margin:8px 0 0;padding-left:20px;line-height:1.8;">
        <li>Ask a PIM administrator to create a reference entity with code <strong>${escapeHtml(entityCode)}</strong></li>
        <li>Add the required text/number attributes listed in the README (Section: Persistence Architecture)</li>
        <li>Reload this page once the entity exists</li>
      </ol>
    </div>
  `;
  container.appendChild(el);
}

/**
 * Renders a loading progress indicator with per-step status.
 * Returns an updater function that can be called to update individual step states.
 *
 * @param container - The root DOM container.
 * @param steps - Initial loading steps to display.
 * @returns A function to update a step's status and re-render.
 */
export function renderLoadingSteps(
  container: HTMLElement,
  steps: LoadingStep[]
): (id: string, status: LoadingStep['status'], error?: string) => void {
  container.innerHTML = '';
  const wrapper = document.createElement('div');
  wrapper.setAttribute('style', BASE_STYLE);

  wrapper.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:24px;">
      <div style="width:20px;height:20px;border:3px solid ${COLORS.primary};border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;"></div>
      <h2 style="margin:0;font-size:18px;color:${COLORS.primary};">Initialising Schema.org Mapping Tool...</h2>
    </div>
    <style>@keyframes spin{to{transform:rotate(360deg)}}</style>
    <div id="schema-steps"></div>
  `;

  container.appendChild(wrapper);
  const stepsContainer = wrapper.querySelector('#schema-steps')!;

  function renderStepsList(currentSteps: LoadingStep[]): void {
    stepsContainer.innerHTML = currentSteps.map(step => {
      let icon = '⏳';
      let color = '#666';
      if (step.status === 'loading') { icon = '⟳'; color = COLORS.primary; }
      if (step.status === 'done') { icon = '✓'; color = COLORS.success; }
      if (step.status === 'error') { icon = '✗'; color = COLORS.error; }

      return `
        <div style="display:flex;align-items:flex-start;gap:12px;padding:8px 0;border-bottom:1px solid ${COLORS.border};">
          <span style="color:${color};font-weight:bold;min-width:16px;text-align:center;">${icon}</span>
          <div>
            <span style="color:${color};">${escapeHtml(step.label)}</span>
            ${step.error ? `<div style="font-size:12px;color:${COLORS.error};margin-top:4px;">${escapeHtml(step.error)}</div>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  renderStepsList(steps);

  return (id: string, status: LoadingStep['status'], error?: string) => {
    const step = steps.find(s => s.id === id);
    if (step) {
      step.status = status;
      if (error !== undefined) step.error = error;
      renderStepsList(steps);
    }
  };
}

/**
 * Renders the "First-time setup" creation banner (non-blocking, shown briefly).
 *
 * @param container - The root DOM container.
 * @param entityCode - The entity code that was created.
 */
export function renderSetupSuccess(container: HTMLElement, entityCode: string): void {
  const banner = document.createElement('div');
  banner.setAttribute('style', `
    background: #f0faf5;
    border: 1px solid ${COLORS.success};
    border-radius: 6px;
    padding: 12px 16px;
    margin-bottom: 16px;
    display: flex;
    align-items: center;
    gap: 10px;
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 14px;
    color: ${COLORS.text};
  `);
  banner.innerHTML = `
    <span style="color:${COLORS.success};font-size:18px;">✓</span>
    <span>
      <strong>First-time setup complete.</strong>
      Reference entity <code style="background:#e8f5ef;padding:1px 5px;border-radius:3px;">${escapeHtml(entityCode)}</code>
      and its attributes were created successfully.
    </span>
  `;
  container.insertBefore(banner, container.firstChild);

  // Auto-dismiss after 5 seconds
  setTimeout(() => banner.remove(), 5000);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
