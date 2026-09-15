import { setActionIcon } from './actionIcons';
import { announceAction } from './hudCopy';
import {
  clampAudioVolume,
  createWorkshopAudio,
  type WorkshopAudioHandle,
  type WorkshopAudioWorld,
} from './workshopAudio';

function paintAudioToggle(enabled: boolean): void {
  const btn = document.getElementById('audioToggle');
  btn?.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  if (btn) setActionIcon(btn, 'Son', enabled ? 'volume' : 'mute',
    enabled ? 'Couper le son' : 'Activer le son (désactivé par défaut)');
}

function paintVolume(volume: number): void {
  const slider = document.getElementById('o_audioVol') as HTMLInputElement | null;
  const label = document.getElementById('v_audioVol');
  const pct = Math.round(clampAudioVolume(volume) * 100);
  if (slider) slider.value = String(pct);
  if (label) label.textContent = `${pct} %`;
}

export function installWorkshopAudioBar(signal?: AbortSignal): WorkshopAudioHandle {
  const audio = createWorkshopAudio();
  const prefs = audio.prefs();
  paintAudioToggle(prefs.enabled);
  paintVolume(prefs.volume);

  const opts: AddEventListenerOptions | undefined = signal ? { signal } : undefined;
  document.getElementById('audioToggle')?.addEventListener('click', () => {
    const next = !audio.prefs().enabled;
    audio.setEnabled(next);
    paintAudioToggle(next);
    announceAction(next ? 'Son activé.' : 'Son coupé.');
  }, opts);
  document.getElementById('o_audioVol')?.addEventListener('input', event => {
    const value = Number((event.target as HTMLInputElement).value);
    audio.setVolume(value / 100);
    paintVolume(value / 100);
  }, opts);

  signal?.addEventListener('abort', () => audio.dispose());
  if (typeof window !== 'undefined') {
    window.__workshopAudio = () => ({
      ...audio.prefs(),
      ...audio.cost(),
    });
  }
  return audio;
}

export function syncWorkshopAudio(audio: WorkshopAudioHandle, world: WorkshopAudioWorld): void {
  audio.sync(world);
}
