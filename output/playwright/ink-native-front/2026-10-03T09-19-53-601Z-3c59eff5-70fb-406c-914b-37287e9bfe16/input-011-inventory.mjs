import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
export const directory=fileURLToPath(new URL('.',import.meta.url));
export const root=fileURLToPath(new URL('../../../',import.meta.url));
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function files(folder,pattern){const found=[];for(const item of await readdir(folder,{withFileTypes:true})){const path=folder+'/'+item.name;if(item.isDirectory())found.push(...await files(path,pattern));else if(pattern.test(item.name))found.push(path.slice(root.length));}return found.sort();}
export async function sourceHashes(){const paths=[...await files(root+'src',/\.(ts|wgsl|json)$/),...await files(root+'tests',/\.(ts|mjs)$/)].sort();return Object.fromEntries(await Promise.all(paths.map(async file=>[file,sha(await readFile(root+file))])));}
export async function inputHashes(){
  const paths=[...await files(directory,/\.(mjs|html|md)$/),
    'docs/reviews/2026-10-03-ink-appearance-3d/proxy-support-next-contract.md',
    'docs/reviews/2026-10-03-ink-appearance-3d/proxy-native-implementation-next.md',
    ...['browser-proxy-probe.mjs','oracle.mjs','proxy-oracle.mjs','proxy-raster-oracle.mjs','cpu-proxy-oracle.mjs'].map(name=>'docs/reviews/2026-10-03-ink-appearance-3d/'+name),
    ...['ink-appearance-m5-2026-10-03.md','passive-ink-m4-2026-10-03.md'].map(name=>'docs/contracts/'+name)];
  return Object.fromEntries(await Promise.all([...new Set(paths)].sort().map(async file=>[file,sha(await readFile(root+file))])));
}
