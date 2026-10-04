#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compareRuns } from './baselineCore.mjs';

const target = 'docs/refonte-2026-10/baseline';
const dirs = [1, 2].map(run => `output/refonte-w0/baseline/run-${run}`);
const runs = dirs.map(dir => JSON.parse(readFileSync(path.join(dir, 'run.json'), 'utf8')));
if (runs.some(run => !run.finishedAt || run.sourceChanges.length || run.frames !== 600)) throw new Error('Incomplete or changed-source run');
const sourceSets = Object.fromEntries(runs.map(run => [String(run.run), run.sources]));
const sourceDifferences = Object.keys(runs[0].sources).filter(file => runs[0].sources[file] !== runs[1].sources[file]);
if (sourceDifferences.length) throw new Error('Both measurements must use the same sources');
mkdirSync(path.join(target, 'images'), { recursive: true });
mkdirSync(path.join(target, 'ui'), { recursive: true });
const selectedUi = ['2d-vague', '2d-objets', '3d-repos', '3d-nage', '3d-nuit', 'flex-ballon'];
const artifacts = {};
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const scenes = runs[0].scenes.map((first, i) => {
  const second = runs[1].scenes[i];
  if (first.id !== second.id) throw new Error('Scene order mismatch');
  if (first.status === 'unavailable') return { id: first.id, status: 'unavailable', reason: first.fixtureException };
  if (!first.image || !second.image || first.errors.length || second.errors.length) throw new Error(`Uncaptured or erroneous scene: ${first.id}`);
  const observations = [first, second];
  const image = `images/${first.id}.png`;
  copyFileSync(path.join(dirs[0], first.image), path.join(target, image));
  artifacts[image] = hash(path.join(target, image));
  if (selectedUi.includes(first.id)) {
    copyFileSync(path.join(dirs[0], first.uiImage), path.join(target, `ui/${first.id}.png`));
    artifacts[`ui/${first.id}.png`] = hash(path.join(target, `ui/${first.id}.png`));
  }
  return { id: first.id, status: 'unqualified', image, observations, repeatability: compareRuns(first, second) };
});
const smokePaths = ['lease-final-versement', 'lease-final-flex'].map(name => `output/refonte-w0/baseline/${name}/run.json`);
const smokes = smokePaths.map(file => {
  const data = JSON.parse(readFileSync(file, 'utf8')), scene = data.scenes[0];
  if (scene.errors.length || scene.missingWrites || !scene.profileComplete || data.sourceChanges.length) throw new Error('Readback lease smoke failed');
  return { input: file, sha256: hash(file), id: scene.id, frames: data.frames, profileComplete: scene.profileComplete,
    errors: scene.errors, sourceChanges: data.sourceChanges, sources: data.sources, finishedAt: data.finishedAt };
});
const limits = [
  'RF-03 reste incomplet : onze scènes disponibles sur douze, machine non isolée, toutes les passes ne sont pas reproductibles à ±10 %.',
  'Deux observations (flex-ballon run 1 et 3d-versement run 2) incluent 22 passes de redraw non timestampées ; leurs limites sont conservées.',
  'Le harnais actuel garde la réservation 3D jusqu’à la fin des lectures. Deux smokes de 30 frames le vérifient ; les campagnes de 600 frames ne sont pas requalifiées par ces smokes.',
  'Cadence observée : application en lecture avec rAF/catch-up. Profilage : frame contrôlée de 1/60 s avec deux sous-pas, pas une mesure du nombre variable de ticks d’une frame rAF.',
  'Intervalles du profileur non additifs dans ces observations : exemple brut 3d-repos r1 frame 201, somme rendu ≈86 ms pour un lot terminé en 19,2 ms. Aucun coût GPU global ni coût exclusif par passe n’est déduit ; les intervalles restent diagnostiques.',
  'Copies/readbacks et intervalles entre passes ne sont pas profilés. Les zéros renvoyés par les timestamps restent distincts d’une passe non mesurée.',
  'Particules effectives : télémétrie hôte de l’application, pas un nouveau census GPU. Le versement 3D finit à 8 399/8 400 selon cette télémétrie.',
  'Mémoire : octets logiques des descripteurs, incluant les profileurs privés. Swapchain, pipelines, pilote et copies hôte exclus ; depth24plus estimé à 4 B/texel.',
  'Aucun nouveau moteur, rendu d’encre ou gain de performance livré. Autres GPU non qualifiés.'
];
const report = { schema: 1, status: 'unqualified', generatedAt: new Date().toISOString(),
  hardware: runs[0].hardware, chromium: runs[0].chromium, viewport: runs[0].viewport,
  methodology: runs[0].methodology, inputs: dirs.map(dir => ({ path: `${dir}/run.json`, sha256: hash(`${dir}/run.json`) })),
  sourceSets, concurrentLoads: runs.map(run => ({ run: run.run, before: run.concurrentBefore, after: run.concurrentAfter })),
  scenes, readbackSmokes: smokes, images: artifacts, limits };
