/** Resources arriving after cancellation are destroyed before they can escape. */
export class ResourceScope {
  private closed = false;
  private resources = new Set<{ destroy(): void }>();
  own<T extends { destroy(): void }>(resource: T): T {
    if (this.closed) {
      resource.destroy();
      throw new DOMException('Chargement annulé', 'AbortError');
    }
    this.resources.add(resource);
    return resource;
  }
  release(resource: { destroy(): void }): void { this.resources.delete(resource); }
  dispose(): void {
    this.closed = true;
    for (const resource of [...this.resources].reverse()) {
      try { resource.destroy(); } catch { /* Continue releasing the other owners. */ }
    }
    this.resources.clear();
  }
}
