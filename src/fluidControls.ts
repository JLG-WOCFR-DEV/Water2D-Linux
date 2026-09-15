export interface FluidControlState {
  particles: boolean;
  view: string;
  paused: boolean;
  busy: boolean;
}

/** The visible bar delegates to the current scene; it never owns simulation state. */
export function installFluidControls(options: {
  mode: '2d' | '3d';
  state: () => FluidControlState;
  change: (view: string, particles: boolean) => void | Promise<void>;
  splash: () => void;
  signal?: AbortSignal;
}): { sync: () => void } {
  const water = document.getElementById('fluidWater') as HTMLButtonElement;
  const particles = document.getElementById('fluidParticles') as HTMLButtonElement;
  const splash = document.getElementById('fluidSplash') as HTMLButtonElement;
  const select = document.getElementById('fluidDebug') as HTMLSelectElement;
  const label = document.getElementById('fluidDebugLabel')!;
  const feedback = document.getElementById('fluidFeedback')!;
  const final = options.mode === '2d' ? 'liq' : 'final';
  const views = options.mode === '2d'
    ? [[final, 'Surface'], ['fieldNormals', 'Normales du champ'], ['surfaceDepth2', 'Profondeur sous surface'], ['fieldDensity', 'Densité du champ 2D']]
    : [[final, 'Surface'], ['normals', 'Normales'], ['filteredDepth', 'Profondeur'], ['thickness', 'Épaisseur']];
  select.replaceChildren(...views.map(([value, text]) => new Option(text, value)));
  feedback.textContent = '';
  let changing = false;
  let restoreSplashFocus = false;
  let lastView = final;
  const sync = () => {
    const state = options.state();
    if (!state.particles) lastView = state.view;
    const extra = select.querySelector('option[data-extra]');
    extra?.remove();
    if (!views.some(([value]) => value === lastView)) {
      const expert = document.querySelector<HTMLSelectElement>('#o_view')?.selectedOptions[0]?.textContent;
      const opt = new Option(expert || 'Diagnostic du laboratoire', lastView);
      opt.dataset.extra = 'true'; select.append(opt);
    }
    select.value = lastView;
    water.setAttribute('aria-pressed', String(!state.particles));
    particles.setAttribute('aria-pressed', String(state.particles));
    label.hidden = state.particles;
    water.disabled = particles.disabled = select.disabled = changing || state.busy;
    splash.disabled = state.paused || changing || state.busy;
    splash.title = state.paused ? 'Splash — reprenez la simulation pour soulever l’eau' : 'Splash — soulever l’eau au centre du bac';
    if (restoreSplashFocus && !splash.disabled) {
      restoreSplashFocus = false;
      if (document.activeElement === document.body) splash.focus();
    }
    if (state.paused) restoreSplashFocus = false;
  };
  const change = async (value: string, showParticles: boolean, initiator: HTMLElement) => {
    if (changing || options.state().busy) return;
    changing = true; sync();
    try { await options.change(value, showParticles); }
    catch (error) { if (!options.signal?.aborted) feedback.textContent = error instanceof Error ? error.message : String(error); }
    finally {
      changing = false;
      if (!options.signal?.aborted) {
        sync();
        if (document.activeElement === document.body || document.activeElement === initiator) initiator.focus();
      }
    }
  };
  const so = options.signal ? { signal: options.signal } : undefined;
  water.addEventListener('click', () => { void change(lastView, false, water); }, so);
  particles.addEventListener('click', () => { void change(lastView, true, particles); }, so);
  select.addEventListener('change', () => { void change(select.value, false, select); }, so);
  splash.addEventListener('click', () => {
    if (options.state().paused || options.state().busy) return;
    restoreSplashFocus = document.activeElement === splash;
    options.splash(); feedback.textContent = 'Splash'; sync();
  }, so);
  options.signal?.addEventListener('abort', () => {
    water.disabled = particles.disabled = select.disabled = splash.disabled = true;
  }, { once: true });
  sync();
  return { sync };
}
