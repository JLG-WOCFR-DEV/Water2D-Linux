import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export function repositoryFiles(root = process.cwd()) {
  return [
    ...new Set(
      execFileSync(
        'git',
        ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.', ':(exclude)prototypes'],
        {
          cwd: root,
          encoding: 'utf8',
          maxBuffer: 16 * 1024 * 1024,
        },
      )
        .split('\0')
        .filter((file) => Boolean(file) && !file.startsWith('prototypes/')),
    ),
  ]
    .filter((file) => existsSync(path.join(root, file)))
    .sort();
}

/** Source spans permit changing destinations without rewriting surrounding evidence. */
export function markdownLinks(source) {
  const masked = source.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, (match) =>
    match.replace(/[^\n]/g, ' '),
  );
  const links = [];
  const patterns = [
    /!?\[[^\]\n]*\]\(\s*(<[^>\n]+>|[^\s)]+)(?:\s+["'][^\n]*?["'])?\s*\)/dg,
    /^\s*\[[^\]\n]+\]:\s*(<[^>\n]+>|\S+)/dgm,
    /\b(?:src|href)=["']([^"']+)["']/dg,
  ];
  for (const pattern of patterns)
    for (const match of masked.matchAll(pattern)) {
      const raw = match[1];
      const offset = match.indices[1][0];
      links.push({
        raw,
        destination: raw.startsWith('<') ? raw.slice(1, -1) : raw,
        offset,
        length: raw.length,
      });
    }
  return links.sort((a, b) => a.offset - b.offset);
}

export function relativeDestination(destination) {
  if (!destination || /^[a-z][a-z0-9+.-]*:|^\/|^#/i.test(destination)) return null;
  const file = destination.split(/[?#]/, 1)[0];
  if (!file) return null;
  try {
    return decodeURIComponent(file.replace(/\\([ ()])/g, '$1'));
  } catch {
    return file;
  }
}

export function checkDocumentLinks(root, files = repositoryFiles(root)) {
  const broken = [];
  let checked = 0;
  for (const file of files.filter((file) => file.endsWith('.md') && !file.startsWith('.impeccable/'))) {
    const source = readFileSync(path.join(root, file), 'utf8');
    for (const link of markdownLinks(source)) {
      const relative = relativeDestination(link.destination);
      if (!relative) continue;
      checked++;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), relative));
      if (!existsSync(path.join(root, target))) broken.push({ file, destination: link.destination, target });
    }
  }
  return { checked, broken };
}

export function relocateLinks(source, oldFile, newFile, moves) {
  let result = source;
  for (const link of markdownLinks(source).reverse()) {
    const relative = relativeDestination(link.destination);
    if (!relative) continue;
    const oldTarget = path.posix.normalize(path.posix.join(path.posix.dirname(oldFile), relative));
    const newTarget = moves[oldTarget] ?? oldTarget;
    if (oldFile === newFile && newTarget === oldTarget) continue;
    const next =
      (path.posix.relative(path.posix.dirname(newFile), newTarget) || '.') +
      link.destination.slice(link.destination.split(/[?#]/, 1)[0].length);
    const destination = link.raw.startsWith('<') ? `<${next}>` : next.replaceAll(' ', '%20');
    result = result.slice(0, link.offset) + destination + result.slice(link.offset + link.length);
  }
  return result;
}
