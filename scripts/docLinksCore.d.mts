export interface MarkdownLink {
  raw: string;
  destination: string;
  offset: number;
  length: number;
}
export function markdownLinks(source: string): MarkdownLink[];
export function relativeDestination(destination: string): string | null;
export function relocateLinks(
  source: string,
  oldFile: string,
  newFile: string,
  moves: Record<string, string>,
): string;
export function repositoryFiles(root?: string): string[];
export function checkDocumentLinks(
  root: string,
  files?: string[],
): { checked: number; broken: Array<{ file: string; destination: string; target: string }> };
