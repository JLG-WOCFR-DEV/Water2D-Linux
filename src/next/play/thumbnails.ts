/**
 * U3: experience thumbnails, real captures of the simulation (`scripts/capture-thumbnails.mjs`), one JPEG per playable
 * experience; `atelier` is the free workshop. A missing capture simply shows no image.
 */
const files = import.meta.glob<string>('../content/thumbnails/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
});

export function thumbnailFor(id: string): string | null {
  return files[`../content/thumbnails/${id}.jpg`] ?? null;
}
