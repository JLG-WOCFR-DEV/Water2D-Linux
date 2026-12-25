/**
 * What the quality trial of an experience found on this card (LiquidRuntime, `easeTier`), kept for the visit: neither a
 * new page nor « Recommencer » times the card again, nor makes the water twice. The tab's own storage, not the
 * browser's: a card that was busy once would otherwise be judged by it for ever.
 */
export type TrialStorage = Pick<Storage, 'getItem' | 'setItem'>;
type Card = Pick<GPUAdapterInfo, 'vendor' | 'architecture' | 'device' | 'description'>;

/** For a page whose storage is closed (a sandboxed frame): the results last as long as the page. */
const memory = new Map<string, string>();

export const trialKey = (sceneId: string, { vendor, architecture, device, description }: Card): string =>
  `water2d.real-time.${sceneId}.${[vendor, architecture, device, description].join('/')}`;

export function tabStorage(): TrialStorage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

/** Whether the card holds real time; null when it was never timed. */
export function readTrial(storage: TrialStorage | null, key: string): boolean | null {
  let found = memory.get(key) ?? null;
  try {
    found ??= storage?.getItem(key) ?? null;
  } catch {
    // closed storage: only the memory of the page
  }
  return found === '1' ? true : found === '0' ? false : null;
}

export function writeTrial(storage: TrialStorage | null, key: string, holds: boolean): void {
  const value = holds ? '1' : '0';
  memory.set(key, value);
  try {
    storage?.setItem(key, value);
  } catch {
    // closed or full storage: the memory of the page is enough
  }
}
