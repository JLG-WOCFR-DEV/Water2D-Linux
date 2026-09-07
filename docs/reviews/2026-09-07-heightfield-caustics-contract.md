# Heightfield — contrat v1, caustiques d’aire

Critères écrits avant modification du shader, 7 septembre 2026.

Un seul trajet : **la passe `vsCaustic` / `fsCaustic`**. Le stub
`vec4(0,22)` est un échec. SSFR `termCaustics` / `projectedCaustics`,
les trajets R5a et le filtre NR restent hors contrat.

## Défaut

`vsCaustic` réfracte déjà le soleil jusqu’au fond. `fsCaustic` écrit une
constante. Le blend additif empile des aplats : pas de concentration
liée à la courbure. `sampleCaustic` ne peut pas suivre les vagues.

## Intensité

Rapport d’aires Wallace : `surface / fond`, borné `[0,05 ; 8]`, puis
× 0,22 (même énergie qu’un splat plat de ratio 1).

| Aires | Ratio | Splat |
| --- | ---: | ---: |
| égales | 1 | 0,22 |
| fond moitié (foyer) | 2 | 0,44 |
| fond double (défocalisé) | 0,5 | 0,11 |
| aire nulle / NaN | 0 | 0 |

Le shader utilise `dpdx` / `dpdy` des positions surface et hit. Une nappe
plane reste uniforme. Un creux qui concentre les rayons s’éclaircit.

Le fond et les parois lisent déjà `cauTex`. Les corps SSFR ne sont pas
dans ce lot.

## Preuve

Oracle CPU du ratio. Câblage WGSL. Capture GPU heightfield = diagnostic.
