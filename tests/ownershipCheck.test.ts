import { describe, expect, it } from 'vitest';
import ownership from '../docs/refonte-2026-10/agents/ownership.json' with { type: 'json' };
// @ts-expect-error Node CLI modules intentionally have no TypeScript declarations.
import { globToRegExp, judge, ownerOf } from '../scripts/check-ownership.mjs';

const rules = ownership.rules;
const verdict = (agent: string, files: string[], allow: string[] = []) => judge({ agent, files, rules, allow });

describe('check-ownership', () => {
  it('respecte les zones Codex et Grok, y compris la copie UI prioritaire', () => {
    expect(verdict('codex', ['src/next/ui/Foo.ts'])[0].verdict).toBe('ok');
    expect(verdict('grok', ['src/next/ui/Foo.ts'])[0].verdict).toBe('refused');
    expect(verdict('grok', ['src/next/ui/copy/fr.ts'])[0].verdict).toBe('ok');
    expect(verdict('codex', ['src/next/ui/copy/fr.ts'])[0].verdict).toBe('refused');
    expect(verdict('grok', ['src/next/content/experiences.json'])[0].verdict).toBe('ok');
    expect(verdict('codex', ['src/next/content/experiences.json'])[0].verdict).toBe('refused');
  });

  it('refuse les zones Claude et le moteur historique', () => {
    for (const file of ['src/next/liquid/x.ts', 'src/next/contracts/x.ts']) {
      expect(verdict('codex', [file])[0].verdict).toBe('refused');
      expect(verdict('grok', [file])[0].verdict).toBe('refused');
    }
    for (const agent of ['claude', 'codex', 'grok']) expect(verdict(agent, ['src/main3d.ts'])[0].verdict).toBe('refused');
  });

  it('restreint les tests et les zones autorisées par la fiche', () => {
    expect(verdict('codex', ['tests/nextFoo.test.ts'])[0].verdict).toBe('refused');
    expect(verdict('codex', ['tests/nextFoo.test.ts'], ['tests/nextFoo.test.ts'])[0].verdict).toBe('ok');
    expect(verdict('codex', ['scripts/gpu-lock.mjs', 'scripts/other.mjs'], ['scripts/gpu-lock.mjs']).map((item: { verdict: string }) => item.verdict)).toEqual(['ok', 'refused']);
    expect(verdict('codex', ['docs/refonte-2026-10/agents/ownership.json'], ['docs/refonte-2026-10/agents/ownership.json'])[0].verdict).toBe('ok');
  });

  it('convertit les globs minimaux et choisit la première règle correspondante', () => {
    expect(globToRegExp('src/next/ui/**').test('src/next/ui/Foo.ts')).toBe(true);
    expect(globToRegExp('tests/*.test.ts').test('tests/a/b.test.ts')).toBe(false);
    expect(ownerOf('src/next/ui/copy/fr.ts', rules)).toBe('grok');
  });

  it('transcrit toutes les lignes de propriété du cadre et garde l’ordre spécifique', () => {
    const expected = [
      'src/next/contracts/**', 'src/next/scene-v2/backend.ts', 'src/next/scene-v2/types.ts', 'src/next/scene-v2/codec.ts',
      'src/next/liquid/**', 'src/next/mpm/**', 'src/next/rf20/**', 'src/next/render/core/**', 'src/next/render/fx/**',
      'src/next/runtime/**', 'src/next/water/**', 'src/next/ui/**', 'src/next/ui/copy/**', 'src/next/content/**', 'src/next/tools/**',
      'src/next/audio/**', 'src/next/capture/**', 'src/next/play/**', 'src/next/params/registry*.ts', 'scripts/*.mjs',
      'tests/*.test.ts', 'src/*.ts', 'index.html', 'docs/refonte-2026-10/PLAN-V2.md', 'docs/refonte-2026-10/agents/**',
      'AGENTS.md', 'ROADMAP.md', 'docs/refonte-2026-10/journal/T*.md', 'docs/user/**', '**',
    ];
    expect(rules.map(rule => rule.glob)).toEqual(expect.arrayContaining(expected));
    for (let index = 0; index < rules.length; index += 1) {
      for (let later = index + 1; later < rules.length; later += 1) {
        const sample = rules[later].glob.replaceAll('**', 'sample/path').replaceAll('*', 'sample');
        if (globToRegExp(rules[index].glob).test(sample) && rules[index].glob !== rules[later].glob) {
          throw new Error(`${rules[index].glob} masque ${rules[later].glob}`);
        }
      }
    }
  });
});
