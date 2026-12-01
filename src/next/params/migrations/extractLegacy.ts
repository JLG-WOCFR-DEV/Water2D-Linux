export interface LegacyControl {
  id: string;
  label: string;
  kind: 'number' | 'enum' | 'bool' | 'command';
  default?: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: string }[];
  hidden: boolean;
}
const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
const clean = (s: string) =>
  decode(
    s
      .replace(/<b\b[^>]*>[\s\S]*?<\/b>/g, '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
function attributes(tag: string): Record<string, string> {
  return Object.fromEntries(
    [...tag.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((match) => [match[1], match[2] ?? '']),
  );
}

/** Deliberately limited to the checked-in legacy markup; unsupported controls fail closed. */
export function extractLegacyControls(html: string): LegacyControl[] {
  const labels = [...html.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/g)];
  const controls = [...html.matchAll(/<(input|select|button)\b[^>]*\bid="o_[^"]+"[^>]*>/g)].map((match) => {
    const attrs = attributes(match[0]),
      id = attrs.id;
    const labelTag = labels.find((label) => label[0].includes(`id="${id}"`))?.[0] ?? '';
    const closing =
      match[1] === 'input' ? '' : html.slice(match.index! + match[0].length).split(`</${match[1]}>`)[0];
    const label =
      decode(attrs['aria-label'] ?? '') ||
      clean(labelTag.match(/<span\b[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? '') ||
      clean(closing) ||
      decode(attrs.title ?? '');
    if (!label) throw new Error(`Missing label: ${id}`);
    const base = { id, label, hidden: /\bhidden\b|display\s*:\s*none/.test(labelTag.split('>')[0]) };
    if (match[1] === 'button') return { ...base, kind: 'command' as const };
    if (match[1] === 'select') {
      const options = [...closing.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)].map((option) => ({
        value: attributes(option[1]).value,
        label: clean(option[2]),
        selected: /\bselected\b/.test(option[1]),
      }));
      if (!options.length || options.some((option) => option.value === undefined))
        throw new Error(`Unsupported select: ${id}`);
      return {
        ...base,
        kind: 'enum' as const,
        default: (options.find((option) => option.selected) ?? options[0]).value,
        options: options.map(({ value, label }) => ({ value, label })),
      };
    }
    if (attrs.type === 'checkbox')
      return { ...base, kind: 'bool' as const, default: Object.hasOwn(attrs, 'checked') };
    if (attrs.type !== 'range') throw new Error(`Unsupported input: ${id}`);
    const fields = Object.fromEntries(
      ['min', 'max', 'step', 'value'].map((key) => [key, Number(attrs[key] ?? NaN)]),
    );
    if (Object.values(fields).some((value) => !Number.isFinite(value)))
      throw new Error(`Missing range: ${id}`);
    return {
      ...base,
      kind: 'number' as const,
      min: fields.min,
      max: fields.max,
      step: fields.step,
      default: fields.value,
    };
  });
  const allIds = [...html.matchAll(/\bid="(o_[^"]+)"/g)].map((match) => match[1]);
  if (controls.length !== allIds.length || new Set(allIds).size !== allIds.length)
    throw new Error('Duplicate or unsupported legacy control');
  return controls;
}
