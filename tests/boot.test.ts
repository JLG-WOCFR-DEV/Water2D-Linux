import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  bootFocusTarget,
  experienceLabel,
  shouldSkipBootMenu,
  shouldShowDebugOverlay,
} from '../src/boot';

describe('menu de démarrage', () => {
  it('affiche le menu sur une URL nue', () => {
    expect(shouldSkipBootMenu('')).toBeNull();
    expect(shouldSkipBootMenu('?force')).toBeNull();
    expect(shouldSkipBootMenu('?pcount=800')).toBeNull();
  });

  it('saute le menu pour les flags d auto-test et de mode', () => {
    expect(shouldSkipBootMenu('?mode=3d')).toBe('pbf');
    expect(shouldSkipBootMenu('?mode=pbf')).toBe('pbf');
    expect(shouldSkipBootMenu('?mode=flex')).toBe('flex');
    expect(shouldSkipBootMenu('?mode=2d')).toBe('2d');
    expect(shouldSkipBootMenu('?selftest=60')).toBe('2d');
    expect(shouldSkipBootMenu('?mode=3d&selftest=90')).toBe('pbf');
    expect(shouldSkipBootMenu('?bisect')).toBe('pbf');
    expect(shouldSkipBootMenu('?cpu')).toBe('2d');
    expect(shouldSkipBootMenu('?experience=float')).toBe('2d');
    expect(shouldSkipBootMenu('?experience=dam&mode=3d')).toBe('2d');
    expect(shouldSkipBootMenu('?experience=waves')).toBe('2d');
    expect(shouldSkipBootMenu('?experience=unknown')).toBeNull();
    expect(shouldSkipBootMenu('?scene=calm')).toBe('2d');
    expect(shouldSkipBootMenu('?scene=flow')).toBe('2d');
    expect(shouldSkipBootMenu('?scene=dam')).toBeNull();
    expect(shouldSkipBootMenu('?experience=float&scene=flow')).toBe('2d');
  });

  it('masque les traces de développement hors diagnostic', () => {
    expect(shouldShowDebugOverlay('')).toBe(false);
    expect(shouldShowDebugOverlay('?mode=pbf')).toBe(false);
    expect(shouldShowDebugOverlay('?debug')).toBe(true);
    expect(shouldShowDebugOverlay('?selftest=60')).toBe(true);
    expect(shouldShowDebugOverlay('?bisect')).toBe(true);
  });

  it('nomme les expériences C1 sans confondre route et libellé', () => {
    expect(experienceLabel('pbf')).toBe('Bassin 3D');
    expect(experienceLabel('2d')).toBe('Eau 2D');
    expect(experienceLabel('flex')).toBe('Eau + objets');
  });

  it('place le focus une fois par transition, pas à chaque frame', () => {
    expect(bootFocusTarget({ phase: 'loading', bootPresent: true })).toBe('boot-status');
    expect(bootFocusTarget({ phase: 'loading', bootPresent: false })).toBe('loadMessage');
    expect(bootFocusTarget({ phase: 'running', bootPresent: false })).toBe('c');
    expect(bootFocusTarget({ phase: 'error', bootPresent: false, retryVisible: true })).toBe('retryLoad');
    expect(bootFocusTarget({ phase: 'error', bootPresent: false, retryVisible: false })).toBe('loadMessage');
  });
});

describe('accueil C1', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const bootSrc = readFileSync(new URL('../src/boot.ts', import.meta.url), 'utf8');

  it('est une page de choix, pas un dialogue sur une simulation', () => {
    expect(html).toMatch(/<main id="boot"/);
    expect(html).not.toMatch(/id="boot"[^>]*aria-modal/);
    expect(html).not.toMatch(/<main id="boot"[^>]*role="dialog"/);
    expect(html).not.toMatch(/id="boot"[^>]*role="dialog"/);
    expect(html).toContain('id="boot2d"');
    expect(html).toContain('id="boot3d"');
    expect(html).toContain('id="bootflex"');
    expect(html).toContain("Jouez avec l'eau");
    expect(html).toContain('Agitez la surface, ajoutez un objet et observez ce qui se passe.');
    expect(html).toContain('Bassin 3D');
    expect(html).toContain("Un bac à explorer, au-dessus et sous l'eau, avec un canard.");
    expect(html).toContain('Eau 2D');
    expect(html).toContain('Une coupe du bac pour jouer avec les courants, de profil.');
    expect(html).toContain('Eau + objets');
    expect(html).toContain('id="boot-compare"');
    expect(html).toContain('une coupe de profil, un bac 3D à visiter');
    expect(html).toContain("L'eau pousse et porte les objets.");
    expect(html).not.toContain('Ici vous les ajoutez');
    expect(html).toContain('id="bootPreviewImg"');
    expect(html).toContain('assets/boot/bassin-preview.jpg');
    expect(html).toContain('id="bootPreviewRetry"');
    expect(html).toMatch(/<details id="boot-guided"/);
    expect(html).toContain('Ouvrir le bassin');
    expect(html).toContain('Ouvrir la 2D');
    expect(html).toContain('Ouvrir Eau + objets');
    expect(html).toContain('Détails techniques');
    expect(html).toContain('id="boot-tech"');
    expect(html).toContain('id="bootHome"');
    expect(html).toContain('id="bootFloat"');
    expect(html).toContain('Flotte ou coule');
  });

  it('n importe pas GPU ni shaders avant un choix explicite', () => {
    expect(bootSrc).not.toMatch(/^import .+ from '\.\/main/m);
    expect(bootSrc).not.toMatch(/^import .+ from '\.\/main3d/m);
    expect(bootSrc).toContain("await import('./main3d')");
    expect(bootSrc).toContain("await import('./main')");
    expect(bootSrc).toContain("applyBootFocus('running')");
  });
});
