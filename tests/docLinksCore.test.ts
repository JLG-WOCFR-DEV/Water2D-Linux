import { describe, expect, it } from 'vitest';
import { markdownLinks, relativeDestination, relocateLinks } from '../scripts/docLinksCore.mjs';

describe('documentation migration boundaries', () => {
  it('moves a destination when the label has the same text without changing the label', () => {
    expect(
      relocateLinks('[APIC.md](APIC.md)', 'README.md', 'README.md', { 'APIC.md': 'docs/research/APIC.md' }),
    ).toBe('[APIC.md](docs/research/APIC.md)');
  });
  it('rebases links in moved documents, including fragments and encoded spaces', () => {
    expect(relocateLinks('[result](docs/My%20Report.md#proof)', 'APIC.md', 'docs/research/APIC.md', {})).toBe(
      '[result](../My%20Report.md#proof)',
    );
  });
  it('leaves examples in fences and external URLs unchanged', () => {
    const source = '```md\n[x](APIC.md)\n```\n[x](https://example.org)\n';
    expect(relocateLinks(source, 'README.md', 'docs/archive/README.md', {})).toBe(source);
  });
  it('recognizes image, reference and HTML destinations independently of their labels', () => {
    const source = '![a](image.png)\n[a]: docs/a.md\n<img src="photo.webp">';
    expect(markdownLinks(source).map((link) => source.slice(link.offset, link.offset + link.length))).toEqual(
      ['image.png', 'docs/a.md', 'photo.webp'],
    );
  });
  it('preserves angle-bracket paths and link titles', () => {
    expect(relocateLinks('[report](<My Report.md> "Title")', 'README.md', 'docs/archive/README.md', {})).toBe(
      '[report](<../../My Report.md> "Title")',
    );
  });
  it('does not treat absolute app or web links as relative files', () => {
    for (const destination of ['https://example.org', 'codex://review', '/tmp/image.png', '#part']) {
      expect(relativeDestination(destination)).toBeNull();
    }
  });
});
