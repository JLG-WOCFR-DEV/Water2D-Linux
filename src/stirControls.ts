/** One radius setting shared with the laboratory; strength belongs to this scene. */
export function installStirControls(signal?: AbortSignal): { strength: () => number } {
  const radius = document.getElementById('fluidStirRadius') as HTMLInputElement;
  const native = document.getElementById('o_mR') as HTMLInputElement;
  const radiusValue = document.getElementById('fluidStirRadiusValue')!;
  const force = document.getElementById('fluidStirForce') as HTMLInputElement;
  const forceValue = document.getElementById('fluidStirForceValue')!;
  const so = signal ? { signal } : undefined;
  let strength = 1;
  const syncRadius = () => {
    radius.value = native.value;
    radiusValue.textContent = native.value;
    radius.setAttribute('aria-valuetext', `${native.value} unités de rayon`);
  };
  radius.min = native.min; radius.max = native.max; radius.step = native.step;
  radius.disabled = force.disabled = false;
  force.value = '100'; forceValue.textContent = '100 %';
  radius.addEventListener('input', () => {
    native.value = radius.value; native.dispatchEvent(new Event('input', { bubbles: true }));
    syncRadius();
  }, so);
  native.addEventListener('input', syncRadius, so);
  force.addEventListener('input', () => {
    strength = Number(force.value) / 100;
    forceValue.textContent = `${force.value} %`;
    force.setAttribute('aria-valuetext', `${force.value} %`);
  }, so);
  signal?.addEventListener('abort', () => { radius.disabled = force.disabled = true; }, { once: true });
  syncRadius(); return { strength: () => strength };
}
