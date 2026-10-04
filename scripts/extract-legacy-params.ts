import { readFileSync, writeFileSync } from 'node:fs';
import { extractLegacyControls } from '../src/next/params/migrations/extractLegacy';
const destination = 'src/next/params/migrations/legacy-controls.json';
const controls = extractLegacyControls(readFileSync('index.html', 'utf8'));
const text = '[\n' + controls.map(control => '  ' + JSON.stringify(control)).join(',\n') + '\n]\n';
if (process.argv.includes('--check')) {
  if (readFileSync(destination, 'utf8') !== text) throw new Error('Legacy inventory is stale');
} else writeFileSync(destination, text);
console.log(`${controls.length} legacy controls inventoried`);
