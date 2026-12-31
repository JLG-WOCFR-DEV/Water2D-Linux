// Validates with Naga (formal/naga) every WGSL module exactly as the app assembles it, without a GPU.
// Naga is the compiler of Firefox and wgpu: it also catches what Chrome's Tint tolerates.
// The list below mirrors the `createShaderModule` calls; the two guards fail when it falls behind the sources.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spillTraceShader } from '../src/next/liquid/apic/spillObserver';
import { WATER_SHADER, WATER_SHADER_SECTIONS, waterShader } from '../src/next/render/core/water';
import { USES } from '../src/next/render/core/finalPicture';
import { loadShader, shaderVariants } from '../src/next/shaders/catalog';

const root = path.resolve('src/next');
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/'));
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const sources = Object.fromEntries(files.filter((f) => f.endsWith('.wgsl')).map((f) => [f, read(f)]));

interface Module {
  name: string;
  /** The .wgsl files the module is made of. */
  from: readonly string[];
  code: string;
}
const modules: Module[] = [];
const join = (name: string, ...from: string[]) =>
  modules.push({ name, from, code: from.map((f) => sources[f]).join('\n') });

const apic = (file: string) => `liquid/apic/${file}.wgsl`;
const particle = apic('particleLayout');
const solver = [particle, apic('apic3d'), apic('shapeContacts'), apic('fixedObstacles')];
join('apic3d', ...solver);
modules.push({
  name: 'apic3d-spill-trace',
  from: solver,
  code: spillTraceShader(solver.map((f) => sources[f]).join('\n')),
});
for (const name of ['materials', 'pump', 'matter', 'glow', 'narrowBand', 'waterCount'])
  join(name, particle, apic(name));
for (const name of [
  'pressureMg',
  'pressureExport',
  'surfaceTension',
  'tileCompaction',
  'vorticity',
  'sealedAir',
  'rockPush',
  'spillObserver',
])
  join(name, apic(name));
join('spillTransfer', 'liquid/spill/units.wgsl', apic('spillTransfer'));
join('spillSpread', 'liquid/spill/units.wgsl', apic('spillSpread'));
join('spillGlass', 'liquid/spill/units.wgsl', apic('spillGlass'));
join('spillGlow', apic('spillGlow'));
join('objectives', 'liquid/objectives/objectives.wgsl');
join('foamBake', 'render/core/foamBake.wgsl');
join('shownState', 'render/core/shownState.wgsl');
join('post', 'render/core/post.wgsl');
join('taa', 'render/core/taa.wgsl');
join('calibration', 'runtime/calibration.wgsl');
join('sharedC', 'dev/sharedC.wgsl');
modules.push({
  name: 'water',
  from: WATER_SHADER_SECTIONS.map(([file]) => `render/core/water/${file}`),
  code: WATER_SHADER,
});
modules.push({ name: 'water-rock', from: [], code: waterShader('box', 'stone') }); // La crique
modules.push({ name: 'water-bar', from: [], code: waterShader('box', 'painted') }); // Le canal d'essai
modules.push({ name: 'water-vessel', from: [], code: waterShader('cylinder') }); // La mer qui s'allume, Le verre d'eau
// The final picture compiled for less than everything (render/core/finalPicture.ts): nothing, then each use alone.
for (const uses of [0, ...Object.values(USES)])
  modules.push({ name: `water-uses-${uses}`, from: [], code: waterShader('box', false, uses) });

// The preprocessed shaders (#include, generated uniform structs), in each of their constant variants.
for (const file of ['scan/block.wgsl', 'scan/add.wgsl', 'probe/layout.wgsl'] as const)
  for (const variant of shaderVariants)
    modules.push({
      name: `${file.replace('/', '-').replace('.wgsl', '')}-${variant.DIM}d-${variant.WORKGROUP}`,
      from: [`shaders/${file}`],
      code: loadShader(file, variant).code,
    });

/** Modules written inside TypeScript, one constant literal per file. */
for (const file of ['dev/WaveBeach.ts', 'liquid/developmentThrottle.ts', 'render/core/mipmaps.ts']) {
  const literals = [...read(file).matchAll(/`([^`]*@(?:compute|vertex|fragment)[^`]*)`/g)].map((m) => m[1]);
  if (literals.length !== 1 || literals[0].includes('${'))
    throw new Error(`${file}: expected one constant WGSL literal, found ${literals.length}`);
  modules.push({ name: path.basename(file, '.ts'), from: [], code: literals[0] });
}

// Guard 1: every .wgsl of src/ belongs to a validated module.
const covered = new Set(modules.flatMap((m) => m.from));
const missing = Object.keys(sources).filter((f) => !covered.has(f));
// Guard 2: a new `createShaderModule` must be added to the list above, then counted here.
const SITES: Readonly<Record<string, number>> = {
  'dev/WaveBeach.ts': 1,
  'liquid/apic/ApicSim3d.ts': 3,
  'liquid/apic/CapillaryForce.ts': 1,
  'liquid/apic/GlowField.ts': 1,
  'liquid/apic/MaterialSystem.ts': 2,
  'liquid/apic/MatterTransport.ts': 1,
  'liquid/apic/NarrowBand.ts': 1,
  'liquid/apic/TileCompaction.ts': 1,
  'liquid/apic/VorticityConfinement.ts': 1,
  'liquid/apic/RockPush.ts': 1,
  'liquid/apic/SealedAir.ts': 1,
  'liquid/apic/pressureExport.ts': 1,
  'liquid/apic/WaterCounter.ts': 1,
  'liquid/apic/spillObserver.ts': 3,
  'liquid/apic/spillGlass.ts': 1,
  'liquid/apic/spillSpread.ts': 1,
  'liquid/developmentThrottle.ts': 1,
  'liquid/objectives/GpuObjectives.ts': 1,
  'render/core/WaterRenderer.ts': 5, // the light volume and the debug views each compile the joined water shader once more
  'render/core/finalPicture.ts': 1,
  'render/core/foamBake.ts': 1,
  'render/core/shownState.ts': 1,
  'render/core/mipmaps.ts': 1,
  'runtime/ComputePipelineCache.ts': 1, // compiles the source it is given
  'runtime/GpuCalibration.ts': 1,
};
const problems = missing.map((f) => `${f}: not part of any validated module`);
for (const file of new Set([...Object.keys(SITES), ...files.filter((f) => /\.tsx?$/.test(f))])) {
  const found = files.includes(file) ? (read(file).match(/\bcreateShaderModule\(/g)?.length ?? 0) : 0;
  if (found !== (SITES[file] ?? 0))
    problems.push(`${file}: ${found} createShaderModule call(s), ${SITES[file] ?? 0} listed`);
}
if (problems.length)
  throw new Error(`formal/check-shaders.ts is behind the sources:\n${problems.join('\n')}`);

const folder = path.resolve('.tmp/wgsl');
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
for (const { name, code } of modules) writeFileSync(path.join(folder, `${name}.wgsl`), code);
const run = spawnSync(
  'cargo',
  ['run', '--quiet', '--locked', '--manifest-path', 'formal/naga/Cargo.toml', '--', folder],
  { stdio: 'inherit' },
);
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
