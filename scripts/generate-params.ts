import { readFileSync, writeFileSync } from 'node:fs';
import { params } from '../src/next/params';
import { legacyControls, legacyMigration } from '../src/next/params/migrations/legacy-controls';
import { legacyFlagDecisions } from '../src/next/params/migrations/legacy-flags';
const cell = (value: unknown) => String(value).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const rows = params.defs.map((def) => {
  const domain =
    def.kind === 'number' || def.kind === 'vec'
      ? `${def.min}…${def.max}; pas ${def.step}`
      : def.kind === 'enum'
        ? def.options.map((option) => option.value).join(', ')
        : def.kind;
  return `| ${[def.id, `${def.label.fr} / ${def.label.en}`, def.kind, def.unit || '—', JSON.stringify(params.defaults[def.id]), domain, def.tier, def.owner, def.urlFlag ?? 'interne', def.requires ?? '—'].map(cell).join(' | ')} |`;
});
const text = `# Paramètres — registre next

Généré par \`npm run params:generate\`. Vérification reproductible : \`npm run params:check\`.
Source unique : \`src/next/params/index.ts\` (métadonnées, validation, signals, URL, persistance, recherche et uniformes).
RF-11 est isolé : aucune de ces valeurs n'est envoyée au moteur historique.

${params.defs.length} déclarations : 80 réglages migrés et 8 valeurs internes de pipeline. Les 96 contrôles historiques sont couverts par 80 paramètres et 16 décisions de commande.
Les unités et bornes héritées sont des données de migration ; elles ne constituent pas une calibration SI du futur solveur (RF-15/RF-25). Un coefficient sans unité explicite reste sans unité. Les options/réglages historiques ne promettent pas leur présence dans le futur renderer.
La qualité automatique historique est verrouillée par capacité, désactivée par défaut ; elle n'autorise aucune adaptation de la physique aux FPS.

Les nombres finis sont bornés puis arrondis au pas depuis min. Une borne max hors pas donne le dernier pas admissible. Valeurs non finies, enums/bools/couleurs/vecteurs invalides : refus sans publication. Chaque application renvoie la valeur demandée, appliquée et un message FR/EN. Patch entier atomique ; mutation externe des vecteurs interdite.
Les couleurs sont #rrggbb, les vecteurs ont une longueur déclarée (2 à 16). Les types GPU dérivent des mêmes définitions ; les 8 champs RF-10 conservent ordre/type/disposition.

Persistance : clé \`water2d.next.params\`, paquet v1 \`{version:1,values:{id:valeur}}\` ; v0 \`{version:0,values:{o_id:valeur}}\` migre via la table ci-dessous. Versions futures, IDs inconnus, commandes ou valeurs internes : refus. Taille UTF-8 maximale 64 Kio. Aucun accès aux clés de bibliothèque/scènes historiques.
Les URLs utilisent \`p.<id>\` ; bools 0/1, vecteurs JSON. Doublons/paramètres inconnus sont refusés. Les flags non possédés (ex. mode, engine, scene) sont conservés ; les aliases migrés sont retirés lors de l'écriture canonique.

## Définitions

| ID | FR / EN | Type | Unité | Défaut appliqué | Domaine | Niveau | Owner | URL | Capacité |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

## Défauts normalisés

Valeur source conservée dans l'inventaire. Le moteur historique reste inchangé.

| ID | Demandé dans index.html | Appliqué par next |
| --- | --- | --- |
${params.adjustedDefaults.map((value) => `| ${value.id} | ${JSON.stringify(value.requested)} | ${JSON.stringify(value.applied)} |`).join('\n')}

## Correspondance exhaustive des contrôles

Les commandes sont retirées du registre de paramètres persistants, puis reprises comme actions dans les lots indiqués. Elles restent fonctionnelles dans l'ancien moteur.

| Contrôle | Libellé historique | Décision | Cible / raison |
| --- | --- | --- | --- |
${legacyMigration.map((entry, index) => `| ${entry.legacyId} | ${cell(legacyControls[index].label)} | ${entry.decision} | ${cell(entry.decision === 'parameter' ? entry.paramId : entry.reason)} |`).join('\n')}

## Flags historiques

Périmètre audité : parseurs boot, main 2D/3D, flags3d et ambiance, plus les flags de scène/capacité listés ici. Les flags marqués « unused by next » sont candidats à suppression RF-54 après G-SWITCH ; ils sont encore utilisés par l'ancien moteur, donc pas supprimés maintenant. Les options de harnais restent dans leurs outils.
Aliases renderer : waves/water→heightfield, compose→hybrid, particles→billboard ; ambiance night→nuit, day→midi ; tap vide→true ; cutaway vide/closed→true, open/0→false. Autres valeurs inconnues refusées. Aucun fallback silencieux.

| Flag | Décision | Cible |
| --- | --- | --- |
${legacyFlagDecisions.map((entry) => `| ${entry.flag} | ${cell(entry.decision)} | ${cell(entry.target)} |`).join('\n')}
`;
const file = 'docs/params.md';
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== text) throw new Error('docs/params.md is stale; run params:generate');
} else writeFileSync(file, text);
console.log(
  `${params.defs.length} definitions, ${legacyMigration.length} controls; documentation ${process.argv.includes('--check') ? 'exact' : 'generated'}`,
);
