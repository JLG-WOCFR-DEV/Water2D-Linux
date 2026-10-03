import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
const bytes = await readFile(new URL('consolidate-evidence.mjs', import.meta.url));
const source = 'consolidate-evidence.mjs.history-1';
await writeFile(new URL(source, import.meta.url), bytes, { flag: 'wx' });
await writeFile(new URL('consolidation-refusal.json', import.meta.url), JSON.stringify({
  job: 'tmp_5f6a0e5e', exitCode: 1, source, bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  reason: 'Original UI command17/23 envelopes put frames at result.frames, not top-level frames; assertion saw undefined.',
  scope: 'Report-shape reader only; no product, test, UI/GPU observations, expected values or tolerances changed.',
}, null, 2) + '\n', { flag: 'wx' });
console.log(source);
