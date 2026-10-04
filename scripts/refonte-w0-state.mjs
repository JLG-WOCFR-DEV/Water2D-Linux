import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const agents = readFileSync('AGENTS.md', 'utf8');
const manifest = JSON.parse(readFileSync('docs/refonte-2026-10/document-moves.json', 'utf8'));
const archive = readFileSync('docs/archive/agents-current-execution-2026-10-03.md');
if (createHash('sha256').update(archive).digest('hex') !== manifest.agentsSectionSha256) throw new Error('Historical section is not byte exact');
const current = `## Current execution

- **4 octobre 2026 — W0 préparé, G0 non franchi.** Lire [le plan](docs/refonte-2026-10/PLAN-CODEX.md), [la porte G0](docs/refonte-2026-10/G0.md) et [le journal W0](docs/refonte-2026-10/journal/W0.md). RF-00/RF-02 vérifiés ; RF-01/RF-03 incomplets, RF-04 proposé à la revue humaine.
- Baseline Apple M4/Metal : deux runs de onze scènes ×600 frames, zéro erreur GPU/page, charge concurrente ; planche absente, reproductibilité ±10 % non acquise, deux observations de profilage partielles. [Rapport](docs/refonte-2026-10/baseline/README.md). Réservation de lecture corrigée, deux smokes30 frames ; [bornes natives](docs/refonte-2026-10/baseline/timestamp-audit.md) observées sur trois frames et chevauchement confirmé ; aucun coût exclusif ni requalification600. L0 :1250tests/162fichiers.
- La reprise autorisée porte sur W0 ; l'encre 3D M4/M5/G1/N1 est gelée au tag \`ink-3d-freeze\`. RT3 reste livré dans le produit actuel. Aucun nouveau diagnostic r32 ni prolongement O n'est lancé.
- Le checkpoint détaillé est conservé byte exact dans [l'archive du 3 octobre](docs/archive/agents-current-execution-2026-10-03.md). R30/R31/M1–M5/RT3/G1/N1 sont historiques sous leurs SHA : ne pas rejouer leurs campagnes.
- Nouveau code produit sous \`src/next/**\`, opt-in \`?engine=next\`. Ancien moteur conservé jusqu'à G-SWITCH ; contrats candidats à compléter en RF-15.
- Portly pour tous serveurs et jobs ; CPU/GPU séquentiels, une campagne GPU à la fois, Vitest \`--maxWorkers=1\`. Ne jamais arrêter un autre projet.
- Preuve L0/L1/L2, un journal par vague ; captures et bruts locaux ignorés, références visuelles et rapports de porte sélectionnés. Inputs et preuves historiques référencées conservés.
- Aucune adaptation de physique selon les FPS ; aucun FFT ocean, Hillaire ou DOF cinématique ; aucune GitHub Action ni déploiement ; aucune purge Git.
- Apple Metal local pour démarrer, autres GPU non qualifiés. Second GPU obligatoire avant G-SWITCH. Les performances sont des mesures du build et de l'environnement observés, jamais déduites des références publiques.
- Commit/push ordinaires autorisés, sans push forcé. Préserver \`.impeccable/critique/\` et tous changements locaux sans rapport. Les validations humaines de G0 et des incréments restent ouvertes ; aucun W1 ni nouvelle campagne isolée sans décisions/signal utilisateur requis par G0.
`;
writeFileSync('AGENTS.md', agents.slice(0, agents.indexOf('## Current execution')) + current);
console.log(JSON.stringify({ currentExecutionLines: current.trimEnd().split('\n').length, archiveExact: true }));
