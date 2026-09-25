import { describe, expect, it } from 'vitest';
import { isButtonLikeKeyboardTarget, isEditableKeyboardTarget, isSceneShortcutSuppressed } from '../src/keyboardTarget';
import { KEYBOARD_STIR_DELTA, resolveKeyboardAction } from '../src/keyboardMap';
import { applyCameraNavIntent2D, applyNumericPlaceIntent2D, pulseAimedStirIntent2D } from '../src/aimedCommands2d';
import { StirCommand2D } from '../src/stirCommand2d';
import { sceneDescription } from '../src/hudCopy';

describe('cibles clavier', () => {
  it('ne traite pas une cible absente comme un champ', () => {
    expect(isEditableKeyboardTarget(null)).toBe(false);
    expect(isButtonLikeKeyboardTarget(null)).toBe(false);
    expect(isSceneShortcutSuppressed(null)).toBe(false);
  });
});

describe('carte G7', () => {
  const base = { mode: '2d' as const, swim: false, hasSelection: false, paused: false };

  it('agite, place, recentre et n’envoie rien depuis Nager vers D', () => {
    expect(resolveKeyboardAction({ code: 'KeyG', repeat: false, shiftKey: false }, base)).toEqual({
      type: 'stir', dx: KEYBOARD_STIR_DELTA, dy: 0,
    });
    expect(resolveKeyboardAction({ code: 'KeyD', repeat: false, shiftKey: false }, base).type).toBe('place');
    expect(resolveKeyboardAction({ code: 'KeyZ', repeat: false, shiftKey: false }, base).type).toBe('recenter');
    expect(resolveKeyboardAction({ code: 'KeyO', repeat: false, shiftKey: false }, base)).toEqual({ type: 'place', object: 'rock' });
    expect(resolveKeyboardAction({ code: 'KeyL', repeat: false, shiftKey: false }, base)).toEqual({ type: 'place', object: 'light' });
    expect(resolveKeyboardAction({ code: 'KeyP', repeat: false, shiftKey: false }, { ...base, mode: '3d' }).type).toBe('place');
    expect(resolveKeyboardAction({ code: 'KeyD', repeat: false, shiftKey: false }, { ...base, mode: '3d', swim: true }).type).toBe('swim-keys');
    expect(resolveKeyboardAction({ code: 'KeyB', repeat: false, shiftKey: false }, { ...base, mode: '3d', swim: true }).type).toBe('ignore');
  });

  it('déplace ou tourne l’objet sélectionné, sinon cadre la vue', () => {
    expect(resolveKeyboardAction({ code: 'ArrowRight', repeat: false, shiftKey: false }, { ...base, hasSelection: true })).toMatchObject({ type: 'nudge', dx: 12 });
    expect(resolveKeyboardAction({ code: 'ArrowRight', repeat: false, shiftKey: true }, { ...base, hasSelection: true }).type).toBe('rotate');
    expect(resolveKeyboardAction({ code: 'ArrowLeft', repeat: false, shiftKey: false }, base)).toMatchObject({ type: 'pan-view', dx: -48 });
    expect(resolveKeyboardAction({ code: 'Escape', repeat: false, shiftKey: false }, base).type).toBe('escape');
    expect(resolveKeyboardAction({ code: 'KeyT', repeat: false, shiftKey: false }, { ...base, hasSelection: true }).type).toBe('focus');
  });

  it('Cmd/Ctrl+Z annule, Z seul recentre, Cmd+D duplique si sélection', () => {
    expect(resolveKeyboardAction({ code: 'KeyZ', repeat: false, shiftKey: false, metaKey: true }, base).type).toBe('undo');
    expect(resolveKeyboardAction({ code: 'KeyZ', repeat: false, shiftKey: true, ctrlKey: true }, base).type).toBe('redo');
    expect(resolveKeyboardAction({ code: 'KeyY', repeat: false, shiftKey: false, ctrlKey: true }, base).type).toBe('redo');
    expect(resolveKeyboardAction({ code: 'KeyZ', repeat: false, shiftKey: false }, base).type).toBe('recenter');
    expect(resolveKeyboardAction({ code: 'KeyD', repeat: false, shiftKey: false, metaKey: true }, { ...base, hasSelection: true }).type).toBe('duplicate');
    expect(resolveKeyboardAction({ code: 'KeyD', repeat: false, shiftKey: false, metaKey: true }, base).type).toBe('ignore');
    expect(resolveKeyboardAction({ code: 'KeyD', repeat: false, shiftKey: false }, base).type).toBe('place');
    expect(resolveKeyboardAction({ code: 'KeyZ', repeat: false, shiftKey: false, metaKey: true }, { ...base, mode: '3d', swim: true }).type).toBe('undo');
  });
});

describe('commandes visées', () => {
  it('agite au point visé via StirCommand2D', () => {
    const stir = new StirCommand2D();
    pulseAimedStirIntent2D(stir, { kind: 'stir', x: 40, y: 80, dx: 12, dy: 0, radius: 20 });
    expect(stir.isLive).toBe(false);
    const tick = stir.consume(1 / 60, 1);
    expect(tick.impulse[0]).toBeGreaterThan(0);
    expect(tick.active).toBe(true);
    stir.abort();
  });

  it('place et cadre sans toucher l’accumulateur d’agitation', () => {
    const drops: string[] = [];
    applyNumericPlaceIntent2D({ kind: 'place', object: 'duck', x: 10, y: 20 }, (object, x, y) => {
      drops.push(`${object}:${x}:${y}`);
    });
    expect(drops).toEqual(['duck:10:20']);
    const view = applyCameraNavIntent2D({ panX: 0, panY: 0, zoom: 1 }, { kind: 'camera', panX: -48, recenter: true });
    expect(view.panX).toBe(-48);
    expect(view.recenter).toBe(true);
  });
});

describe('description de scène', () => {
  it('reste courte, sans compte de particules', () => {
    const text = sceneDescription({
      mode: '3d', objectCount: 2, selected: 'Canard', tool: 'interact', paused: true,
    });
    expect(text).toContain('Bassin 3D');
    expect(text).toContain('2 objets');
    expect(text).toContain('Canard');
    expect(text).toContain('pause');
    expect(text).not.toMatch(/particule|PBF|SSFR/i);
  });

  it('compte le canard unique sans attendre la pause', () => {
    expect(sceneDescription({
      mode: '3d', objectCount: 1, selected: null, tool: 'interact', paused: false,
    })).toBe('Bassin 3D, 1 objet.');
    expect(sceneDescription({
      mode: '3d', objectCount: 0, selected: null, tool: 'interact', paused: false,
    })).toBe('Bassin 3D, aucun objet.');
  });
});
