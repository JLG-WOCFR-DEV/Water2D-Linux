import type { RainMode } from '../liquid/api';
import type { I18n } from '../params/types';
import type { LightPresetId } from './LightMenu';
import type { RoomBed } from './roomSound';

/**
 * Lot 5: the hour, the light, the room, the rain and what is heard round the tank, chosen together. Each part is then
 * the visitor's to change by its own control; the atmosphere stays the one whose sounds are heard.
 */
export type AtmosphereId = 'morning' | 'rain' | 'shore' | 'evening' | 'storm';
export interface Atmosphere {
  readonly id: AtmosphereId;
  readonly name: I18n;
  readonly hint: I18n;
  readonly light: LightPresetId;
  readonly rain: RainMode;
  readonly beds: readonly RoomBed[];
}
export const ATMOSPHERES: readonly Atmosphere[] = [
  {
    id: 'morning',
    name: { fr: 'Matin au jardin', en: 'Garden morning' },
    hint: { fr: 'Soleil bas, oiseaux, un peu de vent', en: 'Low sun, birds, a little wind' },
    light: 'morning',
    rain: 'off',
    beds: ['birds', 'breeze'],
  },
  {
    id: 'rain',
    name: { fr: 'Jour de pluie', en: 'Rainy day' },
    hint: { fr: 'Pas de soleil, averse sur l’eau et sur la vitre', en: 'No sun, a shower on the water and the window' },
    light: 'room',
    rain: 'shower',
    beds: ['rain'],
  },
  {
    id: 'shore',
    name: { fr: 'Bord de mer', en: 'Seaside' },
    hint: { fr: 'Soleil rasant, ressac au loin', en: 'Slanting sun, distant surf' },
    light: 'lowsun',
    rain: 'off',
    beds: ['sea', 'breeze'],
  },
  {
    id: 'evening',
    name: { fr: 'Soir d’été', en: 'Summer evening' },
    hint: { fr: 'Soleil couchant, grillons', en: 'Setting sun, crickets' },
    light: 'evening',
    rain: 'off',
    beds: ['crickets', 'breeze'],
  },
  {
    id: 'storm',
    name: { fr: 'Nuit d’orage', en: 'Stormy night' },
    hint: { fr: 'Lampe allumée, pluie battante, tonnerre au loin', en: 'Lamp lit, driving rain, distant thunder' },
    light: 'night',
    rain: 'storm',
    beds: ['rain', 'thunder'],
  },
];
export const atmosphereOf = (id: AtmosphereId | null): Atmosphere | null =>
  ATMOSPHERES.find((item) => item.id === id) ?? null;
