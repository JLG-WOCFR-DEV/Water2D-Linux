#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const OWNERS = new Set(['claude', 'codex']); // Grok retiré le 14 octobre 2026 (décision utilisateur)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULES_PATH = path.join(ROOT, 'docs/refonte-2026-10/agents/ownership.json');

const normalize = value => value.replaceAll('\\', '/').replace(/^\.\//, '');

export function globToRegExp(glob) {
  let source = '^';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === '*') {
      if (glob[index + 1] === '*') {
        index += 1;
        if (glob[index + 1] === '/') {
          index += 1;
          source += '(?:.*/)?';
        } else source += '.*';
      } else source += '[^/]*';
    } else source += char.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
  }
  return new RegExp(`${source}$`);
}

export function ownerOf(file, rules) {
  const normalized = normalize(file);
  const rule = rules.find(candidate => globToRegExp(candidate.glob).test(normalized));
  return rule?.owner ?? 'claude';
}

export function judge({ agent, files, rules, allow = [] }) {
  const allowMatchers = allow.map(globToRegExp);
  return files.map(file => {
    const normalized = normalize(file);
    const owner = ownerOf(normalized, rules);
    const allowed = allowMatchers.length === 0 || allowMatchers.some(matcher => matcher.test(normalized));
    const owns = owner === agent || owner === 'any' || (agent === 'claude' && owner !== 'nobody');
    const explicitlyAllowed = allowMatchers.some(matcher => matcher.test(normalized));
    const verdict = owner === 'by-mission'
      ? (explicitlyAllowed ? 'ok' : 'refused')
      : ((owns || explicitlyAllowed) && allowed ? 'ok' : 'refused');
    return { path: normalized, owner, verdict };
  });
}

function usage(message) {
  if (message) console.error(message);
  console.error('Usage: node scripts/check-ownership.mjs --agent <claude|codex> [--base refonte/v2] [--mission V2-xx] [--allow <glob>]... [--files a,b,c] [--json]');
  return 2;
}

function optionValues(args, name) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === name) {
      if (!args[index + 1] || args[index + 1].startsWith('--')) throw new Error(`Valeur manquante pour ${name}`);
      values.push(args[index + 1]);
      index += 1;
    }
  }
  return values;
}

function changedFiles(base) {
  let committed;
  try {
    committed = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACMRD', `${base}...HEAD`], { cwd: ROOT, encoding: 'utf8' });
  } catch {
    throw new Error(`Base Git introuvable ou diff impossible : ${base}`);
  }
  const status = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
  const uncommitted = status.split('\n').filter(Boolean).map(line => line.slice(3).replace(/^.* -> /, ''));
  return [...new Set([...committed.split('\n'), ...uncommitted].filter(Boolean).map(normalize))];
}

export function main(args = process.argv.slice(2)) {
  try {
    const agents = optionValues(args, '--agent');
    if (agents.length !== 1 || !OWNERS.has(agents[0])) return usage('Agent requis ou invalide.');
    const bases = optionValues(args, '--base');
    const missions = optionValues(args, '--mission');
    const fileOptions = optionValues(args, '--files');
    if (bases.length > 1 || missions.length > 1 || fileOptions.length > 1) return usage('Option répétée sans support.');
    const known = new Set(['--agent', '--base', '--mission', '--allow', '--files', '--json']);
    for (const arg of args) if (arg.startsWith('--') && !known.has(arg)) return usage(`Option inconnue : ${arg}`);
    const rulesDocument = JSON.parse(readFileSync(RULES_PATH, 'utf8'));
    if (!Array.isArray(rulesDocument.rules)) throw new Error('ownership.json ne contient pas de règles.');
    const allow = optionValues(args, '--allow');
    const files = fileOptions.length ? fileOptions[0].split(',').filter(Boolean).map(normalize) : changedFiles(bases[0] ?? 'refonte/v2');
    const result = { agent: agents[0], mission: missions[0] ?? null, files: judge({ agent: agents[0], files, rules: rulesDocument.rules, allow }) };
    result.ok = result.files.every(file => file.verdict === 'ok');
    if (args.includes('--json')) console.log(JSON.stringify(result));
    else {
      for (const file of result.files.filter(candidate => candidate.verdict !== 'ok')) console.error(`REFUSÉ ${file.path} (propriétaire: ${file.owner})`);
      console.log(`${result.ok ? 'OK' : 'REFUSÉ'} ${result.files.length} fichier(s) examiné(s)`);
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    console.error(`Erreur : ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
