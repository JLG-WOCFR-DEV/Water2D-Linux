// The share code of a tank holding the tray's boulder, for scripts/artifact-check.mjs (the share button is gone since
// 63b61da4, links are still read). Prints the code on stdout: npx vite-node scripts/artifact/share-code.ts
import { encodeShare } from '../../src/next/ui/share';
import { TRAY_OBJECTS, trayKind } from '../../src/next/ui/objectTray';

const boulder = TRAY_OBJECTS.find((object) => object.id === 'boulder');
if (!boulder) throw new Error('No boulder in the tray');
process.stdout.write(
  encodeShare({
    light: null,
    forces: null,
    objects: [
      {
        kind: trayKind(boulder),
        position: [0, 0.12, 0],
        sizeMetres: boulder.sizeMetres,
        densityKgPerM3: boulder.densityKgPerM3,
        materialId: boulder.materialId,
      },
    ],
  }),
);
