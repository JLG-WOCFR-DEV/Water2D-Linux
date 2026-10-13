import type { WaterRuntime } from '../water/runtime';

/** DOM-backed inspection, available only with the explicit dev audit URL. No production controls. */
export function attachWaterAudit(runtime: WaterRuntime): () => void {
  const region = document.createElement('section'); region.className = 'ui-water-audit'; region.setAttribute('aria-label', 'Diagnostic GPU de développement');
  const button = document.createElement('button'); button.type = 'button'; button.className = 'ui-button ui-secondary'; button.textContent = 'Lire le GPU';
  const output = document.createElement('pre'); output.id = 'water-audit-result'; output.className = 'ui-sr-only';
  const probe = document.createElement('button'); probe.type = 'button'; probe.className = 'ui-button ui-secondary'; probe.textContent = 'Tester le piston · 2 s';
  const body = document.createElement('button'); body.type = 'button'; body.className = 'ui-button ui-secondary'; body.textContent = 'Tester eau → boule · 2 s';
  const gravity = document.createElement('button'); gravity.type = 'button'; gravity.className = 'ui-button ui-secondary'; gravity.textContent = 'Tester gravité · 0,5 s';
  gravity.onclick = async () => {
    if (gravity.disabled) return; gravity.disabled = body.disabled = probe.disabled = button.disabled = true; output.textContent = '';
    try { output.textContent = JSON.stringify(await runtime.diagnostics('gravity-field')); }
    catch (error) { output.textContent = JSON.stringify({ error: String(error) }); }
    finally { gravity.disabled = body.disabled = probe.disabled = button.disabled = false; }
  };
  body.onclick = async () => {
    if (body.disabled) return; body.disabled = probe.disabled = button.disabled = true; output.textContent = '';
    try { output.textContent = JSON.stringify(await runtime.diagnostics('body-wave')); }
    catch (error) { output.textContent = JSON.stringify({ error: String(error) }); }
    finally { body.disabled = probe.disabled = button.disabled = false; }
  };
  probe.onclick = async () => {
    if (probe.disabled) return; probe.disabled = button.disabled = true; output.textContent = '';
    try { output.textContent = JSON.stringify(await runtime.diagnostics(true)); }
    catch (error) { output.textContent = JSON.stringify({ error: String(error) }); }
    finally { probe.disabled = button.disabled = false; }
  };
  button.onclick = async () => {
    if (button.disabled) return; button.disabled = true;
    try { output.textContent = JSON.stringify(await runtime.diagnostics()); }
    catch (error) { output.textContent = JSON.stringify({ error: String(error) }); }
    finally { button.disabled = false; }
  };
  region.style.display = 'flex'; region.style.flexWrap = 'wrap'; region.style.maxWidth = 'calc(100vw - 32px)';
  region.append(button, probe, body, gravity, output); document.body.append(region);
  return () => region.remove();
}
