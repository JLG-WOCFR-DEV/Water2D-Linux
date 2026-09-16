/** Coordination d’une copie/capture : rien après abandon du mode. */

export function isAbortError(error: unknown): boolean {
  return !!error
    && typeof error === 'object'
    && 'name' in error
    && (error as { name: string }).name === 'AbortError';
}

export function libraryOpAbandoned(signal?: AbortSignal): boolean {
  return !!signal?.aborted;
}

export function throwIfLibraryAbandoned(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof DOMException && signal.reason.name === 'AbortError') throw signal.reason;
  throw new DOMException('Opération annulée', 'AbortError');
}

export function freezeLibraryCopy<T>(doc: T, title: string, fallback = 'Scène sans nom'): { doc: T; title: string } {
  const trimmed = title.trim();
  return { doc, title: trimmed || fallback };
}

/**
 * Miniature optionnelle. Abort → lève. Autre échec d’une opération vivante → `null`.
 */
export async function grabOptionalThumb<T>(
  grab: () => Promise<T>,
  encode: (pixels: T) => string,
  signal?: AbortSignal,
): Promise<string | null> {
  throwIfLibraryAbandoned(signal);
  try {
    const pixels = await grab();
    throwIfLibraryAbandoned(signal);
    return encode(pixels);
  } catch (error) {
    throwIfLibraryAbandoned(signal);
    if (isAbortError(error)) throw error;
    return null;
  }
}

export async function grabRequiredFrame<T>(
  grab: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  throwIfLibraryAbandoned(signal);
  const pixels = await grab();
  throwIfLibraryAbandoned(signal);
  return pixels;
}