writeFileSync(path.join(target, 'baseline.json'), JSON.stringify(report, null, 2) + '\n');
const number = value => value == null ? '—' : value.toFixed(2);
const rows = scenes.map(scene => {
  if (!scene.observations) return `| ${scene.id} | indisponible | — | — | — | — |`;
  const [a, b] = scene.observations;
  const shade = a.gpuPassMs['renderer.shade'];
  return `| [${scene.id}](${scene.image}) | ${number(a.observedFps)}/${number(b.observedFps)} | ${a.health.particleCount}/${b.health.particleCount} | ${number(a.completedWallMs?.p50)}/${number(a.completedWallMs?.p95)} | ${number(shade?.p50)}/${number(shade?.p95)} | ${number(a.memory.residentBytes / 1048576)} |`;
});
const markdown = `# Baseline W0 — relevé non qualifié\n\nApple M4 / Metal, Chromium ${report.chromium}, 1280×800, DPR 1. Job \`tmp_b4646652\`, code 0.\nDeux répétitions : 11 scènes × 600 frames de cadence + 600 frames contrôlées, zéro erreur GPU/page ; sources communes figées. Planche absente.\n\n| Scène / PNG de référence | FPS r1/r2 | Particules hôte finales r1/r2 | Lot terminé ms p50/p95 r1 | Intervalle shade ms p50/p95 r1 | Résident logique Mio r1 |\n| --- | --- | --- | --- | --- | --- |\n${rows.join('\n')}\n\nLot contrôlé : frame de 1/60 s, deux sous-pas ; temps hôte jusqu’à complétion, avant lecture des profils. Les intervalles GPU ne sont pas additionnés.\nLa cadence 3D est plafonnée à 30 FPS ; ceci ne mesure pas une limite matérielle.\nToutes les passes, p50/p95, mémoire/pics, écarts des deux runs et empreintes sont dans [baseline.json](baseline.json).\nSix [captures UI](ui/) sont sélectionnées ; les PNG sont des références du legacy sous charge, sans acceptation visuelle de refonte.\n\n${limits.map(limit => `- ${limit}`).join('\n')}\n\nRejeu après isolation et audit du profileur : serveur Portly :4186 puis \`node scripts/baseline-capture.mjs --base http://127.0.0.1:4186 --run 1 --isolation-confirmed\`, et run 2 ; faire un nouveau dossier via \`--output\` pour préserver ce relevé.\n[Journal W0](../journal/W0.md) · [Plan RF-03 et G0](../PLAN-CODEX.md).\n`;
const withAudit = markdown.replace('Rejeu après isolation et audit du profileur :', '[Audit des bornes](timestamp-audit.md) : chevauchement observé sur trois frames natives ; aucune requalification du relevé ci-dessus.\n\nRejeu après isolation et audit du profileur :');
if (withAudit.split('\n').length > 60) throw new Error('Baseline README must fit one page');
writeFileSync(path.join(target, 'README.md'), withAudit);
console.log(JSON.stringify({ capturedScenes: scenes.filter(scene => scene.image).length, qualified: 0,
  repeatableAllPasses: scenes.filter(scene => scene.repeatability?.ok).length, uiImages: selectedUi.length, readbackSmokes: smokes.length }));
