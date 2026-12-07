import type { SceneDoc4 } from '../../scene-v2/types';
import scene from './debordement.json';

// The overflowing aquarium: a glass aquarium stands in a low tray on the desk, and a tap fills it past its rim. The
// simulated domain is the tray (41.8 x 21.6 x 34.6 cm); the aquarium is four glass walls made of fixed boxes (two cells,
// 1.44 cm thick, 10.8 cm high) around 21.6 x 14.4 cm of water 9.9 cm deep, and the tray rim four more (2.9 cm high).
// The world draws no tank (`surface: 'desk'`): its floor is the table, and the four aquarium walls are drawn as glass.
// Laid out on the 65 k grid as the tiered fountain (fontaineScene.ts): cell 7.2 mm, the water volume set to exactly
// 7.2 mm³ x 65 536 / 8, every inner box face 0.2 mm beyond a grid plane. The tap draws on the pour reserve (half the
// particle budget, about 1.5 L): about 0.3 L fills the 9 mm left under the rim, the rest, about 1.2 L, spreads over the
// tray to about 15 mm, two cells. Dimensions and flow rate are authored, not measurements.
export const debordementScene = scene as unknown as SceneDoc4;
