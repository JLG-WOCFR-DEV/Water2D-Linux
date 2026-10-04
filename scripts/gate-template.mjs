#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** L2 reports preserve the distinction between pass, fail and not measured. */
export async function writeGateReport(config, outputDirectory) {
  if (!config.gate || !Array.isArray(config.criteria) || !config.criteria.length) throw new Error('gate and non-empty criteria required');
  if (config.criteria.some(item => !item.id || !['pass', 'fail', 'not-measured'].includes(item.status))) throw new Error('each criterion needs an id and explicit status');
  const status = config.criteria.some(item => item.status === 'fail') ? 'fail' : config.criteria.every(item => item.status === 'pass') ? 'pass' : 'incomplete';
  const report = { version: 1, gate: config.gate, status, measuredAt: config.measuredAt ?? null, environment: config.environment ?? null, criteria: config.criteria, limits: config.limits ?? [] };
  const safe = text => String(text ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ');
  const markdown = `# ${safe(config.gate)} — ${status}\n\n${report.measuredAt ?? 'Aucune mesure exécutée.'}\n\n| Critère | Statut | Preuve |\n| --- | --- | --- |\n${config.criteria.map(item => `| ${safe(item.id)} | ${item.status} | ${safe(item.evidence)} |`).join('\n')}\n\n${report.limits.map(limit => `- ${safe(limit)}`).join('\n')}\n`;
  if (markdown.split('\n').length > 60) throw new Error('Keep L2 Markdown to one page (60 lines maximum).');
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(path.join(outputDirectory, `${config.gate}.json`), JSON.stringify(report, null, 2) + '\n');
  await writeFile(path.join(outputDirectory, `${config.gate}.md`), markdown);
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const [configFile, outputDirectory] = process.argv.slice(2);
  if (!configFile || !outputDirectory) throw new Error('Usage: node scripts/gate-template.mjs CONFIG.json OUTPUT_DIR');
  const report = await writeGateReport(JSON.parse(await readFile(configFile, 'utf8')), outputDirectory);
  console.log(JSON.stringify({ gate: report.gate, status: report.status }));
  if (report.status !== 'pass') process.exitCode = 1;
}
